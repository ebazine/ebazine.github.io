package fraud

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"

	"crookbook/internal/ledger"
)

// A case theory joins findings about one supplier, person, user or the whole
// organisation into one possible explanation that can be tested. This follows
// the fraud theory approach that examiners use: look at the data, form a theory
// of the worst case, test it, and drop or refine it.
//
// A theory needs indicators of different kinds. Ten sequential invoices are one
// kind of evidence. A shared bank account is another.

type kind struct {
	Name  string
	Tests []string
}

type theory struct {
	ID, About, Title, Story string
	Core                    []string // at least one of these is needed
	Alone                   []string // a high finding from one of these is enough
	Kinds                   []kind
	Innocent                string
	Steps, Papers, Ask      []string
}

type Kind struct {
	Name     string   `json:"name"`
	Findings []string `json:"findings"`
}
type Link struct {
	Name string `json:"name"`
	Why  string `json:"why"`
}

type Case struct {
	ID       string   `json:"id"`
	Theory   string   `json:"theory"`
	Title    string   `json:"title"`
	Subject  string   `json:"subject"`
	Strength string   `json:"strength"` // strong, moderate, weak
	Story    string   `json:"story"`
	Kinds    []Kind   `json:"kinds"`
	Against  []string `json:"against"` // what speaks against the theory
	Innocent string   `json:"innocent"`
	Links    []Link   `json:"links"`
	Amount   Money    `json:"amount"`
	Txns     []int    `json:"txns"`
	Steps    []string `json:"steps"`
	Papers   []string `json:"papers"`
	Ask      []string `json:"ask"`
	score    int
}

var theories = []theory{
	{ID: "shell", About: "payee", Title: "%s may be a shell supplier", Story: "The supplier may exist only on paper, set up or controlled by an insider who approves or enters its invoices.",
		Core:  []string{"seq-invoice", "vendor-staff", "bare-vendor", "related-party", "new-vendor"},
		Alone: []string{"related-party"},
		Kinds: []kind{
			{"Who the supplier is", []string{"vendor-staff", "staff-vendor", "vendor-vendor", "bare-vendor", "unlisted", "new-vendor", "inactive-vendor", "similar-vendor", "related-party"}},
			{"The invoices", []string{"seq-invoice", "same-amount", "round", "thin-text", "cross-vendor", "dup-invoice", "words", "one-time", "vague-fee"}},
			{"Avoiding control", []string{"below-limit", "split", "paid-before", "benford2"}},
			{"Special treatment", []string{"rush-pay", "user-vendor", "price-creep", "size-jump", "vendor-switch", "concentration"}},
			{"The payment", []string{"payee-bank", "bank-only", "changed-payee", "cheque-dup"}},
			{"The records", []string{"changed-amount", "changed-date", "late-edit", "backdated", "visit-cleanup"}}},
		Innocent: "A small, new business with one main client and simple invoices, run by someone who also knows the staff.",
		Steps:    []string{"Look the supplier up in the company and tax registers. Note owners, address and start date.", "Visit the address without notice.", "Compare bank account, phone and signatures with staff records.", "Trace each payment to the bank account that received it.", "Check that each service or delivery took place. Speak with the people who received it."},
		Papers:   []string{"All invoices, with tax receipt numbers", "Contract, quotes and evaluation minutes", "Supplier registration form and who approved it", "Proof of delivery or reports", "Bank payment orders with beneficiary names"},
		Ask:      []string{"How did you find this supplier?", "Who do you speak with there? Have you met them?", "Who checked the delivery, and how?", "Who can add a supplier or change its bank account?"}},

	{ID: "kickback", About: "payee", Title: "%s may be paying kickbacks", Story: "The supplier is real but favoured. Prices may include a share for the person who gives it the work.",
		Core: []string{"price-creep", "vendor-switch", "rush-pay", "rotation", "user-vendor", "related-party"},
		Kinds: []kind{
			{"Price", []string{"price-creep", "size-jump", "outlier", "vendor-switch"}},
			{"Competition", []string{"rotation", "concentration", "below-limit", "split"}},
			{"Special treatment", []string{"rush-pay", "user-vendor", "paid-before", "late-edit"}},
			{"Relations", []string{"related-party", "vendor-staff", "staff-vendor", "words"}}},
		Innocent: "A good supplier under a framework agreement, with prices that rose for everyone.",
		Steps:    []string{"Compare unit prices with three independent quotes for the same date.", "Read the losing quotes. Look for shared wording, phone numbers and errors.", "Check quantity and quality on site.", "Find out who proposed, evaluated and approved the supplier each time."},
		Papers:   []string{"Tender files with all quotes", "Price list and contract with changes", "Goods received notes", "Conflict of interest declarations of those involved"},
		Ask:      []string{"Who decides which suppliers are invited?", "Why was the earlier supplier dropped?", "Have you ever refused an invoice from them?"}},

	{ID: "twice", About: "payee", Title: "Costs from %s may have been paid or charged twice", Story: "The same invoice or activity may have been used more than once, for a second payment or a second donor.",
		Core:  []string{"dup-invoice", "dup-payment", "double-fund", "two-routes", "event-clone", "cross-vendor"},
		Alone: []string{"double-fund", "two-routes"},
		Kinds: []kind{
			{"Same invoice or amount", []string{"dup-invoice", "dup-payment", "cross-vendor", "same-amount"}},
			{"Two payers", []string{"double-fund", "two-routes", "cost-move"}},
			{"Copied activity", []string{"event-clone"}},
			{"The records", []string{"changed-amount", "changed-date", "late-edit", "visit-cleanup"}}},
		Innocent: "Instalments, repeated orders at a fixed price, or a cost that two donors agreed to share.",
		Steps:    []string{"Get the supplier's own statement of invoices and payments.", "Compare both invoices side by side, including tax receipt numbers.", "Ask the other donor which invoices it was shown."},
		Papers:   []string{"Both original invoices", "Proof of payment for each", "Reports to every donor for the same months"},
		Ask:      []string{"How do you mark an invoice once it is paid?", "Which donors share this cost, and by what key?"}},

	{ID: "expenses", About: "person", Title: "%s may have claimed false travel or expenses", Story: "Trips, allowances or purchases may be invented, overlapping or claimed from two sources.",
		Core:  []string{"perdiem-overlap", "allowance-high", "two-routes", "own-pay"},
		Alone: []string{"perdiem-overlap", "two-routes", "allowance-high"},
		Kinds: []kind{
			{"Travel", []string{"perdiem-overlap", "allowance-high"}},
			{"Refunds", []string{"two-routes", "own-pay", "changed-payee"}},
			{"Open advances", []string{"advances", "write-off"}},
			{"Doubtful text", []string{"words", "officials", "ineligible", "no-payee"}}},
		Innocent: "A busy month in the field, or a cost that the person really paid first.",
		Steps:    []string{"Lay the claims over a calendar with leave, timesheets and other trips.", "Compare with vehicle logs, hotel records and attendance lists.", "Check tax receipts with the revenue authority.", "Call people the person said they met."},
		Papers:   []string{"Travel requests and reports", "Original receipts", "Vehicle log books", "Timesheets and leave records"},
		Ask:      []string{"Describe the trip, day by day.", "Who travelled with you?", "Who approves your claims?"}},

	{ID: "ghost", About: "person", Title: "%s may be a ghost employee", Story: "Salary may be paid for someone who does not exist, has left or does not work for the project.",
		Core:  []string{"ghost", "salary-unlisted", "staff-shared"},
		Alone: []string{"ghost", "salary-unlisted"},
		Kinds: []kind{
			{"Identity", []string{"ghost", "salary-unlisted", "bare-vendor"}},
			{"Bank details", []string{"staff-shared", "payee-bank"}},
			{"Pay", []string{"salary-twice", "salary-jump"}}},
		Innocent: "A new or former employee with an incomplete record.",
		Steps:    []string{"Meet the person and see an identity card.", "Ask colleagues, separately, what the person does.", "Check the registration with the pension authority.", "Ask the bank who owns the account."},
		Papers:   []string{"Contract and recruitment file", "Payslips and signed timesheets", "Pension and tax declarations that list staff by name"},
		Ask:      []string{"Who works in this office? Name everyone.", "Who adds and removes staff on the payroll?"}},

	{ID: "diverted", About: "payee", Title: "Payments booked to %s may have gone to someone else", Story: "The books name one payee, but the money may have reached another account.",
		Core:  []string{"payee-bank", "changed-payee", "void-cleared"},
		Alone: []string{"payee-bank", "changed-payee", "void-cleared"},
		Kinds: []kind{
			{"The bank", []string{"payee-bank", "void-cleared", "bank-only", "books-only", "uncleared"}},
			{"The records", []string{"changed-payee", "changed-amount", "late-edit", "deleted"}},
			{"Cheques", []string{"cheque-dup", "cheque-gap"}}},
		Innocent: "The supplier uses its owner's private account.",
		Steps:    []string{"Get the payment order and cleared cheque directly from the bank.", "Ask the supplier whether the money arrived.", "Find out who changed the entry and when."},
		Papers:   []string{"Bank payment orders with beneficiary", "Cleared cheques, front and back", "The supplier's statement of account"},
		Ask:      []string{"Who prepares payments in the e-banking system?", "Who can change bank details?"}},

	{ID: "user", About: "user", Title: "%s may be hiding something in the records", Story: "One user's entries stand out in several ways. Fraud often needs changes by the person who runs the books.",
		Core: []string{"changed-payee", "changed-amount", "deleted", "own-pay", "visit-cleanup", "backdated"},
		Kinds: []kind{
			{"Changed or deleted", []string{"changed-payee", "changed-amount", "changed-date", "deleted", "late-edit"}},
			{"Time of entry", []string{"backdated", "odd-hours", "visit-cleanup"}},
			{"Own interest", []string{"own-pay", "user-vendor"}},
			{"Control", []string{"one-hand", "generic-login"}}},
		Innocent: "The only bookkeeper catches up on a backlog and corrects honest mistakes.",
		Steps:    []string{"List everything this user changed, and compare each version with the paper.", "Check whether the login is shared.", "Compare entry times with office attendance.", "Keep the user away from the books while you copy them."},
		Papers:   []string{"Audit trail for this user", "User list with rights", "Vouchers behind each changed entry"},
		Ask:      []string{"What do you do when you find a mistake?", "Who else knows your password?", "Who reviews your work, and how do they show it?"}},

	{ID: "bribe", About: "org", Title: "Money or favours may have gone to officials", Story: "Payments may have been made to win a decision, a permit or silence.",
		Core:  []string{"words", "officials"},
		Alone: []string{"words"},
		Kinds: []kind{
			{"Wording of the payment", []string{"words"}},
			{"Officials as recipients", []string{"officials"}}},
		Innocent: "Officials took part in an activity and received an agreed, documented allowance.",
		Steps:    []string{"List every payment to officials, with purpose and approver.", "Compare with the decisions or permits received in the same weeks.", "Check whether their employer also paid them.", "Get legal advice before you contact a public official."},
		Papers:   []string{"Invitations and attendance lists", "The agreed rate for officials", "Permits and approvals with dates", "Signed receipts with identity numbers"},
		Ask:      []string{"What was the payment for?", "What would have happened without it?", "Who approved it?"}},

	{ID: "diversion", About: "org", Title: "Donor money may have been used for other purposes", Story: "The money that should be left is not there, or was lent or moved between donors.",
		Core:  []string{"fund-cover", "loans", "grant-receipt", "statutory"},
		Alone: []string{"grant-receipt"},
		Kinds: []kind{
			{"Money missing", []string{"fund-cover", "grant-receipt", "undeposited", "hidden-account"}},
			{"Money lent or moved", []string{"loans", "fund-borrow", "cost-move", "alloc-shift", "rush-out"}},
			{"Bills left unpaid", []string{"statutory", "accrual-open"}},
			{"Forced balances", []string{"parked", "je-bank", "unbalanced", "write-off"}}},
		Innocent: "Late grant payments that the partner bridged with other funds, openly and with approval.",
		Steps:    []string{"Get all balances directly from the bank, for the same day, including accounts that are not in the books.", "Reconcile unspent funds per donor with those balances.", "Follow each loan and transfer to its end.", "Check tax and pension payments with the authorities."},
		Papers:   []string{"Bank confirmation of all accounts and signatories", "Fund balance per donor", "Loan agreements and board decisions", "Tax and pension clearance"},
		Ask:      []string{"What do you do when one donor pays late?", "Which bank accounts does the organisation have?", "Who decides on loans?"}},

	{ID: "overstated", About: "org", Title: "Reports to the donor may show more spending than took place", Story: "Costs may have been added or moved near a deadline so that the budget looks used.",
		Core: []string{"accrual-open", "reversal", "spend-spike", "outside-period", "cost-move"},
		Kinds: []kind{
			{"Costs without payment", []string{"accrual-open", "reversal"}},
			{"Timing", []string{"spend-spike", "outside-period", "changed-date", "asset-late"}},
			{"Moved between donors", []string{"cost-move", "double-fund"}},
			{"Copied activity", []string{"event-clone"}}},
		Innocent: "Real activities that were delayed and booked late.",
		Steps:    []string{"Rebuild the donor report from the ledger, line by line.", "Test the last month and the month after the period end in full.", "Ask creditors to confirm what they are owed."},
		Papers:   []string{"Donor reports with the ledger extract behind them", "Contracts and invoices for accrued costs", "Agreed budget changes"},
		Ask:      []string{"How do you prepare the donor report?", "What was still unpaid when the report was signed?"}},

	{ID: "saltake", About: "org", Title: "Staff may be made to pay back part of their salary", Story: "The donor pays the full salary, and staff return a part in cash or by transfer.",
		Core:     []string{"staff-contrib"},
		Alone:    []string{"staff-contrib"},
		Kinds:    []kind{{"Money from staff", []string{"staff-contrib"}}, {"Pay", []string{"salary-jump", "salary-twice"}}},
		Innocent: "A voluntary welfare fund with written rules, that staff can leave.",
		Steps:    []string{"Interview staff one by one, away from the office. Protect them from reprisals.", "Compare contracts, payslips and bank transfers.", "Look for regular cash withdrawals just after pay day in accounts that staff agree to show."},
		Papers:   []string{"Employment contracts", "Payslips", "Rules and accounts of any staff fund"},
		Ask:      []string{"What salary did you agree on when you were hired?", "Is anyone expected to contribute?", "What happens to someone who says no?"}},

	{ID: "coverup", About: "org", Title: "Records may have been cleaned up or hidden", Story: "Files or entries are missing, renamed or created after the visit was announced.",
		Core:  []string{"visit-cleanup", "missing-file", "hidden-file", "export-match", "number-gap"},
		Alone: []string{"export-match"},
		Kinds: []kind{
			{"Files", []string{"missing-file", "hidden-file"}},
			{"Entries", []string{"visit-cleanup", "deleted", "number-gap", "backdated"}},
			{"Differences", []string{"export-match", "book-check", "unbalanced"}}},
		Innocent: "An old test file, a change of computer, or work to catch up before the audit.",
		Steps:    []string{"Ask for the missing files by name, and for backups.", "Compare balances with last year's audited accounts.", "Secure the computer or a full copy, with consent.", "Ask the external accountant for their copy."},
		Papers:   []string{"Backups from before the visit was announced", "Last audited accounts and trial balance", "List of computers and users"},
		Ask:      []string{"Where are the backups?", "Which computers have held the books?", "Who worked on the books in the last month?"}},
}

func wordIn(s, w string) bool {
	return regexp.MustCompile(`(^|[^\pL\pN])` + regexp.QuoteMeta(w) + `($|[^\pL\pN])`).MatchString(s)
}

func (x *ctx) cases(r *Result) []Case {
	sev := map[string]int{"high": 3, "medium": 2, "low": 1}
	ran := map[string]string{}
	for _, t := range r.Tests {
		if t.Status == "run" {
			ran[t.ID] = t.Name
		}
	}
	// Who each finding is about.
	staff := x.employees()
	vendor := map[string]ledger.Party{}
	for _, p := range x.b.Parties {
		if p.Kind == "vendor" {
			vendor[ledger.Norm(p.Name)] = p
		}
	}
	users := map[string]bool{}
	for _, t := range x.b.Txns {
		users[t.User] = true
	}
	for _, a := range x.b.Audit {
		users[a.User] = true
	}
	delete(users, "")
	type subj struct {
		name string
		fs   []*Finding
	}
	sub := map[string]map[string]*subj{"payee": {}, "person": {}, "user": {}, "org": {"org": {}}}
	put := func(k, n string, f *Finding) {
		id := ledger.Norm(n)
		if id == "" || cashName.MatchString(n) && k != "user" {
			return
		}
		if sub[k][id] == nil {
			sub[k][id] = &subj{name: n}
		}
		if !slices.Contains(sub[k][id].fs, f) {
			sub[k][id].fs = append(sub[k][id].fs, f)
		}
	}
	for i := range r.Findings {
		f := &r.Findings[i]
		sub["org"]["org"].fs = append(sub["org"]["org"].fs, f)
		// Findings that merely list many payees say little about each.
		var who []string
		who = append(who, f.Names...)
		if len(who) == 0 && len(f.Txns) <= 12 {
			for _, id := range f.Txns {
				if n := x.b.Txns[id-1].Name; n != "" && !slices.Contains(who, n) {
					who = append(who, n)
				}
			}
		}
		if len(who) <= 4 {
			for _, n := range who {
				if staff[ledger.Norm(n)] != "" {
					put("person", n, f)
				} else {
					put("payee", n, f)
				}
			}
		}
		for u := range users {
			if wordIn(f.Title+" "+f.Detail, u) {
				put("user", u, f)
			}
		}
	}
	var out []Case
	for _, th := range theories {
		for _, id := range keys(sub[th.About]) {
			s := sub[th.About][id]
			if th.ID == "user" && id == "org" {
				continue
			}
			c := Case{Theory: th.ID, Subject: s.name, Title: th.Title, Story: th.Story, Innocent: th.Innocent, Steps: th.Steps, Papers: th.Papers, Ask: th.Ask, Links: []Link{}, Against: []string{}}
			if th.About != "org" {
				c.Title = fmt.Sprintf(th.Title, s.name)
			}
			core, alone, top, serious := false, false, 0, 0
			seen, hit := map[int]bool{}, map[string]bool{}
			for _, k := range th.Kinds {
				var ids []string
				best := 0
				for _, f := range s.fs {
					if !slices.Contains(k.Tests, f.Test) {
						continue
					}
					ids = append(ids, f.ID)
					hit[f.Test] = true
					best = max(best, sev[f.Severity])
					core = core || slices.Contains(th.Core, f.Test)
					alone = alone || f.Severity == "high" && slices.Contains(th.Alone, f.Test)
					for _, t := range f.Txns {
						if !seen[t] {
							seen[t] = true
							c.Txns = append(c.Txns, t)
						}
					}
					// Everyone else named in the same finding.
					for _, n := range f.Names {
						if ledger.Norm(n) != id && !slices.ContainsFunc(c.Links, func(l Link) bool { return l.Name == n }) && len(c.Links) < 8 && (len(f.Names) == 1 || th.About != "org" && len(f.Names) <= 4) {
							c.Links = append(c.Links, Link{n, f.Title})
						}
					}
				}
				if len(ids) > 0 {
					c.Kinds = append(c.Kinds, Kind{k.Name, ids})
					top += best
					if best >= 2 {
						serious++
					}
				}
			}
			// Someone with trips and advances of their own is hardly a ghost.
			if th.ID == "ghost" && !hit["ghost"] && !hit["salary-unlisted"] && len(x.payTo(s.name)) > len(filter(x.salaries(), func(t T) bool { return ledger.Norm(t.Name) == id })) {
				continue
			}
			if !core || !alone && (len(c.Kinds) < 2 || serious < 1) {
				continue
			}
			// The rule is printed in the report so that a reader can check it.
			switch {
			case serious >= 3:
				c.Strength = "strong"
			case serious >= 2 || alone:
				c.Strength = "moderate"
			default:
				c.Strength = "weak"
			}
			c.score = serious*10 + top
			for _, t := range c.Txns {
				if !x.b.Txns[t-1].IsPayment() || !strings.Contains(x.b.Txns[t-1].T(), "bill p") {
					c.Amount += x.b.Txns[t-1].Amount
				}
			}
			slices.Sort(c.Txns)
			if th.About == "payee" || th.About == "person" {
				us := map[string]int{}
				n := 0
				for _, t := range x.byName[id] {
					if t.User != "" {
						us[t.User]++
						n++
					}
				}
				for _, u := range keys(us) {
					if n >= 3 && us[u]*10 >= n*8 {
						c.Links = append(c.Links, Link{u, fmt.Sprintf("Entered %d of %d costs", us[u], n)})
					}
				}
				if th.About == "payee" && len(us) >= 2 && n >= 6 && len(us) > 0 {
					top := 0
					for _, v := range us {
						top = max(top, v)
					}
					if top*10 < n*7 {
						c.Against = append(c.Against, "Several users enter this payee's costs.")
					}
				}
			}
			if v, ok := vendor[id]; ok && th.About == "payee" {
				if v.TaxID != "" && v.Address != "" && v.Phone != "" {
					c.Against = append(c.Against, "Tax number, address and phone are on file. Check that they are real.")
				}
				if ts := x.byName[id]; len(ts) >= 10 && daysApart(ts[0], ts[len(ts)-1]) > 330 {
					c.Against = append(c.Against, fmt.Sprintf("Used %d times over %d months.", len(ts), daysApart(ts[0], ts[len(ts)-1])/30))
				}
			}
			var quiet []string
			for _, k := range th.Kinds {
				for _, t := range k.Tests {
					if ran[t] != "" && !hit[t] && slices.Contains(append(slices.Clone(th.Core), th.Alone...), t) && !slices.Contains(quiet, ran[t]) {
						quiet = append(quiet, ran[t])
					}
				}
			}
			if len(quiet) > 0 {
				c.Against = append(c.Against, "These key tests ran and found nothing here: "+strings.Join(quiet, "; ")+".")
			}
			h := sha256.Sum256([]byte("theory\x00" + th.ID + "\x00" + id))
			c.ID = hex.EncodeToString(h[:6])
			out = append(out, c)
		}
	}
	// One supplier gives one supplier theory: keep the better supported.
	drop := map[string]bool{}
	for _, a := range out {
		for _, b := range out {
			if a.Theory == "shell" && b.Theory == "kickback" && a.Subject == b.Subject {
				if a.score >= b.score {
					drop[b.ID] = true
				} else {
					drop[a.ID] = true
				}
			}
		}
	}
	out = slices.DeleteFunc(out, func(c Case) bool { return drop[c.ID] })
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].score != out[j].score {
			return out[i].score > out[j].score
		}
		return out[i].Amount > out[j].Amount
	})
	return out
}

// TheoryTests lists the tests that theories refer to.
func TheoryTests() (out []string) {
	for _, t := range theories {
		out = append(append(out, t.Core...), t.Alone...)
		for _, k := range t.Kinds {
			out = append(out, k.Tests...)
		}
	}
	return
}
