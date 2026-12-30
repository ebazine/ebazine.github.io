package fraud

import (
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"crookbook/internal/ledger"
)

// Tests that were added for the Bestiary: signs that its beasts leave in books
// and that no other test looked for.

var (
	diffRe     = regexp.MustCompile(`(?i)(rounding|differences?\b|discrepanc|varianc|over.{0,5}short|exchange (loss|gain|diff)|\bforex\b|\bfx (loss|gain)|ecarts?)`)
	ownAccRe   = regexp.MustCompile(`(?i)(\bown account|\bto (our|own|the other|other|second|savings?|reserve) (bank )?accounts?\b|fixed deposit|term deposit|savings? account|\breserve account|treasury (bills?|bonds?)|money market|unit trust)`)
	interestRe = regexp.MustCompile(`(?i)\binterest\b`)
	rateRe     = regexp.MustCompile(`(?i)(?:@|\brate\b|\btaux\b|\bcours\b)\s*(?:of|de|:|=)?\s*(\d[\d ,]*(?:\.\d+)?)`)
	auditorRe  = regexp.MustCompile(`(?i)(\b(external|statutory|financial|annual) audit\b|\baudit(ors?)?'? ?(fees?|services?|report)\b|\baudit of\b|commissaires? aux comptes)`)
	talkRe     = regexp.MustCompile(`(?i)(workshop|training|seminar|meeting|conference|retreat|catering|venue|hotel|per ?-?diem|travel|flights?|communicat|visibility|publicit|branding|media\b|launch|ceremon|formation|atelier)`)
	vagueRe    = regexp.MustCompile(`(?i)\b(management fees?|management services?|coordination (fees?|costs?|services?|support)|administrati(ve|on) (fees?|support|services?)|agency fees?|handling (fees?|charges?)|introduction fees?|brokerage|liaison( services?| fees?)?|success fees?|intermediar(y|ies)( fees?)?|facilitation services?)\b`)
	campaignRe = regexp.MustCompile(`(?i)\b(political|part(y|ies) (dues|funds?|contributions?|members?)|rall(y|ies)|elections?|electoral|election campaign|lobby(ing|ists?)?|petitions?|litigation|lawsuits?|court (case|costs?|fees?)|legal action|demonstrations?)\b`)
	harmlessRe = regexp.MustCompile(`(?i)(electoral (education|awareness)|civic|observ|cooking|demonstration (plots?|farms?|gardens?|fields?|kits?)|agri)`)
	legalFeeRe = regexp.MustCompile(`(?i)\b(legal|lawyers?|advocates?|attorneys?|notar(y|ies|ial)|law firm|solicitors?|avocats?)\b`)
	publicRe   = regexp.MustCompile(`(?i)\b(publicity|public relations|advert(s|ising|isements?)?|branding|visibility|media|press|videos?|documentary)\b`)
	mobileRe   = regexp.MustCompile(`(?:\+\d{1,3}[ -]?|\b0)[67]\d{1,2}[ -]?\d{3}[ -]?\d{3,4}\b`)
	fuelRe     = regexp.MustCompile(`(?i)\b(fuels?|petrol|diesel|gasoil|carburants?|essence)\b`)
	bankNameRe = regexp.MustCompile(`(?i)\b(bank|banque|microfinance|insurance|assurance)\b`)
)

// says looks for a pattern in the texts and the cost accounts of an entry.
func says(t T, re *regexp.Regexp) bool { return isStaffCost(t, re) }

func (x *ctx) costOf(re *regexp.Regexp) []T {
	return filter(x.costs, func(t T) bool { return says(t, re) })
}

func needCostOf(re *regexp.Regexp, why string) func(*ctx) string {
	return func(x *ctx) string {
		if s := needTxns(x); s != "" {
			return s
		}
		if len(x.costOf(re)) == 0 {
			return why
		}
		return ""
	}
}

func byPayee(ts []T) map[string][]T {
	m := map[string][]T{}
	for _, t := range ts {
		n := ledger.Norm(t.Name)
		m[n] = append(m[n], t)
	}
	return m
}

func (x *ctx) middle() time.Time {
	from, to := x.b.Period()
	return from.Add(to.Sub(from) / 2)
}

func pct(a, b Money) int {
	if b <= 0 {
		return 0
	}
	return int(100*float64(a)/float64(b) + .5)
}

func init() {
	Tests = append(Tests, []Test{
		{ID: "one-way", Scheme: "journals", Name: "Errors that always go one way", Looks: "Accounts for rounding, exchange and other differences where every entry costs the organisation money and none comes back.", Innocent: "A currency that only fell during the period, or one kind of fee booked to the wrong account.", Next: "The calculation behind ten of the entries, and who books them.", need: needTxns, run: func(x *ctx) (out []Finding) {
			type acc struct {
				ts   []T
				d, c int
				sum  Money
			}
			m := map[string]*acc{}
			for _, t := range x.live() {
				for _, l := range t.Lines {
					if l.Kind == "bank" || !diffRe.MatchString(l.Account) || reconRe.MatchString(l.Account) || l.Amount == 0 {
						continue
					}
					if m[l.Account] == nil {
						m[l.Account] = &acc{}
					}
					a := m[l.Account]
					a.ts, a.sum = append(a.ts, t), a.sum+l.Amount
					if l.Amount > 0 {
						a.d++
					} else {
						a.c++
					}
				}
			}
			for _, k := range keys(m) {
				a := m[k]
				if a.d < 6 || a.c*12 > a.d {
					continue
				}
				sev := "low"
				if a.d >= 9 {
					sev = "medium"
				}
				u := map[string]int{}
				for _, t := range a.ts {
					u[t.User]++
				}
				who := ""
				for _, n := range keys(u) {
					if n != "" && u[n]*10 >= len(a.ts)*8 {
						who = fmt.Sprintf(" %s entered %d of them.", n, u[n])
					}
				}
				f := x.f("one-way", sev, fmt.Sprintf("%d of %d differences on %s cost the organisation money", a.d, a.d+a.c, k), fmt.Sprintf("Honest errors fall both ways. These add up to %s.%s", x.money(a.sum), who), a.sum, nil, a.ts...)
				out = append(out, f)
			}
			return
		}},
		{ID: "alloc-shift", Scheme: "donor", Name: "Shared costs split by a moving key", Looks: "The same shared cost is divided between the same donors by different shares over time.", Innocent: "A new budget year, or staff who really moved between projects.", Next: "The written allocation key, who approved each change, and timesheets.", need: func(x *ctx) string {
			if s := needTxns(x); s != "" {
				return s
			}
			for _, t := range x.costs {
				if len(shares(t)) > 1 {
					return ""
				}
			}
			return "No entry splits a cost between donors. Ask how shared costs such as rent and salaries are divided."
		}, run: func(x *ctx) (out []Finding) {
			m := map[string][]T{}
			for _, t := range x.costs {
				if s := shares(t); len(s) > 1 {
					k := costAccount(t) + "\x00" + strings.Join(keys(s), ", ")
					m[k] = append(m[k], t)
				}
			}
			for _, k := range keys(m) {
				ts := m[k]
				p := strings.SplitN(k, "\x00", 2)
				first := strings.Split(p[1], ", ")[0]
				var seen []int
				change, lo, hi := 0, 100, 0
				for _, t := range ts {
					s := shares(t)[first]
					lo, hi = min(lo, s), max(hi, s)
					if len(seen) > 0 && max(s-seen[len(seen)-1], seen[len(seen)-1]-s) >= 8 {
						change++
					}
					seen = append(seen, s)
				}
				if len(ts) < 4 || change < 2 || hi-lo < 15 {
					continue
				}
				sev := "medium"
				if change < 3 {
					sev = "low"
				}
				out = append(out, x.f("alloc-shift", sev, fmt.Sprintf("The split of %s between %s changed %d times", p[0], p[1], change), fmt.Sprintf("The share of %s moved between %d%% and %d%% in %d entries. A key that follows the money left in each grant is a way to let one donor carry another's costs.", first, lo, hi, len(ts)), sum(ts), nil, ts...))
			}
			return
		}},
		{ID: "hidden-account", Scheme: "cash", Name: "Signs of an account outside the books", Looks: "Transfers to an own, savings or deposit account that are booked as a cost or missing from the books, and bank interest that was never recorded.", Innocent: "A deposit that was reported to the board and booked to the wrong account.", Next: "A confirmation from every bank of all accounts in the organisation's name, with signatories and balances.", need: needTxns, run: func(x *ctx) (out []Finding) {
			booked := filter(x.costs, func(t T) bool { return ownAccRe.MatchString(memos(t) + " " + t.Name) })
			for _, t := range booked {
				out = append(out, x.f("hidden-account", "high", "Transfer booked as a cost: "+firstOf(t.Memo, t.Name), fmt.Sprintf("%s on %s went to an account by its text, but was charged to %s. No bank account in the books received it.", x.money(t.Amount), day(t.Date), orDash(costAccount(t))), t.Amount, nil, t))
			}
			if len(x.b.Bank) == 0 {
				return
			}
			_, bank, _ := x.matchBank()
			var in Money
			n := 0
			for _, l := range bank {
				if l.Amount < 0 && ownAccRe.MatchString(l.Text) {
					out = append(out, x.f("hidden-account", "high", "Transfer to another account is not in the books: "+l.Text, fmt.Sprintf("The bank statement shows %s on %s.", x.money(-l.Amount), day(l.Date)), -l.Amount, nil))
				}
				if l.Amount > 0 && interestRe.MatchString(l.Text) {
					in += l.Amount
					n++
				}
			}
			if n > 0 {
				out = append(out, x.f("hidden-account", "medium", "Bank interest was never recorded", fmt.Sprintf("The bank paid interest %d times, %s in total. Agreements often say that interest belongs to the donor.", n, x.money(in)), in, nil))
			}
			return
		}},
		{ID: "fx-rate", Scheme: "donor", Name: "Exchange rate out of line", Looks: "Entries that state an exchange rate far from the other rates in the same weeks.", Innocent: "A small amount changed in cash, or a sharp move in the market.", Next: "Bank advice for each exchange, and the central bank's rate for that day.", need: func(x *ctx) string {
			if s := needTxns(x); s != "" {
				return s
			}
			if len(x.rates()) < 4 {
				return "Fewer than four entries state an exchange rate in their text. Compare bank advice with the central bank's rates by hand."
			}
			return ""
		}, run: func(x *ctx) (out []Finding) {
			rs := x.rates()
			for _, a := range rs {
				var near []float64
				for _, b := range rs {
					// Another currency has a rate of another size.
					if a.t != b.t && daysApart(a.t, b.t) <= 75 && b.v > a.v*.7 && b.v < a.v*1.4 {
						near = append(near, b.v)
					}
				}
				if len(near) < 3 {
					continue
				}
				slices.Sort(near)
				mid := near[len(near)/2]
				d := 100 * (a.v - mid) / mid
				if d > -5 && d < 5 {
					continue
				}
				sev := "medium"
				if d < -9 || d > 9 {
					sev = "high"
				}
				gone := Money(float64(a.t.Amount) * max(d, -d) / 100)
				out = append(out, x.f("fx-rate", sev, fmt.Sprintf("Exchanged at %s when others got about %s", trim(a.v), trim(mid)), fmt.Sprintf("%s of %s differs by %.1f%% from the rates that these books show in the same weeks. That is worth about %s.", orDash(t0(a.t)), day(a.t.Date), max(d, -d), x.money(gone.Round())), gone.Round(), nil, a.t))
			}
			return
		}},
		{ID: "auditor", Scheme: "tampering", Name: "Audit that is missing or not independent", Looks: "No audit cost over 15 months or more, an auditor who also sells other services, and changes of auditor.", Innocent: "The donor or a parent organisation pays the auditor.", Next: "The audit contract, terms of reference and management letter. Ask the auditor for them directly.", need: needTxns, run: func(x *ctx) (out []Finding) {
			au := x.costOf(auditorRe)
			from, to := x.b.Period()
			if len(au) == 0 {
				if m := int(to.Sub(from).Hours() / 24 / 30.4); m >= 15 && x.r.Spend > 0 {
					out = append(out, x.f("auditor", "low", fmt.Sprintf("No audit cost in %d months", m), "Ask who audits the organisation, who chose the auditor, and for the last management letter.", 0, nil))
				}
				return
			}
			by := byPayee(au)
			for _, n := range keys(by) {
				if n == "" {
					continue
				}
				fee := sum(by[n])
				other := filter(x.byName[n], func(t T) bool { return !says(t, auditorRe) })
				if o := sum(other); o*4 >= fee {
					out = append(out, x.f("auditor", "medium", by[n][0].Name+" audits the books and sells other services", fmt.Sprintf("Audit fees of %s and other services of %s. An auditor who depends on the client for more work is less free to report.", x.money(fee), x.money(o)), o, []string{by[n][0].Name}, append(slices.Clone(by[n]), other...)...))
				}
			}
			if len(by) > 1 {
				var ns []string
				for _, n := range keys(by) {
					ns = append(ns, by[n][0].Name)
				}
				out = append(out, x.f("auditor", "low", "The auditor changed", "Audit fees went to "+short(ns, 5)+". Ask the earlier auditor why the work ended.", sum(au), ns, au...))
			}
			return
		}},
		{ID: "pay-dates", Scheme: "payroll", Name: "Salaries paid late or skipped", Looks: "Staff who wait more than ten days too long between two salary payments.", Innocent: "Unpaid leave, a new contract, or a grant that arrived late.", Next: "Payslips and the bank transfers of the months in question. Ask staff, one by one.", need: func(x *ctx) string {
			if s := needTxns(x); s != "" {
				return s
			}
			if len(x.salaries()) < 6 {
				return "Too few salary payments were recognised."
			}
			return ""
		}, run: func(x *ctx) (out []Finding) {
			late := map[string][]T{}
			by := byPayee(x.salaries())
			var names []string
			for _, n := range keys(by) {
				ts := by[n]
				if n == "" || len(ts) < 4 {
					continue
				}
				for i := 1; i < len(ts); i++ {
					if d := daysApart(ts[i-1], ts[i]); d > 41 && d < 200 {
						k := ts[i].Date.Format("2006-01")
						late[k] = append(late[k], ts[i])
						if !slices.Contains(names, ts[i].Name) {
							names = append(names, ts[i].Name)
						}
					}
				}
			}
			if len(late) == 0 {
				return
			}
			var ts []T
			var ms []string
			for _, k := range keys(late) {
				ts = append(ts, late[k]...)
				ms = append(ms, late[k][0].Date.Format("January 2006"))
			}
			sev := "low"
			if len(late) >= 2 && len(names) >= 2 {
				sev = "medium"
			}
			out = append(out, x.f("pay-dates", sev, fmt.Sprintf("Salaries came late for %s", plural(len(names), "person", "people")), fmt.Sprintf("Payment was more than ten days late, or a month was skipped, before %s. Compare with what the donor reports show for the same months.", short(ms, 6)), sum(ts), names, ts...))
			return
		}},
		{ID: "pass-through", Scheme: "donor", Name: "Most of the money is passed on", Looks: "More than half of all costs are onward grants to other organisations.", Innocent: "The agreement is for a fund manager whose task is to pass money on.", Next: "What the partner does itself, its fee, and the due diligence of each recipient.", need: needCostOf(subRe, "No onward grants were recognised."), run: func(x *ctx) (out []Finding) {
			ts := x.costOf(subRe)
			p := pct(sum(ts), x.r.Spend)
			if p < 50 {
				return
			}
			sev := "low"
			if p >= 70 {
				sev = "medium"
			}
			var ns []string
			for _, v := range byPayee(ts) {
				ns = append(ns, v[0].Name)
			}
			sort.Strings(ns)
			return []Finding{x.f("pass-through", sev, fmt.Sprintf("%d%% of all costs are passed on to others", p), "Ask the partner three practical questions about the work in the field. Someone who only lends a name cannot answer them. Recipients: "+short(ns, 6)+".", sum(ts), nil, ts...)}
		}},
		{ID: "talk-heavy", Scheme: "donor", Name: "Workshops and travel outweigh the work", Looks: "Workshops, travel and publicity take most of the costs other than salaries.", Innocent: "A project whose purpose is training.", Next: "The results framework: who was reached, and what changed for them.", need: needTxns, run: func(x *ctx) (out []Finding) {
			var talk, all Money
			var ts []T
			for _, t := range x.costs {
				if says(t, purePayRe) || taxRe.MatchString(t.Name) || socialRe.MatchString(t.Name) || strings.Contains(t.T(), "paycheck") {
					continue
				}
				all += t.Amount
				if says(t, talkRe) {
					talk += t.Amount
					ts = append(ts, t)
				}
			}
			p := pct(talk, all)
			if len(ts) < 15 || p < 60 {
				return
			}
			sev := "low"
			if p >= 75 {
				sev = "medium"
			}
			return []Finding{x.f("talk-heavy", sev, fmt.Sprintf("%d%% of programme costs are workshops, travel and publicity", p), fmt.Sprintf("%s of %s, salaries not counted. Work out the cost for each person who was reached.", x.money(talk), x.money(all)), talk, nil, ts...)}
		}},
		{ID: "vague-fee", Scheme: "suppliers", Name: "Fees for management or coordination", Looks: "Payments to outside companies for management, coordination, liaison or handling, without a product that can be checked.", Innocent: "An agreed fee to a lead partner or a freight agent.", Next: "The contract, who owns the company, and what it delivered.", need: needTxns, run: func(x *ctx) (out []Finding) {
			staff := x.employees()
			known := map[string]bool{}
			lists := false
			for _, p := range x.b.PartiesOf("vendor") {
				lists = true
				if p.TaxID != "" && p.Address != "" {
					known[ledger.Norm(p.Name)] = true
				}
			}
			by := byPayee(filter(x.costs, func(t T) bool {
				return vagueRe.MatchString(memos(t)) && !bankNameRe.MatchString(t.Name)
			}))
			for _, n := range keys(by) {
				ts := by[n]
				if n == "" || staff[n] != "" {
					continue
				}
				bare := lists && !known[n]
				sev := "low"
				switch {
				case bare && (len(ts) >= 2 || sum(ts) >= x.p90):
					sev = "high"
				case len(ts) >= 2 || sum(ts) >= x.p90 || bare:
					sev = "medium"
				}
				d := fmt.Sprintf("%s for \"%s\".", plural(len(ts), "payment", "payments"), ts[0].Memo)
				if bare {
					d += " The supplier has no tax number or address on file."
				}
				out = append(out, x.f("vague-fee", sev, ts[0].Name+" was paid for a service that is hard to check", d, sum(ts), []string{ts[0].Name}, ts...))
			}
			return
		}},
		{ID: "campaign", Scheme: "corruption", Name: "Political, court or lobbying costs", Looks: "Wording that points to parties, elections, lobbying or lawsuits.", Innocent: "Voter education that the agreement covers, or a dispute with a supplier.", Next: "The approved budget line, and what the partner published in the local language.", need: needTxns, run: func(x *ctx) (out []Finding) {
			by := byPayee(filter(x.costs, func(t T) bool { return says(t, campaignRe) && !says(t, harmlessRe) }))
			for _, n := range keys(by) {
				ts := by[n]
				out = append(out, x.f("campaign", "medium", "Text points to politics, lobbying or a court case: "+firstOf(ts[0].Memo, costAccount(ts[0])), fmt.Sprintf("%s to %s. Few grants allow this without approval.", plural(len(ts), "payment", "payments"), orDash(ts[0].Name)), sum(ts), one(ts[0].Name), ts...))
			}
			return
		}},
		{ID: "legal-rise", Scheme: "corruption", Name: "Legal costs jump", Looks: "Costs for lawyers and notaries that are three times higher in the second half of the period.", Innocent: "A land purchase, a new office or a labour dispute.", Next: "The instruction to the lawyer, and what the opinion was asked to answer.", need: needTxns, run: func(x *ctx) []Finding {
			return x.rise("legal-rise", "Legal costs", legalFeeRe, "Look at what happened when they rose: a finding, a transfer of property or a dispute.")
		}},
		{ID: "publicity-rise", Scheme: "corruption", Name: "Publicity costs jump", Looks: "Costs for media, publicity and branding that are three times higher in the second half of the period.", Innocent: "A campaign that was planned for the end of the project.", Next: "The communication plan, and whether open findings date from the same months.", need: needTxns, run: func(x *ctx) []Finding {
			return x.rise("publicity-rise", "Publicity costs", publicRe, "Compare what was said in public with the open findings of the same months.")
		}},
		{ID: "phone-shared", Scheme: "cash", Name: "One mobile number behind several recipients", Looks: "The same mobile money number in payments to different names.", Innocent: "A family or a group that shares one phone, with signed consent.", Next: "The provider's record of who owns the number. Call the recipients on other numbers.", need: func(x *ctx) string {
			if s := needTxns(x); s != "" {
				return s
			}
			for _, t := range x.pays {
				if mobileRe.MatchString(memos(t) + " " + t.Name) {
					return ""
				}
			}
			return "No payment text holds a mobile number. For mobile money, get the provider's payment file with names and numbers."
		}, run: func(x *ctx) (out []Finding) {
			m := map[string][]T{}
			for _, t := range x.pays {
				for _, p := range mobileRe.FindAllString(memos(t)+" "+t.Name, -1) {
					d := ledger.Digits(p)
					d = d[max(0, len(d)-9):]
					if !slices.Contains(m[d], t) {
						m[d] = append(m[d], t)
					}
				}
			}
			for _, d := range keys(m) {
				by := byPayee(m[d])
				delete(by, "")
				if len(by) < 2 {
					continue
				}
				var ns []string
				for _, k := range keys(by) {
					ns = append(ns, by[k][0].Name)
				}
				sev := "medium"
				if len(by) >= 3 {
					sev = "high"
				}
				out = append(out, x.f("phone-shared", sev, fmt.Sprintf("%d recipients share the mobile number ending in %s", len(by), d[max(0, len(d)-4):]), "Paid to "+short(ns, 6)+".", sum(m[d]), ns, m[d]...))
			}
			return
		}},
		{ID: "fuel-rise", Scheme: "assets", Name: "Fuel costs without more travel", Looks: "Fuel costs that nearly double while travel and field allowances do not rise.", Innocent: "A generator, or a higher fuel price.", Next: "Vehicle log books, fuel cards and the list of vehicles. Compare litres with kilometres.", need: needCostOf(fuelRe, "No fuel costs were recognised."), run: func(x *ctx) (out []Finding) {
			mid := x.middle()
			half := func(re *regexp.Regexp, not *regexp.Regexp) (a, b Money, ts []T) {
				for _, t := range x.costs {
					if !says(t, re) || not != nil && says(t, not) {
						continue
					}
					if t.Date.Before(mid) {
						a += t.Amount
					} else {
						b += t.Amount
						ts = append(ts, t)
					}
				}
				return
			}
			a, b, ts := half(fuelRe, nil)
			ta, tb, _ := half(perdiemRe, fuelRe)
			from, to := x.b.Period()
			if to.Sub(from).Hours() < 24*240 || len(ts) < 6 || a == 0 || b*10 < a*18 || ta > 0 && tb*10 > ta*13 {
				return
			}
			sev := "low"
			if b >= a*5/2 {
				sev = "medium"
			}
			return []Finding{x.f("fuel-rise", sev, fmt.Sprintf("Fuel costs rose from %s to %s", x.money(a.Round()), x.money(b.Round())), fmt.Sprintf("The two halves of the period meet on %s. Travel and field allowances did not rise with it.", day(mid)), b-a, nil, ts...)}
		}},
		{ID: "rush-out", Scheme: "cash", Name: "Money moved out after the visit was announced", Looks: "Payments after the announcement to new names, or large loans and transfers.", Innocent: "Bills that fell due, or a new supplier for ordinary work.", Next: "The payment order, who asked for it and when, and where the money is now. Speak with a lawyer about a freeze.", need: func(x *ctx) string {
			if s := needTxns(x); s != "" {
				return s
			}
			if x.announced().IsZero() {
				return "Enter the day the visit was announced under Settings."
			}
			if _, to := x.b.Period(); !to.After(x.announced()) {
				return "The books end before the visit was announced. Ask for the bank statement up to today."
			}
			return ""
		}, run: func(x *ctx) (out []Finding) {
			an := x.announced()
			before := map[string]bool{}
			for _, t := range x.b.Txns {
				if t.Date.Before(an) {
					before[ledger.Norm(t.Name)] = true
				}
			}
			staff := x.employees()
			for _, t := range x.pays {
				if !t.Date.After(an) || staffPay(t) {
					continue
				}
				loan := slices.ContainsFunc(t.Lines, func(l ledger.Line) bool {
					return l.Amount > 0 && l.Kind != "expense" && l.Kind != "ap" && loanRe.MatchString(l.Account)
				})
				n := ledger.Norm(t.Name)
				isNew := n != "" && !before[n]
				if !(loan || isNew || staff[n] != "") || t.PaidOut < x.p75 {
					continue
				}
				sev, why := "medium", "The payee does not appear in the books before."
				if loan {
					why = "It is booked as a loan or to a related party."
				} else if !isNew {
					why = "The payee is an employee."
				}
				if t.PaidOut >= x.p90 {
					sev = "high"
				}
				out = append(out, x.f("rush-out", sev, fmt.Sprintf("%s to %s, %s after the visit was announced", x.money(t.PaidOut), orDash(t.Name), plural(int(t.Date.Sub(an).Hours()/24), "day", "days")), why+" "+firstOf(t.Memo, "The entry has no text.")+".", t.PaidOut, one(t.Name), t))
			}
			return
		}},
	}...)
}

func firstOf(v ...string) string {
	for _, s := range v {
		if strings.TrimSpace(s) != "" {
			return strings.TrimRight(strings.TrimSpace(s), ".")
		}
	}
	return ""
}
func one(n string) []string {
	if n == "" {
		return nil
	}
	return []string{n}
}
func t0(t T) string { return firstOf(strings.TrimSpace(t.Type+" "+t.Num), t.Type) }
func trim(v float64) string {
	return strings.TrimSuffix(strings.TrimRight(strconv.FormatFloat(v, 'f', 2, 64), "0"), ".")
}

// shares gives each donor's part of a cost in percent.
func shares(t T) map[string]int {
	by := map[string]Money{}
	var all Money
	for _, l := range t.Lines {
		if l.Amount > 0 && l.Kind == "expense" && l.Class != "" {
			by[l.Class] += l.Amount
			all += l.Amount
		}
	}
	out := map[string]int{}
	for k, v := range by {
		out[k] = pct(v, all)
	}
	return out
}

type rated struct {
	t T
	v float64
}

// rates finds entries that name an exchange rate in their text.
func (x *ctx) rates() (out []rated) {
	for _, t := range x.live() {
		m := rateRe.FindStringSubmatch(memos(t))
		if m == nil || strings.Contains(memos(t), "%") {
			continue
		}
		v, err := strconv.ParseFloat(strings.NewReplacer(" ", "", ",", "").Replace(m[1]), 64)
		if err == nil && v > 1 {
			out = append(out, rated{t, v})
		}
	}
	return
}

// rise compares one kind of cost in the two halves of the period.
func (x *ctx) rise(test, what string, re *regexp.Regexp, ask string) []Finding {
	mid := x.middle()
	from, to := x.b.Period()
	var a, b Money
	var late []T
	n := 0
	for _, t := range x.costOf(re) {
		n++
		if t.Date.Before(mid) {
			a += t.Amount
		} else {
			b += t.Amount
			late = append(late, t)
		}
	}
	if to.Sub(from).Hours() < 24*240 || len(late) < 2 || n < 3 || b < 3*a || b < x.p90 {
		return nil
	}
	return []Finding{x.f(test, "medium", fmt.Sprintf("%s rose from %s to %s", what, x.money(a.Round()), x.money(b.Round())), fmt.Sprintf("The two halves of the period meet on %s. %s", day(mid), ask), b-a, nil, late...)}
}
