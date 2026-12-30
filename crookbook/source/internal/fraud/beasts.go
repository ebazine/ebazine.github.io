package fraud

import (
	"slices"
	"sort"

	"crookbook/internal/bestiary"
	"crookbook/internal/ledger"
)

// A beast is a pattern from The Bestiary. Its signs are the tracks that it
// leaves in books, each covered by one or more tests. Many beasts leave none:
// for those the program says so, and gives the field test from the card.

type sign struct {
	Text  string
	Tests []string
	Core  bool // typical of this beast; the other signs only add to it
}

type hunt struct {
	About string // payee, person or org: what the signs must have in common
	Signs []sign
}

func typical(text string, tests ...string) sign { return sign{text, tests, true} }
func also(text string, tests ...string) sign    { return sign{text, tests, false} }

var hunts = map[string]hunt{
	// I Extraction and diversion
	"famine-buffalo": {"org", []sign{typical("Shared costs follow a moving key", "alloc-shift"), typical("One donor pays for another", "fund-borrow", "cost-move"), also("The same cost is charged to two donors", "double-fund"), also("Donor money that should be there is gone", "fund-cover", "loans")}},
	"silver-magpie":  {"org", []sign{typical("Equipment leaves the books", "asset-out"), typical("Attractive items never reach the asset register", "asset-expensed"), also("Stock is written down", "stock-loss"), also("Fuel rises without more travel", "fuel-rise"), also("Equipment is bought as the project ends", "asset-late")}},
	"nesting-cuckoo": {"person", []sign{typical("Pay for someone who is not on the staff list", "salary-unlisted", "ghost"), typical("Staff share a bank account or phone", "staff-shared"), also("Two salaries or a sudden rise", "salary-twice", "salary-jump"), also("Staff pay part of their salary back", "staff-contrib")}},
	"tapeworm":       {"org", []sign{typical("Errors always cost the organisation money", "one-way"), also("Small sums end up in unclear accounts", "parked"), also("Old balances are written off", "write-off"), also("The cash box does not add up", "cash-balance")}},
	// II Concealment
	"hoarding-monitor":     {"org", []sign{typical("Signs of an account outside the books", "hidden-account"), typical("The bank shows payments that the books leave out", "bank-only"), also("Money received was never banked", "undeposited"), also("A company file was not handed over", "missing-file", "hidden-file"), also("A grant arrives short", "grant-receipt")}},
	"chameleon-ledger":     {"org", []sign{typical("An exchange rate out of line", "fx-rate"), also("A grant arrives late or short", "grant-receipt"), also("Dates were moved to another month", "changed-date")}},
	"ink-cloud-cuttlefish": {"org", []sign{typical("No audit, or an auditor with other interests", "auditor"), also("The figures disagree with each other", "book-check", "unbalanced"), also("The books were never closed", "no-closing"), also("Balances were forced to agree", "parked", "je-bank")}},
	"hoarfrost-moth":       {"org", []sign{typical("Files or entries are missing", "missing-file", "number-gap"), typical("Entries were deleted", "deleted"), also("Cheque numbers are missing", "cheque-gap"), also("A file was renamed", "hidden-file"), also("The books were cleaned up before the visit", "visit-cleanup")}},
	"boardroom-dormouse":   {"org", []sign{typical("One person does everything", "one-hand"), typical("Related people are paid", "related-party"), also("Loans to insiders", "loans"), also("The bookkeeper pays themselves", "own-pay")}},
	// III Fabrication
	"phantom-leopard": {"payee", []sign{typical("One phone number behind several recipients", "phone-shared"), also("Activities with copied figures", "event-clone")}},
	"mirage-oryx":     {"org", []sign{typical("Activities with copied figures", "event-clone"), also("Amounts that look invented", "benford", "benford2", "same-amount"), also("Spending appears just before a deadline", "spend-spike", "accrual-open")}},
	"pantomime-horse": {"payee", []sign{typical("Organisations or suppliers share details", "vendor-vendor"), typical("Onward grants to a doubtful partner", "subgrant"), also("Related people are paid", "related-party"), also("The same invoice or amount under two names", "cross-vendor", "same-amount")}},
	// IV Capture, coercion and impunity
	"imperial-sun-bear": {"org", []sign{typical("Payments to officials", "officials"), typical("Political costs", "campaign"), also("Wording that hints at favours", "words")}},
	"turnstile-lynx":    {"org", []sign{typical("Wording that hints at bribes", "words"), typical("Payments to officials", "officials"), also("Payments without a real payee", "no-payee"), also("Large cash payments", "cash-large")}},
	// V Procurement
	"bloated-bullfrog": {"payee", []sign{typical("Amounts just below a limit", "below-limit", "split", "benford2"), typical("Prices that rise or jump", "price-creep", "size-jump", "vendor-switch"), also("Suppliers share details or take turns", "vendor-vendor", "rotation"), also("Paid unusually fast", "rush-pay", "paid-before"), also("One supplier takes a large share", "concentration")}},
	"velvet-civet":     {"payee", []sign{typical("Suppliers take turns", "rotation"), typical("Fees for a go-between", "vague-fee", "words"), also("Suppliers share details", "vendor-vendor"), also("One bookkeeper handles the supplier", "user-vendor"), also("Related people are paid", "related-party")}},
	"hermit-crab":      {"payee", []sign{typical("A supplier or grantee without a record", "bare-vendor", "unlisted", "subgrant"), typical("Invoices in unbroken sequence", "seq-invoice"), also("Created or used once, for a large amount", "new-vendor", "one-time"), also("Shares details with staff", "vendor-staff"), also("Paid for something hard to check", "vague-fee", "thin-text")}},
	"barnacle":         {"org", []sign{typical("Most of the money is passed on", "pass-through"), also("Doubtful onward grants", "subgrant")}},
	"pangolin":         {"org", []sign{also("Equipment leaves the books", "asset-out"), also("Items never reach the asset register", "asset-expensed"), also("Equipment is bought as the project ends", "asset-late")}},
	"tithe-weasel":     {"payee", []sign{typical("Doubtful onward grants", "subgrant"), also("Large cash payments", "cash-large"), also("Wording that hints at favours", "words")}},
	// VI Donor relations and reporting
	"echo-lyrebird": {"org", []sign{typical("Workshops and travel outweigh the work", "talk-heavy"), also("Activities with copied figures", "event-clone"), also("Publicity costs jump", "publicity-rise")}},
	"swarm-locust":  {"payee", []sign{typical("The same cost is charged to two donors", "double-fund"), typical("Costs are moved between donors", "cost-move"), also("The same activity appears twice", "event-clone"), also("The same invoice is recorded twice", "dup-invoice", "dup-payment")}},
	"gorged-tick":   {"person", []sign{typical("Overlapping per diem", "perdiem-overlap"), typical("Allowances that rival the salary", "allowance-high"), also("Activities with copied figures", "event-clone"), also("The same cost is refunded twice", "two-routes"), also("Allowances to officials", "officials"), also("Advances not accounted for", "advances")}},
	// VII Digital, cash and payment rails
	"sim-swarm":        {"payee", []sign{typical("One phone number behind several recipients", "phone-shared"), also("The bank paid someone else", "payee-bank")}},
	"spoofed-mongoose": {"payee", []sign{typical("The bank paid someone else", "payee-bank"), typical("The payee was changed after entry", "changed-payee"), also("The same invoice is paid twice", "dup-invoice", "dup-payment"), also("A payment that the books do not know", "bank-only")}},
	"firewall-sloth":   {"org", []sign{typical("Shared or generic logins", "generic-login"), typical("The books were never closed", "no-closing"), typical("One person does everything", "one-hand"), also("Old entries are edited or entered late", "late-edit", "backdated"), also("Work at odd hours", "odd-hours")}},
	// IX Sanctions and prohibited ends
	"toll-crocodile": {"org", []sign{also("Stock is lost on the way", "stock-loss"), also("Fees for a go-between", "vague-fee")}},
	"shrike":         {"org", []sign{typical("Political, court or lobbying costs", "campaign"), also("Costs that donors do not accept", "ineligible"), also("Legal costs jump", "legal-rise")}},
	// X Donor side
	"year-end-swallow": {"org", []sign{typical("Spending spikes", "spend-spike"), also("Costs are booked but never paid", "accrual-open"), also("Equipment is bought as the project ends", "asset-late"), also("Costs fall after the project end", "outside-period")}},
	// XII Exfiltration and laundering
	"layer-nautilus":     {"payee", []sign{typical("Fees for management or coordination", "vague-fee"), typical("Suppliers share details", "vendor-vendor"), also("The payee has no record", "bare-vendor", "unlisted"), also("The bank paid someone else", "payee-bank")}},
	"mis-invoice-mantis": {"payee", []sign{typical("Prices that rise or jump", "price-creep", "size-jump"), also("Invoices without detail", "thin-text"), also("Trade with related parties", "related-party", "vendor-vendor")}},
	"courier-pigeon":     {"org", []sign{typical("Large cash payments", "cash-large"), typical("Payments without a real payee", "no-payee"), also("Advances not accounted for", "advances"), also("The cash box does not add up", "cash-balance")}},
	"driftwood-eel":      {"org", []sign{typical("Money leaves after the visit was announced", "rush-out"), typical("The books were changed after the visit was announced", "visit-cleanup"), also("Equipment leaves the books", "asset-out"), also("Debts are written off", "write-off"), also("Loans to insiders", "loans")}},
	// XIII Labour
	"clipped-sparrow": {"org", []sign{typical("Salaries come late or are skipped", "pay-dates"), typical("Tax and pension are kept back", "statutory"), typical("Staff pay part of their salary back", "staff-contrib")}},
	// XIV Professional enablers
	"notary-owl":      {"org", []sign{typical("Legal costs jump", "legal-rise"), also("Loans or transfers to insiders", "loans"), also("Fees for management or coordination", "vague-fee")}},
	"two-hat-otter":   {"payee", []sign{typical("An employee is also a supplier", "staff-vendor"), also("An auditor sells other services", "auditor")}},
	"whitewash-egret": {"org", []sign{typical("Publicity costs jump", "publicity-rise"), also("Legal costs jump", "legal-rise")}},
}

// Safeguarding cards are never matched against books, and never investigated
// by a controller. They go to the safeguarding channel.
var safeguarding = []string{"anglerfish", "old-walrus", "cowbird", "hyena-pack", "hollow-pelican"}

// Safeguarding tells whether a card is about abuse of people.
func Safeguarding(id string) bool { return slices.Contains(safeguarding, id) }

// Sign is one track as it shows in these books.
type Sign struct {
	Text     string   `json:"text"`
	Core     bool     `json:"core"`
	Status   string   `json:"status"` // seen, clear, untested
	Severity string   `json:"severity"`
	Findings []string `json:"findings"`
}

type Track struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`  // books, field, desk, safeguarding
	Level  string `json:"level"` // clear, some, faint, none, untested; empty where books cannot tell
	Signs  []Sign `json:"signs"`
	Seen   int    `json:"seen"`
	Around []Link `json:"around"` // who the signs have in common
	score  int
}

// who names the payees that a finding is about. Findings that merely list many
// payees say little about each.
func who(b *ledger.Books, f *Finding) (out []string) {
	out = append(out, f.Names...)
	if len(out) == 0 && len(f.Txns) <= 12 {
		for _, id := range f.Txns {
			if n := b.Txns[id-1].Name; n != "" && !slices.Contains(out, n) && !cashName.MatchString(n) {
				out = append(out, n)
			}
		}
	}
	if len(out) > 4 {
		return nil
	}
	return
}

// Tracks compares the findings with the beasts. Findings that the examiner has
// explained are left out, so the picture follows the assessment.
func Tracks(r *Result, b *ledger.Books, explained func(id string) bool) (out []Track) {
	ran := map[string]bool{}
	for _, t := range r.Tests {
		ran[t.ID] = t.Status == "run"
	}
	by := map[string][]*Finding{}
	for i := range r.Findings {
		f := &r.Findings[i]
		if explained == nil || !explained(f.ID) {
			by[f.Test] = append(by[f.Test], f)
		}
	}
	rank := map[string]int{"low": 1, "medium": 2, "high": 3}
	for _, a := range bestiary.All.Beasts {
		t := Track{ID: a.ID, Kind: "books", Signs: []Sign{}, Around: []Link{}}
		h, ok := hunts[a.ID]
		if !ok {
			t.Kind = "field"
			if a.Family == "X" {
				t.Kind = "desk"
			}
			if slices.Contains(safeguarding, a.ID) {
				t.Kind = "safeguarding"
			}
			out = append(out, t)
			continue
		}
		serious, coreHigh, coreSerious, run := 0, false, false, false
		type sub struct {
			name          string
			serious, seen int
			core          bool
		}
		subs := map[string]*sub{}
		for _, s := range h.Signs {
			v := Sign{Text: s.Text, Core: s.Core, Status: "untested", Findings: []string{}}
			best := 0
			names := map[string]int{}
			for _, id := range s.Tests {
				if ran[id] {
					run = true
					if v.Status == "untested" {
						v.Status = "clear"
					}
				}
				for _, f := range by[id] {
					v.Status = "seen"
					v.Findings = append(v.Findings, f.ID)
					if rank[f.Severity] > best {
						best, v.Severity = rank[f.Severity], f.Severity
					}
					for _, n := range who(b, f) {
						k := ledger.Norm(n)
						if subs[k] == nil {
							subs[k] = &sub{name: n}
						}
						names[k] = max(names[k], rank[f.Severity])
					}
				}
			}
			for k, v := range names {
				subs[k].seen++
				if v >= 2 {
					subs[k].serious++
					subs[k].core = subs[k].core || s.Core
				}
			}
			if v.Status == "seen" {
				t.Seen++
			}
			if best >= 2 {
				serious++
				coreHigh = coreHigh || s.Core && best == 3
				coreSerious = coreSerious || s.Core
			}
			t.score += best
			t.Signs = append(t.Signs, v)
		}
		joined := h.About == "org"
		for _, k := range keys(subs) {
			if v := subs[k]; v.seen >= 2 {
				t.Around = append(t.Around, Link{v.name, plural(v.seen, "sign", "signs")})
				joined = joined || v.serious >= 2 && v.core
			}
		}
		sort.SliceStable(t.Around, func(i, j int) bool { return t.Around[i].Why > t.Around[j].Why })
		if len(t.Around) > 6 {
			t.Around = t.Around[:6]
		}
		// The rule is printed in the report so that a reader can check it.
		switch {
		case !run && t.Seen == 0:
			t.Level = "untested"
		case t.Seen == 0:
			t.Level = "none"
		case coreHigh && serious >= 2 && joined:
			t.Level = "clear"
		case coreHigh, coreSerious && serious >= 2 && joined:
			t.Level = "some"
		default:
			t.Level = "faint"
		}
		out = append(out, t)
	}
	order := map[string]int{"clear": 0, "some": 1, "faint": 2, "none": 3, "untested": 4, "": 5}
	sort.SliceStable(out, func(i, j int) bool {
		if order[out[i].Level] != order[out[j].Level] {
			return order[out[i].Level] < order[out[j].Level]
		}
		return out[i].score > out[j].score
	})
	return
}

// BeastsOf names the beasts that a test can point to, the typical ones first.
func BeastsOf(test string) (out []string) {
	var more []string
	for _, a := range bestiary.All.Beasts {
		in, own := false, false
		for _, s := range hunts[a.ID].Signs {
			if slices.Contains(s.Tests, test) {
				in, own = true, own || s.Core
			}
		}
		if own {
			out = append(out, a.ID)
		} else if in {
			more = append(more, a.ID)
		}
	}
	return append(out, more...)
}

// BeastOfTheory gives the card that shows a case theory best.
var BeastOfTheory = map[string]string{
	"shell": "hermit-crab", "kickback": "bloated-bullfrog", "twice": "swarm-locust", "expenses": "gorged-tick", "ghost": "nesting-cuckoo", "diverted": "spoofed-mongoose",
	"user": "firewall-sloth", "bribe": "turnstile-lynx", "diversion": "famine-buffalo", "overstated": "year-end-swallow", "saltake": "clipped-sparrow", "coverup": "hoarfrost-moth",
}

// Hunted lists the tests behind each beast.
func Hunted() map[string][]string {
	out := map[string][]string{}
	for id, h := range hunts {
		for _, s := range h.Signs {
			out[id] = append(out[id], s.Tests...)
		}
	}
	return out
}
