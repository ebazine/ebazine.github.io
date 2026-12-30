package main

import (
	"testing"

	"crookbook/internal/finance"
	"crookbook/internal/fraud"
	"crookbook/internal/report"
)

// Another rating system can use the same ids for other levels.
func TestJudgementsFollowTheNameOfTheLevel(t *testing.T) {
	was := &finance.Scheme{Levels: []finance.Level{{ID: "l1", Name: "Good"}, {ID: "l2", Name: "Poor"}}, Findings: &fraud.Grading{Levels: []fraud.Grade{{ID: "s1", Name: "High"}, {ID: "s2", Name: "Low"}}}}
	now := &finance.Scheme{Levels: []finance.Level{{ID: "l1", Name: "poor"}, {ID: "l2", Name: "Excellent"}}, Findings: &fraud.Grading{Levels: []fraud.Grade{{ID: "s1", Name: "Low"}, {ID: "s2", Name: "Severe"}}}}
	f := finance.Setup{Scheme: now, Judged: map[string]finance.Verdict{"a": {Level: "l2", Why: "x"}, "b": {Level: "l1", Why: "keep"}, "c": {Level: "l1"}}}
	s := &state{c: &Case{Triage: map[string]report.Triage{"1": {Level: "s2"}, "2": {Level: "s1", LevelWhy: "reason", Status: "open"}, "3": {Status: "explained"}}}}
	s.keepOwn(&f, was)
	if f.Judged["a"].Level != "l1" || f.Judged["b"].Level != "" || f.Judged["b"].Why != "keep" || len(f.Judged) != 2 {
		t.Errorf("%+v", f.Judged)
	}
	if s.c.Triage["1"].Level != "s1" || s.c.Triage["2"].Level != "" || s.c.Triage["2"].LevelWhy != "reason" || s.c.Triage["3"].Status != "explained" {
		t.Errorf("%+v", s.c.Triage)
	}
	s.keepOwn(&f, nil)
	if f.Judged["a"].Level != "" {
		t.Error("a level without a name is kept")
	}
}
