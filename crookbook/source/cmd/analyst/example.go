package main

import (
	"crookbook/internal/demo"
	"crookbook/internal/finance"
	"crookbook/internal/ledger"
	"crookbook/internal/report"
	"time"
)

// example assesses part of the demo case, so that a new user can see how a
// finished finding and a report look. Everything in it is invented.
func (s *state) example() error {
	set := func(id, status, note, reply, papers string, amt int64) {
		if id != "" {
			s.c.Triage[id] = report.Triage{Status: status, Note: note, Reply: reply, Papers: papers, Amount: ledger.Money(amt * 100), At: time.Now().Format(time.RFC3339)}
		}
	}
	first := func(test string) string {
		for _, f := range s.res.Findings {
			if f.Test == test {
				return f.ID
			}
		}
		return ""
	}
	shell := first("vendor-staff")
	set(shell, "confirmed", "The bank account on all seven invoices is the salary account of Claire Ingram, the finance officer. The company is not in the company register, and nobody at the address on file knows it.", "The director says that he did not know. Claire Ingram declined to answer.", "Seven invoices, bank confirmation of the account holder and an extract from the company register.", 34_260_000)
	set(first("seq-invoice"), "confirmed", "The seven invoices carry the numbers 011 to 017 over six months. The supplier had no other customer.", "No comment.", "Exhibits to finding on the shared bank account.", 34_260_000)
	set(first("loans"), "confirmed", "The money went to the director's private account. There is no loan agreement and no board decision.", "The director says that the loan will be repaid by March.", "Bank payment order of 8 December 2025 and board minutes for 2025.", 24_000_000)
	set(first("event-clone"), "followup", "Four of ten participants on the list for September say that they were not there. Six could not be reached.", "", "", 0)
	set(first("statutory"), "followup", "", "The accountant says that the payments were postponed.", "", 0)
	set(first("cheque-gap"), "explained", "The three cheques were spoiled. All three were seen, crossed out, in the cheque book.", "", "Cheque book", 0)
	set(first("double-fund"), "explained", "The two donors agreed to share the venue. The agreement is on file.", "", "Cost-sharing note of 2 November 2025", 0)
	set("beast-hermit-crab", "confirmed", "Sandpath Business Solutions has no office at its address and no other customer.", "", "", 0)
	set("beast-gatekeeper-badger", "followup", "The visit to the northern office was moved twice at short notice. Both times the partner proposed another site.", "The director says that the road was closed.", "", 0)
	for _, c := range s.res.Cases {
		if c.Theory == "shell" && c.Strength == "strong" {
			set(c.ID, "confirmed", "The evidence supports this theory. The supplier exists only on paper, and the money went to the finance officer.", "", "", 0)
			break
		}
	}
	for _, e := range demo.Exhibits() {
		if shell == "" {
			break
		}
		if _, err := s.addExhibit(shell, e.Name, e.Caption, e.Data); err != nil {
			return err
		}
	}
	f := s.c.Form
	s.c.Examiner = "A. Examiner"
	f.Org, f.Role, f.Recipient, f.Reviewer = "Aurora Fund", "Controller", "Head of partnerships, Aurora Fund", "R. Reviewer"
	f.Mandate = "The Aurora Fund asked for this examination on 1 July 2026 under the audit clause of the grant agreement."
	f.Scope = "All entries in the partner's QuickBooks company file from January 2025 to July 2026, the bank statement of the main account, and the staff and supplier lists.\nOther bank accounts and the partner's regional offices were not examined."
	f.Background = "The partner runs youth training with money from two donors. The Aurora Fund has paid six instalments since January 2025."
	f.Work = "- Interview with the director on 3 August 2026\n- Visit to the address of Sandpath Business Solutions on 4 August 2026\n- Calls to ten participants of the September training"
	f.Conclusion = "The evidence shows that RWF 34,260,000 was paid for services from a supplier that does not exist, to an account that belongs to the finance officer. A further RWF 24,000,000 was lent to the director without an agreement or a board decision.\nBoth amounts were charged against, or taken from, donor money. The loss is likely to be higher, since several findings are still being followed up."
	f.Advice = "Stop further payments until the points below are settled; Head of partnerships; 15 August 2026\nReport the case through the fund's own channel for suspected corruption; Controller; At once\nAsk the partner to repay RWF 58,260,000; Head of partnerships; 30 September 2026\nRequire that two people approve every new supplier and every bank detail; Partner's board; 31 October 2026"
	own := s.c.Finance.Scheme // the user may have a rating system for new cases
	s.c.Finance = exampleFinance()
	s.c.Finance.Scheme = own
	s.analyse()
	return s.exampleVerify()
}

// exampleFinance fills in the financial review of the demo case up to the end
// of March 2026, two months before its projects end.
func exampleFinance() *finance.Setup {
	f := finance.DefaultSetup()
	l := func(name string, amt float64, acc ...string) finance.Line {
		return finance.Line{Name: name, Amount: amt, Accounts: acc}
	}
	pay := []string{"6000 · Salaries", "6010 · Payroll Taxes", "6020 · Pension Contributions"}
	travel := []string{"6200 · Transport", "6250 · Fuel", "6350 · Travel and Per Diem", "6370 · Flights", "6560 · Vehicle Repairs"}
	office := []string{"6500 · Communication", "6550 · Courier", "6600 · Security", "6610 · Cleaning", "6620 · Office Rent", "6900 · Bank Charges", "6970 · Exchange Differences"}
	f.AsOf, f.Opening = "2026-03-31", 120e6
	f.Expected = "2026-04-07; 58000000; Aurora Fund\n2026-07-06; 45000000; Meridian Fund"
	f.Projects = map[string]finance.Project{
		"Aurora Fund": {Start: "2025-01-01", End: "2026-05-31", Lines: []finance.Line{l("Staff", 62e6, pay...), l("Workshops and training", 38e6, "6300 · Workshops and Training"), l("Cash transfers", 25e6, "6980 · Cash Transfers"), l("Travel", 25e6, travel...), l("Consultants", 64e6, "6700 · Consultancy"), l("Supplies and printing", 26e6, "6100 · Office Supplies", "6400 · Printing"), l("Office", 20e6, office...), l("Audit and legal", 8e6, "6710 · Audit", "6720 · Legal Fees"), l("Equipment", 12e6, "1500 · Office Equipment")},
			Results: []finance.Outcome{{What: "Young people trained", Target: 1200, Reached: 860, Line: "Workshops and training"}, {What: "Small businesses started", Target: 150, Reached: 64}}},
		"Meridian Fund": {Start: "2025-01-01", End: "2026-05-31", Lines: []finance.Line{l("Staff", 68e6, pay...), l("Workshops and training", 36e6, "6300 · Workshops and Training"), l("Travel", 27e6, travel...), l("Consultants", 52e6, "6700 · Consultancy"), l("Supplies and printing", 40e6, "6100 · Office Supplies", "6400 · Printing"), l("Office", 18e6, office...), l("Publicity", 5e6, "6730 · Publicity"), l("Equipment", 9e6, "1500 · Office Equipment")},
			Results: []finance.Outcome{{What: "Households visited", Target: 900, Reached: 810}}},
	}
	f.Answers = map[string]finance.Answer{
		"p1": {Is: "no", Note: "Only project budgets. The director says that a joint budget has been discussed."}, "p2": {Is: "partly", Note: "One of two programme officers knew the budget."}, "p3": {Is: "no"},
		"a1": {Is: "partly", Note: "Manual from 2019. It does not cover mobile payments."}, "a2": {Is: "yes", Note: "Nine of ten vouchers were found within half an hour."}, "a3": {Is: "no", Note: "The accountant prepares and signs them."}, "a4": {Is: "yes", Note: "Weekly copy at the auditor's office."},
		"c1": {Is: "yes", Note: "Bank mandate seen. Director and board chair."}, "c2": {Is: "partly"}, "c4": {Is: "no", Note: "The list was last checked in 2023."},
		"g1": {Is: "yes"}, "g2": {Is: "no", Note: "More was spent on consultants without asking the donors."}, "g3": {Is: "partly", Note: "Timesheets exist, but all show the same split."},
		"s2": {Is: "no"}, "s3": {Is: "yes", Note: "The treasurer is an accountant."},
	}
	f.Purpose = "The review looks at the organisation's finances up to the end of March 2026, before the last two months of both projects."
	f.Summary = "The daily bookkeeping works: entries are made on time and agree with the bank. The weak point is how the money is steered. One grant has been spent faster than the donor paid, consultants cost far more than planned, and nobody sees this in a monthly report.\nThe organisation can solve this with a few firm routines, listed in the plan."
	f.Plan = "Send managers a monthly report with budget against actual costs; Finance manager; 30 April 2026\nAgree with both donors on the overspending for consultants; Director; 15 April 2026\nReconcile unspent grants with bank balances every month; Finance manager; From April 2026\nCheck all equipment against the register; Operations manager; 31 May 2026"
	return &f
}
