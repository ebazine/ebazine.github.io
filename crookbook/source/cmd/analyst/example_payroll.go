package main

import (
	"bytes"
	"math"
	"path/filepath"
	"strings"
	"time"

	"crookbook/internal/core"
	"crookbook/internal/ledger"
	"crookbook/internal/report"
	"crookbook/internal/verify"
)

// examplePayroll adds a payroll register, time records and planned shares to
// the demo case. The rates are invented.
func (s *state) examplePayroll() error {
	p := s.c.Verify.Payroll
	p.Rules = []verify.RuleSet{{From: "2025-01", Bands: []verify.Band{{Above: 0, Rate: 20}}, Parts: []verify.Part{{Name: "Pension", Base: "gross", Staff: 5, Employer: 5}}}}
	names := []string{"Alice Underhill", "Boris Halloran", "Claire Ingram", "David Munro", "Esther Kaye", "Felix Norland"}
	// What the books paid each person, and on which project.
	type key struct{ name, month string }
	net, on := map[key]ledger.Money{}, map[key]map[string]ledger.Money{}
	for _, t := range s.books.Txns {
		if !strings.EqualFold(t.Type, "Paycheck") || t.Voided {
			continue
		}
		k := key{t.Name, verify.PayMonth(t)}
		if net[k] == 0 {
			net[k] = t.PaidOut // the first payment, so a second one shows
		}
		if on[k] == nil {
			on[k] = map[string]ledger.Money{}
		}
		for _, l := range t.Lines {
			if l.Class != "" {
				on[k][l.Class] += l.Amount
			}
		}
	}
	m := func(v float64) ledger.Money { return ledger.Money(math.Round(v) * 100) }
	var pay []report.Sheet
	times := [][]any{{"Tamarind Development Initiative (invented demo data)"}, {"Time of staff, percent of full time"}, {}, {"Name", "Month", "Aurora Fund", "Meridian Fund", "Total"}}
	other := [][]any{{"Time records sent to the Harbour Foundation, percent of full time"}, {}, {"Name", "Month", "Harbour Foundation"}}
	for i := range 6 {
		d := time.Date(2026, time.Month(i+1), 1, 0, 0, 0, 0, time.UTC)
		mo := d.Format("2006-01")
		rows := [][]any{{"Payroll " + d.Format("January 2006")}, {}, {"No.", "Employee name", "Gross salary", "PAYE", "Employee pension", "Net pay", "Employer pension"}}
		staff := append([]string{}, names...)
		for j, n := range append(staff, "Nadia Quill") {
			k := key{n, mo}
			v := net[k].Float()
			if n == "Nadia Quill" { // nobody with that name is paid in the books
				v = 237_250
			}
			if v == 0 {
				continue
			}
			g := v / .75
			tax, show := g*.2, n
			if n == "David Munro" && mo == "2026-05" {
				tax -= 40_000
			}
			if n == "Boris Halloran" {
				show = "Halloran Boris"
			}
			rows = append(rows, []any{j + 1, show, m(g), m(tax), m(g * .05), m(v), m(g * .05)})
			if n == "Nadia Quill" {
				continue
			}
			a := on[k]["Aurora Fund"].Float()
			b := on[k]["Meridian Fund"].Float()
			sa := math.Round(100 * a / (a + b))
			if n == "Alice Underhill" && i >= 3 { // the books charge one grant, the time went to two
				if sa == 100 {
					sa = 70
				} else if sa == 0 {
					sa = 30
				}
			}
			times = append(times, []any{n, d.Format("January 2006"), sa, 100 - sa, 100})
			if n == "Claire Ingram" {
				other = append(other, []any{n, d.Format("January 2006"), 50})
			}
		}
		pay = append(pay, report.Sheet{Name: d.Format("Jan 2006"), Head: 3, Widths: []float64{6, 24, 16, 16, 18, 16, 18}, Rows: rows})
	}
	plan := [][]any{{"Shares of salary in the approved budgets"}, {}, {"Name", "Aurora Fund", "Meridian Fund", "Harbour Foundation"}, {"Alice Underhill", 60, 40, ""}, {"Boris Halloran", 50, 50, ""}, {"Claire Ingram", 60, 40, 50}, {"David Munro", 50, 50, ""}, {"Esther Kaye", 40, 60, ""}, {"Felix Norland", 50, 30, ""}}
	load := func(name, id string, sh []report.Sheet) error {
		var b bytes.Buffer
		if err := report.WriteXLSX(&b, s.c.Partner, sh); err != nil {
			return err
		}
		s.up = &incoming{kind: "payroll", name: name, sha: core.Sum(b.Bytes()), raw: b.Bytes()}
		f, _, err := s.keep(payFolder, id)
		if err != nil {
			return err
		}
		s.up = &incoming{kind: "payroll", name: f, sha: core.Sum(b.Bytes())}
		s.up.names, s.up.sheets, err = ledger.Sheets(filepath.Join(s.dir, payFolder, f))
		return err
	}
	defer func() { s.up = nil }()
	if err := load("Payroll January to June 2026.xlsx", "demo1", pay); err != nil {
		return err
	}
	c, err := verify.GuessPay(s.up.names, s.up.sheets)
	if err != nil {
		return err
	}
	f := verify.PayFile{ID: "demo1", Name: "Payroll January to June 2026", File: s.up.name, SHA256: s.up.sha, Layout: c}
	f.Rows, _ = verify.PickPay(s.up.names, s.up.sheets, c)
	p.Files = append(p.Files, f)
	for _, x := range []struct {
		id, name, kind, from, to string
		rows                     [][]any
		head                     int
	}{{"demo2", "Time records 2026", "time", "", "", times, 4}, {"demo3", "Time records for the Harbour Foundation", "time", "", "", other, 3}, {"demo4", "Budgeted shares", "plan", "2026-01", "2026-06", plan, 3}} {
		if err := load(x.name+".xlsx", x.id, []report.Sheet{{Name: "Staff", Head: x.head, Widths: []float64{26, 18, 18, 18, 12}, Rows: x.rows}}); err != nil {
			return err
		}
		c, _, err := verify.GuessTime(s.up.names, s.up.sheets)
		if err != nil {
			return err
		}
		t := verify.TimeFile{ID: x.id, Name: x.name, Kind: x.kind, Unit: "percent", From: x.from, To: x.to, File: s.up.name, SHA256: s.up.sha, Layout: c}
		t.Rows, _ = verify.PickTime(s.up.names, s.up.sheets, c, t.Unit)
		if err := t.Check(); err != nil {
			return err
		}
		p.Times = append(p.Times, t)
	}
	r := p.Of(s.books)
	for _, q := range r.Charges {
		if q.Name == "Alice Underhill" && q.Over > 0 {
			p.Reject[q.Key] = true
		}
	}
	for _, q := range r.Paid {
		if q.Double > 1 {
			p.Notes[q.Key] = "The partner says that one is for April. April was also paid."
		}
	}
	return nil
}
