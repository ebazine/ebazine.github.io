package verify

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"

	"crookbook/internal/finance"
	"crookbook/internal/ledger"
)

// Report is a financial report that the partner sent to a donor.
type Report struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	File     string    `json:"file"` // in the case folder
	SHA256   string    `json:"sha256"`
	Project  string    `json:"project"`
	From     string    `json:"from"`
	To       string    `json:"to"`
	Currency string    `json:"currency"` // of the report, empty for that of the books
	Rate     float64   `json:"rate"`     // one unit of the report's currency in that of the books
	Lines    []RepLine `json:"lines"`
	Note     string    `json:"note"`
}

type RepLine struct {
	Name     string   `json:"name"`
	Amount   float64  `json:"amount"`
	Accounts []string `json:"accounts"`
	Note     string   `json:"note"`
}

func (r *Report) Check() error {
	if strings.TrimSpace(r.Name) == "" {
		return errors.New("give the report a name")
	}
	if r.From != "" && r.To != "" && r.From > r.To {
		return errors.New("the report ends before it starts")
	}
	if r.Rate < 0 {
		return errors.New("the exchange rate cannot be below zero")
	}
	if r.Currency != "" && r.Rate == 0 {
		return errors.New("enter the exchange rate that the report uses")
	}
	if len(r.Lines) == 0 {
		return errors.New("the report has no lines")
	}
	on := map[string]string{}
	for i, l := range r.Lines {
		if strings.TrimSpace(l.Name) == "" {
			return fmt.Errorf("line %d has no name", i+1)
		}
		for _, a := range l.Accounts {
			if o, ok := on[a]; ok {
				return fmt.Errorf("the account %s belongs to both %s and %s", a, o, l.Name)
			}
			on[a] = l.Name
		}
	}
	return nil
}

// Compared is one line of a report beside the books.
type Compared struct {
	Name     string   `json:"name"`
	Reported Money    `json:"reported"` // in the currency of the books
	Original Money    `json:"original"` // as the report says
	Books    Money    `json:"books"`
	Diff     Money    `json:"diff"` // reported less books
	Pct      *float64 `json:"pct"`  // of the books
	Accounts []string `json:"accounts"`
	Txns     []int    `json:"txns"`
	Note     string   `json:"note"`
}

type ReportR struct {
	ID       string     `json:"id"`
	Lines    []Compared `json:"lines"`
	Missing  []Compared `json:"missing"` // costs of the project that no line covers
	Reported Money      `json:"reported"`
	Books    Money      `json:"books"` // all costs of the project in the period
	Diff     Money      `json:"diff"`
	Above    Money      `json:"above"` // sum of lines reported above the books
	Overlaps []string   `json:"overlaps"`
}

// Compare puts a report beside the books. Costs count by the date of the
// entry.
func (r *Report) Compare(b *ledger.Books) ReportR {
	out := ReportR{ID: r.ID, Lines: []Compared{}, Missing: []Compared{}, Overlaps: []string{}}
	cl := len(Classes(b)) > 0
	rate := r.Rate
	if r.Currency == "" || rate == 0 {
		rate = 1
	}
	at := map[string]int{}
	for i, l := range r.Lines {
		m := money(l.Amount)
		c := Compared{Name: l.Name, Original: m, Reported: money(l.Amount * rate), Accounts: l.Accounts, Note: l.Note, Txns: []int{}}
		if c.Accounts == nil {
			c.Accounts = []string{}
		}
		out.Lines = append(out.Lines, c)
		out.Reported += c.Reported
		for _, a := range l.Accounts {
			at[a] = i
		}
	}
	miss := map[string]int{}
	for _, t := range b.Txns {
		if t.Voided || !inside(t.Date, r.From, r.To) {
			continue
		}
		for _, l := range t.Lines {
			m := finance.Spends(t, l)
			if m == 0 || cl && r.Project != finance.WholeName && class(l) != r.Project {
				continue
			}
			out.Books += m
			var c *Compared
			if i, ok := at[l.Account]; ok {
				c = &out.Lines[i]
			} else {
				j, ok := miss[l.Account]
				if !ok {
					j = len(out.Missing)
					miss[l.Account] = j
					out.Missing = append(out.Missing, Compared{Name: l.Account, Accounts: []string{l.Account}, Txns: []int{}})
				}
				c = &out.Missing[j]
			}
			c.Books += m
			if !slices.Contains(c.Txns, t.ID) {
				c.Txns = append(c.Txns, t.ID)
			}
		}
	}
	fin := func(c *Compared) {
		if c.Diff = c.Reported - c.Books; c.Books != 0 {
			p := pct(float64(c.Diff), float64(c.Books))
			c.Pct = &p
		}
	}
	for i := range out.Lines {
		fin(&out.Lines[i])
		out.Above += max(out.Lines[i].Diff, 0)
	}
	for i := range out.Missing {
		fin(&out.Missing[i])
	}
	out.Missing = slices.DeleteFunc(out.Missing, func(c Compared) bool { return c.Books == 0 })
	sort.SliceStable(out.Missing, func(i, j int) bool { return out.Missing[i].Books > out.Missing[j].Books })
	out.Diff = out.Reported - out.Books
	return out
}

func class(l ledger.Line) string {
	if l.Class == "" {
		return None
	}
	return l.Class
}

// CompareAll also tells which reports cover the same days for one project.
func (d *Data) CompareAll(b *ledger.Books) []ReportR {
	out := []ReportR{}
	for i := range d.Reports {
		r := &d.Reports[i]
		c := r.Compare(b)
		for j, o := range d.Reports {
			if j != i && o.Project == r.Project && (r.To == "" || o.From <= r.To) && (o.To == "" || r.From <= o.To) {
				c.Overlaps = append(c.Overlaps, o.Name)
			}
		}
		out = append(out, c)
	}
	return out
}

// Layout says where the lines of a report stand in a sheet.
type Layout struct {
	Sheet  int `json:"sheet"`
	Head   int `json:"head"` // rows above the first line
	Name   int `json:"name"`
	Amount int `json:"amount"`
}

var amountWords = []string{"actual", "expenditure", "reported", "spent", "expenses", "utilised", "utilized", "this period", "costs", "cost", "utfall", "amount", "total"}
var nameWords = []string{"budget line", "description", "line", "item", "activity", "category", "cost", "budget", "heading"}

// Guess finds the lines in the sheets of a report.
func Guess(sheets [][][]string) (Layout, error) {
	best, score := Layout{}, 0
	for s, rows := range sheets {
		w := 0
		for _, r := range rows {
			w = max(w, len(r))
		}
		w = min(w, 60)
		num, txt := make([]int, w), make([]int, w)
		for _, r := range rows {
			for i := 0; i < min(len(r), w); i++ {
				c := strings.TrimSpace(r[i])
				if c == "" {
					continue
				}
				if _, ok := ledger.ParseMoney(c); ok {
					num[i]++
				} else {
					txt[i]++
				}
			}
		}
		for h := -1; h < min(len(rows), 40); h++ {
			var head []string
			if h >= 0 {
				head = rows[h]
			}
			word := func(i int, ws []string) int {
				if i >= len(head) {
					return 0
				}
				c := norm(head[i])
				for k, x := range ws {
					if strings.Contains(c, x) {
						return 2 * (len(ws) - k)
					}
				}
				return 0
			}
			for a := range w {
				if num[a] == 0 {
					continue
				}
				wa := word(a, amountWords)
				if h >= 0 && wa == 0 {
					continue
				}
				for n := range w {
					if n == a || txt[n] == 0 || txt[n] <= num[n] {
						continue
					}
					l := Layout{Sheet: s, Head: h + 1, Name: n, Amount: a}
					k := len(Pick(sheets, l))
					if k == 0 {
						continue
					}
					if v := min(k, 40)*2 + 2*wa + word(n, nameWords); v > score {
						best, score = l, v
					}
				}
			}
		}
	}
	if score == 0 {
		return best, errors.New("no table with a name and an amount on each row was found")
	}
	return best, nil
}

var sumRe = regexp.MustCompile(`(?i)^\s*(grand |sub-?\s?|net )?(totals?|sum|summa|balance|surplus|deficit)\b`)

// Pick reads the lines. Rows without an amount and totals are left out.
func Pick(sheets [][][]string, l Layout) (out []RepLine) {
	if l.Sheet < 0 || l.Sheet >= len(sheets) || l.Name < 0 || l.Amount < 0 {
		return
	}
	for i, r := range sheets[l.Sheet] {
		if i < l.Head || l.Name >= len(r) || l.Amount >= len(r) {
			continue
		}
		n := strings.Join(strings.Fields(r[l.Name]), " ")
		m, ok := ledger.ParseMoney(r[l.Amount])
		if n == "" || !ok || m == 0 || sumRe.MatchString(n) {
			continue
		}
		if _, isNum := ledger.ParseMoney(n); isNum {
			continue
		}
		out = append(out, RepLine{Name: n, Amount: m.Float(), Accounts: []string{}})
	}
	return
}

var codeRe = regexp.MustCompile(`^[\d.\-\s·]+`)

// Link suggests accounts for each line: those of the budget line with the
// same name, or else those with a similar name.
func Link(ls []RepLine, project string, s *finance.Setup, b *ledger.Books) {
	used := map[string]bool{}
	for i := range ls {
		for _, bl := range s.Projects[project].Lines {
			if norm(codeRe.ReplaceAllString(bl.Name, "")) != norm(codeRe.ReplaceAllString(ls[i].Name, "")) {
				continue
			}
			acc := bl.Accounts
			if len(acc) == 0 {
				acc = []string{bl.Name}
			}
			for _, a := range acc {
				if !used[a] {
					used[a] = true
					ls[i].Accounts = append(ls[i].Accounts, a)
				}
			}
		}
	}
	stems := func(s string) (out []string) {
		for _, w := range strings.FieldsFunc(strings.ToLower(codeRe.ReplaceAllString(s, "")), func(c rune) bool { return c < 'a' || c > 'z' }) {
			if len(w) >= 4 && w != "cost" && w != "costs" && w != "other" && w != "expenses" {
				out = append(out, w[:min(len(w), 5)])
			}
		}
		return
	}
	for _, a := range Accounts(b, project) {
		if used[a] {
			continue
		}
		best, n := -1, 0
		for i := range ls {
			k := 0
			ln := stems(ls[i].Name)
			for _, w := range stems(a) {
				if slices.Contains(ln, w) {
					k++
				}
			}
			if k > n {
				best, n = i, k
			}
		}
		if best >= 0 {
			ls[best].Accounts = append(ls[best].Accounts, a)
		}
	}
}

// Accounts lists the accounts that hold costs of a project.
func Accounts(b *ledger.Books, project string) []string {
	m := map[string]bool{}
	cl := len(Classes(b)) > 0
	for _, t := range b.Txns {
		if t.Voided {
			continue
		}
		for _, l := range t.Lines {
			if finance.Spends(t, l) != 0 && (!cl || project == "" || project == finance.WholeName || class(l) == project) {
				m[l.Account] = true
			}
		}
	}
	return keys(m)
}
