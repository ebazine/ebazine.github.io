// Package finance analyses the financial health of a civil society
// organisation, how its projects perform against budget, and how well it keeps
// its books and manages its money. It draws no conclusions about fraud.
// Author: Elies Bazine.
package finance

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"crookbook/internal/ledger"
)

type Money = ledger.Money
type T = *ledger.Txn

// Setup is what the user adds to the books. It is saved with the case.
type Setup struct {
	AsOf      string             `json:"as_of"`      // last day of the analysis, empty for the last entry
	Opening   float64            `json:"opening"`    // cash and bank before the first entry
	YearStart int                `json:"year_start"` // first month of the financial year
	Tolerance float64            `json:"tolerance"`  // accepted overspending of a budget line, percent
	Groups    map[string]string  `json:"groups"`     // cost account to cost group
	Projects  map[string]Project `json:"projects"`   // by class
	Expected  string             `json:"expected"`   // money to come, one per line: date; amount; from
	Answers   map[string]Answer  `json:"answers"`    // by question
	Summary   string             `json:"summary"`
	Reply     string             `json:"reply"`
	Plan      string             `json:"plan"` // what; who; by when
	Purpose   string             `json:"purpose"`
}

type Project struct {
	Kind    string    `json:"kind"` // grant, own, or empty for the default
	Start   string    `json:"start"`
	End     string    `json:"end"`
	Budget  float64   `json:"budget"` // total, when there are no lines
	Lines   []Line    `json:"lines"`
	Results []Outcome `json:"results"`
}

// Line is one line of an approved budget and the accounts that belong to it.
type Line struct {
	Name     string   `json:"name"`
	Amount   float64  `json:"amount"`
	Accounts []string `json:"accounts"`
}

// Outcome is what a project set out to reach, and what it reached.
type Outcome struct {
	What    string  `json:"what"`
	Target  float64 `json:"target"`
	Reached float64 `json:"reached"`
	Line    string  `json:"line"` // the budget line that paid for it, or empty for the whole project
}

func DefaultSetup() Setup { return Setup{YearStart: 1, Tolerance: 10} }

// Check reads what the user typed and names the first mistake.
func (s *Setup) Check() error {
	day := func(v string) bool { _, err := time.Parse("2006-01-02", v); return v == "" || err == nil }
	if !day(s.AsOf) {
		return fmt.Errorf("enter the date as year-month-day")
	}
	if s.YearStart < 1 || s.YearStart > 12 {
		s.YearStart = 1
	}
	if s.Tolerance < 0 || s.Tolerance > 100 {
		return fmt.Errorf("the accepted overspending is a percentage from 0 to 100")
	}
	for k, p := range s.Projects {
		if !day(p.Start) || !day(p.End) {
			return fmt.Errorf("%s: enter the dates as year-month-day", k)
		}
		if p.Start != "" && p.End != "" && p.End <= p.Start {
			return fmt.Errorf("%s: the end date must be after the start date", k)
		}
		if p.Budget < 0 {
			return fmt.Errorf("%s: a budget cannot be negative", k)
		}
	}
	if _, bad := expected(s.Expected); bad != "" {
		return fmt.Errorf("this expected payment could not be read: %s. Write date; amount; from whom, for example 2027-02-01; 25000000; Aurora Fund", bad)
	}
	return nil
}

type due struct {
	When time.Time
	Amt  Money
	Who  string
}

func expected(s string) (out []due, bad string) {
	for _, l := range strings.Split(s, "\n") {
		if strings.TrimSpace(l) == "" {
			continue
		}
		p := strings.SplitN(l, ";", 3)
		if len(p) < 2 {
			return nil, l
		}
		d, err := time.Parse("2006-01-02", strings.TrimSpace(p[0]))
		m, ok := ledger.ParseMoney(p[1])
		if err != nil || !ok || m <= 0 {
			return nil, l
		}
		who := ""
		if len(p) == 3 {
			who = strings.TrimSpace(p[2])
		}
		out = append(out, due{d, m, who})
	}
	return
}

// Groups of costs. Support marks the costs of running the organisation.
type Group struct {
	ID, Name string
	Support  bool
}

var Groups = []Group{
	{"staff", "Staff", false}, {"activities", "Activities and supplies", false}, {"travel", "Travel and transport", false}, {"subgrants", "Grants to partners", false},
	{"consult", "Consultants", false}, {"equipment", "Equipment", false}, {"office", "Office and administration", true}, {"finance", "Audit, legal, bank and exchange", true},
	{"depreciation", "Depreciation", true}, {"other", "Other", true},
}

func groupName(id string) string {
	for _, g := range Groups {
		if g.ID == id {
			return g.Name
		}
	}
	return id
}

var (
	groupRe = []struct {
		id string
		re *regexp.Regexp
	}{
		{"depreciation", regexp.MustCompile(`(?i)(depreciation|amorti[sz])`)},
		{"subgrants", regexp.MustCompile(`(?i)(sub ?-?(grant|award|recipient)|onward grant|(transfers?|grants?) to partner|implementing partner)`)},
		{"finance", regexp.MustCompile(`(?i)(\baudit|legal|bank (charge|fee|commission)|exchange|\bforex\b|interest|rounding|differences?)`)},
		{"staff", regexp.MustCompile(`(?i)(salar|\bwages?\b|payroll|\bpaye\b|pension|social security|rssb|gratuity|severance|staff (cost|medical|insurance|benefit|welfare)|personnel|remuneration)`)},
		{"travel", regexp.MustCompile(`(?i)(travel|per ?-?diem|transport|fuel|vehicle|flight|mission|car hire|motor|subsistence)`)},
		{"consult", regexp.MustCompile(`(?i)(consult|professional fee|technical assist|evaluat|expert)`)},
		{"equipment", regexp.MustCompile(`(?i)(equipment|furniture|computer|laptop)`)},
		{"office", regexp.MustCompile(`(?i)(office|\brent\b|utilit|electric|water bill|internet|communicat|telephone|airtime|postage|courier|security|cleaning|insurance|stationer|subscription|licen[cs]e|administrat|overhead|indirect|maintenance|repairs|software|hosting)`)},
		{"activities", regexp.MustCompile(`(?i)(workshop|training|activit|meeting|conference|seminar|catering|venue|printing|publica|publicity|material|suppl(y|ies)|seed|medic|food|cash transfer|scholarship|beneficiar|outreach|campaign|program|project|community|construction|field)`)},
	}
	fixedRe  = regexp.MustCompile(`(?i)(equipment|vehicle|furniture|computer|building|\bland\b|fixed asset|machinery|motor|generator|accumulated|depreciation)`)
	contraRe = regexp.MustCompile(`(?i)(accumulated|depreciation|amorti)`)
	advRe    = regexp.MustCompile(`(?i)(advance|imprest|staff loan)`)
	stockRe  = regexp.MustCompile(`(?i)(inventor|\bstocks?\b)`)
	loanRe   = regexp.MustCompile(`(?i)(\bloans?\b|overdraft|mortgage|borrow)`)
	dutyRe   = regexp.MustCompile(`(?i)(\btax|paye|rssb|pension|social security|withholding|\bvat\b|payroll liab)`)
	ownRe    = regexp.MustCompile(`(?i)\b(core|general|unrestricted|own (funds?|income)|administration|admin|head ?office|overheads?|internal)\b`)
	pettyRe  = regexp.MustCompile(`(?i)\b(petty|cash|caisse|kassa|imprest)\b`)
)

// Rated is one measure with a judgement that can be checked.
type Rated struct {
	ID      string `json:"id"`
	Area    string `json:"area"`
	Name    string `json:"name"`
	Value   string `json:"value"`
	Rating  string `json:"rating"` // good, fair, weak, info, unknown
	How     string `json:"how"`    // the calculation, with its figures
	Good    string `json:"good"`   // where the lines between ratings lie
	Why     string `json:"why"`    // what it tells
	Improve string `json:"improve"`
	Who     string `json:"who"` // who normally does it
}

type Item struct {
	Name   string `json:"name"`
	Amount Money  `json:"amount"`
}
type Block struct {
	Name  string `json:"name"`
	Items []Item `json:"items"`
	Total Money  `json:"total"`
}
type Year struct {
	Name   string `json:"name"`
	From   string `json:"from"`
	To     string `json:"to"`
	Whole  bool   `json:"whole"`
	Income []Item `json:"income"`
	Costs  []Item `json:"costs"` // by group
	In     Money  `json:"in"`
	Out    Money  `json:"out"`
	Net    Money  `json:"net"`
}
type Month struct {
	Month  string `json:"month"`
	Income Money  `json:"income"`
	Cost   Money  `json:"cost"` // without depreciation
	Cash   Money  `json:"cash"` // at the end of the month
	Full   bool   `json:"full"`
}
type Ahead struct {
	Month    string `json:"month"`
	Cash     Money  `json:"cash"`
	Expected Money  `json:"expected"`
}
type AccountUse struct {
	Name   string `json:"name"`
	Group  string `json:"group"`
	Set    bool   `json:"set"` // chosen by the user
	Amount Money  `json:"amount"`
}

type Result struct {
	Currency string       `json:"currency"`
	From     string       `json:"from"`
	To       string       `json:"to"`
	Warnings []string     `json:"warnings"`
	Assets   []Block      `json:"assets"`
	Debts    []Block      `json:"debts"`
	Net      []Item       `json:"net"` // net assets
	TotalA   Money        `json:"total_assets"`
	TotalD   Money        `json:"total_debts"`
	TotalN   Money        `json:"total_net"`
	Years    []Year       `json:"years"`
	Months   []Month      `json:"months"`
	Donors   []Item       `json:"donors"` // income of the last twelve months
	Burn     Money        `json:"burn"`   // normal cost of a month
	BurnNote string       `json:"burn_note"`
	Ahead    []Ahead      `json:"ahead"`
	Dry      string       `json:"dry"` // first month in which the cash runs out
	Health   []Rated      `json:"health"`
	Projects []ProjectR   `json:"projects"`
	Scores   []Rated      `json:"scores"`
	Areas    []Area       `json:"areas"`
	Check    []Section    `json:"checklist"`
	Accounts []AccountUse `json:"accounts"`
}

type ctx struct {
	b        *ledger.Books
	s        Setup
	cur      string
	advDays  int
	from, to time.Time
	tx       []T // live entries up to the day of the analysis
	bal      map[string]Money
	kind     map[string]string
	busy     string // the bank account with most entries
	r        *Result
}

// Whole rounds to the nearest whole unit.
func Whole(m Money) Money {
	if m < 0 {
		return -Whole(-m)
	}
	return (m + 50) / 100 * 100
}

func (x *ctx) money(m Money) string { return x.cur + " " + Whole(m).String() }
func day(t time.Time) string        { return t.Format("2 Jan 2006") }
func pct(a, b float64) float64 {
	if b == 0 {
		return 0
	}
	return 100 * a / b
}
func p0(v float64) string { return fmt.Sprintf("%.0f%%", v) }
func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}
func keys[V any](m map[string]V) []string {
	var k []string
	for s := range m {
		k = append(k, s)
	}
	sort.Strings(k)
	return k
}
func rate(v float64, good, fair float64) string { // more is better
	switch {
	case v >= good:
		return "good"
	case v >= fair:
		return "fair"
	}
	return "weak"
}
func below(v float64, good, fair float64) string { // less is better
	switch {
	case v <= good:
		return "good"
	case v <= fair:
		return "fair"
	}
	return "weak"
}

// GroupOf sorts a cost account by its name, unless the user has chosen.
func (s Setup) GroupOf(account string) string {
	if g := s.Groups[account]; g != "" {
		return g
	}
	for _, g := range groupRe {
		if g.re.MatchString(account) {
			return g.id
		}
	}
	return "other"
}

func fixed(l ledger.Line) bool { return l.Kind == "asset" && fixedRe.MatchString(l.Account) }

// spends gives what a line costs a project: costs without depreciation, and
// equipment when it is bought.
func spends(t T, l ledger.Line) Money {
	switch {
	case l.Kind == "expense" && !contraRe.MatchString(l.Account):
		return l.Amount
	case fixed(l) && !contraRe.MatchString(l.Account) && l.Amount > 0 && !t.IsJournal():
		return l.Amount
	}
	return 0
}

// Run does the whole analysis. AdvanceDays is the time an advance may be open.
func Run(b *ledger.Books, s Setup, currency string, advanceDays int, start, end string) *Result {
	x := &ctx{b: b, s: s, cur: currency, advDays: advanceDays, bal: map[string]Money{}, kind: map[string]string{}}
	r := &Result{Currency: currency, Warnings: []string{}, Assets: []Block{}, Debts: []Block{}, Net: []Item{}, Years: []Year{}, Months: []Month{}, Donors: []Item{}, Ahead: []Ahead{}, Health: []Rated{}, Projects: []ProjectR{}, Accounts: []AccountUse{}}
	x.r = r
	x.from, x.to = b.Period()
	if d, err := time.Parse("2006-01-02", s.AsOf); err == nil && !x.from.IsZero() && d.After(x.from) {
		x.to = d
	}
	for _, t := range b.Txns {
		if t.Voided || t.Date.IsZero() || t.Date.After(x.to) {
			continue
		}
		x.tx = append(x.tx, t)
		for _, l := range t.Lines {
			x.bal[l.Account] += l.Amount
			x.kind[l.Account] = l.Kind
		}
	}
	if len(x.tx) == 0 {
		r.Check, r.Areas, r.Scores = x.checklist(), []Area{}, []Rated{}
		return r
	}
	// A balance that the user entered belongs to the busiest bank account.
	n := map[string]int{}
	for _, t := range x.tx {
		for _, l := range t.Lines {
			if l.Kind == "bank" {
				if n[l.Account]++; x.busy == "" || n[l.Account] > n[x.busy] {
					x.busy = l.Account
				}
			}
		}
	}
	if x.busy != "" {
		x.bal[x.busy] += x.opening()
	}
	r.From, r.To = x.from.Format("2006-01-02"), x.to.Format("2006-01-02")
	x.months()
	x.projects(start, end)
	x.position()
	x.years()
	x.ahead()
	x.health()
	r.Scores = x.scores()
	r.Check = x.checklist()
	r.Areas = areas(r)
	return r
}

func (x *ctx) opening() Money { return Money(math.Round(x.s.Opening * 100)) }

func (x *ctx) months() {
	r := x.r
	at := map[string]*Month{}
	first := time.Date(x.from.Year(), x.from.Month(), 1, 0, 0, 0, 0, time.UTC)
	for m := first; !m.After(x.to); m = m.AddDate(0, 1, 0) {
		k := m.Format("2006-01")
		r.Months = append(r.Months, Month{Month: k, Full: !m.AddDate(0, 1, -1).After(x.to) && (m.After(first) || x.from.Day() <= 7)})
	}
	for i := range r.Months {
		at[r.Months[i].Month] = &r.Months[i]
	}
	use := map[string]Money{}
	for _, t := range x.tx {
		m := at[t.Date.Format("2006-01")]
		for _, l := range t.Lines {
			switch l.Kind {
			case "income":
				m.Income -= l.Amount
			case "expense":
				use[l.Account] += l.Amount
				if !contraRe.MatchString(l.Account) {
					m.Cost += l.Amount
				}
			case "bank":
				m.Cash += l.Amount
			}
		}
	}
	c := x.opening()
	for i := range r.Months {
		c += r.Months[i].Cash
		r.Months[i].Cash = c
	}
	for _, a := range keys(use) {
		r.Accounts = append(r.Accounts, AccountUse{a, x.s.GroupOf(a), x.s.Groups[a] != "", use[a]})
	}
	sort.SliceStable(r.Accounts, func(i, j int) bool { return r.Accounts[i].Amount > r.Accounts[j].Amount })
	// The normal cost of a month: the last twelve whole months. One month far
	// above the others would hide what running the organisation costs.
	var v []Money
	for i := len(r.Months) - 1; i >= 0 && len(v) < 12; i-- {
		if r.Months[i].Full {
			v = append(v, r.Months[i].Cost)
		}
	}
	if len(v) == 0 {
		for _, m := range r.Months {
			v = append(v, m.Cost)
		}
	}
	slices.Sort(v)
	n := len(v)
	r.BurnNote = "Average of the last " + plural(n, "whole month", "whole months")
	if mid := v[n/2]; n >= 5 && v[n-1] > mid*5/2 {
		v = v[:n-1]
		r.BurnNote += ", without the most expensive one, which was more than two and a half times a normal month"
	}
	var s Money
	for _, c := range v {
		s += c
	}
	r.Burn = s / Money(len(v))
}

func (x *ctx) position() {
	r := x.r
	group := map[string][]Item{}
	add := func(k, n string, m Money) {
		if m.Round() != 0 {
			group[k] = append(group[k], Item{n, m})
		}
	}
	var sum Money // everything that is not on the balance sheet
	for _, a := range keys(x.bal) {
		m := x.bal[a]
		switch x.kind[a] {
		case "bank":
			add("Cash and bank", a, m)
		case "ar":
			add("Money owed to the organisation", a, m)
		case "asset":
			switch {
			case fixedRe.MatchString(a):
				add("Equipment and buildings", a, m)
			case advRe.MatchString(a):
				add("Advances", a, m)
			case stockRe.MatchString(a):
				add("Stock", a, m)
			case loanRe.MatchString(a):
				add("Money lent to others", a, m)
			default:
				add("Other assets", a, m)
			}
		case "ap":
			add("Unpaid suppliers", a, -m)
		case "liability":
			switch {
			case loanRe.MatchString(a):
				add("Loans", a, -m)
			case dutyRe.MatchString(a):
				add("Tax and pension", a, -m)
			default:
				add("Other debts", a, -m)
			}
		default:
			sum -= m
		}
	}
	mk := func(ns ...string) (out []Block, tot Money) {
		out = []Block{}
		for _, n := range ns {
			b := Block{Name: n, Items: group[n]}
			for _, i := range b.Items {
				b.Total += i.Amount
			}
			if len(b.Items) > 0 {
				out = append(out, b)
				tot += b.Total
			}
		}
		return
	}
	r.Assets, r.TotalA = mk("Cash and bank", "Money owed to the organisation", "Money lent to others", "Advances", "Stock", "Other assets", "Equipment and buildings")
	r.Debts, r.TotalD = mk("Unpaid suppliers", "Tax and pension", "Loans", "Other debts")
	if e := x.total(r.Assets, "Equipment and buildings"); e < 0 {
		r.Warnings = append(r.Warnings, "Depreciation is larger than the equipment in the books. The purchase of older equipment is probably missing.")
	}
	r.TotalN = r.TotalA - r.TotalD
	tied := x.restricted()
	r.Net = []Item{{"Unspent grants, tied to donors", tied}, {"Free funds", r.TotalN - tied}}
	if d := r.TotalN - sum - x.opening(); d.Abs() > 100 {
		r.Warnings = append(r.Warnings, fmt.Sprintf("Debits and credits differ by %s in these entries, so the balance sheet does not fully agree with income and costs.", x.money(d.Abs())))
	}
	if x.opening() == 0 && x.b.Book == nil && !x.opens() {
		r.Warnings = append(r.Warnings, "The books hold no opening balances. Balances count only what happened from "+day(x.from)+". If the organisation had money before that day, enter it under Basis.")
	}
	if x.opening() != 0 && x.opens() {
		r.Warnings = append(r.Warnings, "You entered a balance before the first entry, but the books also hold opening balances. Check that the money is not counted twice.")
	}
}

// opens tells whether the books carry balances from an earlier period.
func (x *ctx) opens() bool {
	return slices.ContainsFunc(x.tx, func(t T) bool {
		return slices.ContainsFunc(t.Lines, func(l ledger.Line) bool { return l.Kind == "equity" && l.Amount != 0 })
	})
}

func (x *ctx) total(blocks []Block, names ...string) (m Money) {
	for _, b := range blocks {
		if slices.Contains(names, b.Name) {
			m += b.Total
		}
	}
	return
}

// restricted is the money that donors have paid and that is not yet spent.
func (x *ctx) restricted() (m Money) {
	for _, p := range x.r.Projects {
		if p.Grant && p.Balance > 0 {
			m += p.Balance
		}
	}
	return
}

func (x *ctx) years() {
	r := x.r
	y := time.Date(x.from.Year(), time.Month(x.s.YearStart), 1, 0, 0, 0, 0, time.UTC)
	if y.After(x.from) {
		y = y.AddDate(-1, 0, 0)
	}
	for ; !y.After(x.to); y = y.AddDate(1, 0, 0) {
		end := y.AddDate(1, 0, -1)
		a, z := y, end
		if x.from.After(a) && x.from.Sub(a).Hours() > 24*14 {
			a = x.from
		}
		if x.to.Before(z) {
			z = x.to
		}
		v := Year{Name: fmt.Sprint(y.Year()), From: a.Format("2006-01-02"), To: z.Format("2006-01-02"), Whole: a.Equal(y) && z.Equal(end), Income: []Item{}, Costs: []Item{}}
		if x.s.YearStart != 1 {
			v.Name = fmt.Sprintf("%d/%02d", y.Year(), (y.Year()+1)%100)
		}
		in, out := map[string]Money{}, map[string]Money{}
		for _, t := range x.tx {
			if t.Date.Before(y) || t.Date.After(end) {
				continue
			}
			for _, l := range t.Lines {
				switch l.Kind {
				case "income":
					k := l.Class
					if k == "" {
						k = l.Account
					}
					in[k] -= l.Amount
					v.In -= l.Amount
				case "expense":
					out[x.s.GroupOf(l.Account)] += l.Amount
					v.Out += l.Amount
				}
			}
		}
		for _, k := range keys(in) {
			v.Income = append(v.Income, Item{k, in[k]})
		}
		sort.SliceStable(v.Income, func(i, j int) bool { return v.Income[i].Amount > v.Income[j].Amount })
		for _, g := range Groups {
			if out[g.ID] != 0 {
				v.Costs = append(v.Costs, Item{g.Name, out[g.ID]})
			}
		}
		v.Net = v.In - v.Out
		r.Years = append(r.Years, v)
	}
	// Who paid during the last twelve months.
	src := map[string]Money{}
	for _, t := range x.tx {
		if t.Date.Before(x.to.AddDate(-1, 0, 1)) {
			continue
		}
		for _, l := range t.Lines {
			if l.Kind == "income" {
				k := l.Class
				if k == "" || !x.isGrant(k) {
					k = "Own income: " + l.Account
				}
				src[k] -= l.Amount
			}
		}
	}
	for _, k := range keys(src) {
		if src[k] > 0 {
			r.Donors = append(r.Donors, Item{k, src[k]})
		}
	}
	sort.SliceStable(r.Donors, func(i, j int) bool { return r.Donors[i].Amount > r.Donors[j].Amount })
}

func (x *ctx) ahead() {
	r := x.r
	cash := x.total(r.Assets, "Cash and bank")
	in, _ := expected(x.s.Expected)
	m := time.Date(x.to.Year(), x.to.Month(), 1, 0, 0, 0, 0, time.UTC)
	// What is left of the present month costs its share.
	last := m.AddDate(0, 1, -1).Day()
	left := Money(float64(r.Burn) * float64(last-x.to.Day()) / float64(last))
	for i := range 13 {
		k := m.AddDate(0, i, 0)
		var get Money
		for _, d := range in {
			if d.When.Format("2006-01") == k.Format("2006-01") && d.When.After(x.to) {
				get += d.Amt
			}
		}
		if i == 0 {
			cash -= left
		} else {
			cash -= r.Burn
		}
		cash += get
		r.Ahead = append(r.Ahead, Ahead{k.Format("2006-01"), cash, get})
		if cash < 0 && r.Dry == "" {
			r.Dry = k.Format("2006-01")
		}
	}
}

func (x *ctx) health() {
	r := x.r
	add := func(id, name, value, rating, how, good, why, improve string) {
		r.Health = append(r.Health, Rated{ID: id, Area: "health", Name: name, Value: value, Rating: rating, How: how, Good: good, Why: why, Improve: improve, Who: "Board and director"})
	}
	burn := float64(r.Burn)
	cash := x.total(r.Assets, "Cash and bank")
	monthsOf := func(m Money) float64 {
		if burn <= 0 {
			return 0
		}
		return float64(m) / burn
	}
	mo := func(v float64) string { return fmt.Sprintf("%.1f months", v) }
	if burn > 0 {
		v := monthsOf(cash)
		add("cash", "How long the cash lasts", mo(v), rate(v, 3, 1), fmt.Sprintf("Cash and bank %s, divided by a normal month of %s.", x.money(cash), x.money(r.Burn)), "Good from 3 months, weak below 1", "Shows how long the organisation can go on if no new money comes in. Most of this cash can be tied to projects.", "Prepare a cash forecast every month, and ask donors to pay before the money is needed.")
		eq := max(0, x.total(r.Assets, "Equipment and buildings"))
		lent := max(0, x.total(r.Assets, "Money lent to others"))
		free := r.Net[1].Amount - eq - lent
		v = monthsOf(free)
		add("reserves", "Free reserves", mo(v), rate(v, 3, 1), fmt.Sprintf("Free funds %s, less equipment %s and money lent to others %s, divided by a normal month.", x.money(r.Net[1].Amount), x.money(eq), x.money(lent)), "Good from 3 months, weak below 1", "Money without conditions carries the organisation through a gap between grants. Many national organisations have little, because donors seldom pay for it.", "Agree on a reserve policy, and claim a fair share of core costs in every budget.")
	}
	ca := r.TotalA - x.total(r.Assets, "Equipment and buildings", "Money lent to others")
	if r.TotalD > 0 {
		v := float64(ca) / float64(r.TotalD)
		add("current", "Ability to pay debts", fmt.Sprintf("%.1f to 1", v), rate(v, 2, 1), fmt.Sprintf("Cash, advances and money owed to the organisation, %s, against debts of %s.", x.money(ca), x.money(r.TotalD)), "Good from 2 to 1, weak below 1", "Below 1, the organisation owes more than it can pay with what it has at hand.", "List every debt with its due date, and agree on a payment plan with the largest creditors.")
	} else {
		add("current", "Ability to pay debts", "No debts in the books", "unknown", "The books show no unpaid suppliers, loans or taxes.", "Good from 2 to 1, weak below 1", "No debts at all is unusual. Bills may be entered only when they are paid.", "Enter bills when they arrive, so that debts can be seen.")
	}
	tied := x.restricted()
	if tied > 0 {
		v := pct(float64(cash), float64(tied))
		add("cover", "Unspent grants are in the bank", p0(max(v, 0)), rate(v, 100, 90), fmt.Sprintf("Cash and bank %s, against unspent grants of %s.", x.money(cash), x.money(tied)), "Good from 100%, weak below 90%", "Money that donors paid and that is not yet spent should be there. If not, it has paid for something else.", "Reconcile unspent grants with bank balances every month, and repay what one project has lent to another.")
	}
	var all, top, own Money
	n := 0
	name := ""
	for _, d := range r.Donors {
		all += d.Amount
		if strings.HasPrefix(d.Name, "Own income: ") {
			own += d.Amount
			continue
		}
		n++
		if d.Amount > top {
			top, name = d.Amount, d.Name
		}
	}
	if all > 0 {
		if n > 0 {
			v := pct(float64(top), float64(all))
			add("dependency", "Largest donor", p0(v)+" of income", below(v, 40, 70), fmt.Sprintf("%s paid %s of %s in the last twelve months. %s in all.", name, x.money(top), x.money(all), plural(n, "donor", "donors")), "Good up to 40%, weak above 70%", "If one donor leaves, this share of the income goes with it.", "Set a target for new donors, and plan now for the end of the largest grant.")
		}
		v := pct(float64(own), float64(all))
		add("own", "Income without conditions", p0(v), rate(v, 20, 10), fmt.Sprintf("Income that is not tied to a grant was %s of %s in the last twelve months.", x.money(own), x.money(all)), "Good from 20%, weak below 10%", "Free income pays for what no donor covers, and builds reserves.", "Look at membership fees, services and core support. Record this income apart from grants.")
	}
	// Result of the last whole year, or of the whole period.
	for i := len(r.Years) - 1; i >= 0; i-- {
		y := r.Years[i]
		if !y.Whole && i > 0 {
			continue
		}
		v := pct(float64(y.Net), float64(y.In))
		if y.In > 0 {
			rt := "weak"
			if v >= 0 && v <= 25 {
				rt = "good"
			} else if v >= -10 {
				rt = "fair"
			}
			word := "Surplus"
			if y.Net < 0 {
				word = "Deficit"
			}
			add("result", "Result "+y.Name, fmt.Sprintf("%s of %s", word, p0(math.Abs(v))), rt, fmt.Sprintf("Income %s, costs %s.", x.money(y.In), x.money(y.Out)), "Good from 0 to 25% of income, weak below -10%", "One deficit can be planned, when a grant is paid one year and used the next. Repeated deficits use up the organisation. A very large surplus often means that activities are behind.", "Explain the result to the board, project by project.")
		}
		break
	}
	// Structure of costs, without a verdict.
	var sup, tot Money
	for _, a := range r.Accounts {
		tot += a.Amount
		for _, g := range Groups {
			if g.ID == a.Group && g.Support {
				sup += a.Amount
			}
		}
	}
	if tot > 0 {
		add("support", "Costs of running the organisation", p0(pct(float64(sup), float64(tot))), "info", fmt.Sprintf("Office, audit, legal, bank and other support costs were %s of %s. Salaries of support staff are not included, since the books do not tell them apart.", x.money(sup), x.money(tot)), "Not rated", "A low share is not a virtue. Organisations that do not recover their real support costs grow weak in finance and control.", "Work out the real cost of support, and use it in budgets.")
	}
}
