package report

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"crookbook/internal/ledger"
	"crookbook/internal/pdf"
	"crookbook/internal/verify"
)

func (in Input) payroll() bool {
	return in.Verify != nil && in.Verify.Payroll != nil && len(in.Verify.Payroll.Files)+len(in.Verify.Payroll.Times) > 0
}

func mon(s string) string {
	t, err := time.Parse("2006-01", s)
	if err != nil {
		return s
	}
	return t.Format("Jan 2006")
}

// payFault names a fault, for the page, the PDF and the workbook.
var payFault = map[string]string{"tax": "Tax differs from the rules", "contrib": "Employee contributions differ from the rules", "employer": "Employer contributions differ from the rules", "net": "Net pay is not gross pay less deductions", "twice": "The person stands twice in the month"}

// choose keeps the order of a long list, but prints only those with a note and
// the largest.
func choose[T any](l []T, most int, noted func(T) bool, size func(T) float64) []T {
	if len(l) <= most {
		return l
	}
	at := make([]int, len(l))
	for i := range at {
		at[i] = i
	}
	sort.SliceStable(at, func(i, j int) bool {
		a, b := l[at[i]], l[at[j]]
		if noted(a) != noted(b) {
			return noted(a)
		}
		return math.Abs(size(a)) > math.Abs(size(b))
	})
	at = at[:most]
	sort.Ints(at)
	var out []T
	for _, i := range at {
		out = append(out, l[i])
	}
	return out
}

func percent(v float64) string { return fmt.Sprintf("%.0f%%", v) }

func bits(l verify.LoadR, unit string) string {
	var s []string
	for _, b := range l.Bits {
		v := percent(b.Value)
		if unit == "h" {
			v = fmt.Sprintf("%.1f h", b.Value)
		}
		s = append(s, b.Project+" "+v+" ("+b.File+")")
	}
	return strings.Join(s, ", ")
}

// payroll shows only what differs. Salaries that agree are not printed,
// because the report has no need for them.
func (x *doc) payroll() {
	in := x.in
	p := in.Verify.Payroll
	r := p.Of(in.Books)
	const most = 60
	more := func(total int) {
		if total > most {
			x.S(fmt.Sprintf("Shown are %d of %d: those with a note, and the largest. The Excel workpapers hold all.", most, total))
		}
	}
	note := func(t, nt string) []pdf.Run {
		o := []pdf.Run{pdf.T(t)}
		if nt != "" {
			o = append(o, pdf.Run{Text: "\n" + nt, C: cSoft})
		}
		return o
	}
	if len(p.Files) > 0 {
		x.H2("Payroll", "")
		t := fmt.Sprintf("The payroll register covers %s and %s, with gross pay of %s. ", n(r.People, "person", "people"), n(len(r.Months), "month", "months"), x.money(r.Gross))
		if len(p.Rules) == 0 {
			t += "Tax and contributions were not recalculated, because no rules were entered."
		} else if len(r.Unruled) > 0 {
			var ms []string
			for _, m := range r.Unruled {
				ms = append(ms, mon(m))
			}
			t += "Tax and contributions were not worked out again for these months, because no rules were entered: " + strings.Join(ms, ", ") + "."
		} else {
			t += "Tax and contributions were worked out again with the rules that the examiner entered."
		}
		x.S(t)
		if len(r.Faults) > 0 {
			x.Need(80)
			x.H3("Lines that do not add up")
			var rows [][][]pdf.Run
			for _, f := range choose(r.Faults, most, func(f verify.Fault) bool { return f.Note != "" }, func(f verify.Fault) float64 { return f.Diff.Float() }) {
				w, d := f.Want.String(), f.Diff.String()
				if f.What == "twice" {
					w, d = "", ""
				}
				rows = append(rows, [][]pdf.Run{{pdf.T(mon(f.Month))}, {pdf.T(f.Name)}, note(payFault[f.What], f.Note), {pdf.T(f.Is.String())}, {pdf.T(w)}, {pdf.T(d)}})
			}
			x.Table(8.4, []pdf.Col{{Head: "Month", W: 11}, {Head: "Name", W: 20}, {Head: "What", W: 30}, {Head: "Register", W: 13, Right: true}, {Head: "Calculated", W: 13, Right: true}, {Head: "Difference", W: 13, Right: true}}, rows)
			more(len(r.Faults))
		} else if len(r.Checked) > 0 {
			x.S("Every line adds up.")
		}
		switch {
		case len(r.Paid) > 0:
			x.Need(80)
			x.H3("Net pay beside salary payments in the books")
			var rows [][][]pdf.Run
			for _, q := range choose(r.Paid, most, func(q verify.PaidR) bool { return q.Note != "" }, func(q verify.PaidR) float64 { return q.Diff.Float() }) {
				w := "Amounts differ"
				switch {
				case q.In == "register":
					w = "On the register, no payment in the books"
				case q.In == "books":
					w = "Paid in the books, not on the register"
				case q.Double > 1:
					w = n(q.Double, "payment", "payments") + " for the month"
				}
				rows = append(rows, [][]pdf.Run{{pdf.T(mon(q.Month))}, {pdf.T(q.Name)}, note(w, q.Note), {pdf.T(q.Net.String())}, {pdf.T(q.Books.String())}, {pdf.T(q.Diff.String())}})
			}
			x.Table(8.4, []pdf.Col{{Head: "Month", W: 11}, {Head: "Name", W: 20}, {Head: "What", W: 30}, {Head: "Register", W: 13, Right: true}, {Head: "Books", W: 13, Right: true}, {Head: "Difference", W: 13, Right: true}}, rows)
			more(len(r.Paid))
			x.S(fmt.Sprintf("In %s the register and the books agree.", n(r.Same, "case", "other cases")))
		case !r.Named:
			x.S("The books do not hold salary by person, so single payments could not be compared.")
		case r.Same > 0:
			x.S("Net pay on the register agrees with the salary payments in the books.")
		}
		if len(r.Costs) > 0 {
			x.Need(80)
			x.H3("Total staff costs")
			var rows [][][]pdf.Run
			var a, b ledger.Money
			for _, c := range r.Costs {
				a, b = a+c.Register, b+c.Books
				rows = append(rows, [][]pdf.Run{{pdf.T(mon(c.Month))}, {pdf.T(c.Register.String())}, {pdf.T(c.Books.String())}, {pdf.T(c.Diff.String())}})
			}
			rows = append(rows, [][]pdf.Run{{pdf.B("Total")}, {pdf.B(a.String())}, {pdf.B(b.String())}, {pdf.B((b - a).String())}})
			x.Table(8.6, []pdf.Col{{Head: "Month", W: 28}, {Head: "Register", W: 24, Right: true}, {Head: "Books", W: 24, Right: true}, {Head: "Difference", W: 24, Right: true}}, rows)
			x.P(pdf.Run{Text: "The register counts gross pay and the employer's contributions. The books count these accounts: " + strings.Join(r.Accounts, ", ") + ".", C: cSoft})
		}
	}
	if len(p.Times) == 0 {
		return
	}
	x.H2("Time of staff", "")
	var names []string
	for _, f := range p.Times {
		k := "time records"
		if f.Kind == "plan" {
			k = "shares in budgets or agreements"
		}
		names = append(names, f.Name+" ("+k+")")
	}
	x.S("Files: " + strings.Join(names, ", ") + ".")
	if r.Need != "" {
		x.S(r.Need)
	}
	table := func(head, col, unit string, ls []verify.LoadR) {
		if len(ls) == 0 {
			return
		}
		x.Need(80)
		x.H3(head)
		var rows [][][]pdf.Run
		for _, l := range choose(ls, most, func(l verify.LoadR) bool { return l.Note != "" }, func(l verify.LoadR) float64 { return l.Total }) {
			at, tot := mon(l.Month), percent(l.Total)
			if l.Day != "" {
				at, tot = date(l.Day), fmt.Sprintf("%.1f h", l.Total)
			}
			rows = append(rows, [][]pdf.Run{{pdf.T(at)}, {pdf.T(l.Name)}, {pdf.B(tot)}, note(bits(l, unit), l.Note)})
		}
		x.Table(8.4, []pdf.Col{{Head: col, W: 13}, {Head: "Name", W: 22}, {Head: "Total", W: 10, Right: true}, {Head: "Made up of", W: 55}}, rows)
		more(len(ls))
	}
	by := map[string][]verify.LoadR{}
	for _, l := range r.Loads {
		if l.Over {
			by[l.Kind] = append(by[l.Kind], l)
		}
	}
	table("Recorded time above "+percent(p.Limit), "Month", "%", by["time"])
	table("Planned time above "+percent(p.Limit), "Month", "%", by["plan"])
	table("Days with too many hours", "Day", "h", r.Days)
	if len(by) == 0 && len(r.Days) == 0 && r.Need == "" {
		x.S("Nobody is above " + percent(p.Limit) + " of full time.")
	}
	var ch []verify.ChargeR
	for _, c := range r.Charges {
		if c.Over > 0 {
			ch = append(ch, c)
		}
	}
	if len(ch) > 0 {
		x.Need(80)
		x.H3("Salary beyond the time records")
		x.S(fmt.Sprintf("Projects were charged %s more than the recorded time supports, and %s for months without a time record. The examiner does not accept %s of this.", x.money(r.Over), x.money(r.NoTime), x.money(r.Reject)))
		var rows [][][]pdf.Run
		for _, c := range choose(ch, most, func(c verify.ChargeR) bool { return c.Note != "" || c.Rejected }, func(c verify.ChargeR) float64 { return c.Over.Float() }) {
			s, no := percent(c.Share), ""
			if c.Missing {
				s = "No record"
			}
			if c.Rejected {
				no = "Not accepted"
			}
			rows = append(rows, [][]pdf.Run{{pdf.T(mon(c.Month))}, {pdf.T(c.Name)}, note(c.Project, c.Note), {pdf.T(c.Charged.String())}, {pdf.T(s)}, {pdf.T(c.Over.String())}, {pdf.T(no)}})
		}
		x.Table(8.4, []pdf.Col{{Head: "Month", W: 11}, {Head: "Name", W: 20}, {Head: "Project", W: 19}, {Head: "Charged", W: 13, Right: true}, {Head: "Time", W: 10, Right: true}, {Head: "Beyond the time", W: 14, Right: true}, {Head: "", W: 13}}, rows)
		more(len(ch))
	} else if len(r.Charges) > 0 {
		x.S("The time records support the salary that each project was charged.")
	}
}

func paySheets(in Input) (out []Sheet) {
	p := in.Verify.Payroll
	r := p.Of(in.Books)
	if len(p.Files) > 0 {
		s := Sheet{Name: "Payroll differences", Head: 1, Filter: true, Widths: []float64{12, 28, 46, 18, 18, 18, 14, 44, 40}, Rows: [][]any{{"Month", "Name", "What", "Register", "Calculated or in the books", "Difference", "Entries", "Where", "Note"}}}
		for _, f := range r.Faults {
			s.Rows = append(s.Rows, []any{f.Month, f.Name, payFault[f.What], f.Is, f.Want, f.Diff, "", f.Where, f.Note})
		}
		for _, q := range r.Paid {
			w := map[string]string{"both": "Net pay differs from the books", "register": "No payment in the books", "books": "Not on the register"}[q.In]
			s.Rows = append(s.Rows, []any{q.Month, q.Name, w, q.Net, q.Books, q.Diff, strings.Trim(fmt.Sprint(q.Txns), "[]"), "", q.Note})
		}
		c := Sheet{Name: "Staff costs", Head: 1, Widths: []float64{12, 20, 20, 20}, Rows: [][]any{{"Month", "Register", "Books", "Difference"}}}
		for _, m := range r.Costs {
			c.Rows = append(c.Rows, []any{m.Month, m.Register, m.Books, m.Diff})
		}
		out = append(out, s, c)
	}
	if len(p.Times) > 0 {
		s := Sheet{Name: "Time of staff", Head: 1, Filter: true, Widths: []float64{12, 28, 12, 12, 12, 70, 40}, Rows: [][]any{{"Month or day", "Name", "Kind", "Total", "Above limit", "Made up of", "Note"}}}
		for _, l := range append(append([]verify.LoadR{}, r.Loads...), r.Days...) {
			o, at, u, k := "", l.Month, "%", "Recorded"
			if l.Over {
				o = "Yes"
			}
			if l.Day != "" {
				at, u = l.Day, "h"
			}
			if l.Kind == "plan" {
				k = "Planned"
			}
			s.Rows = append(s.Rows, []any{at, l.Name, k, l.Total, o, bits(l, u), l.Note})
		}
		c := Sheet{Name: "Salary and time", Head: 1, Filter: true, Widths: []float64{12, 28, 24, 18, 18, 12, 18, 18, 12, 14, 40}, Rows: [][]any{{"Month", "Name", "Project", "Charged", "All projects", "Share of time", "Supported", "Beyond the time", "No record", "Not accepted", "Note"}}}
		yes := func(b bool) string {
			if b {
				return "Yes"
			}
			return ""
		}
		for _, q := range r.Charges {
			c.Rows = append(c.Rows, []any{q.Month, q.Name, q.Project, q.Charged, q.All, q.Share, q.Backed, q.Over, yes(q.Missing), yes(q.Rejected), q.Note})
		}
		out = append(out, s, c)
	}
	return
}
