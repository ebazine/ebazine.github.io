package report_test

import (
	"bytes"
	"regexp"
	"strings"
	"testing"

	"crookbook/internal/finance"
	"crookbook/internal/report"
	"crookbook/internal/verify"
)

func flatten(s string) string { return strings.Join(strings.Fields(s), " ") }

// Two findings on the same seven invoices are one loss.
func TestSharedEntriesCountOnce(t *testing.T) {
	in := input(t)
	a, b := first(in, "vendor-staff"), first(in, "seq-invoice")
	for _, id := range []string{a.ID, b.ID} {
		in.Triage[id] = report.Triage{Status: "confirmed", Note: "x", Papers: "y", Amount: 34_260_000_00}
	}
	for _, kind := range []string{"full", "summary"} {
		s, _ := write(t, kind, in)
		if s = flatten(s); strings.Contains(s, "68,520,000") || !strings.Contains(s, "with a total amount of RWF 34,260,000") {
			t.Error(kind, "counts the same invoices twice")
		}
		if !strings.Contains(s, "so it is RWF 34,260,000 lower") {
			t.Error(kind, "does not explain the total")
		}
	}
	c := in.Claim()
	if len(c.Rows) != 7 || c.Total != 34_260_000_00 || c.Shared != 34_260_000_00 {
		t.Errorf("%d rows, %s, %s", len(c.Rows), c.Total, c.Shared)
	}
	in.Triage[b.ID] = report.Triage{Status: "confirmed"}
	if s, _ := write(t, "summary", in); strings.Contains(flatten(s), "lower than the amounts") {
		t.Error("the note stands there without a reason")
	}
}

func verified(t *testing.T) report.Input {
	in := input(t)
	d := verify.New()
	d.Reports = []verify.Report{{ID: "r", Name: "REPORT-X", Project: "Aurora Fund", From: "2025-01-01", To: "2025-12-31", Note: "COMMENT-X", Lines: []verify.RepLine{{Name: "LINE-X", Amount: 99_000_000, Accounts: []string{"6700 · Consultancy"}}}}}
	s := verify.Sample{ID: "s", Name: "SAMPLE-X", Method: "random", Project: "Aurora Fund", Count: 10, Seed: 5, Checks: verify.Checks}
	if err := s.Draw(in.Books); err != nil {
		t.Fatal(err)
	}
	is := map[string]string{}
	for _, c := range s.Checks {
		is[c] = "yes"
	}
	is[s.Checks[0]] = "no"
	if err := s.Test(s.Items[0].Key, is, s.Items[0].Amount.Float(), "SECRET-NOTE", true); err != nil {
		t.Fatal(err)
	}
	d.Samples = []verify.Sample{s}
	in.Verify, in.Setup = d, finance.DefaultSetup()
	in.Setup.Opening = 120e6
	in.Exhibits = []report.Exhibit{{No: 1, Finding: report.VoucherID("s", s.Items[0].Key), Name: "scan.pdf", File: "X001_scan.pdf", SHA256: "00", Added: "2026-08-01T00:00:00Z"}}
	return in
}

func TestChecksInTheReport(t *testing.T) {
	in := verified(t)
	raw, _ := write(t, "full", in)
	s := flatten(raw)
	for _, w := range []string{"REPORT-X", "COMMENT-X", "LINE-X", "SAMPLE-X", "SECRET-NOTE", "Voucher: ", "The statement does not add up.", "1,860,000", "Bank reconciliation: 1010", "Costs not accepted", "9 are left"} {
		if !strings.Contains(s, w) {
			t.Error("the report lacks", w)
		}
	}
	var b bytes.Buffer
	if err := report.Workpapers(&b, in); err != nil {
		t.Fatal(err)
	}
	b.Reset()
	if err := report.ClaimBook(&b, in); err != nil {
		t.Fatal(err)
	}
	// Vouchers without papers go on the list, those that were seen do not.
	in.Form.RequestVou = false
	before := len(report.Requested(in))
	in.Form.RequestVou = true
	if n := len(report.Requested(in)); n <= before || n > before+9 {
		t.Errorf("the request list went from %d to %d entries", before, n)
	}
	in.Form.HideNames = true
	for _, p := range in.Books.PartiesOf("employee") {
		if x, _ := write(t, "full", in); strings.Contains(flatten(x), p.Name) {
			t.Error("a name shows although names are hidden:", p.Name)
		}
		break
	}
}

// The letter goes to the partner. It must not say how a cost was found.
func TestClaimIsNeutral(t *testing.T) {
	in := verified(t)
	f := first(in, "vendor-staff")
	in.Triage[f.ID] = report.Triage{Status: "confirmed", Note: "SECRET-TWO", Amount: 34_260_000_00}
	g := first(in, "loans")
	in.Triage[g.ID] = report.Triage{Status: "confirmed", Amount: 24_000_000_00}
	raw, b := write(t, "claim", in)
	s := flatten(raw)
	for _, w := range []string{"Sandpath", "24,000,000", in.Claim().Total.String(), "No or incomplete"} {
		if !strings.Contains(s, w) {
			t.Error("the letter lacks", w)
		}
	}
	bad := regexp.MustCompile(`(?i)fraud|corrupt|suspic|indicator|finding|bestiary|crookbook|theory|severity|SECRET|voucher test|SAMPLE-X|shares details`)
	if m := bad.FindString(s); m != "" {
		t.Error("the letter says", m)
	}
	if bytes.Contains(b, []byte("Crookbook")) {
		t.Error("the file names the program")
	}
	in.Triage = map[string]report.Triage{}
	in.Verify = verify.New()
	if s, _ := write(t, "claim", in); !strings.Contains(s, "The list is empty") {
		t.Error("an empty list is not named")
	}
}

func TestPayrollInTheReport(t *testing.T) {
	in := input(t)
	d := verify.New()
	in.Verify = d
	who := ""
	for _, x := range in.Books.Txns {
		if x.Type == "Paycheck" && x.Date.Format("2006-01") == "2026-01" {
			who = x.Name
			break
		}
	}
	d.Payroll.Files = []verify.PayFile{{ID: "p", Name: "REGISTER", Layout: verify.Columns{Cols: map[string][]int{"gross": {1}, "net": {2}}}, Rows: []verify.PayLine{{Name: "Quentin Unlisted", Month: "2026-01", Gross: 100_000_00, Net: 80_000_00, Sheet: "S", Row: 5}}}}
	d.Payroll.Times = []verify.TimeFile{{ID: "t", Name: "TIMEFILE", Kind: "time", Unit: "percent", Rows: []verify.TimeLine{{Name: who, Month: "2026-01", Project: "Harbour Foundation", Value: 130}}}}
	r := d.Payroll.Of(in.Books)
	for _, c := range r.Charges {
		if c.Name == who {
			d.Payroll.Reject[c.Key] = true
		}
	}
	raw, _ := write(t, "full", in)
	s := flatten(raw)
	for _, w := range []string{"Quentin", "no payment in the", "TIMEFILE", "130%", "Harbour Foundation", "Not accepted", "Salary beyond the time records", "Costs not accepted"} {
		if !strings.Contains(s, w) {
			t.Error("the report lacks", w)
		}
	}
	var b bytes.Buffer
	if err := report.Workpapers(&b, in); err != nil {
		t.Fatal(err)
	}
	// A person who stands only on the register gets a code too.
	in.Form.HideNames = true
	raw, _ = write(t, "full", in)
	if strings.Contains(raw, "Quentin") || strings.Contains(raw, "Unlisted") {
		t.Error("a name from the register shows although names are hidden")
	}
}
