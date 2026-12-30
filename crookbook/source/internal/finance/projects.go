package finance

import (
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"crookbook/internal/ledger"
)

type LineR struct {
	Name      string   `json:"name"`
	Budget    Money    `json:"budget"`
	Actual    Money    `json:"actual"`
	Accounts  []string `json:"accounts"`
	Unplanned bool     `json:"unplanned"` // an account in use that no budget line covers
	Used      *float64 `json:"used"`      // percent of the line
	Gap       *float64 `json:"gap"`       // percent used less percent of the time
	Note      string   `json:"note"`
	Level     string   `json:"level"`
}
type OutcomeR struct {
	Outcome
	Share float64 `json:"share"` // reached, percent of target
	Unit  Money   `json:"unit"`  // cost for each one reached
	Plan  Money   `json:"plan"`  // budget for each one planned
}
type ProjectR struct {
	Name     string     `json:"name"`
	Grant    bool       `json:"grant"`
	Received Money      `json:"received"`
	Spent    Money      `json:"spent"`
	Balance  Money      `json:"balance"`
	Budget   Money      `json:"budget"`
	Start    string     `json:"start"`
	End      string     `json:"end"`
	Elapsed  float64    `json:"elapsed"` // percent of the time
	Used     float64    `json:"used"`    // percent of the budget
	Pace     Money      `json:"pace"`    // cost of a month lately
	Forecast Money      `json:"forecast"`
	Need     Money      `json:"need"`    // cost of a month to use the budget in time
	Verdict  string     `json:"verdict"` // facts, not a judgement
	Measures []Rated    `json:"measures"`
	Area     Area       `json:"area"`
	Lines    []LineR    `json:"lines"`
	Costs    []Item     `json:"costs"` // by group
	Months   []Month    `json:"months"`
	Results  []OutcomeR `json:"results"`
	Low      Money      `json:"low"` // deepest overdraft on this project's money
	LowDay   string     `json:"low_day"`
}

const whole = "Whole organisation"

func (x *ctx) classes() []string {
	m := map[string]bool{}
	for _, t := range x.tx {
		for _, l := range t.Lines {
			if l.Class != "" && (l.Kind == "income" || spends(t, l) != 0) {
				m[l.Class] = true
			}
		}
	}
	return keys(m)
}

// isGrant tells grants from the organisation's own money.
func (x *ctx) isGrant(class string) bool {
	switch x.s.Projects[class].Kind {
	case "grant":
		return true
	case "own":
		return false
	}
	return !ownRe.MatchString(class)
}

func (x *ctx) projects(start, end string) {
	cs := x.classes()
	if len(cs) == 0 {
		cs = []string{whole}
		x.r.Warnings = append(x.r.Warnings, "The entries carry no project or donor code (class in QuickBooks). Projects cannot be told apart, so the whole organisation is shown as one.")
	}
	for _, c := range cs {
		p := x.project(c, start, end)
		x.r.Projects = append(x.r.Projects, p)
	}
	sort.SliceStable(x.r.Projects, func(i, j int) bool {
		a, b := x.r.Projects[i], x.r.Projects[j]
		if a.Grant != b.Grant {
			return a.Grant
		}
		return a.Spent > b.Spent
	})
}

func (x *ctx) project(name, start, end string) ProjectR {
	s := x.s.Projects[name]
	p := ProjectR{Name: name, Grant: name != whole && x.isGrant(name), Start: s.Start, End: s.End, Lines: []LineR{}, Costs: []Item{}, Results: []OutcomeR{}, Measures: []Rated{}}
	if name == whole {
		p.Grant = s.Kind == "grant"
	}
	if p.Start == "" {
		p.Start = start
	}
	if p.End == "" {
		p.End = end
	}
	by, group := map[string]Money{}, map[string]Money{}
	mon := map[string]*Month{}
	for _, m := range x.r.Months {
		mon[m.Month] = &Month{Month: m.Month, Full: m.Full}
	}
	for _, t := range x.tx {
		for _, l := range t.Lines {
			if name != whole && l.Class != name {
				continue
			}
			if l.Kind == "income" {
				p.Received -= l.Amount
				mon[t.Date.Format("2006-01")].Income -= l.Amount
				continue
			}
			c := spends(t, l)
			if c == 0 {
				continue
			}
			p.Spent += c
			by[l.Account] += c
			g := x.s.GroupOf(l.Account)
			if l.Kind == "asset" {
				g = "equipment"
			}
			group[g] += c
			mon[t.Date.Format("2006-01")].Cost += c
		}
		if b := p.Received - p.Spent; b < p.Low {
			p.Low, p.LowDay = b, t.Date.Format("2006-01-02")
		}
	}
	p.Balance = p.Received - p.Spent
	var cash Money
	for _, m := range x.r.Months {
		v := *mon[m.Month]
		cash += v.Income - v.Cost
		v.Cash = cash
		p.Months = append(p.Months, v)
	}
	for _, g := range Groups {
		if group[g.ID] != 0 {
			p.Costs = append(p.Costs, Item{g.Name, group[g.ID]})
		}
	}
	x.budget(&p, s, by)
	x.pace(&p)
	for _, o := range s.Results {
		if strings.TrimSpace(o.What) == "" {
			continue
		}
		v := OutcomeR{Outcome: o, Share: pct(o.Reached, o.Target)}
		cost, plan := p.Spent, p.Budget
		for _, l := range p.Lines {
			if o.Line != "" && l.Name == o.Line {
				cost, plan = l.Actual, l.Budget
			}
		}
		if o.Reached > 0 {
			v.Unit = Money(float64(cost) / o.Reached)
		}
		if o.Target > 0 {
			v.Plan = Money(float64(plan) / o.Target)
		}
		p.Results = append(p.Results, v)
	}
	x.rateable(&p)
	return p
}

// budget compares each budget line with the accounts that belong to it.
func (x *ctx) budget(p *ProjectR, s Project, by map[string]Money) {
	taken := map[string]bool{}
	for _, l := range s.Lines {
		v := LineR{Name: l.Name, Budget: Money(math.Round(l.Amount * 100)), Accounts: []string{}}
		for _, a := range keys(by) {
			if taken[a] || !owns(l, a) {
				continue
			}
			taken[a] = true
			v.Actual += by[a]
			v.Accounts = append(v.Accounts, a)
		}
		p.Budget += v.Budget
		p.Lines = append(p.Lines, v)
	}
	if len(s.Lines) == 0 {
		p.Budget = Money(math.Round(s.Budget * 100))
	} else {
		for _, a := range keys(by) {
			if !taken[a] && by[a].Round() != 0 {
				p.Lines = append(p.Lines, LineR{Name: a, Actual: by[a], Accounts: []string{a}, Unplanned: true, Note: "No budget line"})
			}
		}
	}
	el := x.elapsed(p)
	for i := range p.Lines {
		l := &p.Lines[i]
		if l.Unplanned {
			continue
		}
		if l.Budget > 0 {
			u := round1(pct(float64(l.Actual), float64(l.Budget)))
			l.Used = &u
			if el > 0 {
				g := round1(u - el)
				l.Gap = &g
			}
		}
		switch {
		case l.Actual > l.Budget:
			l.Note = Whole(l.Actual-l.Budget).String() + " over"
		case len(l.Accounts) == 0:
			l.Note = "Nothing spent. Check that the right accounts are linked"
		default:
			l.Note = Whole(l.Budget-l.Actual).String() + " left"
		}
	}
	p.Used = pct(float64(p.Spent), float64(p.Budget))
}

func owns(l Line, account string) bool {
	if len(l.Accounts) == 0 {
		return strings.EqualFold(strings.TrimSpace(l.Name), account)
	}
	return slices.ContainsFunc(l.Accounts, func(a string) bool { return strings.EqualFold(strings.TrimSpace(a), account) })
}

func (x *ctx) elapsed(p *ProjectR) float64 {
	a, e1 := time.Parse("2006-01-02", p.Start)
	z, e2 := time.Parse("2006-01-02", p.End)
	if e1 != nil || e2 != nil || !z.After(a) {
		return 0
	}
	return max(0, min(100, pct(x.to.Sub(a).Hours(), z.Sub(a).Hours())))
}

// pace asks whether the budget will last, and whether it will be used.
func (x *ctx) pace(p *ProjectR) {
	p.Elapsed = x.elapsed(p)
	end, err := time.Parse("2006-01-02", p.End)
	var sum Money
	n := 0
	for i := len(p.Months) - 1; i >= 0 && n < 6; i-- {
		if p.Months[i].Full && (p.Start == "" || p.Months[i].Month >= p.Start[:7]) && (p.End == "" || p.Months[i].Month <= p.End[:7]) {
			sum += p.Months[i].Cost
			n++
		}
	}
	if n > 0 {
		p.Pace = sum / Money(n)
	}
	over := ""
	if p.Balance < 0 && p.Grant {
		over = fmt.Sprintf("It has used %s more than the donor has paid.", x.money(-p.Balance))
	}
	if err != nil || p.Start == "" || p.Budget <= 0 {
		switch {
		case p.Budget <= 0:
			p.Verdict = "No budget has been entered."
		default:
			p.Verdict = "The start or end date is missing."
		}
		p.Verdict = strings.TrimSpace(p.Verdict + " " + over)
		return
	}
	left := max(0, end.Sub(x.to).Hours()/24/30.44)
	p.Forecast = p.Spent + Money(float64(p.Pace)*left)
	if left >= .5 && p.Budget > p.Spent {
		p.Need = Money(float64(p.Budget-p.Spent) / left)
	}
	d := p.Forecast - p.Budget
	when := "At the present pace the project ends"
	if left == 0 {
		when = "The project ended"
	}
	switch {
	case d.Abs() < 100:
		p.Verdict = when + " on budget."
	case d > 0:
		p.Verdict = fmt.Sprintf("%s %s over budget.", when, x.money(d))
	default:
		p.Verdict = fmt.Sprintf("%s %s below budget.", when, x.money(-d))
	}
	p.Verdict = strings.TrimSpace(p.Verdict + " " + over)
}

// rateable gives the measures of a project that the user can set limits for.
func (x *ctx) rateable(p *ProjectR) {
	add := func(r Rated) { p.Measures = append(p.Measures, r) }
	if p.Budget > 0 && p.Forecast > 0 {
		h := fmt.Sprintf("%s at the end, against a budget of %s.", x.money(p.Forecast), x.money(p.Budget))
		if p.Elapsed < 100 {
			h = fmt.Sprintf("%s spent, and %s a month for the time that is left. The budget is %s.", x.money(p.Spent), x.money(p.Pace), x.money(p.Budget))
		}
		add(got("p_end", pct(float64(p.Forecast), float64(p.Budget)), h))
	}
	if p.Budget > 0 && p.Elapsed > 0 {
		u, e := round1(p.Used), round1(p.Elapsed)
		add(got("p_gap", u-e, fmt.Sprintf("%s of the budget is used, and %s of the time has passed.", p1(u), p1(e))))
	}
	if p.Grant && p.Received > 0 {
		add(got("p_over", pct(float64(max(0, -p.Balance)), float64(p.Received)), fmt.Sprintf("%s was paid and %s spent.", x.money(p.Received), x.money(p.Spent))))
	}
	n, sum := 0, 0.0
	for _, o := range p.Results {
		if o.Target > 0 {
			n++
			sum += min(100, max(0, o.Share))
		}
	}
	if n > 0 {
		add(got("p_results", sum/float64(n), "Average of "+plural(n, "result", "results")+". Each counts for at most 100%."))
	}
}

// Template lists every project and account, ready for budget amounts.
type TemplateRow struct {
	Project, Line, Accounts string
	Budget                  any
	Spent                   Money
}

func (r *Result) Template(b *ledger.Books, s Setup) (out []TemplateRow) {
	for _, p := range r.Projects {
		if len(s.Projects[p.Name].Lines) > 0 {
			for _, l := range p.Lines {
				t := TemplateRow{p.Name, l.Name, strings.Join(l.Accounts, "; "), l.Budget, l.Actual}
				if l.Unplanned {
					t.Budget = nil
				}
				out = append(out, t)
			}
			continue
		}
		by := map[string]Money{}
		for _, t := range b.Txns {
			if t.Voided {
				continue
			}
			for _, l := range t.Lines {
				if p.Name == whole || l.Class == p.Name {
					by[l.Account] += spends(t, l)
				}
			}
		}
		for _, a := range keys(by) {
			if by[a] != 0 {
				out = append(out, TemplateRow{p.Name, a, a, nil, by[a]})
			}
		}
	}
	return
}

// ReadBudget takes budget lines from a sheet with the headings Project, Budget
// line, Accounts and Budget. It returns lines by project.
func ReadBudget(sheets [][][]string, projects []string) (map[string][]Line, error) {
	find := func(row []string, words ...string) int {
		for i, c := range row {
			c = strings.ToLower(strings.TrimSpace(c))
			for _, w := range words {
				if c == w {
					return i
				}
			}
		}
		return -1
	}
	at := func(r []string, i int) string {
		if i < 0 || i >= len(r) {
			return ""
		}
		return strings.TrimSpace(r[i])
	}
	for _, rows := range sheets {
		for h, row := range rows {
			if h > 30 {
				break
			}
			cl, cb := find(row, "budget line", "line", "description", "item", "category"), find(row, "budget", "amount", "budget amount", "approved budget", "total")
			if cl < 0 || cb < 0 {
				continue
			}
			cp, ca := find(row, "project", "donor", "class", "grant", "fund"), find(row, "accounts", "account", "quickbooks accounts")
			out := map[string][]Line{}
			var unknown []string
			for i, r := range rows[h+1:] {
				name, amt := at(r, cl), at(r, cb)
				if name == "" || amt == "" || strings.HasPrefix(strings.ToLower(name), "total") {
					continue
				}
				m, ok := ledger.ParseMoney(amt)
				if !ok || m < 0 {
					return nil, fmt.Errorf("row %d: the budget \"%s\" is not an amount", h+i+2, amt)
				}
				p := at(r, cp)
				if cp < 0 && len(projects) == 1 {
					p = projects[0]
				}
				k := slices.IndexFunc(projects, func(q string) bool { return strings.EqualFold(q, p) })
				if k < 0 {
					if !slices.Contains(unknown, p) {
						unknown = append(unknown, p)
					}
					continue
				}
				l := Line{Name: name, Amount: m.Float()}
				for _, a := range strings.FieldsFunc(at(r, ca), func(c rune) bool { return c == ';' || c == '\n' }) {
					if a = strings.TrimSpace(a); a != "" {
						l.Accounts = append(l.Accounts, a)
					}
				}
				out[projects[k]] = append(out[projects[k]], l)
			}
			if len(unknown) > 0 {
				return nil, fmt.Errorf("these projects are not in the books: %s. The books have %s", strings.Join(unknown, ", "), strings.Join(projects, ", "))
			}
			if len(out) == 0 {
				return nil, fmt.Errorf("no row has both a budget line and an amount")
			}
			return out, nil
		}
	}
	return nil, fmt.Errorf("the headings Project, Budget line, Accounts and Budget were not found. Save the template first and fill it in")
}

// WholeName is the name of the only project when the entries carry no codes.
const WholeName = whole

// Spends gives what a line costs a project. See spends.
func Spends(t T, l ledger.Line) Money { return spends(t, l) }

// LineOf names the budget line that an account belongs to.
func (s *Setup) LineOf(project, account string) string {
	for _, l := range s.Projects[project].Lines {
		if owns(l, account) {
			return l.Name
		}
	}
	return ""
}
