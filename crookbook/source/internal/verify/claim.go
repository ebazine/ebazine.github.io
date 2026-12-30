package verify

import (
	"errors"
	"math"
	"slices"
	"sort"

	"crookbook/internal/finance"
	"crookbook/internal/ledger"
)

// Reasons are neutral, because the list goes to the partner.
var Reasons = []string{"No or incomplete supporting documents", "Not allowed by the agreement", "Outside the project period", "Charged more than once", "Goods or services not received", "Price not reasonable", "Not approved according to the rules", "Charged to the wrong project or account", "Money not returned or accounted for", NoTimeReason, "Other"}

// NoTimeReason is the reason for salary beyond the time records.
const NoTimeReason = "Salary not supported by time records"

// Edit is what the user changed on a row.
type Edit struct {
	Amount *float64 `json:"amount"` // nil for the calculated amount
	Reason string   `json:"reason"`
	Text   string   `json:"text"` // the partner sees this
	Out    bool     `json:"out"`  // left out of the claim
	Line   string   `json:"line"` // budget line, if another
}

// Rate is the donor's own currency.
type Rate struct {
	Currency string  `json:"currency"`
	Rate     float64 `json:"rate"` // one unit in the currency of the books
}

// Row is one cost that is not accepted.
type Row struct {
	Entry
	RowID   string   `json:"row"`
	Project string   `json:"project"`
	Account string   `json:"account"`
	Line    string   `json:"line"`
	Year    int      `json:"year"`
	Full    Money    `json:"full"`   // the whole cost
	Calc    Money    `json:"calc"`   // from findings and vouchers
	Amount  Money    `json:"amount"` // claimed
	From    []string `json:"from"`   // where it comes from
	Shared  bool     `json:"shared"` // more than one source, counted once
	Part    bool     `json:"part"`   // the finding did not say which entries
	Reason  string   `json:"reason"`
	Text    string   `json:"text"`
	Out     bool     `json:"out"`
	Own     bool     `json:"own"` // added by the user
	Edited  bool     `json:"edited"`
	Over    bool     `json:"over"` // more than the cost
}

type Sum struct {
	Project  string `json:"project"`
	Line     string `json:"line"`
	Year     int    `json:"year"`
	Amount   Money  `json:"amount"`
	Rows     int    `json:"rows"`
	Currency string `json:"currency"`
	Foreign  *Money `json:"foreign"` // in the donor's currency
}

type ClaimR struct {
	Rows    []Row `json:"rows"`
	Total   Money `json:"total"`
	Shared  Money `json:"shared"` // left out because entries were named twice
	ByDonor []Sum `json:"by_donor"`
	ByLine  []Sum `json:"by_line"`
	ByYear  []Sum `json:"by_year"`
	Blank   int   `json:"blank"` // rows without a reason
}

// ClaimOf lists every cost that is not accepted, each entry once for each
// project and account.
func (d *Data) ClaimOf(b *ledger.Books, ls []Loss, s *finance.Setup, currency string) ClaimR {
	out := ClaimR{Rows: []Row{}, ByDonor: []Sum{}, ByLine: []Sum{}, ByYear: []Sum{}}
	cl := len(Classes(b)) > 0
	by, loose := spread(b, ls)
	title, full := map[string]string{}, map[string]Money{}
	for _, l := range ls {
		title[l.ID] = l.Title
		full[l.ID] = l.Amount
	}
	rows := map[string]*Row{}
	var order []string
	put := func(t T, project string, want Money, from string, partly, own bool) {
		ps := parts(t, cl)
		if project != "" && project != finance.WholeName {
			ps = slices.DeleteFunc(ps, func(p part) bool { return p.project != project })
		}
		var base Money
		for _, p := range ps {
			base += p.amount
		}
		left := want
		for _, p := range ps {
			m := Money(math.Round(float64(left) * float64(p.amount) / float64(base)))
			left, base = left-m, base-p.amount
			id := t.Key + "|" + p.project + "|" + p.account
			r := rows[id]
			if r == nil {
				r = &Row{Entry: entry(t), RowID: id, Project: p.project, Account: p.account, Line: s.LineOf(p.project, p.account), Year: t.Date.Year(), Full: p.amount, From: []string{}}
				rows[id] = r
				order = append(order, id)
			}
			if own {
				r.Own = true
			} else {
				r.Shared = r.Shared || len(r.From) > 0
				r.From = append(r.From, from)
			}
			if m > r.Calc {
				r.Calc, r.Part = m, partly
			}
		}
	}
	for _, id := range sortedInts(by) {
		t := b.Txns[id-1]
		for _, l := range ls {
			if m := by[id][l.ID]; m > 0 {
				put(t, "", m, "Finding: "+title[l.ID], m < t.Amount && len(l.Txns) > 1, false)
			}
		}
	}
	keysOf := b.ByKey()
	for _, sm := range d.Samples {
		for _, it := range sm.Items {
			t := keysOf[it.Key]
			if t == nil || !it.Done || it.Error <= 0 {
				continue
			}
			put(t, sm.Project, it.Error, "Voucher test: "+sm.Name, false, false)
			var why []string
			for _, c := range sm.Checks {
				if it.Is[c] == "no" {
					why = append(why, c)
				}
			}
			for _, r := range rows {
				if r.Key == it.Key && r.Reason == "" {
					r.Reason = reasonOf(why)
				}
			}
		}
	}
	if d.Payroll != nil && len(d.Payroll.Reject) > 0 {
		for _, c := range d.Payroll.Of(b).Charges {
			if !c.Rejected || c.Over <= 0 {
				continue
			}
			left, base := c.Over, c.Charged
			for _, id := range c.Txns {
				t := b.Txns[id-1]
				var on Money
				for _, p := range parts(t, cl) {
					if p.project == c.Project {
						on += p.amount
					}
				}
				if base <= 0 {
					break
				}
				m := Money(math.Round(float64(left) * float64(on) / float64(base)))
				left, base = left-m, base-on
				put(t, c.Project, m, "Time records: "+c.Name+", "+c.Month, false, false)
				for _, r := range rows {
					if r.Key == t.Key && r.Project == c.Project && r.Reason == "" {
						r.Reason = NoTimeReason
					}
				}
			}
		}
	}
	for _, k := range d.Added {
		if t := keysOf[k]; t != nil {
			put(t, "", t.Amount, "", false, true)
		}
	}
	for _, l := range loose {
		id := "f:" + l.ID
		rows[id] = &Row{Entry: Entry{Key: id}, RowID: id, Project: None, Calc: l.Amount, Full: l.Amount, From: []string{"Finding: " + l.Title}}
		order = append(order, id)
	}
	for _, id := range order {
		r := rows[id]
		r.Amount = r.Calc
		if e, ok := d.Claim[id]; ok {
			r.Edited = e.Amount != nil
			if e.Amount != nil {
				r.Amount = money(*e.Amount)
			}
			if e.Reason != "" {
				r.Reason = e.Reason
			}
			if e.Line != "" {
				r.Line = e.Line
			}
			r.Text, r.Out = e.Text, e.Out
		}
		r.Over = r.Amount > r.Full
		out.Rows = append(out.Rows, *r)
		if r.Out {
			continue
		}
		out.Total += r.Amount
		if r.Reason == "" {
			out.Blank++
		}
	}
	sort.SliceStable(out.Rows, func(i, j int) bool {
		a, c := &out.Rows[i], &out.Rows[j]
		if a.Project != c.Project {
			return a.Project < c.Project
		}
		return a.Date.Before(c.Date)
	})
	_, out.Shared = Total(b, ls)
	add := func(l *[]Sum, p, line string, y int, m Money) {
		i := slices.IndexFunc(*l, func(s Sum) bool { return s.Project == p && s.Line == line && s.Year == y })
		if i < 0 {
			i = len(*l)
			*l = append(*l, Sum{Project: p, Line: line, Year: y, Currency: currency})
		}
		(*l)[i].Amount += m
		(*l)[i].Rows++
	}
	for _, r := range out.Rows {
		if r.Out {
			continue
		}
		line := r.Line
		if line == "" {
			line = r.Account
		}
		if line == "" {
			line = "Not linked to an entry"
		}
		add(&out.ByDonor, r.Project, "", 0, r.Amount)
		add(&out.ByLine, r.Project, line, 0, r.Amount)
		add(&out.ByYear, r.Project, "", r.Year, r.Amount)
	}
	for _, l := range []*[]Sum{&out.ByDonor, &out.ByLine, &out.ByYear} {
		sort.SliceStable(*l, func(i, j int) bool {
			a, c := (*l)[i], (*l)[j]
			if a.Project != c.Project {
				return a.Project < c.Project
			}
			if a.Year != c.Year {
				return a.Year < c.Year
			}
			return a.Amount > c.Amount
		})
		for i := range *l {
			v := &(*l)[i]
			if q := d.Rates[v.Project]; q.Rate > 0 && q.Currency != "" {
				m := Money(math.Round(float64(v.Amount) / q.Rate))
				v.Foreign, v.Currency = &m, q.Currency
			}
		}
	}
	return out
}

// reasonOf turns a failed check into a reason, when it is one of the standard
// questions.
func reasonOf(why []string) string {
	if len(why) != 1 {
		return ""
	}
	return map[string]string{Checks[0]: Reasons[0], Checks[1]: Reasons[6], Checks[2]: Reasons[4], Checks[4]: Reasons[7], Checks[5]: Reasons[1]}[why[0]]
}

func sortedInts[V any](m map[int]V) []int {
	var k []int
	for i := range m {
		k = append(k, i)
	}
	sort.Ints(k)
	return k
}

// Check looks at a change to a row.
func (e Edit) Check() error {
	if e.Amount != nil && (*e.Amount < 0 || math.IsNaN(*e.Amount) || math.IsInf(*e.Amount, 0)) {
		return errors.New("the amount cannot be below zero")
	}
	if e.Reason != "" && !slices.Contains(Reasons, e.Reason) {
		return errors.New("choose one of the reasons")
	}
	if len(e.Text) > 2000 {
		return errors.New("the text is too long")
	}
	return nil
}
