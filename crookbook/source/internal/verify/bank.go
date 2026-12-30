package verify

import (
	"slices"
	"sort"
	"time"

	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
)

// Statement is what the user says about one statement file.
type Statement struct {
	Account string   `json:"account"` // in the books, empty for the best match
	Opening *float64 `json:"opening"` // when the file prints no balance
}

type FileR struct {
	File    string        `json:"file"`
	Lines   int           `json:"lines"`
	From    time.Time     `json:"from"`
	To      time.Time     `json:"to"`
	Printed bool          `json:"printed"`
	Opening *Money        `json:"opening"`
	Closing *Money        `json:"closing"`
	Breaks  []fraud.Break `json:"breaks"`
	Chosen  bool          `json:"chosen"` // the user chose the account
}

// MonthR is the reconciliation at the end of a month.
type MonthR struct {
	Day   time.Time `json:"day"`
	Bank  *Money    `json:"bank"`  // balance on the statement
	Out   Money     `json:"out"`   // in the books, on the statement later or not at all
	In    Money     `json:"in"`    // on the statement, in the books later or not at all
	Books Money     `json:"books"` // balance in the books
	Diff  *Money    `json:"diff"`  // what these do not explain
}

// Open is something that stands on one side only.
type Open struct {
	Key    string    `json:"key"`
	Date   time.Time `json:"date"`
	Text   string    `json:"text"`
	Ref    string    `json:"ref"`
	Amount Money     `json:"amount"`
	Days   int       `json:"days"` // to the end of the statement
	Txn    int       `json:"txn"`
	Note   string    `json:"note"`
}

type BankR struct {
	Account   string    `json:"account"`
	Files     []FileR   `json:"files"`
	From      time.Time `json:"from"`
	To        time.Time `json:"to"`
	Matched   int       `json:"matched"`
	Months    []MonthR  `json:"months"`
	OnlyBank  []Open    `json:"only_bank"`
	OnlyBooks []Open    `json:"only_books"`
	Steps     []Step    `json:"steps"` // where the unexplained difference changes
	Gaps      []string  `json:"gaps"`  // days between two statements
}

// Step is a month in which the unexplained difference moved.
type Step struct {
	Day  time.Time `json:"day"`
	From Money     `json:"from"`
	To   Money     `json:"to"`
}

// BankAccounts lists the bank accounts in the books.
func BankAccounts(b *ledger.Books) []string {
	m := map[string]bool{}
	for _, t := range b.Txns {
		for _, l := range t.Lines {
			if l.Kind == "bank" && !t.Voided {
				m[l.Account] = true
			}
		}
	}
	return keys(m)
}

// Bank reconciles each account month by month. Opening is the balance before
// the first entry in the books, by account.
func (d *Data) Bank(b *ledger.Books, opening map[string]Money) []BankR {
	out := []BankR{}
	st := map[string]fraud.Statement{}
	for _, s := range fraud.Statements(b) {
		st[s.File] = s
	}
	for _, v := range fraud.Reconcile(b) {
		r := BankR{Account: v.Account, From: v.From, To: v.To, Matched: len(v.Pairs), Files: []FileR{}, Months: []MonthR{}, OnlyBank: []Open{}, OnlyBooks: []Open{}, Steps: []Step{}, Gaps: []string{}}
		for _, f := range v.Files {
			s := st[f]
			fr := FileR{File: f, Lines: len(s.Lines), Printed: s.Printed, Opening: s.Opening, Closing: s.Closing, Breaks: append([]fraud.Break{}, s.Breaks...), Chosen: d.Statements[f].Account == v.Account && v.Account != ""}
			for i, l := range s.Lines {
				if i == 0 || l.Date.Before(fr.From) {
					fr.From = l.Date
				}
				if i == 0 || l.Date.After(fr.To) {
					fr.To = l.Date
				}
			}
			if o := d.Statements[f].Opening; !s.Printed && o != nil {
				m := money(*o)
				c := m
				for _, l := range s.Lines {
					c += l.Amount
				}
				fr.Opening, fr.Closing = &m, &c
			}
			r.Files = append(r.Files, fr)
		}
		sort.SliceStable(r.Files, func(i, j int) bool { return r.Files[i].From.Before(r.Files[j].From) })
		for i := 1; i < len(r.Files); i++ {
			a, c := r.Files[i-1], r.Files[i]
			if a.Closing != nil && c.Opening != nil && *a.Closing != *c.Opening {
				r.Gaps = append(r.Gaps, a.File+" ends with "+a.Closing.String()+", but "+c.File+" starts with "+c.Opening.String()+". A period may be missing between them.")
			}
		}
		// Balance on the statement at the end of a day.
		balance := func(day time.Time) *Money {
			for i := len(r.Files) - 1; i >= 0; i-- {
				f := r.Files[i]
				if f.From.After(day) {
					continue
				}
				if f.Opening == nil {
					return nil
				}
				bal := *f.Opening
				for _, l := range st[f.File].Lines {
					if !l.Date.After(day) {
						if f.Printed && l.Balance != nil {
							bal = *l.Balance
						} else {
							bal += l.Amount
						}
					}
				}
				return &bal
			}
			return nil
		}
		var days []time.Time
		for m := time.Date(v.From.Year(), v.From.Month(), 1, 0, 0, 0, 0, time.UTC); !m.After(v.To); m = m.AddDate(0, 1, 0) {
			e := m.AddDate(0, 1, -1)
			if e.After(v.To) {
				e = v.To
			}
			days = append(days, e)
		}
		for _, e := range days {
			m := MonthR{Day: e, Books: opening[v.Account]}
			for _, t := range b.Txns {
				if t.Voided || t.Date.After(e) {
					continue
				}
				for _, l := range t.Lines {
					if l.Kind == "bank" && l.Account == v.Account {
						m.Books += l.Amount
					}
				}
			}
			for _, p := range v.Pairs {
				inBooks, atBank := !p.Txn.Date.After(e), !p.Line.Date.After(e)
				if inBooks && !atBank {
					m.Out += p.Move
				} else if atBank && !inBooks {
					m.In += p.Move
				}
			}
			for _, p := range v.Books {
				if !p.Txn.Date.After(e) {
					m.Out += p.Move
				}
			}
			for _, l := range v.Bank {
				if !l.Date.After(e) {
					m.In += l.Amount
				}
			}
			if m.Bank = balance(e); m.Bank != nil {
				x := *m.Bank + m.Out - m.In - m.Books
				m.Diff = &x
				if n := len(r.Months); n > 0 && r.Months[n-1].Diff != nil && *r.Months[n-1].Diff != x {
					r.Steps = append(r.Steps, Step{e, *r.Months[n-1].Diff, x})
				}
			}
			r.Months = append(r.Months, m)
		}
		for _, l := range v.Bank {
			k := "b:" + l.File + ":" + l.Date.Format("20060102") + ":" + l.Amount.String() + ":" + l.Ref
			r.OnlyBank = append(r.OnlyBank, Open{k, l.Date, l.Text, l.Ref, l.Amount, int(v.To.Sub(l.Date).Hours() / 24), 0, d.BankNotes[k]})
		}
		for _, p := range v.Books {
			if p.Txn.Date.After(v.To) {
				continue
			}
			k := "t:" + p.Txn.Key
			r.OnlyBooks = append(r.OnlyBooks, Open{k, p.Txn.Date, p.Txn.Type + " " + p.Txn.Name, p.Txn.Num, p.Move, int(v.To.Sub(p.Txn.Date).Hours() / 24), p.Txn.ID, d.BankNotes[k]})
		}
		for _, l := range [][]Open{r.OnlyBank, r.OnlyBooks} {
			slices.SortStableFunc(l, func(a, b Open) int { return a.Date.Compare(b.Date) })
		}
		out = append(out, r)
	}
	return out
}

// Opening puts the cash that the user entered on the busiest bank account, as
// the financial review does.
func Opening(b *ledger.Books, cash float64) map[string]Money {
	n, busy := map[string]int{}, ""
	for _, t := range b.Txns {
		for _, l := range t.Lines {
			if l.Kind == "bank" && !t.Voided {
				if n[l.Account]++; busy == "" || n[l.Account] > n[busy] {
					busy = l.Account
				}
			}
		}
	}
	return map[string]Money{busy: money(cash)}
}
