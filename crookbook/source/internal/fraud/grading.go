package fraud

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strings"

	"crookbook/internal/ledger"
)

// Grading is the user's own way of saying how serious a finding is. The
// program has none of its own: without a grading no finding has a severity.
//
// It is not the same as Finding.Signal, which says how clearly a sign shows
// in the books. Theories and beasts use the signal, and never the severity.
type Grading struct {
	Levels  []Grade              `json:"levels"` // the most serious first
	All     GradeRule            `json:"all"`
	Areas   map[string]GradeRule `json:"areas"`
	Tests   map[string]GradeRule `json:"tests"`
	Suggest map[string]string    `json:"suggest"` // signal to level, for rules that follow the program
	// The amounts in the rules are in this currency.
	Currency string `json:"currency"`
}

type Grade struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Color   string `json:"color"`
	Serious bool   `json:"serious"` // must be assessed before the report is ready
}

// GradeRule is the rule for one test, for an area or for all tests. An empty
// rule leaves the matter to the wider one.
type GradeRule struct {
	How   string             `json:"how"`   // empty, level, amount, suggest or none
	Level string             `json:"level"` // for level; for amount, what a finding without an amount gets
	At    map[string]float64 `json:"at"`    // for amount: from this amount. The lowest level takes the rest
	Note  string             `json:"note"`
}

// Count is the number of findings on one level.
type Count struct {
	Level string `json:"level"`
	N     int    `json:"n"`
}

var gradeID = regexp.MustCompile(`^[a-z0-9]{1,16}$`)
var gradeColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func cut(s string, n int) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	return strings.TrimSpace(string(r[:min(n, len(r))]))
}

// Clean puts right what a file or a page can get wrong.
func (g *Grading) Clean() error {
	if g == nil {
		return nil
	}
	if len(g.Levels) > 9 {
		return fmt.Errorf("severity can have at most nine levels")
	}
	seen := map[string]bool{"": true}
	for i := range g.Levels {
		l := &g.Levels[i]
		if !gradeID.MatchString(l.ID) || seen[l.ID] {
			return fmt.Errorf("the levels of severity could not be read")
		}
		seen[l.ID] = true
		l.Name = cut(l.Name, 40)
		if !gradeColor.MatchString(l.Color) {
			l.Color = "#5b6472"
		}
	}
	fix := func(r GradeRule) GradeRule {
		if !slices.Contains([]string{"level", "amount", "suggest", "none"}, r.How) {
			r.How = ""
		}
		if !seen[r.Level] {
			r.Level = ""
		}
		for k, v := range r.At {
			if !seen[k] || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
				delete(r.At, k)
			}
		}
		r.Note = cut(r.Note, 200)
		return r
	}
	g.All = fix(g.All)
	for k, r := range g.Areas {
		if !slices.ContainsFunc(Schemes, func(s struct{ ID, Name string }) bool { return s.ID == k }) {
			delete(g.Areas, k)
			continue
		}
		g.Areas[k] = fix(r)
	}
	for k, r := range g.Tests {
		if schemeOf(k) == "" {
			delete(g.Tests, k)
			continue
		}
		g.Tests[k] = fix(r)
	}
	for k, v := range g.Suggest {
		if !seen[v] || k != "high" && k != "medium" && k != "low" {
			delete(g.Suggest, k)
		}
	}
	g.Currency = cut(g.Currency, 12)
	return nil
}

func (g *Grading) Ready() bool { return g != nil && len(g.Levels) > 0 }

func (g *Grading) index(id string) int {
	if g == nil {
		return -1
	}
	return slices.IndexFunc(g.Levels, func(l Grade) bool { return l.ID == id })
}

// LevelOf finds a level, and gives one without a name a number.
func (g *Grading) LevelOf(id string) (Grade, bool) {
	i := g.index(id)
	if i < 0 {
		return Grade{}, false
	}
	l := g.Levels[i]
	if l.Name == "" {
		l.Name = fmt.Sprintf("Level %d", i+1)
	}
	return l, true
}

func (g *Grading) name(id string) string { l, _ := g.LevelOf(id); return l.Name }

// RuleOf finds the rule that counts for a test, and says where it was set:
// test, area or all.
func (g *Grading) RuleOf(test string) (GradeRule, string) {
	if r := g.Tests[test]; r.How != "" {
		return r, "test"
	}
	if r := g.Areas[schemeOf(test)]; r.How != "" {
		return r, "area"
	}
	return g.All, "all"
}

// Problem says why a rule cannot be used. Such a rule gives no severity.
func (g *Grading) Problem(r GradeRule, currency string) string {
	if !g.Ready() {
		return ""
	}
	switch r.How {
	case "level":
		if r.Level == "" {
			return "Choose a level."
		}
	case "amount":
		if g.Currency != "" && g.Currency != currency {
			return fmt.Sprintf("The amounts are in %s, and this case is in %s.", g.Currency, currency)
		}
		last, set, was := math.Inf(1), false, ""
		for _, l := range g.Levels[:len(g.Levels)-1] {
			v, ok := r.At[l.ID]
			if !ok {
				continue
			}
			if v >= last {
				return fmt.Sprintf("%s must start at a lower amount than %s.", g.name(l.ID), was)
			}
			last, set, was = v, true, g.name(l.ID)
		}
		if !set {
			return "Enter at least one amount."
		}
	case "suggest":
		if len(g.Suggest) == 0 {
			return "Say which levels the program's suggestions stand for."
		}
	}
	return ""
}

// Rate gives the level that the rules lead to, and the reason in words.
func (g *Grading) Rate(f Finding, currency string) (level, why string) {
	if !g.Ready() {
		return
	}
	r, _ := g.RuleOf(f.Test)
	if g.Problem(r, currency) != "" {
		return
	}
	switch r.How {
	case "level":
		level = r.Level
	case "amount":
		if f.Amount <= 0 {
			level = r.Level
			break
		}
		level = g.Levels[len(g.Levels)-1].ID
		for _, l := range g.Levels[:len(g.Levels)-1] {
			if v, ok := r.At[l.ID]; ok && float64(f.Amount)/100 >= v {
				level = l.ID
				break
			}
		}
	case "suggest":
		level = g.Suggest[f.Signal]
	}
	if level != "" {
		why = g.Words(r)
	}
	return
}

// Words describes a rule for a reader.
func (g *Grading) Words(r GradeRule) string {
	switch r.How {
	case "level":
		return "Always " + g.name(r.Level)
	case "none":
		return "Not rated"
	case "suggest":
		var p []string
		for _, k := range [][2]string{{"high", "a clear sign"}, {"medium", "a moderate sign"}, {"low", "a faint sign"}} {
			if n := g.name(g.Suggest[k[0]]); n != "" {
				p = append(p, n+" for "+k[1])
			}
		}
		return "As the program suggests: " + strings.Join(p, ", ")
	case "amount":
		var p []string
		for _, l := range g.Levels[:len(g.Levels)-1] {
			if v, ok := r.At[l.ID]; ok {
				p = append(p, fmt.Sprintf("%s from %s %s", g.name(l.ID), g.Currency, strings.TrimSuffix(ledger.Money(math.Round(v*100)).String(), ".00")))
			}
		}
		t := strings.Join(p, ", ") + ", otherwise " + g.name(g.Levels[len(g.Levels)-1].ID)
		if n := g.name(r.Level); n != "" {
			t += ". " + n + " if there is no amount"
		}
		return t
	}
	return "No rule"
}

// Serious tells whether a finding is on a level that the user marked as
// serious. Without such a mark all findings count alike.
func (r *Result) Serious(f Finding) bool {
	g := r.Grading
	if !g.Ready() || !slices.ContainsFunc(g.Levels, func(l Grade) bool { return l.Serious }) {
		return true
	}
	l, _ := g.LevelOf(f.Level)
	return l.Serious
}

// Own is the user's judgement of one finding. It goes before the rules.
type Own struct{ Level, Why string }

// Grade applies the user's rules to the findings, sorts them, and sums up the
// areas and the map. It can be run again without a new look at the books.
func (r *Result) Grade(g *Grading, own func(id string) Own) {
	if !g.Ready() {
		g = nil
	}
	r.Grading = g
	for i := range r.Findings {
		f := &r.Findings[i]
		f.Calc, f.Basis = g.Rate(*f, r.Config.Currency)
		f.Level, f.Own = f.Calc, false
		if own != nil {
			if o := own(f.ID); g.index(o.Level) >= 0 {
				f.Level, f.Own, f.Basis = o.Level, true, strings.TrimSpace(o.Why)
			}
		}
	}
	rank := func(f Finding) int {
		if i := g.index(f.Level); i >= 0 {
			return i
		}
		return 99
	}
	sort.SliceStable(r.Findings, func(i, j int) bool {
		a, b := r.Findings[i], r.Findings[j]
		if x, y := rank(a), rank(b); x != y {
			return x < y
		}
		if a.Amount != b.Amount {
			return a.Amount > b.Amount
		}
		return a.ID < b.ID
	})
	by := map[string][]Finding{}
	for _, f := range r.Findings {
		by[f.Test] = append(by[f.Test], f)
	}
	sum := func(tests []string) (n, serious int, c []Count) {
		m := map[string]int{}
		for _, t := range tests {
			for _, f := range by[t] {
				n++
				m[f.Level]++
				if r.Serious(f) {
					serious++
				}
			}
		}
		c = []Count{}
		if g != nil {
			for _, l := range g.Levels {
				if m[l.ID] > 0 {
					c = append(c, Count{l.ID, m[l.ID]})
				}
			}
		}
		return
	}
	for i := range r.Schemes {
		s := &r.Schemes[i]
		var ts []string
		seen := map[int]bool{}
		s.Amount = 0
		for _, t := range Tests {
			if t.Scheme != s.ID {
				continue
			}
			ts = append(ts, t.ID)
			for _, f := range by[t.ID] {
				if !r.Serious(f) {
					continue
				}
				for _, id := range f.Txns {
					if !seen[id] && id >= 1 && id <= len(r.amounts) {
						seen[id] = true
						s.Amount += r.amounts[id-1]
					}
				}
			}
		}
		s.Findings, s.Serious, s.Counts = sum(ts)
		s.Status = "clear"
		if s.Findings > 0 {
			s.Status = "found"
		} else if s.Run == 0 {
			s.Status = "untested"
		}
	}
	for i := range r.Map {
		m := &r.Map[i]
		m.Findings, m.Serious, m.Counts = sum(m.Tests)
	}
}

// CountText writes the counts of levels, for example 3 High, 1 Low.
func (g *Grading) CountText(c []Count) string {
	var p []string
	for _, v := range c {
		p = append(p, fmt.Sprintf("%d %s", v.N, g.name(v.Level)))
	}
	return strings.Join(p, ", ")
}
