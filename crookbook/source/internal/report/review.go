package report

import (
	"errors"
	"fmt"
	"io"
	"math"
	"strings"
	"time"

	"crookbook/internal/finance"
	"crookbook/internal/ledger"
	"crookbook/internal/pdf"
)

// The financial review is written to be shared with the partner. It says
// nothing about fraud tests, theories or the name of the program.

var rateName = map[string]string{"good": "Good", "fair": "Fair", "weak": "Weak", "info": "Not rated", "unknown": "Not known", "": ""}
var rateColor = map[string]pdf.Color{"good": cOK, "fair": cMed, "weak": cHigh, "info": cSoft, "unknown": cSoft}
var lineName = map[string]string{"ok": "On course", "over": "Over", "fair": "Slightly over", "low": "Low", "none": "No budget"}
var lineColor = map[string]pdf.Color{"ok": cOK, "over": cHigh, "fair": cMed, "low": cMed, "none": cMed}

const (
	cBar  pdf.Color = 0x55606e
	cBar2 pdf.Color = 0xb4bcc6
)

func rated(s string) pdf.Run { return pdf.Run{Text: rateName[s], Bold: true, C: rateColor[s]} }

func month(s string) string {
	if t, err := time.Parse("2006-01", s); err == nil {
		return t.Format("January 2006")
	}
	return s
}

// count gives the known ratings of a list.
func count(l []finance.Rated) (good, fair, weak int) {
	for _, r := range l {
		switch r.Rating {
		case "good":
			good++
		case "fair":
			fair++
		case "weak":
			weak++
		}
	}
	return
}

func (x *doc) review() error {
	in, f, r, s := x.in, x.in.Form, x.in.Finance, x.in.Setup
	if r == nil || r.From == "" {
		return errors.New("load the books first")
	}
	x.AddPage()
	x.Rect(0, 0, pdf.W, 178, cDeep)
	y := 84.0
	for _, l := range x.lines(x.clean(in.Partner), pdf.Head, 31, x.In()) {
		x.Text(x.L, y, pdf.Head, 31, 0xffffff, l)
		y += 33
	}
	x.Text(x.L, y+2, pdf.Body, 14, cBone, "Financial review")
	x.Y = 200
	st := "Draft for comments"
	if f.Final {
		st = "Final"
	}
	x.KV(.28, [2]string{"Period", date(r.From) + " to " + date(r.To)}, [2]string{"Status", st}, [2]string{"Reference", f.Number}, [2]string{"Prepared by", join(in.Examiner, f.Role, f.Org)}, [2]string{"Prepared for", f.Recipient}, [2]string{"Date", time.Now().Format("2 January 2006")})
	if in.Demo {
		x.Note(cBar, cYeFill, pdf.B("Invented demo data. "), pdf.T("No real organisation or person is described here."))
	}
	if strings.TrimSpace(s.Purpose) != "" {
		x.H3("Purpose")
		x.Prose(s.Purpose)
	}

	x.H1("Summary", "r1")
	if strings.TrimSpace(s.Summary) != "" {
		x.Prose(s.Summary)
	}
	g, fa, w := count(r.Health)
	rows := [][][]pdf.Run{{{pdf.B("Financial health")}, {rated(r.HealthRating())}, {pdf.T(fmt.Sprintf("%d good, %d fair, %d weak", g, fa, w))}}}
	for _, a := range r.Areas {
		rows = append(rows, [][]pdf.Run{{pdf.B(a.Name)}, {rated(a.Rating)}, {pdf.T(fmt.Sprintf("%d good, %d fair, %d weak", a.Good, a.Fair, a.Weak))}})
	}
	x.Table(9.2, []pdf.Col{{Head: "From the books", W: 44}, {Head: "Rating", W: 20}, {Head: "Measures", W: 36}}, rows)
	rows = nil
	for _, c := range r.Check {
		if c.Answered > 0 {
			rows = append(rows, [][]pdf.Run{{pdf.B(c.Name)}, {rated(c.Rating)}, {pdf.T(fmt.Sprintf("%d of %d questions answered, %.0f%% in place", c.Answered, len(c.Questions), c.Score))}})
		}
	}
	if len(rows) > 0 {
		x.Table(9.2, []pdf.Col{{Head: "From visits and interviews", W: 44}, {Head: "Rating", W: 20}, {Head: "Questions", W: 36}}, rows)
	}
	list := func(title, want string, max int) {
		n := 0
		for _, v := range append(append([]finance.Rated{}, r.Scores...), r.Health...) {
			if v.Rating != want {
				continue
			}
			if n == 0 {
				x.H3(title)
			}
			if n++; n > max {
				continue
			}
			x.Bullet(pdf.B(v.Name+": "), pdf.T(v.Value+"."))
		}
		if n > max {
			x.Bullet(pdf.T(fmt.Sprintf("%d more in the sections below", n-max)))
		}
		if n > 0 {
			x.Space(4)
		}
	}
	list("What works well", "good", 6)
	list("What needs attention first", "weak", 10)

	x.H1("Financial health", "r2")
	if r.Dry != "" {
		t := "At the present pace, and with the payments that are expected, the cash runs out in " + month(r.Dry) + "."
		if strings.TrimSpace(s.Expected) == "" {
			t = "At the present pace the cash runs out in " + month(r.Dry) + ", if no new money comes in. No expected payments have been entered."
		}
		x.P(pdf.B(t))
	}
	x.rates(r.Health)
	x.Need(200)
	x.H3("Cash and bank at the end of each month")
	var v, v2 []float64
	var lab []string
	ms := r.Months
	if len(ms) > 24 {
		ms = ms[len(ms)-24:]
	}
	for _, m := range ms {
		v, v2, lab = append(v, m.Cash.Float()), append(v2, math.NaN()), append(lab, m.Month)
	}
	for i, a := range r.Ahead {
		if i > 0 && i <= 9 {
			v, v2, lab = append(v, math.NaN()), append(v2, a.Cash.Float()), append(lab, a.Month)
		}
	}
	x.chart(lab, []series{{"In the books", cBar, v}, {"Forecast", cBar2, v2}}, true)
	x.P(pdf.Run{Text: fmt.Sprintf("The forecast takes away %s a month. %s. It adds the payments that are expected, and assumes that costs go on as now, also after a project has ended.", x.money(finance.Whole(r.Burn)), r.BurnNote), C: cSoft})
	x.Need(190)
	x.H3("Income and costs by month")
	v, v2, lab = nil, nil, nil
	for _, m := range ms {
		v, v2, lab = append(v, m.Income.Float()), append(v2, m.Cost.Float()), append(lab, m.Month)
	}
	x.chart(lab, []series{{"Income", cBar2, v}, {"Costs", cBar, v2}}, false)

	x.Need(150)
	x.H3("Assets and debts on " + date(r.To))
	rows = nil
	tot := func(n string, m ledger.Money) {
		rows = append(rows, [][]pdf.Run{{pdf.B(n)}, {pdf.B(finance.Whole(m).String())}})
	}
	for _, b := range r.Assets {
		rows = append(rows, [][]pdf.Run{{pdf.T(b.Name)}, {pdf.T(finance.Whole(b.Total).String())}})
	}
	tot("Assets", r.TotalA)
	for _, b := range r.Debts {
		rows = append(rows, [][]pdf.Run{{pdf.T(b.Name)}, {pdf.T(finance.Whole(b.Total).String())}})
	}
	tot("Debts", r.TotalD)
	for _, n := range r.Net {
		rows = append(rows, [][]pdf.Run{{pdf.T(n.Name)}, {pdf.T(finance.Whole(n.Amount).String())}})
	}
	tot("Assets less debts", r.TotalN)
	x.Table(9, []pdf.Col{{Head: "", W: 70}, {Head: r.Currency, W: 30, Right: true}}, rows)

	x.Need(150)
	x.H3("Income and costs by year")
	ys := r.Years
	if len(ys) > 4 {
		ys = ys[len(ys)-4:]
	}
	cols := []pdf.Col{{Head: r.Currency, W: 40}}
	var ins, outs []string
	at := func(l []finance.Item, n string) ledger.Money {
		for _, i := range l {
			if i.Name == n {
				return i.Amount
			}
		}
		return 0
	}
	addName := func(l *[]string, is []finance.Item) {
		for _, i := range is {
			ok := false
			for _, n := range *l {
				ok = ok || n == i.Name
			}
			if !ok {
				*l = append(*l, i.Name)
			}
		}
	}
	for _, y := range ys {
		h := y.Name
		if !y.Whole {
			h += " (part)"
		}
		cols = append(cols, pdf.Col{Head: h, W: 60 / float64(len(ys)), Right: true})
		addName(&ins, y.Income)
		addName(&outs, y.Costs)
	}
	rows = nil
	row := func(n string, bold bool, get func(finance.Year) ledger.Money) {
		run := pdf.T
		if bold {
			run = pdf.B
		}
		c := [][]pdf.Run{{run(n)}}
		for _, y := range ys {
			c = append(c, []pdf.Run{run(finance.Whole(get(y)).String())})
		}
		rows = append(rows, c)
	}
	for _, n := range ins {
		row(n, false, func(y finance.Year) ledger.Money { return at(y.Income, n) })
	}
	row("Income", true, func(y finance.Year) ledger.Money { return y.In })
	for _, n := range outs {
		row(n, false, func(y finance.Year) ledger.Money { return at(y.Costs, n) })
	}
	row("Costs", true, func(y finance.Year) ledger.Money { return y.Out })
	row("Result", true, func(y finance.Year) ledger.Money { return y.Net })
	x.Table(9, cols, rows)

	x.H1("Projects", "r3")
	for _, p := range r.Projects {
		x.projectR(p)
	}

	x.H1("Bookkeeping, financial management and operations", "r4")
	x.S("These measures come from the entries themselves. They show how the work is done, not whether single costs were right.")
	for _, n := range finance.AreaNames {
		var l []finance.Rated
		for _, c := range r.Scores {
			if c.Area == n {
				l = append(l, c)
			}
		}
		if len(l) > 0 {
			x.H2(n, "")
			x.rates(l)
		}
	}

	x.answers(r)

	if strings.TrimSpace(s.Plan) != "" {
		x.H1("Improvement plan", "r6")
		x.plan(s.Plan)
	}
	if strings.TrimSpace(s.Reply) != "" {
		x.H1("The organisation's comments", "r7")
		x.Prose(s.Reply)
	}
	x.H1("How to read this review", "r8")
	x.Bullet(pdf.T("An area is good when at least two thirds of its known measures are good and at most one in eight is weak. It is weak when a third or more are weak. Fewer than three known measures give no rating."))
	x.Bullet(pdf.T("The limits between good, fair and weak are rules of thumb. They stand beside each measure. A new or small organisation can have good reasons to differ."))
	x.Bullet(pdf.T("Project costs count equipment when it is bought, and leave out depreciation. Costs by year follow the books."))
	x.Bullet(pdf.T("The forecast repeats the pace of recent months. It knows nothing of plans that are not entered."))
	x.Bullet(pdf.T("This is a review of the books and of what was seen. It is not an audit."))
	for _, t := range r.Warnings {
		x.Bullet(pdf.T(t))
	}
	x.sign()
	return nil
}

// rates lists measures with their result, rating and calculation.
func (x *doc) rates(l []finance.Rated) {
	var rows [][][]pdf.Run
	for _, v := range l {
		how := []pdf.Run{pdf.T(v.How)}
		if v.Good != "" && v.Rating != "info" {
			how = append(how, pdf.Run{Text: " " + v.Good + ".", C: cSoft})
		}
		rows = append(rows, [][]pdf.Run{{pdf.B(v.Name)}, {pdf.T(v.Value)}, {rated(v.Rating)}, how})
	}
	x.Table(8.6, []pdf.Col{{Head: "Measure", W: 25}, {Head: "Result", W: 17}, {Head: "Rating", W: 11}, {Head: "Calculation and limits", W: 47}}, rows)
}

func (x *doc) projectR(p finance.ProjectR) {
	x.H2(p.Name, "")
	x.Para(9.4, 0, 6, cInk, rated(p.Rating), pdf.T(". "+p.Verdict))
	kv := [][2]string{}
	if p.Start != "" && p.End != "" {
		kv = append(kv, [2]string{"Period", fmt.Sprintf("%s to %s, %.0f%% of the time has passed", date(p.Start), date(p.End), p.Elapsed)})
	}
	if p.Budget > 0 {
		kv = append(kv, [2]string{"Budget", fmt.Sprintf("%s, %.0f%% used", x.money(p.Budget), p.Used)})
	}
	if p.Grant || p.Received != 0 {
		kv = append(kv, [2]string{"Received", x.money(finance.Whole(p.Received))})
	}
	kv = append(kv, [2]string{"Spent", x.money(finance.Whole(p.Spent))})
	if p.Grant {
		n := "Unspent"
		if p.Balance < 0 {
			n = "Spent beyond what was received"
		}
		kv = append(kv, [2]string{n, x.money(finance.Whole(p.Balance).Abs())})
	}
	if p.Forecast > 0 && p.Elapsed < 100 {
		kv = append(kv, [2]string{"Pace", fmt.Sprintf("%s a month lately. Expected total at the end: %s", x.money(finance.Whole(p.Pace)), x.money(finance.Whole(p.Forecast)))})
	}
	x.KV(.28, kv...)
	if len(p.Lines) > 0 {
		var rows [][][]pdf.Run
		for _, l := range p.Lines {
			u := ""
			if l.Budget > 0 {
				u = fmt.Sprintf("%.0f%%", 100*float64(l.Actual)/float64(l.Budget))
			}
			note := pdf.Run{Text: lineName[l.Rating], Bold: true, C: lineColor[l.Rating]}
			rows = append(rows, [][]pdf.Run{{pdf.T(l.Name)}, {pdf.T(finance.Whole(l.Budget).String())}, {pdf.T(finance.Whole(l.Actual).String())}, {pdf.T(u)}, {note, pdf.T(dot(l.Note))}})
		}
		x.Table(8.6, []pdf.Col{{Head: "Budget line", W: 30}, {Head: "Budget", W: 16, Right: true}, {Head: "Spent", W: 16, Right: true}, {Head: "Used", W: 9, Right: true}, {Head: "", W: 29}}, rows)
	} else {
		var rows [][][]pdf.Run
		for _, c := range p.Costs {
			rows = append(rows, [][]pdf.Run{{pdf.T(c.Name)}, {pdf.T(finance.Whole(c.Amount).String())}, {pdf.T(fmt.Sprintf("%.0f%%", 100*float64(c.Amount)/math.Max(1, float64(p.Spent))))}})
		}
		x.Table(8.6, []pdf.Col{{Head: "Costs", W: 60}, {Head: x.in.Result.Config.Currency, W: 25, Right: true}, {Head: "Share", W: 15, Right: true}}, rows)
	}
	if len(p.Results) > 0 {
		var rows [][][]pdf.Run
		for _, o := range p.Results {
			rows = append(rows, [][]pdf.Run{{pdf.T(o.What)}, {pdf.T(num(o.Target))}, {pdf.T(num(o.Reached))}, {pdf.T(fmt.Sprintf("%.0f%%", o.Share))}, {pdf.T(zero(o.Plan))}, {pdf.T(zero(o.Unit))}})
		}
		x.Table(8.6, []pdf.Col{{Head: "Results", W: 32}, {Head: "Target", W: 12, Right: true}, {Head: "Reached", W: 12, Right: true}, {Head: "Share", W: 10, Right: true}, {Head: "Planned cost of each", W: 17, Right: true}, {Head: "Actual cost of each", W: 17, Right: true}}, rows)
	}
}

func num(v float64) string {
	return strings.TrimSuffix(ledger.Money(math.Round(v*100)).String(), ".00")
}
func dot(s string) string {
	if s == "" {
		return ""
	}
	return ". " + s
}
func zero(m ledger.Money) string {
	if m == 0 {
		return ""
	}
	return finance.Whole(m).String()
}

func (x *doc) answers(r *finance.Result) {
	any := false
	for _, c := range r.Check {
		any = any || c.Answered > 0
	}
	if !any {
		return
	}
	x.H1("What visits and interviews showed", "r5")
	for _, c := range r.Check {
		var rows [][][]pdf.Run
		for _, q := range c.Questions {
			a := map[string]pdf.Run{"yes": {Text: "Yes", Bold: true, C: cOK}, "partly": {Text: "Partly", Bold: true, C: cMed}, "no": {Text: "No", Bold: true, C: cHigh}, "na": {Text: "Not relevant", C: cSoft}}
			v, ok := a[q.Answer.Is]
			if !ok && q.Answer.Note == "" {
				continue
			}
			rows = append(rows, [][]pdf.Run{{pdf.T(q.Text)}, {v}, {pdf.T(q.Answer.Note)}})
		}
		if len(rows) > 0 {
			x.Table(8.8, []pdf.Col{{Head: c.Name, W: 47}, {Head: "", W: 13}, {Head: "What was seen", W: 40}}, rows)
		}
	}
}

func (x *doc) plan(s string) {
	old := x.in.Form.Advice
	x.in.Form.Advice = s
	x.advice()
	x.in.Form.Advice = old
}

type series struct {
	name string
	c    pdf.Color
	v    []float64
}

// chart draws bars by month. Overlaid series share one place, others stand
// side by side. The scale starts at zero and also runs below it.
func (x *doc) chart(lab []string, ss []series, over bool) {
	const h = 118.0
	x.Need(h + 34)
	lo, hi := 0.0, 0.0
	for _, s := range ss {
		for _, v := range s.v {
			if !math.IsNaN(v) {
				lo, hi = math.Min(lo, v), math.Max(hi, v)
			}
		}
	}
	if hi == lo || len(lab) == 0 {
		return
	}
	step := math.Pow(10, math.Floor(math.Log10((hi-lo)/3)))
	for _, k := range []float64{1, 2, 5, 10} {
		if (hi-lo)/(step*k) <= 5 {
			step *= k
			break
		}
	}
	lo, hi = math.Floor(lo/step)*step, math.Ceil(hi/step)*step
	unit, div := "", 1.0
	switch m := math.Max(hi, -lo); {
	case m >= 1e9:
		unit, div = "thousand million ", 1e9
	case m >= 2e6:
		unit, div = "million ", 1e6
	case m >= 2e3:
		unit, div = "thousand ", 1e3
	}
	lx := x.L
	for _, s := range ss {
		x.Rect(lx, x.Y+2, 8, 8, s.c)
		x.Text(lx+12, x.Y+9, pdf.Body, 8.4, cInk, s.name)
		lx += 26 + x.Width(pdf.Body, 8.4, s.name)
	}
	u := strings.TrimSpace(unit + x.in.Result.Config.Currency)
	u = strings.ToUpper(u[:1]) + u[1:]
	x.Text(pdf.W-x.R-x.Width(pdf.Body, 8.4, u), x.Y+9, pdf.Body, 8.4, cSoft, u)
	x.Y += 18
	left, top := x.L+34, x.Y
	w := pdf.W - x.R - left
	yy := func(v float64) float64 { return top + h*(hi-v)/(hi-lo) }
	for v := lo; v <= hi+step/2; v += step {
		c, t := cRule, .4
		if math.Abs(v) < step/1000 {
			c, t = cInk, .8
		}
		x.Line(left, yy(v), left+w, yy(v), t, c)
		s := strings.TrimSuffix(fmt.Sprintf("%.1f", v/div), ".0")
		if s == "-0" {
			s = "0"
		}
		x.Text(left-6-x.Width(pdf.Body, 8, s), yy(v)+3, pdf.Body, 8, cSoft, s)
	}
	bw := w / float64(len(lab))
	n := float64(len(ss))
	if over {
		n = 1
	}
	for k, s := range ss {
		for i, v := range s.v {
			if math.IsNaN(v) || v == 0 {
				continue
			}
			b := bw * .74 / n
			at := left + bw*float64(i) + bw*.13
			if !over {
				at += b * float64(k)
			}
			a, z := yy(math.Max(v, 0)), yy(math.Min(v, 0))
			x.Rect(at, a, b*.94, math.Max(z-a, .5), s.c)
		}
	}
	every := int(math.Ceil(44 / bw))
	for i := 0; i < len(lab); i += every {
		if t, err := time.Parse("2006-01", lab[i]); err == nil {
			x.Text(left+bw*float64(i), top+h+11, pdf.Body, 8, cSoft, t.Format("Jan 2006"))
		}
	}
	x.Y = top + h + 24
}

// BudgetTemplate is filled in by the user and read back.
func BudgetTemplate(w io.Writer, author string, rows []finance.TemplateRow) error {
	b := Sheet{Name: "Budget", Head: 1, Filter: true, Widths: []float64{26, 40, 54, 20, 20}, Rows: [][]any{{"Project", "Budget line", "Accounts", "Budget", "Spent so far"}}}
	for _, r := range rows {
		b.Rows = append(b.Rows, []any{r.Project, r.Line, r.Accounts, r.Budget, r.Spent})
	}
	h := Sheet{Name: "Help", Widths: []float64{110}, Rows: [][]any{{Title("How to fill in the budget")}, {"Write the approved budget for the whole project in the column Budget. Rows without an amount are left out."}, {"Change the names in Budget line to those in the approved budget. One line can hold several accounts, with a semicolon between them."}, {"Do not change the project names or the headings. The column Spent so far is only for your information."}, {"Each account can belong to one line of a project. If it stands on two, the first one counts."}, {"Loading the file replaces the budget lines of the projects that are in it."}}}
	return WriteXLSX(w, author, []Sheet{b, h})
}

// Figures saves the whole analysis as a workbook.
func Figures(w io.Writer, in Input) error {
	r := in.Finance
	if r == nil || r.From == "" {
		return errors.New("load the books first")
	}
	pos := Sheet{Name: "Assets and debts", Widths: []float64{34, 50, 20}, Rows: [][]any{{Title("Assets and debts on " + date(r.To))}, {}}}
	for _, b := range append(append([]finance.Block{}, r.Assets...), r.Debts...) {
		for _, i := range b.Items {
			pos.Rows = append(pos.Rows, []any{b.Name, i.Name, i.Amount})
		}
	}
	pos.Rows = append(pos.Rows, []any{"Assets", "", r.TotalA}, []any{"Debts", "", r.TotalD})
	for _, n := range r.Net {
		pos.Rows = append(pos.Rows, []any{n.Name, "", n.Amount})
	}
	pos.Rows = append(pos.Rows, []any{"Assets less debts", "", r.TotalN})
	ys := Sheet{Name: "Income and costs", Head: 1, Widths: []float64{16, 14, 44, 20}, Rows: [][]any{{"Year", "", "Item", r.Currency}}}
	for _, y := range r.Years {
		n := y.Name
		if !y.Whole {
			n += " (part)"
		}
		for _, i := range y.Income {
			ys.Rows = append(ys.Rows, []any{n, "Income", i.Name, i.Amount})
		}
		for _, i := range y.Costs {
			ys.Rows = append(ys.Rows, []any{n, "Costs", i.Name, i.Amount})
		}
		ys.Rows = append(ys.Rows, []any{n, "Result", "", y.Net})
	}
	ms := Sheet{Name: "Months", Head: 1, Widths: []float64{12, 18, 18, 20, 20, 18}, Rows: [][]any{{"Month", "Income", "Costs", "Cash at the end", "Forecast of cash", "Expected"}}}
	for _, m := range r.Months {
		ms.Rows = append(ms.Rows, []any{m.Month, m.Income, m.Cost, m.Cash})
	}
	for i, a := range r.Ahead {
		if i > 0 {
			ms.Rows = append(ms.Rows, []any{a.Month, nil, nil, nil, a.Cash, a.Expected})
		}
	}
	mea := func(name string, l []finance.Rated) Sheet {
		s := Sheet{Name: name, Head: 1, Filter: true, Widths: []float64{24, 38, 24, 12, 70, 44, 60, 60}, Rows: [][]any{{"Area", "Measure", "Result", "Rating", "Calculation", "Limits", "Why it matters", "What to do"}}}
		for _, v := range l {
			a := v.Area
			if a == "health" {
				a = "Financial health"
			}
			s.Rows = append(s.Rows, []any{a, v.Name, v.Value, rateName[v.Rating], v.How, v.Good, v.Why, v.Improve})
		}
		return s
	}
	pr := Sheet{Name: "Projects", Head: 1, Widths: []float64{26, 18, 18, 18, 18, 10, 10, 18, 18, 12, 60}, Rows: [][]any{{"Project", "Received", "Spent", "Unspent", "Budget", "Budget used, %", "Time passed, %", "Cost a month", "Forecast", "Rating", "Comment"}}}
	bu := Sheet{Name: "Budget and actual", Head: 1, Filter: true, Widths: []float64{26, 40, 18, 18, 18, 14, 50, 54}, Rows: [][]any{{"Project", "Budget line", "Budget", "Spent", "Left", "Status", "Comment", "Accounts"}}}
	re := Sheet{Name: "Results", Head: 1, Widths: []float64{26, 44, 12, 12, 10, 20, 20}, Rows: [][]any{{"Project", "Result", "Target", "Reached", "Share, %", "Planned cost of each", "Actual cost of each"}}}
	for _, p := range r.Projects {
		pr.Rows = append(pr.Rows, []any{p.Name, p.Received, p.Spent, p.Balance, p.Budget, math.Round(p.Used), math.Round(p.Elapsed), p.Pace, p.Forecast, rateName[p.Rating], p.Verdict})
		for _, l := range p.Lines {
			bu.Rows = append(bu.Rows, []any{p.Name, l.Name, l.Budget, l.Actual, l.Budget - l.Actual, lineName[l.Rating], l.Note, strings.Join(l.Accounts, "; ")})
		}
		for _, o := range p.Results {
			re.Rows = append(re.Rows, []any{p.Name, o.What, o.Target, o.Reached, math.Round(o.Share), o.Plan, o.Unit})
		}
	}
	ch := Sheet{Name: "Visits and interviews", Head: 1, Widths: []float64{24, 70, 14, 60, 50}, Rows: [][]any{{"Area", "Question", "Answer", "What was seen", "What to look at"}}}
	an := map[string]string{"yes": "Yes", "partly": "Partly", "no": "No", "na": "Not relevant"}
	for _, c := range r.Check {
		for _, q := range c.Questions {
			ch.Rows = append(ch.Rows, []any{c.Name, q.Text, an[q.Answer.Is], q.Answer.Note, q.See})
		}
	}
	ac := Sheet{Name: "Accounts", Head: 1, Filter: true, Widths: []float64{50, 34, 20}, Rows: [][]any{{"Account", "Group", r.Currency}}}
	for _, a := range r.Accounts {
		n := a.Group
		for _, g := range finance.Groups {
			if g.ID == n {
				n = g.Name
			}
		}
		ac.Rows = append(ac.Rows, []any{a.Name, n, a.Amount})
	}
	return WriteXLSX(w, in.Examiner, []Sheet{mea("Financial health", r.Health), mea("Books and management", r.Scores), pos, ys, ms, pr, bu, re, ch, ac})
}
