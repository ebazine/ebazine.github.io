package main

import (
	"crookbook/internal/demo"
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
	set(first("seq-invoice"), "confirmed", "The seven invoices carry the numbers 011 to 017 over six months. The supplier had no other customer.", "No comment.", "Exhibits to finding on the shared bank account.", 0)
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
	return nil
}
