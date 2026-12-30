package finance_test

import (
	"encoding/json"
	"strings"
	"testing"

	"crookbook/internal/finance"
)

func f(v float64) *float64 { return &v }

type at = map[string]finance.Lim

func scheme() *finance.Scheme {
	return &finance.Scheme{Name: "Mine", Partly: 50,
		Levels: []finance.Level{{ID: "a", Name: "Solid", Points: 3}, {ID: "b", Name: "Watch", Points: 2}, {ID: "c", Name: "Act", Action: true, Points: 1}},
		Rules: map[string]finance.Rule{
			"cash":   {At: at{"a": {From: f(6)}, "b": {From: f(.2)}}},
			"cover":  {At: at{"a": {From: f(15.5)}}}, // the middle level is not used
			"result": {At: at{"a": {From: f(0), To: f(2)}, "b": {From: f(-10), To: f(3)}}},
			"own":    {Mode: "less", At: at{"a": {To: f(9.1)}, "b": {To: f(20)}}},
			"visit":  {At: at{"a": {From: f(80)}, "b": {From: f(50)}}},
			"p_end":  {At: at{"a": {From: f(90), To: f(105)}}},
			"l_used": {At: at{"a": {To: f(100)}}},
		}}
}

func area(r *finance.Result, id string) finance.Area {
	for _, a := range r.Areas {
		if a.ID == id {
			return a
		}
	}
	return finance.Area{}
}

func run(s *finance.Scheme, own map[string]finance.Verdict) *finance.Result {
	v := finance.DefaultSetup()
	v.Scheme, v.Judged = s, own
	v.Projects = map[string]finance.Project{"Water": {Start: "2026-01-01", End: "2027-06-30", Lines: []finance.Line{{"Pay", 1000, []string{"Salaries"}}, {"Materials", 40, []string{"Training materials"}}, {"Travel", 200, nil}}}}
	v.Answers = map[string]finance.Answer{"p1": {Is: "yes"}, "p2": {Is: "partly"}, "p3": {Is: "partly"}, "c1": {Is: "no"}}
	return finance.Run(small(), v, "RWF", 10, "", "")
}

func TestLimits(t *testing.T) {
	r := run(scheme(), nil)
	// 0.2 months, exactly on the limit as shown. 15.4%. 3%. 9.1%.
	for id, want := range map[string]string{"cash": "b", "cover": "c", "result": "b", "own": "a", "current": "", "dependency": ""} {
		if h := get(r.Health, id); h.Level != want {
			t.Errorf("%s with %s is %q, want %q. %s", id, h.Value, h.Level, want, h.Limits)
		}
	}
	if w := get(r.Health, "result").Limits; w != "Solid from 0 to 2%, Watch from -10 to 3%, otherwise Act" {
		t.Error(w)
	}
	if w := get(r.Health, "cash").Limits; w != "Solid from 6 months, Watch from 0.2 months, otherwise Act" {
		t.Error(w)
	}
	// One yes and two partly are 66.7%. One no is 0%.
	if r.Check[0].Level != "b" || r.Check[3].Level != "c" || r.Check[1].Level != "" {
		t.Error("answers", r.Check[0].Level, r.Check[3].Level, r.Check[1].Level)
	}
	p := r.Projects[0]
	if p.Measures[0].ID != "p_end" || p.Measures[0].Level != "c" || p.Area.Level != "" || p.Area.Rated != 1 {
		t.Errorf("%+v", p.Area)
	}
	if p.Lines[0].Level != "a" || p.Lines[1].Level != "c" || p.Lines[3].Level != "" || !p.Lines[3].Unplanned {
		t.Errorf("%+v", p.Lines)
	}
	// No rule for areas means no rating of areas.
	if a := area(r, "health"); a.Level != "" || a.Rated != 4 || len(a.Counts) != 3 {
		t.Errorf("%+v", a)
	}
	for _, a := range r.Advice(scheme()) {
		if a.Level != "c" && a.Value != "No" && a.Value != "Partly" {
			t.Errorf("a step without need: %+v", a)
		}
	}
}

func TestAreas(t *testing.T) {
	s := scheme()
	s.Sum = finance.Sum{How: "lowest", Least: 1}
	if a := area(run(s, nil), "health"); a.Level != "c" {
		t.Errorf("lowest: %+v", a)
	}
	s.Sum.Least = 5
	if a := area(run(s, nil), "health"); a.Level != "" {
		t.Errorf("too few measures: %+v", a)
	}
	// Watch 2, Act 1, Watch 2, Solid 3 with weights 1, 0, 1, 2: (2+2+6)/4 = 2.5.
	s.Sum = finance.Sum{How: "average", Least: 1, At: map[string]float64{"a": 2.5, "b": 1.5}, Overall: true}
	for id, w := range map[string]float64{"cover": 0, "own": 2} {
		v := s.Rules[id]
		v.Weight = f(w)
		s.Rules[id] = v
	}
	r := run(s, nil)
	if a := area(r, "health"); a.Points != 2.5 || a.Level != "a" {
		t.Errorf("average: %+v", a)
	}
	// Together with visits at 2 and 1: (10+3)/6 = 2.17.
	if a := area(r, "overall"); a.Points != 2.17 || a.Level != "b" {
		t.Errorf("overall: %+v", a)
	}
	if w := s.SumWords(); !strings.Contains(w, "Solid from 2.5, Watch from 1.5, otherwise Act") || !strings.Contains(w, "count more or less") {
		t.Error(w)
	}
	r = run(s, map[string]finance.Verdict{"health": {Level: "c", Why: "One donor"}, "project:Water": {Level: "a"}, "visit:Reports": {Level: "b"}, "Operations": {Level: "gone"}})
	if a := area(r, "health"); a.Level != "c" || a.Calc != "a" || !a.Own || a.Why != "One donor" {
		t.Errorf("own judgement: %+v", a)
	}
	if r.Projects[0].Area.Level != "a" || r.Check[2].Level != "b" || area(r, "Operations").Own {
		t.Error("own judgement of a project or of answers")
	}
}

func TestLimitsThatCannotWork(t *testing.T) {
	for id, a := range map[string]at{
		"cash":   {"a": {From: f(1)}, "b": {From: f(3)}},
		"own":    {"a": {From: f(5), To: f(20)}, "b": {From: f(5)}}, // more is best: equal limits
		"misc":   {"a": {To: f(8)}, "b": {To: f(3)}},
		"result": {"a": {From: f(0), To: f(25)}, "b": {From: f(5), To: f(30)}},
		"p_end":  {"a": {From: f(105), To: f(90)}},
	} {
		s := scheme()
		s.Rules[id] = finance.Rule{At: a}
		if s.Problem(id) == "" || s.Rate(id, f(2)) != "" || s.Words(id) != "" {
			t.Errorf("%s is used with impossible limits", id)
		} else {
			t.Log(s.Problem(id))
		}
	}
	s := scheme()
	s.Sum = finance.Sum{How: "average", At: map[string]float64{"a": 1, "b": 2}}
	if s.SumProblem() == "" || area(run(s, nil), "health").Level != "" {
		t.Error("an average with falling limits is used")
	}
	// Open ranges.
	s.Rules["p_gap"] = finance.Rule{At: at{"a": {To: f(5)}, "b": {To: f(15)}}}
	if s.Problem("p_gap") != "" || s.Rate("p_gap", f(-90)) != "a" || s.Rate("p_gap", f(15)) != "b" || s.Rate("p_gap", f(15.1)) != "c" {
		t.Error("open range", s.Problem("p_gap"))
	}
}

func TestSchemeFiles(t *testing.T) {
	s := &finance.Scheme{}
	if err := json.Unmarshal([]byte(`{"name":"  A   b ","levels":[{"id":"a","name":"x","color":"red;}"},{"id":"b"}],"rules":{"cash":{"mode":"odd","at":{"a":{"from":1},"zz":{"from":2}},"weight":-4},"nothing":{}},"sum":{"how":"magic","least":-2,"at":{"q":1}},"partly":900}`), s); err != nil {
		t.Fatal(err)
	}
	if err := s.Clean(); err != nil {
		t.Fatal(err)
	}
	if s.Name != "A b" || s.Levels[0].Color != "#5b6472" || len(s.Rules) != 1 || len(s.Rules["cash"].At) != 1 || s.Rules["cash"].Weight != nil || s.Rules["cash"].Mode != "" || s.Sum.How != "" || s.Sum.Least != 1 || s.Partly != 50 {
		t.Errorf("%+v", s)
	}
	if l, _ := s.LevelOf("b"); l.Name != "Level 2" {
		t.Error(l)
	}
	for _, bad := range []string{`{"levels":[{"id":"a"},{"id":"a"}]}`, `{"levels":[{"id":"<b>"}]}`} {
		v := &finance.Scheme{}
		json.Unmarshal([]byte(bad), v)
		if v.Clean() == nil {
			t.Error("accepted", bad)
		}
	}
	var none *finance.Scheme
	if none.Ready() || len(none.Actions()) != 0 || none.SumWords() != "" || none.Rate("cash", f(1)) != "" {
		t.Error("no scheme must rate nothing")
	}
}
