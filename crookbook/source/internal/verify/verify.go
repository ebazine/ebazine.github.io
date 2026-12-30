// Package verify checks the books against what lies outside them: the
// partner's report to a donor, the papers behind single entries and the bank
// statement. It also adds up the costs that are not accepted.
package verify

import (
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"crookbook/internal/finance"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
)

type Money = ledger.Money
type T = *ledger.Txn

// None is the project of an entry without a project code.
const None = "No project"

// Data is what the user adds. It is saved with the case.
type Data struct {
	Reports    []Report             `json:"reports"`
	Checks     []string             `json:"checks"` // what to look for in each voucher
	Samples    []Sample             `json:"samples"`
	Statements map[string]Statement `json:"statements"` // by file name
	BankNotes  map[string]string    `json:"bank_notes"` // explanation of open items
	Claim      map[string]Edit      `json:"claim"`      // changes to rows of the claim
	Added      []string             `json:"added"`      // entries that the user added to the claim
	Rates      map[string]Rate      `json:"rates"`      // the donor's currency, by project
	Payroll    *Payroll             `json:"payroll"`
}

func New() *Data {
	d := &Data{}
	d.Fill()
	return d
}

// Fill makes an old or empty record usable.
func (d *Data) Fill() {
	if d.Checks == nil {
		d.Checks = slices.Clone(Checks)
	}
	if d.Statements == nil {
		d.Statements = map[string]Statement{}
	}
	if d.BankNotes == nil {
		d.BankNotes = map[string]string{}
	}
	if d.Claim == nil {
		d.Claim = map[string]Edit{}
	}
	if d.Rates == nil {
		d.Rates = map[string]Rate{}
	}
	if d.Payroll == nil {
		d.Payroll = &Payroll{}
	}
	d.Payroll.fill()
}

func money(v float64) Money { return Money(math.Round(v * 100)) }

func pct(a, b float64) float64 {
	if b == 0 {
		return 0
	}
	return 100 * a / b
}

func keys[V any](m map[string]V) []string {
	var k []string
	for s := range m {
		k = append(k, s)
	}
	sort.Strings(k)
	return k
}

// Entry is an entry as the pages and reports show it.
type Entry struct {
	Key  string    `json:"key"`
	ID   int       `json:"id"` // 0 when it is no longer in the books
	Date time.Time `json:"date"`
	Type string    `json:"type"`
	Num  string    `json:"num"`
	Name string    `json:"name"`
	Memo string    `json:"memo"`
}

func entry(t T) Entry {
	m := t.Memo
	for _, l := range t.Lines {
		if m == "" {
			m = l.Memo
		}
	}
	return Entry{t.Key, t.ID, t.Date, t.Type, t.Num, t.Name, m}
}

// part is what one entry costs one project on one account.
type part struct {
	project, account string
	amount           Money
}

// parts splits an entry by project and account. An entry without costs, such
// as an advance, is split by where the money went.
func parts(t T, classes bool) (out []part) {
	at := map[[2]string]int{}
	add := func(l ledger.Line, m Money) {
		p := l.Class
		if !classes {
			p = finance.WholeName
		} else if p == "" {
			p = None
		}
		k := [2]string{p, l.Account}
		i, ok := at[k]
		if !ok {
			i = len(out)
			at[k] = i
			out = append(out, part{project: p, account: l.Account})
		}
		out[i].amount += m
	}
	for _, l := range t.Lines {
		if c := finance.Spends(t, l); c != 0 {
			add(l, c)
		}
	}
	if len(out) == 0 {
		for _, l := range t.Lines {
			if l.Amount > 0 && l.Kind != "bank" {
				add(l, l.Amount)
			}
		}
	}
	return slices.DeleteFunc(out, func(p part) bool { return p.amount <= 0 })
}

// Classes says whether the books tell projects apart, and gives their names.
func Classes(b *ledger.Books) []string {
	m := map[string]bool{}
	for _, t := range b.Txns {
		for _, l := range t.Lines {
			if l.Class != "" && !t.Voided && (l.Kind == "income" || finance.Spends(t, l) != 0) {
				m[l.Class] = true
			}
		}
	}
	return keys(m)
}

func inside(d time.Time, from, to string) bool {
	s := d.Format("2006-01-02")
	return (from == "" || s >= from) && (to == "" || s <= to)
}

// Loss is an amount that the examiner found to be supported by evidence, and
// the entries behind it.
type Loss struct {
	ID     string
	Title  string
	Amount Money
	Txns   []int
}

// spread divides each loss over its entries. A payment counts as the bill
// that it settles, because both show the same money.
func spread(b *ledger.Books, ls []Loss) (by map[int]map[string]Money, loose []Loss) {
	by = map[int]map[string]Money{}
	bill := fraud.Bills(b)
	for _, l := range ls {
		if l.Amount <= 0 {
			continue
		}
		seen := map[int]bool{}
		var ts []T
		var sum Money
		for _, id := range l.Txns {
			if id < 1 || id > len(b.Txns) {
				continue
			}
			t := b.Txns[id-1]
			if v := bill[id]; v != nil {
				t = v
			}
			if !seen[t.ID] && t.Amount > 0 {
				seen[t.ID] = true
				ts = append(ts, t)
				sum += t.Amount
			}
		}
		if sum <= 0 {
			loose = append(loose, l)
			continue
		}
		left, base := l.Amount, sum
		for _, t := range ts {
			m := Money(math.Round(float64(left) * float64(t.Amount) / float64(base)))
			left, base = left-m, base-t.Amount
			if by[t.ID] == nil {
				by[t.ID] = map[string]Money{}
			}
			by[t.ID][l.ID] = m
		}
	}
	return
}

// Total adds up losses. Where several concern the same entry, the largest
// counts and the others do not. Shared is what was left out for that reason.
func Total(b *ledger.Books, ls []Loss) (sum, shared Money) {
	by, loose := spread(b, ls)
	for _, m := range by {
		var top Money
		for _, v := range m {
			top = max(top, v)
		}
		sum += top
	}
	for _, l := range loose {
		sum += l.Amount
	}
	for _, l := range ls {
		shared += max(l.Amount, 0)
	}
	return sum, shared - sum
}

func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}

func norm(s string) string { return strings.Join(strings.Fields(strings.ToLower(s)), " ") }
