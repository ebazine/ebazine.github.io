package verify

import (
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"sort"
	"strings"

	"crookbook/internal/finance"
	"crookbook/internal/ledger"
)

// Checks are the questions for a voucher until the user writes others.
var Checks = []string{"The original invoice or receipt was seen", "The right people approved it", "The goods or services were received", "The payment went to the supplier on the invoice", "It is on the right project, account and period", "The agreement allows the cost"}

// Sample is a set of entries to test against their papers.
type Sample struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Method   string   `json:"method"` // amount, random or none
	Project  string   `json:"project"`
	From     string   `json:"from"`
	To       string   `json:"to"`
	Count    int      `json:"count"`
	Above    float64  `json:"above"` // every entry from this amount, 0 for none
	Seed     uint64   `json:"seed,string"`
	Drawn    string   `json:"drawn"`    // when
	Entries  int      `json:"entries"`  // in the population
	Total    Money    `json:"total"`    // of the population
	Rest     Money    `json:"rest"`     // of the part that was drawn from
	RestN    int      `json:"rest_n"`   // entries in that part
	Interval Money    `json:"interval"` // for selection by amount
	Checks   []string `json:"checks"`
	Items    []Item   `json:"items"`
}

// Item is one voucher.
type Item struct {
	Entry
	Amount Money             `json:"amount"` // what it costs the project
	All    bool              `json:"all"`    // taken because of its size, not drawn
	Is     map[string]string `json:"is"`     // yes, no or na, by check
	Error  Money             `json:"error"`  // not accepted
	Note   string            `json:"note"`
	Done   bool              `json:"done"`
}

// population lists the entries with costs of the project in the period.
func population(b *ledger.Books, project, from, to string) (out []Item) {
	cl := len(Classes(b)) > 0
	for _, t := range b.Txns {
		if t.Voided || !inside(t.Date, from, to) {
			continue
		}
		var m Money
		for _, l := range t.Lines {
			if !cl || project == "" || project == finance.WholeName || class(l) == project {
				m += finance.Spends(t, l)
			}
		}
		if m > 0 {
			out = append(out, Item{Entry: entry(t), Amount: m, Is: map[string]string{}})
		}
	}
	return
}

// Draw chooses the vouchers. The same seed on the same books gives the same
// vouchers, so another person can repeat the choice.
func (s *Sample) Draw(b *ledger.Books) error {
	if strings.TrimSpace(s.Name) == "" {
		return errors.New("give the sample a name")
	}
	if s.Count < 0 || s.Count > 2000 || s.Above < 0 {
		return errors.New("choose between 0 and 2,000 vouchers")
	}
	if s.Method != "amount" && s.Method != "random" && s.Method != "none" {
		return errors.New("choose how to draw the vouchers")
	}
	if s.Method == "none" {
		s.Count = 0
	}
	if s.Count == 0 && s.Above == 0 {
		return errors.New("enter how many vouchers to draw, or an amount from which to take all")
	}
	pop := population(b, s.Project, s.From, s.To)
	if len(pop) == 0 {
		return errors.New("the books hold no costs for that project and period")
	}
	s.Entries, s.Total, s.Rest, s.RestN, s.Interval, s.Items = len(pop), 0, 0, 0, 0, []Item{}
	var rest []Item
	for _, p := range pop {
		s.Total += p.Amount
		if s.Above > 0 && p.Amount >= money(s.Above) {
			p.All = true
			s.Items = append(s.Items, p)
		} else {
			rest = append(rest, p)
			s.Rest += p.Amount
		}
	}
	r := rand.New(rand.NewPCG(s.Seed, 0x43524f4f4b))
	r.Shuffle(len(rest), func(i, j int) { rest[i], rest[j] = rest[j], rest[i] })
	switch {
	case s.Method == "random":
		s.Items = append(s.Items, rest[:min(s.Count, len(rest))]...)
	case s.Method == "amount":
		// Entries as large as the interval are certain to be drawn. They are
		// set apart, and the interval is worked out again for the others.
		left := s.Count
		for left > 0 && len(rest) > 0 {
			iv := (s.Rest + Money(left) - 1) / Money(left)
			var keep []Item
			for _, p := range rest {
				if p.Amount >= iv {
					p.All = true
					s.Items = append(s.Items, p)
					s.Rest -= p.Amount
					left--
				} else {
					keep = append(keep, p)
				}
			}
			if len(keep) == len(rest) {
				s.Interval = iv
				break
			}
			rest = keep
		}
		if s.Interval > 0 {
			next, sum := Money(r.Int64N(int64(s.Interval)))+1, Money(0)
			for _, p := range rest {
				if sum += p.Amount; sum >= next {
					s.Items = append(s.Items, p)
					next += s.Interval
				}
			}
		}
	}
	s.RestN = len(rest)
	if s.Method != "none" && len(rest) == 0 {
		s.Rest = 0
	}
	sort.SliceStable(s.Items, func(i, j int) bool {
		if !s.Items[i].Date.Equal(s.Items[j].Date) {
			return s.Items[i].Date.Before(s.Items[j].Date)
		}
		return s.Items[i].Key < s.Items[j].Key
	})
	return nil
}

// Rate is how often one check failed.
type CheckR struct {
	Name   string   `json:"name"`
	Yes    int      `json:"yes"`
	No     int      `json:"no"`
	NA     int      `json:"na"`
	Share  *float64 `json:"share"` // failures among the vouchers drawn at random, percent
	Upper  *float64 `json:"upper"` // at 95 percent confidence
	Reason string   `json:"reason"`
}

// SampleR is what the sample shows.
type SampleR struct {
	ID       string   `json:"id"`
	Tested   int      `json:"tested"`
	Left     int      `json:"left"`
	Gone     int      `json:"gone"` // no longer in the books
	Wrong    int      `json:"wrong"`
	Checked  Money    `json:"checked"` // value of the tested vouchers
	Error    Money    `json:"error"`   // found
	Checks   []CheckR `json:"checks"`
	Likely   *Money   `json:"likely"` // error in the whole population
	Upper    *Money   `json:"upper"`  // at 95 percent confidence
	Explain  string   `json:"explain"`
	Coverage float64  `json:"coverage"` // percent of the population's value
}

// Result works out error rates and what they mean for all entries.
func (s *Sample) Result(b *ledger.Books) SampleR {
	r := SampleR{ID: s.ID, Checks: []CheckR{}}
	by := b.ByKey()
	var certain, drawnErr, drawnVal Money
	var taint []float64
	drawn := 0
	for i := range s.Items {
		it := &s.Items[i]
		if t := by[it.Key]; t == nil {
			it.ID = 0
			r.Gone++
		} else {
			it.ID = t.ID
		}
		if !it.All {
			drawn++
		}
		if !it.Done {
			r.Left++
			continue
		}
		r.Tested++
		r.Checked += it.Amount
		e := min(it.Error, it.Amount)
		r.Error += e
		bad := e > 0
		for _, c := range s.Checks {
			bad = bad || it.Is[c] == "no"
		}
		if bad {
			r.Wrong++
		}
		if it.All {
			certain += e
		} else {
			drawnErr += e
			drawnVal += it.Amount
			if e > 0 {
				taint = append(taint, float64(e)/float64(it.Amount))
			}
		}
	}
	if s.Total > 0 {
		r.Coverage = pct(float64(r.Checked), float64(s.Total))
	}
	for _, c := range s.Checks {
		k := CheckR{Name: c}
		n, no := 0, 0
		for _, it := range s.Items {
			if !it.Done {
				continue
			}
			switch it.Is[c] {
			case "yes":
				k.Yes++
			case "no":
				k.No++
			case "na":
				k.NA++
			}
			if !it.All && (it.Is[c] == "yes" || it.Is[c] == "no") {
				n++
				if it.Is[c] == "no" {
					no++
				}
			}
		}
		if s.Method == "random" && r.Left == 0 && n > 0 {
			a, u := pct(float64(no), float64(n)), 100*Upper(no, n)
			k.Share, k.Upper = &a, &u
		}
		r.Checks = append(r.Checks, k)
	}
	switch {
	case s.Method == "none":
		r.Explain = "These vouchers were chosen by size. They say nothing about the entries that were not chosen."
	case r.Left > 0:
		r.Explain = "The result for all entries follows when every voucher has been tested. " + plural(r.Left, "is", "are") + " left."
	case drawn == 0:
		m := r.Error
		r.Likely, r.Upper = &m, &m
		r.Explain = "Every entry was tested, so nothing has to be estimated."
	case s.Method == "amount":
		sort.Sort(sort.Reverse(sort.Float64Slice(taint)))
		iv := float64(s.Interval)
		likely, up := 0.0, iv*reliability(0)
		for i, t := range taint {
			likely += t * iv
			up += t * iv * (reliability(i+1) - reliability(i))
		}
		a, u := certain+Money(math.Round(likely)), certain+Money(math.Round(up))
		a, u = min(a, s.Total), min(u, s.Total)
		r.Likely, r.Upper = &a, &u
		r.Explain = "Each voucher drawn stands for the same amount of money, the interval. The upper limit is the Stringer bound at 95 percent confidence."
	default:
		a := certain
		if drawnVal > 0 {
			a += Money(math.Round(float64(drawnErr) / float64(drawnVal) * float64(s.Rest)))
		}
		r.Likely = &a
		r.Explain = "The share of the money that was wrong in the vouchers drawn at random is applied to all entries they were drawn from. A random sample gives no safe upper limit in money. Draw by amount if you need one."
	}
	return r
}

// Upper is the highest failure rate that fits what was seen, at 95 percent
// confidence (Clopper and Pearson, one-sided).
func Upper(k, n int) float64 {
	if n <= 0 || k >= n {
		return 1
	}
	lo, hi := float64(k)/float64(n), 1.0
	for range 60 {
		p := (lo + hi) / 2
		if binom(k, n, p) > .05 {
			lo = p
		} else {
			hi = p
		}
	}
	return hi
}

// binom is the chance of at most k failures in n.
func binom(k, n int, p float64) (sum float64) {
	if p >= 1 {
		return 0
	}
	ln, _ := math.Lgamma(float64(n + 1))
	for i := 0; i <= k; i++ {
		a, _ := math.Lgamma(float64(i + 1))
		b, _ := math.Lgamma(float64(n - i + 1))
		sum += math.Exp(ln - a - b + float64(i)*math.Log(p) + float64(n-i)*math.Log1p(-p))
	}
	return
}

// reliability is the Poisson factor for k errors at 95 percent confidence:
// 3.00, 4.74, 6.30 and so on.
func reliability(k int) float64 {
	lo, hi := 0.0, float64(k)*3+20
	for range 80 {
		m := (lo + hi) / 2
		sum := 0.0
		for i := 0; i <= k; i++ {
			g, _ := math.Lgamma(float64(i + 1))
			sum += math.Exp(-m + float64(i)*math.Log(m) - g)
		}
		if sum > .05 {
			lo = m
		} else {
			hi = m
		}
	}
	return hi
}

// Test saves the answer for one voucher.
func (s *Sample) Test(key string, is map[string]string, wrong float64, note string, done bool) error {
	i := slices.IndexFunc(s.Items, func(it Item) bool { return it.Key == key })
	if i < 0 {
		return errors.New("that voucher is not in the sample")
	}
	it := &s.Items[i]
	for c, v := range is {
		if v != "yes" && v != "no" && v != "na" && v != "" || !slices.Contains(s.Checks, c) {
			return errors.New("choose one of the answers")
		}
	}
	if wrong < 0 || money(wrong) > it.Amount {
		return errors.New("the amount not accepted must lie between zero and the cost, " + it.Amount.String())
	}
	if done {
		for _, c := range s.Checks {
			if is[c] == "" {
				return errors.New("answer every question before you mark the voucher as tested")
			}
		}
	}
	it.Is, it.Error, it.Note, it.Done = is, money(wrong), note, done
	return nil
}
