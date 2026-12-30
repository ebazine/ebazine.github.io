package verify

import (
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"crookbook/internal/finance"
	"crookbook/internal/ledger"
)

// Payroll holds the partner's payroll register and time records. The program
// has no tax rates of its own: the user enters them.
type Payroll struct {
	Files    []PayFile         `json:"files"`
	Times    []TimeFile        `json:"times"`
	Rules    []RuleSet         `json:"rules"`
	Names    map[string]string `json:"names"`    // name in a file, and the name in the books
	Projects map[string]string `json:"projects"` // name in a file, and the project in the books
	Accounts []string          `json:"accounts"` // that hold staff costs, nil for a suggestion
	Limit    float64           `json:"limit"`    // percent of full time that one person can work
	Hours    float64           `json:"hours"`    // of a full month, 0 when unknown
	DayHours float64           `json:"day_hours"`
	Tol      float64           `json:"tol"`    // differences up to this amount are left out
	Reject   map[string]bool   `json:"reject"` // salary that the user does not accept
	Notes    map[string]string `json:"notes"`
}

func (p *Payroll) fill() {
	if p.Names == nil {
		p.Names = map[string]string{}
	}
	if p.Projects == nil {
		p.Projects = map[string]string{}
	}
	if p.Reject == nil {
		p.Reject = map[string]bool{}
	}
	if p.Notes == nil {
		p.Notes = map[string]string{}
	}
	if p.Limit == 0 {
		p.Limit = 100
	}
	if p.Tol == 0 {
		p.Tol = 1
	}
}

// NotHere is the choice for a name that the books do not hold.
const NotHere = "-"

type PayFile struct {
	ID     string    `json:"id"`
	Name   string    `json:"name"`
	File   string    `json:"file"`
	SHA256 string    `json:"sha256"`
	Layout Columns   `json:"layout"`
	Rows   []PayLine `json:"rows"`
}

// PayLine is one person in one month.
type PayLine struct {
	Name     string `json:"name"`
	Month    string `json:"month"` // 2026-01
	Gross    Money  `json:"gross"`
	Basic    Money  `json:"basic"`
	Tax      Money  `json:"tax"`
	Contrib  Money  `json:"contrib"` // the employee's part
	Other    Money  `json:"other"`   // other deductions
	Net      Money  `json:"net"`
	Employer Money  `json:"employer"`
	Sheet    string `json:"sheet"`
	Row      int    `json:"row"`
}

type TimeFile struct {
	ID     string     `json:"id"`
	Name   string     `json:"name"`
	Kind   string     `json:"kind"` // time for time records, plan for shares in budgets or agreements
	Unit   string     `json:"unit"` // hours or percent
	From   string     `json:"from"` // months, when the file has none
	To     string     `json:"to"`
	File   string     `json:"file"`
	SHA256 string     `json:"sha256"`
	Layout Columns    `json:"layout"`
	Rows   []TimeLine `json:"rows"`
}

type TimeLine struct {
	Name    string  `json:"name"`
	Month   string  `json:"month"`
	Day     string  `json:"day"` // when the file tells it
	Project string  `json:"project"`
	Value   float64 `json:"value"`
	Sheet   string  `json:"sheet"`
	Row     int     `json:"row"`
}

// Label is how the name of a project in a file is stored.
func Label(s string) string { return norm(s) }

// RuleSet is how pay is worked out from a month on.
type RuleSet struct {
	From  string `json:"from"`
	Bands []Band `json:"bands"`
	Parts []Part `json:"parts"`
}

type Band struct {
	Above float64 `json:"above"` // monthly pay
	Rate  float64 `json:"rate"`  // percent of what lies above, up to the next band
}

// Part is a contribution.
type Part struct {
	Name     string  `json:"name"`
	Base     string  `json:"base"` // gross, basic or net
	Staff    float64 `json:"staff"`
	Employer float64 `json:"employer"`
	Before   bool    `json:"before"` // taken off before the tax is worked out
}

var monthRe = regexp.MustCompile(`^\d{4}-(0[1-9]|1[0-2])$`)

// CheckRules looks at the rules that the user entered.
func CheckRules(rs []RuleSet) error {
	seen := map[string]bool{}
	for _, r := range rs {
		if !monthRe.MatchString(r.From) {
			return errors.New("choose the first month of each set of rules")
		}
		if seen[r.From] {
			return errors.New("two sets of rules start in " + r.From)
		}
		seen[r.From] = true
		last := -1.0
		for _, b := range r.Bands {
			if b.Above < 0 || b.Above <= last || b.Rate < 0 || b.Rate > 100 {
				return errors.New("tax bands must rise, with rates between 0 and 100 percent")
			}
			last = b.Above
		}
		for _, p := range r.Parts {
			if strings.TrimSpace(p.Name) == "" {
				return errors.New("give each contribution a name")
			}
			if p.Base != "gross" && p.Base != "basic" && p.Base != "net" || p.Staff < 0 || p.Staff > 100 || p.Employer < 0 || p.Employer > 100 {
				return errors.New("check the rates of " + p.Name)
			}
		}
	}
	return nil
}

// Rwanda is a starting point that the user must check. See RwandaSource.
func Rwanda() []RuleSet {
	set := func(from string, pension float64) RuleSet {
		return RuleSet{From: from, Bands: []Band{{60_000, 10}, {100_000, 20}, {200_000, 30}}, Parts: []Part{{Name: "Pension", Base: "gross", Staff: pension, Employer: pension}, {Name: "Maternity leave", Base: "gross", Staff: .3, Employer: .3}, {Name: "Occupational hazards", Base: "gross", Employer: 2}, {Name: "Community health insurance", Base: "net", Staff: .5}}}
	}
	return []RuleSet{set("2025-01", 6), set("2027-01", 7)}
}

// rule gives the set that applies in a month.
func (p *Payroll) rule(month string) *RuleSet {
	var out *RuleSet
	for i := range p.Rules {
		if r := &p.Rules[i]; r.From <= month && (out == nil || r.From > out.From) {
			out = r
		}
	}
	return out
}

// Pay works out tax and contributions.
func (r *RuleSet) Pay(gross, basic Money) (tax, staff, employer Money) {
	g, bs := gross.Float(), basic.Float()
	if basic == 0 {
		bs = g
	}
	base := func(p Part) float64 {
		if p.Base == "basic" {
			return bs
		}
		return g
	}
	taxable, st, em := g, 0.0, 0.0
	for _, p := range r.Parts {
		if p.Base == "net" {
			continue
		}
		st += base(p) * p.Staff / 100
		em += base(p) * p.Employer / 100
		if p.Before {
			taxable -= base(p) * p.Staff / 100
		}
	}
	tx := 0.0
	for i, b := range r.Bands {
		top := taxable
		if i+1 < len(r.Bands) {
			top = min(top, r.Bands[i+1].Above)
		}
		tx += max(top-b.Above, 0) * b.Rate / 100
	}
	after := g - tx - st
	for _, p := range r.Parts {
		if p.Base == "net" {
			st += after * p.Staff / 100
			em += after * p.Employer / 100
		}
	}
	return money(tx), money(st), money(em)
}

// Fault is a line of the register that does not add up.
type Fault struct {
	Key   string `json:"key"`
	Name  string `json:"name"`
	Month string `json:"month"`
	What  string `json:"what"` // tax, contrib, employer, net or twice
	Is    Money  `json:"is"`
	Want  Money  `json:"want"`
	Diff  Money  `json:"diff"`
	Where string `json:"where"`
	Note  string `json:"note"`
}

// PaidR sets the register beside salary payments in the books.
type PaidR struct {
	Key    string `json:"key"`
	Name   string `json:"name"`
	Month  string `json:"month"`
	Net    Money  `json:"net"`
	Books  Money  `json:"books"`
	Diff   Money  `json:"diff"` // books less register
	In     string `json:"in"`   // both, register or books
	Txns   []int  `json:"txns"`
	Note   string `json:"note"`
	Double int    `json:"double"` // payments in the month
}

type CostR struct {
	Month    string `json:"month"`
	Register Money  `json:"register"` // gross pay and the employer's part
	Books    Money  `json:"books"`
	Diff     Money  `json:"diff"`
}

type Bit struct {
	Project string  `json:"project"`
	Value   float64 `json:"value"`
	File    string  `json:"file"`
}

// LoadR is all time of one person in a month, or on a day.
type LoadR struct {
	Key   string  `json:"key"`
	Name  string  `json:"name"`
	Month string  `json:"month"`
	Day   string  `json:"day"`
	Kind  string  `json:"kind"`
	Total float64 `json:"total"` // percent, or hours for a day
	Bits  []Bit   `json:"bits"`
	Over  bool    `json:"over"`
	Note  string  `json:"note"`
}

// ChargeR sets what a project paid for a person beside the time records.
type ChargeR struct {
	Key      string  `json:"key"`
	Name     string  `json:"name"`
	Month    string  `json:"month"`
	Project  string  `json:"project"`
	Charged  Money   `json:"charged"`
	All      Money   `json:"all"`     // cost of the person in the month, all projects
	Share    float64 `json:"share"`   // percent of the time
	Backed   Money   `json:"backed"`  // cost that the time supports
	Over     Money   `json:"over"`    // charged beyond that
	Missing  bool    `json:"missing"` // no time record for the month
	Txns     []int   `json:"txns"`
	Rejected bool    `json:"rejected"`
	Note     string  `json:"note"`
}

type Unknown struct {
	Name string `json:"name"`
	Like string `json:"like"` // a name in the books that could be the same person
	To   string `json:"to"`
}

type PayrollR struct {
	People   int       `json:"people"`
	Months   []string  `json:"months"`
	Lines    int       `json:"lines"`
	Gross    Money     `json:"gross"`
	Unruled  []string  `json:"unruled"` // months without rules
	Checked  []string  `json:"checked"` // what could be checked
	Faults   []Fault   `json:"faults"`
	Paid     []PaidR   `json:"paid"`
	Same     int       `json:"same"`  // person months where both agree
	Named    bool      `json:"named"` // the books hold salary by person
	Costs    []CostR   `json:"costs"`
	Loads    []LoadR   `json:"loads"`
	Days     []LoadR   `json:"days"`
	Need     string    `json:"need"` // why totals cannot be judged
	Charges  []ChargeR `json:"charges"`
	Over     Money     `json:"over"`    // charged beyond the time records
	NoTime   Money     `json:"no_time"` // charged without a record
	Reject   Money     `json:"reject"`
	Names    []Unknown `json:"names"`
	Labels   []Unknown `json:"labels"`
	Accounts []string  `json:"accounts"`
	All      []string  `json:"all_accounts"`
	Staff    []string  `json:"staff"` // names in the books
}

var staffAcc = regexp.MustCompile(`(?i)(salar|\bwages?\b|payroll|pension|social security|\brssb\b|\bpaye\b|staff costs?|personnel)`)

func isPaycheck(t T) bool { return strings.Contains(strings.ToLower(t.Type), "paycheck") }

// people are the names in the books that can be staff.
func people(b *ledger.Books) []string {
	m := map[string]string{}
	for _, p := range b.PartiesOf("employee") {
		m[ledger.Norm(p.Name)] = p.Name
	}
	for _, t := range b.Txns {
		if isPaycheck(t) && !t.Voided && t.Name != "" && m[ledger.Norm(t.Name)] == "" {
			m[ledger.Norm(t.Name)] = t.Name
		}
	}
	var out []string
	for _, k := range keys(m) {
		out = append(out, m[k])
	}
	sort.Strings(out)
	return out
}

// StaffAccounts gives the accounts that hold staff costs.
func (p *Payroll) StaffAccounts(b *ledger.Books) (use, all []string) {
	all = Accounts(b, "")
	if p.Accounts != nil {
		return p.Accounts, all
	}
	use = []string{}
	for _, a := range all {
		if staffAcc.MatchString(a) {
			use = append(use, a)
		}
	}
	return
}

// salary is one payment of salary to a person.
type salary struct {
	name, month string
	t           T
	paid        Money
}

func (p *Payroll) salaries(b *ledger.Books, staff map[string]string, use []string) (out []salary) {
	for _, t := range b.Txns {
		n, known := staff[ledger.Norm(t.Name)]
		if t.Voided || !known {
			continue
		}
		on := slices.ContainsFunc(t.Lines, func(l ledger.Line) bool { return slices.Contains(use, l.Account) })
		if !on || !isPaycheck(t) && !t.IsPayment() {
			continue
		}
		out = append(out, salary{n, PayMonth(t), t, t.PaidOut})
	}
	return
}

// Of puts the payroll beside the books.
func (p *Payroll) Of(b *ledger.Books) PayrollR {
	r := PayrollR{Months: []string{}, Unruled: []string{}, Checked: []string{}, Faults: []Fault{}, Paid: []PaidR{}, Costs: []CostR{}, Loads: []LoadR{}, Days: []LoadR{}, Charges: []ChargeR{}, Names: []Unknown{}, Labels: []Unknown{}, Staff: people(b)}
	if r.Staff == nil {
		r.Staff = []string{}
	}
	r.Accounts, r.All = p.StaffAccounts(b)
	book := map[string]string{}
	for _, n := range r.Staff {
		book[ledger.Norm(n)] = n
	}
	missing := map[string]bool{}
	// who gives one name to a person, whatever file the name comes from.
	who := func(n string) string {
		k := ledger.Norm(n)
		if v := p.Names[k]; v != "" && v != NotHere {
			return v
		}
		if v := book[k]; v != "" {
			return v
		}
		if !missing[k] {
			missing[k] = true
			r.Names = append(r.Names, Unknown{Name: n, Like: like(n, r.Staff), To: p.Names[k]})
		}
		return strings.Join(strings.Fields(n), " ")
	}

	// The register by itself.
	type pm struct{ name, month string }
	net, cost, seen := map[pm]Money{}, map[string]Money{}, map[pm]int{}
	months, persons, unruled, checked := map[string]bool{}, map[string]bool{}, map[string]bool{}, map[string]bool{}
	hasNet, full := false, true
	tol := money(p.Tol)
	for _, f := range p.Files {
		has := func(k string) bool { return len(f.Layout.Cols[k]) > 0 }
		full = full && has("gross")
		hasNet = hasNet || has("net")
		for _, l := range f.Rows {
			n := who(l.Name)
			k := pm{n, l.Month}
			months[l.Month], persons[n] = true, true
			r.Lines++
			r.Gross += l.Gross
			net[k] += l.Net
			seen[k]++
			where := fmt.Sprintf("%s, sheet %s, row %d", f.Name, l.Sheet, l.Row)
			add := func(what string, is, want Money) {
				checked[what] = true
				if d := is - want; d.Abs() > tol {
					id := "c:" + ledger.Norm(l.Name) + ":" + l.Month + ":" + what + ":" + f.ID + ":" + strconv.Itoa(l.Row)
					r.Faults = append(r.Faults, Fault{id, n, l.Month, what, is, want, d, where, p.Notes[id]})
				}
			}
			if has("gross") && has("net") && (has("tax") || has("contrib") || has("other")) {
				add("net", l.Net, l.Gross-l.Tax-l.Contrib-l.Other)
			}
			em := l.Employer
			if s := p.rule(l.Month); s == nil {
				unruled[l.Month] = true
			} else if has("gross") {
				tx, st, e := s.Pay(l.Gross, l.Basic)
				if has("tax") {
					add("tax", l.Tax, tx)
				}
				if has("contrib") {
					add("contrib", l.Contrib, st)
				}
				if has("employer") {
					add("employer", l.Employer, e)
				} else {
					em = e
				}
			}
			cost[l.Month] += l.Gross + em
		}
	}
	for k, c := range seen {
		if c > 1 {
			id := "c:" + ledger.Norm(k.name) + ":" + k.month + ":twice"
			r.Faults = append(r.Faults, Fault{Key: id, Name: k.name, Month: k.month, What: "twice", Is: net[k], Where: plural(c, "line", "lines") + " in the register", Note: p.Notes[id]})
		}
	}
	r.People, r.Months, r.Unruled, r.Checked = len(persons), append(r.Months, keys(months)...), append(r.Unruled, keys(unruled)...), append(r.Checked, keys(checked)...)

	// The names that the books can use for staff, with those of the register.
	staff := map[string]string{}
	for k, v := range book {
		staff[k] = v
	}
	for n := range persons {
		staff[ledger.Norm(n)] = n
	}
	for _, f := range p.Times {
		for _, l := range f.Rows {
			n := who(l.Name)
			staff[ledger.Norm(n)] = n
		}
	}
	sal := p.salaries(b, staff, r.Accounts)
	paid, ids := map[pm]Money{}, map[pm][]int{}
	for _, s := range sal {
		k := pm{s.name, s.month}
		paid[k] += s.paid
		ids[k] = append(ids[k], s.t.ID)
		r.Named = true
	}

	if r.Named && hasNet {
		all := map[pm]bool{}
		for k := range net {
			all[k] = true
		}
		for k := range paid {
			if months[k.month] {
				all[k] = true
			}
		}
		for k := range all {
			_, a := net[k]
			_, c := paid[k]
			id := "p:" + ledger.Norm(k.name) + ":" + k.month
			q := PaidR{Key: id, Name: k.name, Month: k.month, Net: net[k], Books: paid[k], Diff: paid[k] - net[k], Txns: ids[k], Note: p.Notes[id], Double: len(ids[k]), In: "both"}
			if !a {
				q.In = "books"
			} else if !c {
				q.In = "register"
			}
			if q.Txns == nil {
				q.Txns = []int{}
			}
			if q.Diff.Abs() <= tol && a && c {
				r.Same++
				continue
			}
			if q.Diff == 0 {
				continue
			}
			r.Paid = append(r.Paid, q)
		}
	}
	if len(months) > 0 && full {
		bc := map[string]Money{}
		for _, t := range b.Txns {
			if t.Voided {
				continue
			}
			for _, l := range t.Lines {
				if slices.Contains(r.Accounts, l.Account) {
					bc[PayMonth(t)] += finance.Spends(t, l)
				}
			}
		}
		for _, m := range r.Months {
			r.Costs = append(r.Costs, CostR{m, cost[m], bc[m], bc[m] - cost[m]})
		}
	}
	p.time(b, &r, who, sal)
	sort.SliceStable(r.Faults, func(i, j int) bool {
		return later(r.Faults[i].Month, r.Faults[j].Month, r.Faults[i].Name+r.Faults[i].What, r.Faults[j].Name+r.Faults[j].What)
	})
	sort.SliceStable(r.Paid, func(i, j int) bool { return later(r.Paid[i].Month, r.Paid[j].Month, r.Paid[i].Name, r.Paid[j].Name) })
	return r
}

func later(m1, m2, n1, n2 string) bool {
	if m1 != m2 {
		return m1 < m2
	}
	return n1 < n2
}

// time adds up what each person worked, and sets it beside the salary that
// each project was charged.
func (p *Payroll) time(b *ledger.Books, r *PayrollR, who func(string) string, sal []salary) {
	cl := Classes(b)
	if len(cl) == 0 {
		cl = []string{finance.WholeName}
	}
	label := map[string]string{}
	project := func(n string) string {
		k := norm(n)
		if v, ok := label[k]; ok {
			return v
		}
		v := p.Projects[k]
		if v == "" {
			v = NotHere
			for _, c := range cl {
				if ledger.Norm(c) == ledger.Norm(n) {
					v = c
				}
			}
		}
		if v != NotHere || p.Projects[k] == NotHere {
			r.Labels = append(r.Labels, Unknown{Name: n, To: v})
		} else {
			r.Labels = append(r.Labels, Unknown{Name: n, Like: like(n, cl)})
		}
		if v == NotHere {
			v = strings.Join(strings.Fields(n), " ")
		}
		label[k] = v
		return v
	}
	type key struct{ kind, name, at string }
	load, days := map[key]*LoadR{}, map[key]*LoadR{}
	put := func(m map[key]*LoadR, k key, pr string, v float64, file string) *LoadR {
		l := m[k]
		if l == nil {
			l = &LoadR{Key: "w:" + k.kind + ":" + ledger.Norm(k.name) + ":" + k.at, Name: k.name, Month: k.at[:7], Kind: k.kind}
			l.Note = p.Notes[l.Key]
			m[k] = l
		}
		l.Total += v
		i := slices.IndexFunc(l.Bits, func(x Bit) bool { return x.Project == pr && x.File == file })
		if i < 0 {
			i = len(l.Bits)
			l.Bits = append(l.Bits, Bit{Project: pr, File: file})
		}
		l.Bits[i].Value += v
		return l
	}
	units := map[string]bool{}
	for _, f := range p.Times {
		units[f.Unit] = true
	}
	known := !units["hours"] || p.Hours > 0
	if units["hours"] && p.Hours == 0 {
		r.Need = "Some records are in hours. Enter the hours of a full month to see who is above full time."
	}
	for _, f := range p.Times {
		for _, l := range f.Rows {
			n, pr := who(l.Name), project(l.Project)
			v := l.Value
			if f.Unit == "hours" && p.Hours > 0 {
				v = 100 * v / p.Hours
			}
			ms := []string{l.Month}
			if l.Month == "" {
				ms = span(f.From, f.To)
			}
			for _, m := range ms {
				put(load, key{f.Kind, n, m}, pr, v, f.Name)
			}
			if l.Day != "" && f.Unit == "hours" {
				put(days, key{f.Kind, n, l.Day}, pr, l.Value, f.Name).Day = l.Day
			}
		}
	}
	covered := map[string]bool{}
	for k, l := range load {
		l.Over = known && l.Total > p.Limit+.05
		if k.kind == "time" {
			covered[k.at] = true
		}
		r.Loads = append(r.Loads, *l)
	}
	for _, l := range days {
		if l.Total > 24 || p.DayHours > 0 && l.Total > p.DayHours {
			l.Over = true
			r.Days = append(r.Days, *l)
		}
	}
	for _, l := range [][]LoadR{r.Loads, r.Days} {
		sort.SliceStable(l, func(i, j int) bool {
			return later(l[i].Month+l[i].Day, l[j].Month+l[j].Day, l[i].Name+l[i].Kind, l[j].Name+l[j].Kind)
		})
		for i := range l {
			sort.SliceStable(l[i].Bits, func(a, c int) bool { return l[i].Bits[a].Value > l[i].Bits[c].Value })
		}
	}
	// What each project was charged for each person.
	type cell struct {
		m   Money
		ids []int
	}
	type pmp struct{ name, month, project string }
	charged, sum := map[pmp]*cell{}, map[[2]string]Money{}
	classes := len(Classes(b)) > 0
	for _, s := range sal {
		if !covered[s.month] {
			continue
		}
		for _, q := range parts(s.t, classes) {
			k := pmp{s.name, s.month, q.project}
			if charged[k] == nil {
				charged[k] = &cell{}
			}
			c := charged[k]
			c.m += q.amount
			if !slices.Contains(c.ids, s.t.ID) {
				c.ids = append(c.ids, s.t.ID)
			}
			sum[[2]string{s.name, s.month}] += q.amount
		}
	}
	for k, c := range charged {
		id := "s:" + ledger.Norm(k.name) + ":" + k.month + ":" + k.project
		q := ChargeR{Key: id, Name: k.name, Month: k.month, Project: k.project, Charged: c.m, All: sum[[2]string{k.name, k.month}], Txns: c.ids, Rejected: p.Reject[id], Note: p.Notes[id]}
		l := load[key{"time", k.name, k.month}]
		if l == nil || l.Total == 0 {
			q.Missing, q.Over = true, c.m
			r.NoTime += c.m
		} else {
			// Time that was not recorded supports nothing. Without the hours of
			// a full month, the records are taken as the whole.
			whole := l.Total
			if known {
				whole = max(whole, 100)
			}
			for _, x := range l.Bits {
				if x.Project == k.project || k.project == finance.WholeName && slices.Contains(cl, x.Project) {
					q.Share += 100 * x.Value / whole
				}
			}
			q.Backed = Money(math.Round(float64(q.All) * q.Share / 100))
			q.Over = max(c.m-q.Backed, 0)
			if q.Over <= money(p.Tol) {
				q.Over = 0
			}
			r.Over += q.Over
		}
		if q.Rejected {
			r.Reject += q.Over
		}
		r.Charges = append(r.Charges, q)
	}
	sort.SliceStable(r.Charges, func(i, j int) bool {
		a, c := r.Charges[i], r.Charges[j]
		return later(a.Month, c.Month, a.Name+a.Project, c.Name+c.Project)
	})
}

// span lists the months from one to another.
func span(from, to string) (out []string) {
	a, e1 := time.Parse("2006-01", from)
	z, e2 := time.Parse("2006-01", to)
	if e1 != nil || e2 != nil {
		return
	}
	for ; !a.After(z) && len(out) < 240; a = a.AddDate(0, 1, 0) {
		out = append(out, a.Format("2006-01"))
	}
	return
}

// like finds a name that shares most words with n.
func like(n string, in []string) string {
	w := strings.Fields(ledger.Norm(n))
	best, k := "", 0
	for _, c := range in {
		h := 0
		for _, x := range strings.Fields(ledger.Norm(c)) {
			if len(x) > 2 && slices.Contains(w, x) {
				h++
			}
		}
		if h > k {
			best, k = c, h
		}
	}
	return best
}

var monthNo = map[string]int{"january": 1, "janvier": 1, "jan": 1, "february": 2, "fevrier": 2, "février": 2, "feb": 2, "fev": 2, "fév": 2, "march": 3, "mars": 3, "mar": 3, "april": 4, "avril": 4, "apr": 4, "avr": 4, "may": 5, "mai": 5, "june": 6, "juin": 6, "jun": 6, "july": 7, "juillet": 7, "jul": 7, "juil": 7, "august": 8, "aout": 8, "août": 8, "aug": 8, "september": 9, "septembre": 9, "sept": 9, "sep": 9, "october": 10, "octobre": 10, "oct": 10, "november": 11, "novembre": 11, "nov": 11, "december": 12, "decembre": 12, "décembre": 12, "dec": 12, "déc": 12}

var nameMonth = regexp.MustCompile(`(?i)(?:^|[^\pL])(\pL{3,9})\.?[\s\-_/',]*((?:19|20)\d\d|\d\d)?(?:$|[^\d\pL])`)

// month reads a month, and a day if the text holds one.
func month(s string) (m, day string) {
	s = strings.TrimSpace(s)
	if monthRe.MatchString(s) {
		return s, ""
	}
	if x := regexp.MustCompile(`^(\d{1,2})[/.\-](20\d\d)$`).FindStringSubmatch(s); x != nil {
		if n, _ := strconv.Atoi(x[1]); n >= 1 && n <= 12 {
			return fmt.Sprintf("%s-%02d", x[2], n), ""
		}
	}
	if m = named(s, 0); m != "" && !regexp.MustCompile(`^\d`).MatchString(s) {
		return m, ""
	}
	if t, _ := ledger.ParseDate(s, true); t.Year() > 1990 && t.Year() < 2100 {
		return t.Format("2006-01"), t.Format("2006-01-02")
	}
	return "", ""
}

// named finds the name of a month. Without a year in the text, year is used,
// and with 0 nothing is found.
func named(s string, year int) string {
	for i := 0; i < len(s); {
		x := nameMonth.FindStringSubmatchIndex(s[i:])
		if x == nil {
			return ""
		}
		w := strings.ToLower(s[i+x[2] : i+x[3]])
		if n := monthNo[w]; n > 0 {
			y := year
			if x[4] >= 0 {
				y, _ = strconv.Atoi(s[i+x[4] : i+x[5]])
				if y < 100 {
					y += 2000
				}
			} else if len(w) < 4 {
				y = 0 // "may" and "mar" can be other words
			}
			if y > 1990 && y < 2100 {
				return fmt.Sprintf("%d-%02d", y, n)
			}
		}
		i += x[3]
	}
	return ""
}

// PayMonth is the month that a salary or its tax belongs to: the one that the
// text names, or else that of the payment. Up to the tenth it is the month
// before.
func PayMonth(t T) string {
	txt := t.Memo
	for _, l := range t.Lines {
		if txt == "" {
			txt = l.Memo
		}
	}
	if m := named(txt, t.Date.Year()); m != "" {
		if d, err := time.Parse("2006-01", m); err == nil {
			// December paid in January, when the text gives no year.
			if d.After(t.Date.AddDate(0, 6, 0)) {
				d = d.AddDate(-1, 0, 0)
			}
			if x := t.Date.Sub(d); x < 400*24*time.Hour && x > -200*24*time.Hour {
				return d.Format("2006-01")
			}
		}
	}
	d := t.Date
	if d.Day() <= 10 {
		d = d.AddDate(0, 0, -d.Day())
	}
	return d.Format("2006-01")
}
