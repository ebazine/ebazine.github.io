// Package fraud runs the assessment. Every result is an indicator that needs
// an explanation, not proof. Author: Elies Bazine.
package fraud

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"crookbook/internal/core"
	"crookbook/internal/ledger"
)

type Money = ledger.Money

type Config struct {
	Currency     string    `json:"currency"`
	Limits       []float64 `json:"limits"`     // approval or procurement limits
	CashLimit    float64   `json:"cash_limit"` // largest cash payment the manual allows
	SplitDays    int       `json:"split_days"`
	DupDays      int       `json:"dup_days"`
	BackdateDays int       `json:"backdate_days"`
	OfficeFrom   int       `json:"office_from"`
	OfficeTo     int       `json:"office_to"`
	ProjectStart string    `json:"project_start"`
	ProjectEnd   string    `json:"project_end"`
	Holidays     string    `json:"holidays"` // extra dates, one per line
	RwandaDays   bool      `json:"rwanda_holidays"`
	DateOrder    string    `json:"date_order"` // "", dmy, mdy
	AdvanceDays  int       `json:"advance_days"`
	UTCOffset    float64   `json:"utc_offset"` // hours, for times in a company file

	Disbursements string `json:"disbursements"` // the donor's own payments, one per line: date; amount; currency; rate
	Watch         string `json:"watch"`         // related people and companies, one per line: name; relation
	Announced     string `json:"announced"`     // day the partner learned of the visit
}

func DefaultConfig() Config {
	return Config{Currency: "RWF", SplitDays: 7, DupDays: 20, BackdateDays: 30, OfficeFrom: 7, OfficeTo: 19, RwandaDays: true, AdvanceDays: 60, UTCOffset: 2, Limits: []float64{}}
}

type Finding struct {
	ID       string   `json:"id"`
	Test     string   `json:"test"`
	Severity string   `json:"severity"` // high, medium, low
	Title    string   `json:"title"`
	Detail   string   `json:"detail"`
	Amount   Money    `json:"amount"`
	Txns     []int    `json:"txns"`
	Names    []string `json:"names"`
}

type Test struct {
	ID       string `json:"id"`
	Scheme   string `json:"scheme"`
	Name     string `json:"name"`
	Looks    string `json:"looks_for"`
	Innocent string `json:"innocent"` // common harmless reason
	Next     string `json:"next"`     // what to ask for
	need     func(*ctx) string
	run      func(*ctx) []Finding
}

type TestResult struct {
	Test
	Status string `json:"status"` // run, skipped
	Reason string `json:"reason"`
	Count  int    `json:"count"`
	Capped int    `json:"capped"`
}

type SchemeResult struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Level   string `json:"level"` // strong, some, none, untested
	High    int    `json:"high"`
	Medium  int    `json:"medium"`
	Low     int    `json:"low"`
	Run     int    `json:"run"`
	Skipped int    `json:"skipped"`
	Amount  Money  `json:"amount"`
}

type Digit struct {
	D        int     `json:"d"`
	Actual   float64 `json:"actual"`
	Expected float64 `json:"expected"`
}
type Month struct {
	Month string `json:"month"`
	Cost  Money  `json:"cost"`
}
type TxnRisk struct {
	ID    int      `json:"id"`
	Score int      `json:"score"`
	Tests []string `json:"tests"`
}

type Result struct {
	RunUTC   string         `json:"run_utc"`
	Config   Config         `json:"config"`
	Findings []Finding      `json:"findings"`
	Tests    []TestResult   `json:"tests"`
	Schemes  []SchemeResult `json:"schemes"`
	Risks    []TxnRisk      `json:"risks"`
	Benford  []Digit        `json:"benford"`
	BenfordN int            `json:"benford_n"`
	MAD      float64        `json:"mad"`
	chi2     float64
	Months   []Month `json:"months"`
	Flagged  Money   `json:"flagged"`
	Spend    Money   `json:"spend"`
	From     string  `json:"from"`
	To       string  `json:"to"`
	Txns     int     `json:"txns"`

	Cases []Case       `json:"cases"` // case theories, best supported first
	Map   []NodeResult `json:"map"`   // the tests by type of fraud
}

var Schemes = []struct{ ID, Name string }{
	{"suppliers", "Suppliers and invoices"},
	{"corruption", "Corruption and conflict of interest"},
	{"cash", "Cash, cheques and bank"},
	{"payroll", "Payroll and staff"},
	{"assets", "Equipment and stock"},
	{"journals", "Journal entries"},
	{"donor", "Donor funds"},
	{"tampering", "Changed or hidden records"},
	{"patterns", "Unusual patterns"},
}

type ctx struct {
	b        *ledger.Books
	c        Config
	man      *core.Manifest
	costs    []*ledger.Txn // bills and direct payments that charge a cost
	pays     []*ledger.Txn // money out
	byName   map[string][]*ledger.Txn
	p75, p90 Money
	hol      map[string]string
	ps, pe   time.Time
	r        *Result
	settle   []settled
	pairs    []pair // bank lines and the entries they match
}

type pair struct {
	l ledger.BankLine
	t *ledger.Txn
}

func (x *ctx) f(test, sev, title, detail string, amt Money, names []string, ts ...*ledger.Txn) Finding {
	f := Finding{Test: test, Severity: sev, Title: title, Detail: detail, Amount: amt, Names: names}
	key := []string{test, title}
	for _, t := range ts {
		f.Txns = append(f.Txns, t.ID)
		key = append(key, t.Date.Format("20060102")+t.Type+t.Num+t.Name+fmt.Sprint(int64(t.Amount)))
	}
	if len(ts) > 40 {
		key = key[:2]
	}
	h := sha256.Sum256([]byte(strings.Join(key, "\x00")))
	f.ID = hex.EncodeToString(h[:6])
	return f
}

func quantile(v []Money, q float64) Money {
	if len(v) == 0 {
		return 0
	}
	s := slices.Clone(v)
	slices.Sort(s)
	return s[int(q*float64(len(s)-1))]
}

func sum(ts []*ledger.Txn) (s Money) {
	for _, t := range ts {
		s += t.Amount
	}
	return
}

func (x *ctx) money(m Money) string { return x.c.Currency + " " + m.String() }
func day(t time.Time) string        { return t.Format("2 Jan 2006") }

func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}

// staffPay covers salary and allowance postings, which repeat by nature.
func staffPay(t *ledger.Txn) bool {
	if strings.Contains(t.T(), "paycheck") || strings.Contains(t.T(), "payroll") || taxRe.MatchString(t.Name) || socialRe.MatchString(t.Name) {
		return true
	}
	for _, l := range t.Lines {
		if l.Kind != "bank" && salaryRe.MatchString(l.Account) {
			return true
		}
	}
	return false
}

func Run(b *ledger.Books, c Config, man *core.Manifest) *Result {
	x := &ctx{b: b, c: c, man: man, byName: map[string][]*ledger.Txn{}}
	r := &Result{RunUTC: time.Now().UTC().Format(time.RFC3339), Config: c, Txns: len(b.Txns), Findings: []Finding{}, Risks: []TxnRisk{}}
	x.r = r
	from, to := b.Period()
	if !from.IsZero() {
		r.From, r.To = from.Format("2006-01-02"), to.Format("2006-01-02")
	}
	x.ps, _ = time.Parse("2006-01-02", c.ProjectStart)
	x.pe, _ = time.Parse("2006-01-02", c.ProjectEnd)
	x.hol = holidays(c, from, to)
	var am, free []Money
	months := map[string]Money{}
	for _, t := range b.Txns {
		if t.Voided || t.Amount == 0 {
			continue
		}
		if t.IsPayment() {
			x.pays = append(x.pays, t)
		}
		if t.IsCost() || !t.IsJournal() && buysEquipment(t) {
			for _, l := range t.Lines {
				if l.Kind == "expense" {
					months[t.Date.Format("2006-01")] += l.Amount
					r.Spend += l.Amount
				}
			}
			if !t.IsJournal() {
				x.costs = append(x.costs, t)
				am = append(am, t.Amount)
				if !staffPay(t) { // fixed pay does not follow Benford's law
					free = append(free, t.Amount)
				}
				if t.Name != "" {
					n := ledger.Norm(t.Name)
					x.byName[n] = append(x.byName[n], t)
				}
			}
		}
	}
	x.p75, x.p90 = quantile(am, .75), quantile(am, .90)
	for m := from; !from.IsZero() && !m.After(to.AddDate(0, 1, 0)); m = m.AddDate(0, 1, 0) {
		k := time.Date(m.Year(), m.Month(), 1, 0, 0, 0, 0, time.UTC).Format("2006-01")
		if k > to.Format("2006-01") || len(r.Months) >= 120 {
			break
		}
		if len(r.Months) == 0 || r.Months[len(r.Months)-1].Month != k {
			r.Months = append(r.Months, Month{k, months[k]})
		}
	}
	x.benford(free)

	rank := map[string]int{"high": 0, "medium": 1, "low": 2}
	weight := map[string]int{"high": 10, "medium": 4, "low": 1}
	sch := map[string]*SchemeResult{}
	for _, s := range Schemes {
		sch[s.ID] = &SchemeResult{ID: s.ID, Name: s.Name}
	}
	type hit struct {
		score int
		tests []string
	}
	hits := map[int]*hit{}
	seen := map[string]map[int]bool{}
	for _, t := range Tests {
		tr := TestResult{Test: t, Status: "run"}
		s := sch[t.Scheme]
		if t.need != nil {
			tr.Reason = t.need(x)
		}
		if tr.Reason != "" {
			tr.Status = "skipped"
			s.Skipped++
			r.Tests = append(r.Tests, tr)
			continue
		}
		s.Run++
		fs := t.run(x)
		sort.SliceStable(fs, func(i, j int) bool {
			if fs[i].Severity != fs[j].Severity {
				return rank[fs[i].Severity] < rank[fs[j].Severity]
			}
			return fs[i].Amount > fs[j].Amount
		})
		tr.Count = len(fs)
		if len(fs) > 150 {
			tr.Capped, fs = len(fs)-150, fs[:150]
		}
		for _, f := range fs {
			switch f.Severity {
			case "high":
				s.High++
			case "medium":
				s.Medium++
			default:
				s.Low++
			}
			s.addTxns(f, b, seen)
			for _, id := range f.Txns {
				h := hits[id]
				if h == nil {
					h = &hit{}
					hits[id] = h
				}
				if !slices.Contains(h.tests, f.Test) {
					h.tests = append(h.tests, f.Test)
					h.score += weight[f.Severity]
				}
			}
		}
		r.Findings = append(r.Findings, fs...)
		r.Tests = append(r.Tests, tr)
	}
	sort.SliceStable(r.Findings, func(i, j int) bool {
		a, b := r.Findings[i], r.Findings[j]
		if a.Severity != b.Severity {
			return rank[a.Severity] < rank[b.Severity]
		}
		return a.Amount > b.Amount
	})
	for _, s := range Schemes {
		v := sch[s.ID]
		mt := map[string]bool{}
		for _, f := range r.Findings {
			if f.Severity == "medium" && schemeOf(f.Test) == s.ID {
				mt[f.Test] = true
			}
		}
		// The rule is printed in the report so a reader can check it.
		switch {
		case v.Run == 0:
			v.Level = "untested"
		case v.High > 0 || len(mt) >= 3:
			v.Level = "strong"
		case v.Medium > 0 || v.Low > 0:
			v.Level = "some"
		default:
			v.Level = "none"
		}
		r.Schemes = append(r.Schemes, *v)
	}
	for id, h := range hits {
		r.Risks = append(r.Risks, TxnRisk{id, h.score, h.tests})
		if h.score >= 4 {
			r.Flagged += b.Txns[id-1].Amount
		}
	}
	sort.Slice(r.Risks, func(i, j int) bool {
		if r.Risks[i].Score != r.Risks[j].Score {
			return r.Risks[i].Score > r.Risks[j].Score
		}
		return r.Risks[i].ID < r.Risks[j].ID
	})
	r.Map = coverage(r)
	r.Cases = []Case{}
	if len(b.Txns) > 0 {
		r.Cases = append(r.Cases, x.cases(r)...)
	}
	return r
}

func (s *SchemeResult) addTxns(f Finding, b *ledger.Books, seen map[string]map[int]bool) {
	if f.Severity == "low" {
		return
	}
	if seen[s.ID] == nil {
		seen[s.ID] = map[int]bool{}
	}
	for _, id := range f.Txns {
		if !seen[s.ID][id] {
			seen[s.ID][id] = true
			s.Amount += b.Txns[id-1].Amount
		}
	}
}

func schemeOf(test string) string {
	for _, t := range Tests {
		if t.ID == test {
			return t.Scheme
		}
	}
	return ""
}

func easter(y int) time.Time {
	a, b, c := y%19, y/100, y%100
	d, e, f := b/4, b%4, (b+8)/25
	g := (b - f + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i, k := c/4, c%4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	n := h + l - 7*m + 114
	return time.Date(y, time.Month(n/31), n%31+1, 0, 0, 0, 0, time.UTC)
}

func holidays(c Config, from, to time.Time) map[string]string {
	h := map[string]string{}
	for _, l := range strings.FieldsFunc(c.Holidays, func(r rune) bool { return r == '\n' || r == ',' || r == ';' }) {
		if t, err := time.Parse("2006-01-02", strings.TrimSpace(l)); err == nil {
			h[t.Format("2006-01-02")] = "holiday"
		}
	}
	if c.RwandaDays && !from.IsZero() && to.Year()-from.Year() < 100 {
		for y := from.Year(); y <= to.Year(); y++ {
			for md, n := range map[string]string{"01-01": "New Year", "01-02": "day after New Year", "02-01": "Heroes Day", "04-07": "Genocide Memorial Day", "05-01": "Labour Day", "07-01": "Independence Day", "07-04": "Liberation Day", "08-15": "Assumption Day", "12-25": "Christmas Day", "12-26": "Boxing Day"} {
				h[fmt.Sprintf("%d-%s", y, md)] = n
			}
			e := easter(y)
			h[e.AddDate(0, 0, -2).Format("2006-01-02")] = "Good Friday"
			h[e.AddDate(0, 0, 1).Format("2006-01-02")] = "Easter Monday"
			u := time.Date(y, 8, 1, 0, 0, 0, 0, time.UTC)
			for u.Weekday() != time.Friday {
				u = u.AddDate(0, 0, 1)
			}
			h[u.Format("2006-01-02")] = "Umuganura Day"
		}
	}
	return h
}

func (x *ctx) benford(am []Money) {
	var n int
	cnt := [10]int{}
	for _, m := range am {
		if v := int64(m / 100); v >= 10 {
			for v >= 10 {
				v /= 10
			}
			cnt[v]++
			n++
		}
	}
	x.r.BenfordN = n
	if n == 0 {
		return
	}
	for d := 1; d <= 9; d++ {
		a, e := float64(cnt[d])/float64(n), math.Log10(1+1/float64(d))
		x.r.Benford = append(x.r.Benford, Digit{d, a, e})
		x.r.MAD += math.Abs(a-e) / 9
		x.r.chi2 += float64(n) * (a - e) * (a - e) / e
	}
}
