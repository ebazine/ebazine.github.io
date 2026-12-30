package fraud_test

import (
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"crookbook/internal/core"
	"crookbook/internal/demo"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
)

func load(t *testing.T, plant bool) (*fraud.Result, demo.Expect) {
	dir := t.TempDir()
	exp, err := demo.Generate(dir, plant)
	if err != nil {
		t.Fatal(err)
	}
	b := ledger.New()
	fs, _ := os.ReadDir(dir)
	for _, f := range fs {
		im, err := b.ReadFile(filepath.Join(dir, f.Name()), "")
		if err != nil {
			t.Fatal(f.Name(), err)
		}
		t.Logf("%s: %s, %d rows %v", im.File, im.Kind, im.Rows, im.Warnings)
	}
	b.Finish()
	c := fraud.DefaultConfig()
	c.Limits, c.CashLimit = []float64{5e6}, 500e3
	c.ProjectStart, c.ProjectEnd = "2025-01-01", "2026-05-31"
	if !plant {
		c.ProjectEnd = "2026-07-31"
	}
	n := demo.Notes(plant)
	c.Disbursements, c.Watch, c.Announced = n.Sent, n.Watch, n.Announced
	var m *core.Manifest
	if plant {
		m = &core.Manifest{Leads: []core.Lead{{Kind: "file", Value: `D:\private\REAL.QBW`, Status: "missing"}}, Items: []core.Item{{ID: "E0001", Source: `C:\x\photos.dat`, Renamed: true, Category: core.CatCompany}}}
		exp["missing-file"], exp["hidden-file"] = "REAL.QBW", "photos.dat"
	}
	return fraud.Run(b, c, m), exp
}

func TestPlantedProblemsAreFound(t *testing.T) {
	r, exp := load(t, true)
	for test, want := range exp {
		ok := false
		for _, f := range r.Findings {
			ok = ok || (f.Test == test && strings.Contains(f.Title+" "+f.Detail, want))
		}
		if !ok {
			t.Errorf("%s did not find %q", test, want)
			for _, f := range r.Findings {
				if f.Test == test {
					t.Log("   got:", f.Title, "|", f.Detail)
				}
			}
		}
	}
	covered := 0
	for _, x := range r.Tests {
		if exp[x.ID] != "" {
			covered++
		} else {
			t.Logf("no planted case for %s (%s, %s)", x.ID, x.Status, x.Reason)
		}
		t.Logf("%-16s %3d %s", x.ID, x.Count, x.Reason)
	}
	t.Logf("%d tests, %d with a planted case, %d findings, %d txns", len(r.Tests), covered, len(r.Findings), r.Txns)
}

func TestCleanBooksStayQuiet(t *testing.T) {
	r, _ := load(t, false)
	for _, f := range r.Findings {
		if f.Severity == "high" {
			t.Errorf("false alarm: %s: %s | %s", f.Test, f.Title, f.Detail)
		} else {
			t.Logf("%s %s: %s", f.Severity, f.Test, f.Title)
		}
	}
	t.Logf("%d txns, %d findings, MAD %.4f", r.Txns, len(r.Findings), r.MAD)
}

func synth(n int, name func(int) string, amt func(int) int64) *ledger.Books {
	b := ledger.New()
	for i := range n {
		m := ledger.Money(amt(i) * 100)
		b.Txns = append(b.Txns, &ledger.Txn{Type: "Bill", Num: "A" + strings.Repeat("x", i%7), Name: name(i), Date: time.Date(2026, 1, 1+i%300, 0, 0, 0, 0, time.UTC), Lines: []ledger.Line{{Account: "Accounts Payable", Amount: -m}, {Account: "Supplies", Amount: m}}})
	}
	b.Finish()
	return b
}

func has(r *fraud.Result, test string) bool {
	for _, f := range r.Findings {
		if f.Test == test {
			return true
		}
	}
	return false
}

func TestBenfordAndConcentration(t *testing.T) {
	bad := synth(600, func(i int) string { return "V" + string(rune('a'+i%20)) }, func(i int) int64 { return 400000 + int64(i*331) })
	if !has(fraud.Run(bad, fraud.DefaultConfig(), nil), "benford") {
		t.Error("invented amounts not flagged")
	}
	good := synth(3000, func(i int) string { return "V" + string(rune('a'+i%20)) }, func(i int) int64 { return int64(1000 * math.Pow(10, 4*float64(i)/3000)) })
	if has(fraud.Run(good, fraud.DefaultConfig(), nil), "benford") {
		t.Error("natural amounts flagged")
	}
	conc := synth(100, func(i int) string {
		if i%2 == 0 {
			return "Big One"
		}
		return "V" + string(rune('a'+i%20))
	}, func(i int) int64 { return 1000 + int64(i*37) })
	if !has(fraud.Run(conc, fraud.DefaultConfig(), nil), "concentration") {
		t.Error("concentration not flagged")
	}
}

func TestEmptyBooks(t *testing.T) {
	r := fraud.Run(ledger.New(), fraud.DefaultConfig(), nil)
	for _, x := range r.Tests {
		if x.Status == "run" {
			t.Errorf("%s claims to have run on nothing", x.ID)
		}
	}
	for _, s := range r.Schemes {
		if s.Level != "untested" {
			t.Errorf("%s rated %s with no data", s.ID, s.Level)
		}
	}
}
