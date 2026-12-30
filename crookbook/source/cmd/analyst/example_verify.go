package main

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"crookbook/internal/core"
	"crookbook/internal/ledger"
	"crookbook/internal/report"
	"crookbook/internal/verify"
)

// exampleVerify adds a donor report, two voucher samples and a claim to the
// demo case. The report claims more than the books hold in three places.
func (s *state) exampleVerify() error {
	d := verify.New()
	s.c.Verify = d
	const donor = "Aurora Fund"
	r := verify.Report{ID: "demo", Name: "Aurora Fund, annual report 2025", Project: donor, From: "2025-01-01", To: "2025-12-31"}
	for _, l := range s.c.Finance.Projects[donor].Lines {
		r.Lines = append(r.Lines, verify.RepLine{Name: l.Name, Accounts: l.Accounts})
	}
	rows := [][]any{{report.Title("Financial report to the Aurora Fund (invented demo data)")}, {"Period: January to December 2025"}, {}, {"No.", "Budget line", "Approved budget", "Actual expenditure"}}
	var sum float64
	for i, c := range r.Compare(s.books).Lines {
		m := c.Books.Float()
		switch c.Name {
		case "Workshops and training":
			m += 6_400_000
		case "Travel":
			m += 1_250_000
		case "Audit and legal":
			m += 3_000_000
		}
		sum += m
		rows = append(rows, []any{i + 1, c.Name, ledger.Money(s.c.Finance.Projects[donor].Lines[i].Amount * 100), ledger.Money(m * 100)})
	}
	rows = append(rows, []any{"", "Total", "", ledger.Money(sum * 100)})
	var b bytes.Buffer
	if err := report.WriteXLSX(&b, s.c.Partner, []report.Sheet{{Name: "Report", Widths: []float64{8, 34, 20, 20}, Rows: rows, Head: 4}}); err != nil {
		return err
	}
	dir := filepath.Join(s.dir, "donor-reports")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	r.File, r.SHA256 = "demo_Report to the Aurora Fund 2025.xlsx", core.Sum(b.Bytes())
	p := filepath.Join(dir, r.File)
	if err := os.WriteFile(p, b.Bytes(), 0o600); err != nil {
		return err
	}
	sh, err := ledger.Rows(p)
	if err != nil {
		return err
	}
	l, err := verify.Guess(sh)
	if err != nil {
		return err
	}
	r.Lines = verify.Pick(sh, l)
	verify.Link(r.Lines, donor, s.c.Finance, s.books)
	for i := range r.Lines {
		if r.Lines[i].Name == "Audit and legal" {
			r.Lines[i].Note = "The partner has been asked for the audit invoice."
		}
	}
	d.Reports = append(d.Reports, r)

	// One finished sample and one that has just been started.
	one := verify.Sample{ID: "demo1", Name: "Aurora Fund 2025", Method: "amount", Project: donor, From: "2025-01-01", To: "2025-12-31", Count: 25, Seed: 20260803, Checks: d.Checks, Drawn: "2026-08-03T09:00:00Z"}
	two := verify.Sample{ID: "demo2", Name: "Meridian Fund 2026", Method: "random", Project: "Meridian Fund", From: "2026-01-01", Count: 12, Seed: 20260804, Checks: d.Checks, Drawn: "2026-08-04T09:00:00Z"}
	for _, x := range []*verify.Sample{&one, &two} {
		if err := x.Draw(s.books); err != nil {
			return fmt.Errorf("demo sample: %w", err)
		}
	}
	yes := func() map[string]string {
		m := map[string]string{}
		for _, c := range d.Checks {
			m[c] = "yes"
		}
		return m
	}
	n := 0
	for i := range one.Items {
		it := &one.Items[i]
		is, wrong, note := yes(), 0.0, ""
		if strings.Contains(it.Name, "Sandpath") {
			is[d.Checks[2]], is[d.Checks[3]] = "no", "no"
			wrong, note = it.Amount.Float(), "The bank paid the finance officer."
		} else if strings.EqualFold(it.Type, "Bill") || strings.EqualFold(it.Type, "Check") {
			switch n++; n {
			case 3:
				is[d.Checks[0]] = "no"
				wrong, note = it.Amount.Float(), "Only a photo of a handwritten receipt."
			case 7:
				is[d.Checks[5]] = "no"
				wrong, note = float64(int(it.Amount.Float()*.4/1000)*1000), "Part of the invoice is for a staff party."
			}
		}
		if err := one.Test(it.Key, is, wrong, note, true); err != nil {
			return err
		}
	}
	for i := range two.Items[:min(4, len(two.Items))] {
		if err := two.Test(two.Items[i].Key, yes(), 0, "", true); err != nil {
			return err
		}
	}
	d.Samples = append(d.Samples, one, two)
	if err := s.examplePayroll(); err != nil {
		return err
	}
	d.Rates[donor] = verify.Rate{Currency: "SEK", Rate: 145}
	for _, v := range s.input().Claim().Rows {
		switch {
		case strings.Contains(v.Name, "Sandpath"):
			d.Claim[v.RowID] = verify.Edit{Reason: verify.Reasons[4]}
		case strings.Contains(v.Account, "Loan"), strings.Contains(v.Account, "Advance"):
			d.Claim[v.RowID] = verify.Edit{Reason: verify.Reasons[8], Text: "No loan agreement and no board decision."}
		}
	}
	f := s.c.Form
	f.Advice = strings.Replace(f.Advice, "RWF 58,260,000", "RWF "+s.input().Claim().Total.String(), 1)
	return nil
}
