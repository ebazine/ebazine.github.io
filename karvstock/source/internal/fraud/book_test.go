package fraud_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"karvstock/internal/demo"
	"karvstock/internal/fraud"
	"karvstock/internal/ledger"
)

// These tests need the reader (reader/target/release/qbwread) and the demo
// company files that reader/mkqbw/build.sh makes. They are skipped without.
func readBook(t *testing.T, file string) *ledger.Books {
	reader, _ := filepath.Abs("../../reader/target/release/qbwread")
	if _, err := os.Stat(reader); err != nil {
		t.Skip("the reader is not built")
	}
	dir := filepath.Join(t.TempDir(), "book")
	if out, err := exec.Command(reader, "export", file, dir).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	b := ledger.New()
	if err := b.LoadBook(dir, demo.UTCOffset); err != nil {
		t.Fatal(err)
	}
	return b
}

func config() fraud.Config {
	c := fraud.DefaultConfig()
	c.Limits, c.CashLimit = []float64{5e6}, 500e3
	c.ProjectStart, c.ProjectEnd = "2025-01-01", "2026-05-31"
	n := demo.Notes(true)
	c.Disbursements, c.Watch, c.Announced = n.Sent, n.Watch, n.Announced
	return c
}

func TestCompanyFileGivesTheSameFindings(t *testing.T) {
	b := readBook(t, "../demo/demo.qbw")
	b.Finish()
	r := fraud.Run(b, config(), nil)
	_, exp := demo.Tables(true)
	exp["new-vendor"], exp["inactive-vendor"], exp["uncleared"] = "Sandpath", "Hardwear", "7,450,000"
	exp["book-check"], exp["number-gap"], exp["no-closing"] = "GJ-905", "1 internal number is missing", "no closing date"
	exp["cash-balance"] = "1050 · Petty Cash falls to"
	for test, want := range exp {
		if !slices.ContainsFunc(r.Findings, func(f fraud.Finding) bool {
			return f.Test == test && strings.Contains(f.Title+" "+f.Detail, want)
		}) {
			t.Errorf("%s did not find %q", test, want)
			for _, f := range r.Findings {
				if f.Test == test {
					t.Log("   got:", f.Title, "|", f.Detail)
				}
			}
		}
	}
	// The same books through the exports must lead to the same findings.
	dir := t.TempDir()
	demo.Generate(dir, true)
	e := ledger.New()
	for _, f := range []string{"Journal.xlsx", "Audit Trail.xlsx", "Employee Contact List.csv", "Vendor Contact List.xlsx"} {
		if _, err := e.ReadFile(filepath.Join(dir, f), ""); err != nil {
			t.Fatal(err)
		}
	}
	e.Finish()
	x := fraud.Run(e, config(), nil)
	if len(e.Txns) != len(b.Txns) {
		t.Errorf("%d transactions in the file, %d in the export", len(b.Txns), len(e.Txns))
	}
	if x.Spend != r.Spend {
		t.Errorf("costs differ: %s and %s", r.Spend, x.Spend)
	}
	titles := func(r *fraud.Result) map[string]bool {
		m := map[string]bool{}
		for _, f := range r.Findings {
			m[f.Test+": "+f.Title] = true
		}
		return m
	}
	a, z := titles(r), titles(x)
	for k := range z {
		if !a[k] {
			t.Log("only from the export:", k)
		}
	}
	for k := range a {
		if !z[k] {
			t.Log("only from the file:  ", k)
		}
	}
}

func TestCleanCompanyFileStaysQuiet(t *testing.T) {
	b := readBook(t, "../demo/testdata/clean.qbw")
	b.Finish()
	c := config()
	c.ProjectEnd = "2026-07-31"
	n := demo.Notes(false)
	c.Disbursements, c.Watch, c.Announced = n.Sent, n.Watch, n.Announced
	r := fraud.Run(b, c, nil)
	for _, f := range r.Findings {
		if f.Severity == "high" {
			t.Errorf("false alarm: %s: %s | %s", f.Test, f.Title, f.Detail)
		} else {
			t.Log(f.Severity, f.Test+":", f.Title)
		}
	}
	if !b.Book.Sound() {
		t.Error("a sound file is reported as damaged", b.Book.Integrity.Problems)
	}
}

func TestExportIsComparedWithTheFile(t *testing.T) {
	b := readBook(t, "../demo/demo.qbw")
	dir := t.TempDir()
	demo.Generate(dir, true)
	if _, err := b.ReadFile(filepath.Join(dir, "Journal.xlsx"), ""); err != nil {
		t.Fatal(err)
	}
	b.Finish()
	n := func() (out []string) {
		for _, f := range fraud.Run(b, config(), nil).Findings {
			if f.Test == "export-match" {
				out = append(out, f.Title)
			}
		}
		return
	}
	if got := n(); len(got) != 0 {
		t.Fatal("an honest export is reported:", got)
	}
	i := slices.IndexFunc(b.Exported, func(t *ledger.Txn) bool { return t.Num == "1998" })
	b.Exported = slices.Delete(b.Exported, i, i+1) // removed from the export
	b.Exported[300].Lines[0].Amount *= 2           // changed in the export
	b.Exported[300].Lines[1].Amount *= 2
	got := n()
	if len(got) != 3 || !slices.ContainsFunc(got, func(s string) bool { return strings.Contains(s, "Check 1998") }) {
		t.Fatal(got)
	}
}

func TestAuditWithoutAmountsIsNotCalledClean(t *testing.T) {
	b := readBook(t, "../demo/demo.qbw")
	b.AuditHas = map[string]bool{"time": true, "user": true}
	b.Finish()
	for _, x := range fraud.Run(b, config(), nil).Tests {
		if strings.HasPrefix(x.ID, "changed-") && x.Status != "skipped" {
			t.Error(x.ID, "ran without anything to compare")
		}
	}
}

func TestTimesUseThePartnersZone(t *testing.T) {
	b := readBook(t, "../demo/demo.qbw")
	for _, a := range b.Audit {
		if h := a.Entered.In(time.UTC).Hour(); h < 8 || h > 21 {
			t.Fatal("wrong hour", a.Entered)
		}
	}
}
