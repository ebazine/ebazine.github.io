package fraud_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"crookbook/internal/demo"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
)

func demoResult(t *testing.T) *fraud.Result {
	t.Helper()
	dir := t.TempDir()
	if _, err := demo.Generate(dir, true); err != nil {
		t.Fatal(err)
	}
	b := ledger.New()
	fs, _ := os.ReadDir(dir)
	for _, f := range fs {
		if _, err := b.ReadFile(filepath.Join(dir, f.Name()), ""); err != nil {
			t.Fatal(err)
		}
	}
	b.Finish()
	return fraud.Run(b, fraud.DefaultConfig(), nil)
}

func levels() []fraud.Grade {
	return []fraud.Grade{{ID: "a", Name: "Grave", Serious: true}, {ID: "b", Name: "Real"}, {ID: "c", Name: "Minor"}}
}

func TestNoSeverityWithoutRules(t *testing.T) {
	r := demoResult(t)
	if len(r.Findings) < 20 {
		t.Fatal("too few findings to test with")
	}
	for i, f := range r.Findings {
		if f.Level != "" || f.Calc != "" || f.Basis != "" || !r.Serious(f) {
			t.Fatalf("severity without rules: %+v", f)
		}
		if i > 0 && f.Amount > r.Findings[i-1].Amount {
			t.Fatal("findings are not listed by amount")
		}
	}
	// Levels alone rate nothing.
	r.Grade(&fraud.Grading{Levels: levels()}, nil)
	for _, f := range r.Findings {
		if f.Level != "" || r.Serious(f) {
			t.Fatalf("levels without rules rate %+v", f)
		}
	}
}

func TestRules(t *testing.T) {
	r := demoResult(t)
	before, _ := json.Marshal(r.Cases)
	n := len(r.Findings)
	g := &fraud.Grading{Levels: levels(), Currency: "RWF",
		All:   fraud.GradeRule{How: "amount", At: map[string]float64{"a": 10e6, "b": 1e6}, Level: "b"},
		Areas: map[string]fraud.GradeRule{"payroll": {How: "level", Level: "a"}, "patterns": {How: "none"}},
		Tests: map[string]fraud.GradeRule{"statutory": {How: "level", Level: "c"}}}
	if err := g.Clean(); err != nil {
		t.Fatal(err)
	}
	own := r.Findings[len(r.Findings)-1].ID
	r.Grade(g, func(id string) fraud.Own {
		if id == own {
			return fraud.Own{Level: "a", Why: " Seen on site "}
		}
		return fraud.Own{Level: "gone"}
	})
	area := map[string]string{}
	for _, x := range fraud.Tests {
		area[x.ID] = x.Scheme
	}
	rank, last, count := map[string]int{"a": 0, "b": 1, "c": 2, "": 9}, 0, 0
	kinds := map[string]bool{}
	for _, f := range r.Findings {
		want := "c"
		switch {
		case f.Test == "statutory":
		case area[f.Test] == "payroll":
			want = "a"
		case area[f.Test] == "patterns":
			want = ""
		case f.Amount >= 10e8:
			want = "a"
		case f.Amount >= 1e8 || f.Amount == 0:
			want = "b"
		}
		if f.Calc != want {
			t.Errorf("%s with %s is %q, want %q", f.Test, f.Amount, f.Calc, want)
		}
		kinds[want] = true
		if f.ID == own {
			if f.Level != "a" || !f.Own || f.Basis != "Seen on site" {
				t.Errorf("own severity: %+v", f)
			}
		} else if f.Level != f.Calc || f.Own {
			t.Errorf("an unknown level is used: %+v", f)
		}
		if rank[f.Level] < last {
			t.Error("findings are not listed by severity")
		}
		last = rank[f.Level]
		if r.Serious(f) != (f.Level == "a") {
			t.Error("serious is wrong for", f.Level)
		}
		if f.Level == "a" {
			count++
		}
	}
	if len(kinds) != 4 {
		t.Error("the demo does not reach every kind of rule:", kinds)
	}
	total, serious := 0, 0
	for _, s := range r.Schemes {
		total, serious = total+s.Findings, serious+s.Serious
	}
	if total != n || serious != count {
		t.Errorf("areas add up to %d and %d, want %d and %d", total, serious, n, count)
	}
	// Theories must not move with the severity.
	if after, _ := json.Marshal(r.Cases); string(before) != string(after) {
		t.Error("theories changed with the severity")
	}
	if w := g.Words(g.All); w != "Grave from RWF 10,000,000, Real from RWF 1,000,000, otherwise Minor. Real if there is no amount" {
		t.Error(w)
	}
	// Taking the rules away takes the severity away.
	r.Grade(nil, func(string) fraud.Own { return fraud.Own{Level: "a"} })
	for _, f := range r.Findings {
		if f.Level != "" || f.Own {
			t.Fatal("severity is left after the rules are gone")
		}
	}
}

func TestSuggestion(t *testing.T) {
	r := demoResult(t)
	g := &fraud.Grading{Levels: levels(), All: fraud.GradeRule{How: "suggest"}, Suggest: map[string]string{"high": "a", "medium": "b"}}
	r.Grade(g, nil)
	for _, f := range r.Findings {
		if want := map[string]string{"high": "a", "medium": "b"}[f.Signal]; f.Level != want {
			t.Errorf("%s gives %q", f.Signal, f.Level)
		}
	}
}

func TestRulesThatCannotWork(t *testing.T) {
	g := &fraud.Grading{Levels: levels(), Currency: "SEK"}
	bad := func(r fraud.GradeRule, cur, word string) {
		t.Helper()
		if p := g.Problem(r, cur); !strings.Contains(p, word) {
			t.Errorf("%+v: %q", r, p)
		}
		g.All = r
		if l, _ := g.Rate(fraud.Finding{Test: "statutory", Signal: "high", Amount: 5e9}, cur); l != "" {
			t.Errorf("%+v is used", r)
		}
	}
	at := map[string]float64{"a": 100, "b": 50}
	bad(fraud.GradeRule{How: "amount", At: at}, "RWF", "SEK")
	bad(fraud.GradeRule{How: "amount", At: map[string]float64{"a": 50, "b": 50}}, "SEK", "lower amount")
	bad(fraud.GradeRule{How: "amount"}, "SEK", "at least one")
	bad(fraud.GradeRule{How: "level"}, "SEK", "Choose")
	bad(fraud.GradeRule{How: "suggest"}, "SEK", "suggestions")
	g.All = fraud.GradeRule{How: "amount", At: at}
	if l, _ := g.Rate(fraud.Finding{Test: "statutory", Amount: 10000}, "SEK"); l != "a" {
		t.Error("an amount on the limit:", l)
	}
	if l, _ := g.Rate(fraud.Finding{Test: "statutory", Amount: 9999}, "SEK"); l != "b" {
		t.Error("an amount below the limit:", l)
	}
	g = &fraud.Grading{Levels: []fraud.Grade{{ID: "a", Color: "red"}}, All: fraud.GradeRule{How: "odd", Level: "zz", At: map[string]float64{"zz": 1, "a": -4}}, Areas: map[string]fraud.GradeRule{"nothing": {}}, Tests: map[string]fraud.GradeRule{"nothing": {}}, Suggest: map[string]string{"high": "zz", "odd": "a"}}
	if err := g.Clean(); err != nil || g.Levels[0].Color != "#5b6472" || g.All.How != "" || g.All.Level != "" || len(g.All.At)+len(g.Areas)+len(g.Tests)+len(g.Suggest) != 0 {
		t.Errorf("%v %+v", err, g)
	}
	if (&fraud.Grading{Levels: []fraud.Grade{{ID: "a"}, {ID: "a"}}}).Clean() == nil {
		t.Error("two levels with one id are accepted")
	}
	var none *fraud.Grading
	if none.Clean() != nil || none.Ready() || none.CountText(nil) != "" {
		t.Error("no rules must be fine")
	}
}
