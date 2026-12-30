package finance

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"

	"crookbook/internal/fraud"
)

// Scheme is a rating system that the user makes. The program has none of its
// own: without a scheme nothing is rated.
type Scheme struct {
	Name   string          `json:"name"`
	Levels []Level         `json:"levels"` // the best first
	Rules  map[string]Rule `json:"rules"`  // by measure
	Sum    Sum             `json:"sum"`
	Partly float64         `json:"partly"` // what the answer Partly counts, percent of a Yes

	Findings *fraud.Grading `json:"findings,omitempty"` // severity of fraud findings
}

type Level struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Color  string  `json:"color"`
	Action bool    `json:"action"` // measures on this level need a step in the plan
	Points float64 `json:"points"` // for the average
}

// Rule holds the limits of one measure. A level without a limit is not used
// for the measure. The lowest level takes everything that no limit catches.
type Rule struct {
	Mode   string         `json:"mode"` // more, less, range, or empty for the usual one
	At     map[string]Lim `json:"at"`   // by level
	Weight *float64       `json:"weight"`
	Note   string         `json:"note"` // where the limit comes from
}

type Lim struct {
	From *float64 `json:"from"`
	To   *float64 `json:"to"`
}

// Sum tells how the ratings of measures become the rating of an area.
type Sum struct {
	How     string             `json:"how"`   // empty for none, lowest, average
	Least   int                `json:"least"` // rated measures needed
	At      map[string]float64 `json:"at"`    // lowest average for each level
	Overall bool               `json:"overall"`
}

// Verdict is the user's own judgement of an area. It takes the place of the
// calculated rating, and needs a reason.
type Verdict struct {
	Level string `json:"level"`
	Why   string `json:"why"`
}

type Area struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Level  string  `json:"level"`
	Calc   string  `json:"calc"` // what the rule gives
	Why    string  `json:"why"`  // the user's reason for another level
	Own    bool    `json:"own"`  // set by the user
	Rated  int     `json:"rated"`
	All    int     `json:"all"`
	Counts []Count `json:"counts"`
	Points float64 `json:"points"`
}

type Count struct {
	Level string `json:"level"`
	N     int    `json:"n"`
}

var colorRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
var idRe = regexp.MustCompile(`^[a-z0-9]{1,16}$`)

// Clean puts right what a file or a page can get wrong, so that a scheme can
// always be used.
func (s *Scheme) Clean() error {
	cut := func(v string, n int) string {
		r := []rune(strings.Join(strings.Fields(v), " "))
		return strings.TrimSpace(string(r[:min(n, len(r))]))
	}
	s.Name = cut(s.Name, 80)
	if len(s.Levels) > 9 {
		return fmt.Errorf("a rating system can have at most nine levels")
	}
	seen := map[string]bool{}
	for i := range s.Levels {
		l := &s.Levels[i]
		if !idRe.MatchString(l.ID) || seen[l.ID] {
			return fmt.Errorf("the levels of this rating system could not be read")
		}
		seen[l.ID] = true
		l.Name = cut(l.Name, 40)
		if !colorRe.MatchString(l.Color) {
			l.Color = "#5b6472"
		}
		if bad(l.Points) {
			l.Points = 0
		}
	}
	for id, r := range s.Rules {
		if !slices.ContainsFunc(Measures, func(m Measure) bool { return m.ID == id }) {
			delete(s.Rules, id)
			continue
		}
		if r.Mode != "" && r.Mode != "more" && r.Mode != "less" && r.Mode != "range" {
			r.Mode = ""
		}
		for k := range r.At {
			if !seen[k] {
				delete(r.At, k)
			}
		}
		if r.Weight != nil && (bad(*r.Weight) || *r.Weight < 0) {
			r.Weight = nil
		}
		r.Note = cut(r.Note, 200)
		s.Rules[id] = r
	}
	if s.Sum.How != "lowest" && s.Sum.How != "average" {
		s.Sum.How = ""
	}
	s.Sum.Least = min(max(s.Sum.Least, 1), 50)
	for k := range s.Sum.At {
		if !seen[k] {
			delete(s.Sum.At, k)
		}
	}
	if bad(s.Partly) || s.Partly < 0 || s.Partly > 100 {
		s.Partly = 50
	}
	return s.Findings.Clean()
}

func bad(v float64) bool { return math.IsNaN(v) || math.IsInf(v, 0) }

// Ready tells whether the scheme can rate anything.
func (s *Scheme) Ready() bool { return s != nil && len(s.Levels) >= 2 }

func (s *Scheme) index(id string) int {
	if s == nil {
		return -1
	}
	return slices.IndexFunc(s.Levels, func(l Level) bool { return l.ID == id })
}

// LevelOf finds a level, and gives one without a name a number.
func (s *Scheme) LevelOf(id string) (Level, bool) {
	i := s.index(id)
	if i < 0 {
		return Level{}, false
	}
	l := s.Levels[i]
	if l.Name == "" {
		l.Name = fmt.Sprintf("Level %d", i+1)
	}
	return l, true
}

// Actions gives the levels that the user marked as needing a step, the lowest
// first.
func (s *Scheme) Actions() (out []Level) {
	if !s.Ready() {
		return
	}
	for i := len(s.Levels) - 1; i >= 0; i-- {
		if s.Levels[i].Action {
			l, _ := s.LevelOf(s.Levels[i].ID)
			out = append(out, l)
		}
	}
	return
}

func (s *Scheme) mode(id string) string {
	if m := s.Rules[id].Mode; m != "" {
		return m
	}
	return measure(id).Mode
}

type step struct {
	level    int
	from, to *float64
}

// steps gives the limits that are set, from the best level down. The lowest
// level has none.
func (s *Scheme) steps(id string) (out []step) {
	r, mode := s.Rules[id], s.mode(id)
	for i, l := range s.Levels[:len(s.Levels)-1] {
		a := r.At[l.ID]
		st := step{level: i}
		if mode != "less" {
			st.from = a.From
		}
		if mode != "more" {
			st.to = a.To
		}
		if st.from != nil || st.to != nil {
			out = append(out, st)
		}
	}
	return
}

// Problem says what is wrong with the limits of a measure. A measure with a
// problem is not rated.
func (s *Scheme) Problem(id string) string {
	if !s.Ready() {
		return ""
	}
	name := func(i int) string { l, _ := s.LevelOf(s.Levels[i].ID); return l.Name }
	var p *step
	for _, st := range s.steps(id) {
		if st.from != nil && st.to != nil && *st.from > *st.to {
			return fmt.Sprintf("%s: the first number must not be larger than the second.", name(st.level))
		}
		if p != nil {
			switch s.mode(id) {
			case "more":
				if *st.from >= *p.from {
					return fmt.Sprintf("%s must start at a lower number than %s.", name(st.level), name(p.level))
				}
			case "less":
				if *st.to <= *p.to {
					return fmt.Sprintf("%s must reach a higher number than %s.", name(st.level), name(p.level))
				}
			default:
				lower := st.from == nil || p.from != nil && *st.from <= *p.from
				upper := st.to == nil || p.to != nil && *st.to >= *p.to
				if !lower || !upper {
					return fmt.Sprintf("The range of %s must include that of %s.", name(st.level), name(p.level))
				}
			}
		}
		q := st
		p = &q
	}
	return ""
}

// SumProblem does the same for the rule that sums up areas.
func (s *Scheme) SumProblem() string {
	if !s.Ready() || s.Sum.How != "average" {
		return ""
	}
	for i := 1; i < len(s.Levels); i++ {
		if s.Levels[i].Points >= s.Levels[i-1].Points {
			return "Give each level fewer points than the one above it."
		}
	}
	last, set := math.Inf(1), false
	for _, l := range s.Levels[:len(s.Levels)-1] {
		if v, ok := s.Sum.At[l.ID]; ok {
			if v >= last {
				return "The lowest average must fall from level to level."
			}
			last, set = v, true
		}
	}
	if !set {
		return "Enter the lowest average for at least one level."
	}
	return ""
}

// Rate gives the level of a value, or nothing.
func (s *Scheme) Rate(id string, v *float64) string {
	if v == nil || !s.Ready() || s.Problem(id) != "" {
		return ""
	}
	l := s.steps(id)
	if len(l) == 0 {
		return ""
	}
	for _, st := range l {
		if (st.from == nil || *v >= *st.from) && (st.to == nil || *v <= *st.to) {
			return s.Levels[st.level].ID
		}
	}
	return s.Levels[len(s.Levels)-1].ID
}

// Words writes the limits of a measure for a reader.
func (s *Scheme) Words(id string) string {
	if !s.Ready() || s.Problem(id) != "" {
		return ""
	}
	l := s.steps(id)
	if len(l) == 0 {
		return ""
	}
	u := measure(id).Unit
	var out []string
	for _, st := range l {
		n, _ := s.LevelOf(s.Levels[st.level].ID)
		switch {
		case st.from != nil && st.to != nil:
			out = append(out, fmt.Sprintf("%s from %s to %s", n.Name, Num(*st.from), WithUnit(*st.to, u)))
		case st.from != nil:
			out = append(out, fmt.Sprintf("%s from %s", n.Name, WithUnit(*st.from, u)))
		default:
			out = append(out, fmt.Sprintf("%s up to %s", n.Name, WithUnit(*st.to, u)))
		}
	}
	n, _ := s.LevelOf(s.Levels[len(s.Levels)-1].ID)
	return strings.Join(out, ", ") + ", otherwise " + n.Name
}

func (s *Scheme) weight(id string) float64 {
	if w := s.Rules[id].Weight; w != nil {
		return *w
	}
	return 1
}

// area sums up measures by the user's rule, and lets the user's own judgement
// take its place.
func (s *Scheme) area(id, name string, l []Rated, own map[string]Verdict) Area {
	a := Area{ID: id, Name: name, All: len(l), Counts: []Count{}}
	if !s.Ready() {
		return a
	}
	n := make([]int, len(s.Levels))
	low, used, pts, wt := -1, 0, 0.0, 0.0
	for _, m := range l {
		i := s.index(m.Level)
		if i < 0 {
			continue
		}
		a.Rated++
		n[i]++
		if w := s.weight(m.ID); w > 0 {
			used++
			low = max(low, i)
			pts += w * s.Levels[i].Points
			wt += w
		}
	}
	for i, c := range n {
		if c > 0 {
			a.Counts = append(a.Counts, Count{s.Levels[i].ID, c})
		}
	}
	if used >= max(1, s.Sum.Least) {
		switch {
		case s.Sum.How == "lowest":
			a.Calc = s.Levels[low].ID
		case s.Sum.How == "average" && s.SumProblem() == "":
			// Rounded as it is shown, like the measures.
			a.Points = math.Round(pts/wt*100) / 100
			a.Calc = s.Levels[len(s.Levels)-1].ID
			for _, v := range s.Levels[:len(s.Levels)-1] {
				if at, ok := s.Sum.At[v.ID]; ok && a.Points >= at {
					a.Calc = v.ID
					break
				}
			}
		}
	}
	a.Level = a.Calc
	if v := own[id]; s.index(v.Level) >= 0 {
		a.Level, a.Own, a.Why = v.Level, true, strings.TrimSpace(v.Why)
	}
	return a
}

// SumWords describes the rule for areas in a sentence.
func (s *Scheme) SumWords() string {
	if !s.Ready() || s.SumProblem() != "" {
		return ""
	}
	need := ""
	if s.Sum.Least > 1 {
		need = fmt.Sprintf(" At least %d measures must be rated.", s.Sum.Least)
	}
	switch s.Sum.How {
	case "lowest":
		return "An area gets the lowest rating that any of its measures has." + need
	case "average":
		var p, at []string
		for i, l := range s.Levels {
			v, _ := s.LevelOf(l.ID)
			p = append(p, fmt.Sprintf("%s %s", v.Name, Num(l.Points)))
			if m, ok := s.Sum.At[l.ID]; ok && i < len(s.Levels)-1 {
				at = append(at, fmt.Sprintf("%s from %s", v.Name, Num(m)))
			}
		}
		n, _ := s.LevelOf(s.Levels[len(s.Levels)-1].ID)
		t := "An area gets the average of its measures in points: " + strings.Join(p, ", ") + ". The average gives " + strings.Join(at, ", ") + ", otherwise " + n.Name + "." + need
		if slices.ContainsFunc(Measures, func(m Measure) bool { return s.weight(m.ID) != 1 }) {
			t += " Some measures count more or less than others."
		}
		return t
	}
	return "Areas are not rated by calculation."
}

// Apply rates a finished analysis. It can be run again after a change of the
// scheme without going through the books.
func (r *Result) Apply(s *Scheme, own map[string]Verdict) {
	if !s.Ready() {
		s = nil
	}
	rateAll := func(l []Rated) {
		for i := range l {
			l[i].Level, l[i].Limits = "", ""
			if s != nil {
				l[i].Level, l[i].Limits = s.Rate(l[i].ID, l[i].V), s.Words(l[i].ID)
			}
		}
	}
	rateAll(r.Health)
	rateAll(r.Scores)
	partly := 50.0
	if s != nil {
		partly = s.Partly
	}
	var all, visits []Rated
	for i := range r.Check {
		c := &r.Check[i]
		c.Level, c.V = "", nil
		if c.Answered > 0 {
			v := round1((100*float64(c.Yes) + partly*float64(c.Partly)) / float64(c.Answered))
			c.V = &v
		}
		if s != nil {
			c.Level = s.Rate("visit", c.V)
		}
		visits = append(visits, Rated{ID: "visit", Level: c.Level})
	}
	r.Areas = []Area{}
	if r.From != "" {
		r.Areas = append(r.Areas, s.area("health", aHealth, r.Health, own))
		for _, n := range AreaNames {
			var l []Rated
			for _, m := range r.Scores {
				if m.Area == n {
					l = append(l, m)
				}
			}
			r.Areas = append(r.Areas, s.area(n, n, l, own))
		}
	}
	for i, c := range r.Check {
		// A set of questions has one measure. Its rating is that of the area.
		a := s.area("visit:"+c.Name, c.Name, nil, own)
		a.All, a.Calc = 1, c.Level
		if c.Level != "" {
			a.Rated = 1
		}
		if !a.Own {
			a.Level = c.Level
		}
		r.Check[i].Level = a.Level
		r.Areas = append(r.Areas, a)
	}
	for i := range r.Projects {
		p := &r.Projects[i]
		rateAll(p.Measures)
		p.Area = s.area("project:"+p.Name, p.Name, p.Measures, own)
		for k := range p.Lines {
			l := &p.Lines[k]
			l.Level = ""
			if s == nil || l.Budget <= 0 {
				continue
			}
			low := -1
			for id, v := range map[string]*float64{"l_used": l.Used, "l_gap": l.Gap} {
				low = max(low, s.index(s.Rate(id, v)))
			}
			if low >= 0 {
				l.Level = s.Levels[low].ID
			}
		}
	}
	if r.From != "" && s != nil {
		all = append(append(append(all, r.Health...), r.Scores...), visits...)
		o := s.area("overall", "The organisation as a whole", all, own)
		if !s.Sum.Overall {
			o.Calc = ""
			if !o.Own {
				o.Level = ""
			}
		}
		r.Areas = append(r.Areas, o)
	}
}

// Any tells whether anything at all has a rating.
func (r *Result) Any() bool {
	return slices.ContainsFunc(r.Areas, func(a Area) bool { return a.Level != "" || a.Rated > 0 }) || slices.ContainsFunc(r.Projects, func(p ProjectR) bool { return p.Area.Level != "" || p.Area.Rated > 0 })
}
