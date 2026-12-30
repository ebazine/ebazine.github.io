package report_test

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"crookbook/internal/core"
	"crookbook/internal/demo"
	"crookbook/internal/finance"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
	"crookbook/internal/report"
)

func input(t *testing.T) report.Input {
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
	c := fraud.DefaultConfig()
	c.Limits, c.CashLimit, c.ProjectStart, c.ProjectEnd = []float64{5e6}, 500e3, "2025-01-01", "2026-05-31"
	n := demo.Notes(true)
	c.Disbursements, c.Watch, c.Announced = n.Sent, n.Watch, n.Announced
	in := report.Input{Case: "Test", Partner: "Tamarind", Examiner: "Åsa Őrsi", Demo: true, Books: b, Result: fraud.Run(b, c, nil), Triage: map[string]report.Triage{}, Form: report.DefaultForm()}
	in.Form.Number = "CB-1"
	return in
}

func write(t *testing.T, kind string, in report.Input) (string, []byte) {
	var b bytes.Buffer
	if err := report.Write(&b, kind, in); err != nil {
		t.Fatal(kind, err)
	}
	if _, err := exec.LookPath("pdftotext"); err != nil {
		t.Skip("pdftotext is not installed")
	}
	c := exec.Command("pdftotext", "-layout", "-", "-")
	c.Stdin = bytes.NewReader(b.Bytes())
	out, err := c.CombinedOutput()
	if err != nil {
		t.Fatal(kind, err, string(out))
	}
	return string(out), b.Bytes()
}

func first(in report.Input, test string) fraud.Finding {
	for _, f := range in.Result.Findings {
		if f.Test == test {
			return f
		}
	}
	panic(test)
}

func TestReportsHoldWhatTheExaminerWrote(t *testing.T) {
	in := input(t)
	a, b := first(in, "loans"), first(in, "cheque-gap")
	in.Triage[a.ID] = report.Triage{Status: "confirmed", Note: "NOTE-ONE", Reply: "REPLY-ONE", Papers: "PAPER-ONE", Amount: 24_000_000_00}
	in.Triage[b.ID] = report.Triage{Status: "explained", Note: "NOTE-TWO"}
	in.Form.Conclusion, in.Form.Mandate, in.Form.Advice = "CONCLUSION-X", "MANDATE-X", "ADVICE-X; WHO-X; 1 May"
	s, _ := write(t, "full", in)
	for _, w := range []string{"NOTE-ONE", "REPLY-ONE", "PAPER-ONE", "NOTE-TWO", "CONCLUSION-X", "MANDATE-X", "ADVICE-X", "WHO-X", "24,000,000", "Åsa Őrsi", "Draft. Not for distribution", "Appendix D"} {
		if !strings.Contains(s, w) {
			t.Error("the report lacks", w)
		}
	}
	in.Form.Final = true
	if s, _ = write(t, "full", in); strings.Contains(s, "Draft. Not for distribution") {
		t.Error("a final report is marked as a draft")
	}
	if !strings.Contains(s, "Open points when this report was saved") {
		t.Error("a final report hides what is missing")
	}
	s, _ = write(t, "summary", in)
	if !strings.Contains(s, "CONCLUSION-X") || !strings.Contains(s, "24,000,000") {
		t.Error("the summary lacks the conclusion or the amount")
	}
}

func TestHiddenNamesDoNotLeak(t *testing.T) {
	in := input(t)
	for i, f := range in.Result.Findings {
		in.Triage[f.ID] = report.Triage{Status: []string{"confirmed", "followup", "explained"}[i%3], Note: "Seen with CLAIRE INGRAM and Munro, David.", Papers: "x"}
	}
	for _, c := range in.Result.Cases {
		in.Triage[c.ID] = report.Triage{Status: "followup"}
	}
	in.Form.HideNames = true
	in.Exhibits = []report.Exhibit{{No: 1, Finding: in.Result.Findings[0].ID, Name: "a.jpg", File: "a.jpg", SHA256: core.Sum(demo.Exhibits()[0].Data)}}
	in.Open = func(string) ([]byte, error) { return demo.Exhibits()[0].Data, nil }
	_, key := report.Codes(in)
	if len(key) < 9 {
		t.Fatal("too few names", key)
	}
	for _, k := range []string{"full", "summary", "evidence"} {
		s, raw := write(t, k, in)
		flat := strings.ToLower(strings.Join(strings.Fields(s), " "))
		for _, n := range key {
			if strings.Contains(flat, strings.ToLower(n[0])) {
				t.Errorf("%s shows %s", k, n[0])
			}
		}
		if bytes.Contains(raw, demo.Exhibits()[0].Data) {
			t.Error("a picture with names is in the report")
		}
	}
}

func TestTheRequestDoesNotTellTheReason(t *testing.T) {
	in := input(t)
	f := first(in, "vendor-staff")
	in.Triage[f.ID] = report.Triage{Status: "followup", Note: "SECRET"}
	in.Sample = []int{5, 9, 40}
	s, raw := write(t, "request", in)
	if bytes.Contains(raw, []byte(hex16("Crookbook"))) {
		t.Error("the file properties of the request name the program")
	}
	low := strings.ToLower(s)
	for _, w := range []string{"fraud", "suspic", "indicator", "secret", "finding", "theor", "shell", "corrupt", "draft", "confidential", "crookbook", "bestiary", "beast", "cuckoo"} {
		if strings.Contains(low, w) {
			t.Errorf("the request says %q", w)
		}
	}
	if got, want := len(report.Requested(in)), len(f.Txns)+3; got != want {
		t.Errorf("%d entries, want %d", got, want)
	}
}

func TestAChangedExhibitStopsTheReport(t *testing.T) {
	in := input(t)
	in.Exhibits = []report.Exhibit{{No: 1, Finding: in.Result.Findings[0].ID, Name: "a.jpg", File: "a.jpg", SHA256: core.Sum([]byte("other"))}}
	in.Open = func(string) ([]byte, error) { return demo.Exhibits()[0].Data, nil }
	var b bytes.Buffer
	if err := report.Write(&b, "full", in); err == nil || !strings.Contains(err.Error(), "changed") {
		t.Error("a changed exhibit was printed", err)
	}
}

func TestGapsAreFound(t *testing.T) {
	in := input(t)
	f := first(in, "loans")
	in.Triage[f.ID] = report.Triage{Status: "confirmed"}
	must := 0
	for _, g := range report.Gaps(in) {
		if g.Must {
			must++
		}
	}
	if must != 5 { // no paper, no note, mandate, scope, conclusion
		t.Errorf("%d gaps: %+v", must, report.Gaps(in))
	}
	// Nothing assessed at all is a gap that must be closed.
	in.Triage = map[string]report.Triage{}
	ok := false
	for _, g := range report.Gaps(in) {
		ok = ok || g.Must && strings.Contains(g.Text, "not been assessed")
	}
	if !ok {
		t.Error("a report without any assessment is not stopped")
	}
}

func TestOddTextDoesNotBreakTheLayout(t *testing.T) {
	in := input(t)
	f := first(in, "loans")
	in.Triage[f.ID] = report.Triage{Status: "confirmed", Note: strings.Repeat("x", 4000) + "\n\n- list\n漢字 العربية 😀 \x00\t<b>&amp;", Papers: strings.Repeat("Long text about papers. ", 900)}
	_, b := write(t, "full", in)
	if _, err := exec.LookPath("qpdf"); err == nil {
		p := filepath.Join(t.TempDir(), "a.pdf")
		os.WriteFile(p, b, 0o600)
		if out, err := exec.Command("qpdf", "--check", p).CombinedOutput(); err != nil {
			t.Error(string(out))
		}
	}
}

func hex16(s string) string {
	o := ""
	for _, r := range s {
		o += fmt.Sprintf("%04X", r)
	}
	return o
}

func TestBeastsInTheReport(t *testing.T) {
	in := input(t)
	in.Triage[report.BeastID("gatekeeper-badger")] = report.Triage{Status: "followup", Note: "Two visits were moved."}
	in.Triage[report.BeastID("anglerfish")] = report.Triage{Status: "confirmed", Note: "SECRET ABUSE NOTE"}
	s, raw := write(t, "full", in)
	for _, w := range []string{"Patterns from the Bestiary", "Gatekeeper Badger. Access Denial", "Two visits were moved.", "Nesting Cuckoo"} {
		if !strings.Contains(s, w) {
			t.Error("missing:", w)
		}
	}
	if strings.Contains(s, "SECRET ABUSE NOTE") || strings.Contains(s, "Anglerfish") {
		t.Error("a safeguarding card is in the report")
	}
	if !bytes.Contains(raw, []byte(hex16("Crookbook"))) {
		t.Error("the check on file properties no longer works")
	}
	in.Form.Beasts = false
	if s, _ := write(t, "full", in); strings.Contains(s, "Bestiary") {
		t.Error("the Bestiary cannot be left out")
	}
}

func TestFinancialReviewIsNeutral(t *testing.T) {
	in := input(t)
	s := finance.DefaultSetup()
	s.Summary, s.Plan = "SUMMARY-77", "Do this; Director; June"
	s.Answers = map[string]finance.Answer{"p1": {Is: "no", Note: "Seen by CLAIRE INGRAM"}}
	in.Setup = s
	in.Finance = finance.Run(in.Books, s, "RWF", 60, "2025-01-01", "2026-05-31")
	for _, f := range in.Result.Findings {
		in.Triage[f.ID] = report.Triage{Status: "confirmed", Note: "SECRET"}
	}
	txt, raw := write(t, "review", in)
	low := strings.ToLower(txt)
	for _, w := range []string{"fraud", "suspic", "corrupt", "crook", "bestiary", "beast", "secret", "theory", "ghost", "%!", "nan "} {
		if strings.Contains(low, w) {
			t.Errorf("the review says %q", w)
		}
	}
	if bytes.Contains(raw, []byte(hex16("Crookbook"))) {
		t.Error("the file properties name the program")
	}
	for _, w := range []string{"SUMMARY-77", "Do this", "CLAIRE INGRAM", "Aurora Fund", "Free reserves", "Bookkeeping"} {
		if !strings.Contains(txt, w) {
			t.Error("missing:", w)
		}
	}
	in.Form.HideNames = true
	txt, _ = write(t, "review", in)
	if low = strings.ToLower(txt); strings.Contains(low, "ingram") || strings.Contains(low, "norland") {
		t.Error("a name is shown")
	}
	low = strings.ToLower(txt)
	if !strings.Contains(low, "does not rate") {
		t.Error("the review does not say that it rates nothing")
	}
	for _, w := range []string{" weak", " fair ", "on course", "far behind"} {
		if strings.Contains(low, w) && w != " fair " {
			t.Errorf("a built-in rating is left: %q", w)
		}
	}
	six, one := 6.0, 1.0
	s.Scheme = &finance.Scheme{Name: "UNIT-2027", Levels: []finance.Level{{ID: "a", Name: "SOLID", Color: "#112233"}, {ID: "b", Name: "WATCH", Color: "#445566"}, {ID: "c", Name: "ACT", Color: "#778899", Action: true}},
		Rules: map[string]finance.Rule{"cash": {At: map[string]finance.Lim{"a": {From: &six}, "b": {From: &one}}, Note: "BOARD-RULE"}, "own": {At: map[string]finance.Lim{"a": {From: &six}}}}, Sum: finance.Sum{How: "lowest", Least: 1}}
	s.Judged = map[string]finance.Verdict{"Bookkeeping": {Level: "b", Why: "SEEN-ON-SITE"}}
	in.Setup = s
	in.Finance.Apply(s.Scheme, s.Judged)
	txt, _ = write(t, "review", in)
	flat := strings.Join(strings.Fields(txt), " ")
	for _, w := range []string{"UNIT-2027", "SOLID from 6 months, WATCH from 1 month, otherwise ACT", "BOARD-RULE", "The reviewer's own judgement: SEEN-ON-SITE", "Rated ACT", "lowest rating"} {
		if !strings.Contains(strings.ReplaceAll(flat, " .", "."), w) {
			t.Error("missing from the rated review:", w)
		}
	}
	var b bytes.Buffer
	if err := report.Figures(&b, in); err != nil || b.Len() < 5000 {
		t.Error(err, b.Len())
	}
	in.Finance = finance.Run(ledger.New(), s, "RWF", 60, "", "")
	if report.Write(&b, "review", in) == nil {
		t.Error("a review of nothing is written")
	}
}

func TestSeverityInReports(t *testing.T) {
	in := input(t)
	in.Form.Final = false
	flat := func(kind string) string {
		s, _ := write(t, kind, in)
		return strings.Join(strings.Fields(s), " ")
	}
	txt := flat("full")
	for _, w := range []string{"high, medium", "High indicator", "Medium indicator"} {
		if strings.Contains(txt, w) {
			t.Errorf("a built-in severity is left: %q", w)
		}
	}
	if !strings.Contains(txt, "No severity was set") {
		t.Error("the report does not say that there is no severity")
	}
	g := &fraud.Grading{Currency: "RWF", Levels: []fraud.Grade{{ID: "a", Name: "GRAVE", Color: "#112233", Serious: true}, {ID: "b", Name: "SLIGHT", Color: "#445566"}},
		All: fraud.GradeRule{How: "amount", At: map[string]float64{"a": 5e6}}, Tests: map[string]fraud.GradeRule{"seq-invoice": {How: "level", Level: "a"}}}
	id := in.Result.Findings[0].ID
	in.Result.Grade(g, func(x string) fraud.Own {
		if x == id {
			return fraud.Own{Level: "b", Why: "SEEN-BY-ME"}
		}
		return fraud.Own{}
	})
	in.Triage[id] = report.Triage{Status: "confirmed", Note: "x", Level: "b", LevelWhy: "SEEN-BY-ME"}
	txt = flat("full")
	for _, w := range []string{"GRAVE", "SLIGHT", "GRAVE from RWF 5,000,000, otherwise SLIGHT", "1 test has another rule", "1 finding has a severity", "SEEN-BY-ME"} {
		if !strings.Contains(txt, w) {
			t.Error("missing:", w)
		}
	}
	must := false
	for _, x := range report.Gaps(in) {
		must = must || x.Must && strings.Contains(x.Text, "serious finding")
	}
	if !must {
		t.Error("open serious findings are not listed as missing")
	}
	// The partner must not see any of it.
	in.Form.RequestAll = true
	for _, k := range []string{"request"} {
		if s := flat(k); strings.Contains(s, "GRAVE") || strings.Contains(s, "SLIGHT") || strings.Contains(s, "SEEN-BY-ME") {
			t.Error("the document request shows the severity")
		}
	}
	var b bytes.Buffer
	if err := report.Workpapers(&b, in); err != nil || b.Len() < 9000 {
		t.Error(err, b.Len())
	}
}
