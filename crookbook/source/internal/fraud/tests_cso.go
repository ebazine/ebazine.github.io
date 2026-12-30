package fraud

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"crookbook/internal/ledger"
)

// Tests for schemes that are typical of civil society organisations, and for
// branches of the ACFE fraud tree that supplier tests do not reach.

var (
	perdiemRe  = regexp.MustCompile(`(?i)(per ?-?diem|\bdsa\b|subsistence|field allowance|mission allowance|travel allowance|indemnit|frais de mission|honorari)`)
	eventRe    = regexp.MustCompile(`(?i)(workshop|training|seminar|meeting|conference|event|catering|venue|formation|atelier|per ?-?diem)`)
	taxRe      = regexp.MustCompile(`(?i)(\brra\b|rwanda revenue|\bpaye\b|\btpr\b|revenue authority|income tax on salar|impot)`)
	socialRe   = regexp.MustCompile(`(?i)(\brssb\b|\bcsr\b|social security|pension|nssf|maternity (leave )?fund|caisse sociale)`)
	payTaxRe   = regexp.MustCompile(`(?i)(tax|\bpaye\b|pension|social|insurance|liabilit|deduct|rssb|medical)`)
	contribRe  = regexp.MustCompile(`(?i)((staff|salary|salaries|employees?|personnel|abakozi).{0,24}(contribution|solidarity|refund|retention|give ?back|top ?up|umusanzu|harambee)|(contribution|solidarity|umusanzu|harambee).{0,24}(staff|salary|salaries|employees?|personnel|abakozi))`)
	assetRe    = regexp.MustCompile(`(?i)(equipment|vehicle|furniture|computer|machinery|motor|fixed asset|generator|building)`)
	contraRe   = regexp.MustCompile(`(?i)(accumulated|depreciation|amorti)`)
	portableRe = regexp.MustCompile(`(?i)\b(laptops?|computers?|tablets?|i?phones?|smart ?phones?|cameras?|projectors?|printers?|motor(cycle|bike)s?|generators?|solar (panel|kit)s?|televisions?|tv set|ordinateurs?|imprimantes?)\b`)
	consumeRe  = regexp.MustCompile(`(?i)(paper|toner|cartridge|\bink\b|repair|mainten|rental|\brent\b|hire|\bbags?\b|cable|batter|spare|fuel|oil|insurance|papier|encre|location)`)
	writeRe    = regexp.MustCompile(`(?i)(writ(e|ten|ing)[ -]?offs?|bad debts?|irrecoverable|uncollect|cancel|waive|forgiv|annul)`)
	loanRe     = regexp.MustCompile(`(?i)(\bloans?\b|due from|related part|director|inter ?-?compan|inter ?-?fund|\bpret\b|shareholder)`)
	bankLoanRe = regexp.MustCompile(`(?i)(bank loan|mortgage|overdraft)`)
	subRe      = regexp.MustCompile(`(?i)(sub ?-?grant|sub ?-?recipient|sub ?-?award|onward grant|transfers? to partner|grants? to partner|implementing partner)`)
	officialRe = regexp.MustCompile(`(?i)\b(district|sector|cell|ministry|minister|mayor|police|immigration|customs|inspectors?|government|public|local authorit(y|ies)|officials?|officers?)\b.{0,20}\b(officials?|officers?|staff|allowances?|facilitation|per ?-?diem|motivation|appreciation)\b|\b(allowances?|per ?-?diem|motivation|facilitation|appreciation)\b.{0,24}\b(officials?|mayor|police|district|ministry|inspectors?|local authorit(y|ies)|immigration)\b`)
	undepRe    = regexp.MustCompile(`(?i)(undeposited|cash in transit|receipts? clearing|uncredited)`)
	bankNoise  = regexp.MustCompile(`(?i)^(trf|chq|cheque|check|transfer|payment|paid|pmt|eft|rtgs|ach|debit|credit|bank|from|with|account|acct|invoice|salary|ref|value|date|charge|momo|mobile|money|branch|kigali|rwanda|rwf|usd|deposit|withdrawal|clearing|inward|outward|order|standing|bulk|adv|the|and|for)$`)
)

func needWatch(x *ctx) string {
	if strings.TrimSpace(x.c.Watch) == "" {
		return "List board members, managers, their relatives and companies under Settings. RDB extracts and conflict of interest declarations are good sources."
	}
	return needTxns(x)
}
func needUsers(x *ctx) string {
	if s := needTxns(x); s != "" {
		return s
	}
	u := map[string]bool{}
	for _, t := range x.b.Txns {
		if t.User != "" {
			u[t.User] = true
		}
	}
	if len(u) == 0 {
		return "Read the company file directly, or load the Audit Trail report. The Journal alone does not say who entered what."
	}
	return ""
}

func memos(t T) string {
	s := t.Memo
	for _, l := range t.Lines {
		if l.Memo != t.Memo {
			s += " " + l.Memo
		}
	}
	return s
}
func costAccount(t T) string {
	for _, l := range t.Lines {
		if l.Amount > 0 && (l.Kind == "expense" || l.Kind == "asset" && assetRe.MatchString(l.Account)) {
			return l.Account
		}
	}
	return ""
}

// buysEquipment is true for a purchase that is booked as an asset. The supplier
// tests must see those too.
func buysEquipment(t T) bool {
	for _, l := range t.Lines {
		if l.Amount > 0 && l.Kind == "asset" && assetRe.MatchString(l.Account) && !contraRe.MatchString(l.Account) {
			return true
		}
	}
	return false
}

// portable is true for items that people like to take home. Paper, repairs and
// hire for such items do not count.
func portable(t T) bool { return portableRe.MatchString(memos(t)) && !consumeRe.MatchString(memos(t)) }
func isStaffCost(t T, re *regexp.Regexp) bool {
	if re.MatchString(memos(t)) {
		return true
	}
	for _, l := range t.Lines {
		if l.Kind == "expense" && re.MatchString(l.Account) {
			return true
		}
	}
	return false
}

// employees gives the names on the staff list, and everyone who was paid salary.
func (x *ctx) employees() map[string]string {
	m := map[string]string{}
	for _, p := range x.b.PartiesOf("employee") {
		m[ledger.Norm(p.Name)] = p.Name
	}
	for _, t := range x.salaries() {
		if t.Name != "" {
			m[ledger.Norm(t.Name)] = t.Name
		}
	}
	delete(m, "")
	return m
}

// precise tells amounts that two people do not arrive at by chance.
func precise(m Money) bool { return m >= 10_000_00 && m%(1_000*100) != 0 }

type settled struct{ bill, pay T }

// settlements pairs each bill with the payment of the same payee and amount
// that lies nearest in time. Each payment is used once.
func (x *ctx) settlements() []settled {
	if x.settle != nil {
		return x.settle
	}
	pay := map[string][]T{}
	for _, t := range x.pays {
		if strings.Contains(t.T(), "bill p") {
			k := ledger.Norm(t.Name) + fmt.Sprint(int64(t.PaidOut))
			pay[k] = append(pay[k], t)
		}
	}
	used := map[T]bool{}
	x.settle = []settled{}
	for _, b := range x.costs {
		if b.T() != "bill" {
			continue
		}
		var best T
		for _, p := range pay[ledger.Norm(b.Name)+fmt.Sprint(int64(b.Amount))] {
			if !used[p] && (best == nil || daysApart(b, p) < daysApart(b, best)) {
				best = p
			}
		}
		if best != nil && daysApart(b, best) <= 365 {
			used[best] = true
			x.settle = append(x.settle, settled{b, best})
		}
	}
	return x.settle
}

func mean(ts []T) float64 {
	if len(ts) == 0 {
		return 0
	}
	return float64(sum(ts)) / float64(len(ts))
}

// disbursement is one payment that the donor says it made.
type disbursement struct {
	date   time.Time
	amount Money // in the ledger currency, 0 when no rate was given
	text   string
	rated  bool
}

// disbursements reads lines such as "2025-01-10; 500000; SEK; 145.2". The
// currency and the rate are left out when the amount is in ledger currency.
func disbursements(c Config) (out []disbursement, bad []string) {
	for _, l := range strings.Split(c.Disbursements, "\n") {
		if strings.TrimSpace(l) == "" {
			continue
		}
		f := strings.Split(l, ";")
		for i := range f {
			f[i] = strings.TrimSpace(f[i])
		}
		if len(f) < 2 {
			bad = append(bad, l)
			continue
		}
		d, _ := ledger.ParseDate(f[0], true)
		m, ok := ledger.ParseMoney(f[1])
		if d.IsZero() || !ok || m <= 0 {
			bad = append(bad, l)
			continue
		}
		x := disbursement{date: d, amount: m, text: c.Currency + " " + m.String()}
		if len(f) >= 3 && f[2] != "" && !strings.EqualFold(f[2], c.Currency) {
			x.text = strings.ToUpper(f[2]) + " " + m.String()
			x.amount = 0
			if len(f) >= 4 {
				if r, err := strconv.ParseFloat(strings.ReplaceAll(f[3], ",", "."), 64); err == nil && r > 0 {
					x.amount, x.rated = Money(math.Round(float64(m)*r)), true
					x.text += fmt.Sprintf(" (%s %s at %g)", c.Currency, x.amount.Round(), r)
				}
			}
		}
		out = append(out, x)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].date.Before(out[j].date) })
	return
}

// BadDisbursement returns the first line under Settings that cannot be read.
func BadDisbursement(c Config) string {
	if _, bad := disbursements(c); len(bad) > 0 {
		return bad[0]
	}
	return ""
}

type fund struct {
	name         string
	income, cost Money
	low          Money // lowest running balance
	lowDay       time.Time
	below        int // days below zero
}

// funds follows each donor's money through the books, by class.
func (x *ctx) funds() []*fund {
	m := map[string]*fund{}
	last := map[string]time.Time{}
	for _, t := range x.live() {
		ch := map[string]Money{}
		for _, l := range t.Lines {
			if l.Class == "" {
				continue
			}
			f := m[l.Class]
			if f == nil {
				f = &fund{name: l.Class}
				m[l.Class] = f
			}
			switch {
			case l.Kind == "income":
				f.income -= l.Amount
				ch[l.Class] -= l.Amount
			case l.Kind == "expense" && !contraRe.MatchString(l.Account):
				f.cost += l.Amount
				ch[l.Class] -= l.Amount
			}
		}
		for c, v := range ch {
			f := m[c]
			before := f.income - f.cost - v
			if before < 0 && !last[c].IsZero() {
				f.below += int(t.Date.Sub(last[c]).Hours() / 24)
			}
			last[c] = t.Date
			if b := f.income - f.cost; b < f.low {
				f.low, f.lowDay = b, t.Date
			}
		}
	}
	var out []*fund
	for _, k := range keys(m) {
		if m[k].income > 0 {
			out = append(out, m[k])
		}
	}
	return out
}

func needFunds(x *ctx) string {
	if s := needClass(x); s != "" {
		return s
	}
	if len(x.funds()) == 0 {
		return "Grant income has no class (donor) in these books, so donors' money cannot be followed. Ask the partner to classify income."
	}
	return ""
}

func init() {
	Tests = append(Tests, []Test{
		// Suppliers and invoices
		{ID: "two-routes", Scheme: "suppliers", Name: "Same cost paid to a supplier and refunded to staff", Looks: "An exact, uneven amount that is paid to a supplier and also to an employee within 45 days. ACFE calls this multiple reimbursement.", Innocent: "The employee paid first and the supplier refunded.", Next: "The original receipt. One receipt can support only one of the two.", need: needTxns, run: func(x *ctx) (out []Finding) {
			staff := x.employees()
			by := map[Money][]T{}
			for _, t := range x.costs {
				if precise(t.Amount) && !isStaffCost(t, purePayRe) {
					by[t.Amount] = append(by[t.Amount], t)
				}
			}
			for _, a := range sortedMoney(by) {
				var s, v []T
				for _, t := range by[a] {
					if staff[ledger.Norm(t.Name)] != "" {
						s = append(s, t)
					} else {
						v = append(v, t)
					}
				}
				for _, p := range s {
					for _, q := range v {
						if daysApart(p, q) <= 45 {
							out = append(out, x.f("two-routes", "high", x.money(a)+" was paid to "+q.Name+" and also to "+p.Name, "Supplier on "+day(q.Date)+" ("+clip(q.Memo)+"), employee on "+day(p.Date)+" ("+clip(p.Memo)+").", a, []string{p.Name, q.Name}, q, p))
						}
					}
				}
			}
			return
		}},
		{ID: "same-amount", Scheme: "suppliers", Name: "Same uneven amount from different suppliers", Looks: "Three or more suppliers with exactly the same uneven amount within 60 days. Invented invoices often reuse a figure.", Innocent: "A fixed tariff, such as a government rate.", Next: "All the invoices side by side: layout, fonts, stamps, handwriting and EBM numbers.", need: needTxns, run: func(x *ctx) (out []Finding) {
			by := map[Money][]T{}
			for _, t := range x.costs {
				if precise(t.Amount) && !staffPay(t) && !feeOnly(t) {
					by[t.Amount] = append(by[t.Amount], t)
				}
			}
			for _, a := range sortedMoney(by) {
				ts := by[a]
				n := map[string]bool{}
				for _, t := range ts {
					n[ledger.Norm(t.Name)] = true
				}
				if len(n) >= 3 && daysApart(ts[0], ts[len(ts)-1]) <= 60 {
					var nm []string
					for _, t := range ts {
						if !slices.Contains(nm, t.Name) {
							nm = append(nm, t.Name)
						}
					}
					out = append(out, x.f("same-amount", "medium", strconv.Itoa(len(n))+" suppliers charged exactly "+x.money(a), joinNames(ts)+", between "+day(ts[0].Date)+" and "+day(ts[len(ts)-1].Date)+".", sum(ts), nm, ts...))
				}
			}
			return
		}},
		{ID: "thin-text", Scheme: "suppliers", Name: "Large costs without a description", Looks: "Costs among the top tenth with no text at all.", Innocent: "Text kept only on paper.", Next: "The voucher and what was delivered.", need: needTxns, run: func(x *ctx) []Finding {
			ts := filter(x.costs, func(t T) bool { return t.Amount > x.p90 && strings.TrimSpace(memos(t)) == "" })
			return x.group("thin-text", "medium", plural(len(ts), "large cost has", "large costs have")+" no description", "Payees: "+joinNames(ts)+".", ts)
		}},

		// Corruption and conflict of interest
		{ID: "related-party", Scheme: "corruption", Name: "Payment to a related person or company", Looks: "Payees that match your own list of board members, managers, relatives and their companies.", Innocent: "A declared and approved relation, at market price.", Next: "The conflict of interest register, the board minutes and the competing quotes.", need: needWatch, run: func(x *ctx) (out []Finding) {
			seen := map[string]bool{}
			for _, l := range strings.Split(x.c.Watch, "\n") {
				n, why, _ := strings.Cut(l, ";")
				w := strings.Fields(ledger.Norm(n))
				if len(w) == 0 || len(strings.Join(w, "")) < 4 {
					continue
				}
				for _, k := range keys(x.byName) {
					f := strings.Fields(k)
					hit := len(w) >= 2 || len(f) == 1
					for _, a := range w {
						hit = hit && slices.ContainsFunc(f, func(b string) bool { return a == b || (len(a) >= 6 && lev(a, b) <= 1) })
					}
					if !hit || seen[k] {
						continue
					}
					seen[k] = true
					ts := x.byName[k]
					d := "On your list: " + strings.TrimSpace(n)
					if strings.TrimSpace(why) != "" {
						d += " (" + strings.TrimSpace(why) + ")"
					}
					out = append(out, x.f("related-party", "high", ts[0].Name+" is on the list of related parties", d+". Paid "+plural(len(ts), "time", "times")+".", sum(ts), []string{ts[0].Name}, ts...))
				}
			}
			return
		}},
		{ID: "price-creep", Scheme: "corruption", Name: "Supplier's invoices keep growing", Looks: "A supplier whose amounts rise steadily and end at 1.8 times the start or more. Kickbacks are usually financed by growing invoices.", Innocent: "A bigger scope, or real price increases.", Next: "Unit prices and quantities on the first and last invoice, against market prices.", need: needTxns, run: func(x *ctx) (out []Finding) {
			for _, n := range keys(x.byName) {
				ts := filter(x.byName[n], func(t T) bool { return !staffPay(t) })
				if len(ts) < 6 || daysApart(ts[0], ts[len(ts)-1]) < 90 {
					continue
				}
				up, tot := 0, 0
				for i := range ts {
					for j := i + 1; j < len(ts); j++ {
						tot++
						if ts[j].Amount > ts[i].Amount {
							up++
						} else if ts[j].Amount < ts[i].Amount {
							up--
						}
					}
				}
				k := len(ts) / 3
				a, z := mean(ts[:k]), mean(ts[len(ts)-k:])
				if tau := float64(up) / float64(tot); tau >= .7 && z >= 1.8*a {
					out = append(out, x.f("price-creep", "medium", fmt.Sprintf("%s's invoices grew %.1f times", ts[0].Name, z/a), fmt.Sprintf("From about %s to about %s over %d invoices, between %s and %s.", x.money(Money(a).Round()), x.money(Money(z).Round()), len(ts), day(ts[0].Date), day(ts[len(ts)-1].Date)), sum(ts), []string{ts[0].Name}, ts...))
				}
			}
			return
		}},
		{ID: "vendor-switch", Scheme: "corruption", Name: "Regular supplier replaced by a dearer one", Looks: "A supplier that stops when a new one starts on the same cost account, and the new one costs at least 30 percent more per invoice.", Innocent: "A new tender with a wider scope.", Next: "The tender file: who proposed the change, the scores and the losing quotes.", need: needTxns, run: func(x *ctx) (out []Finding) {
			type vs struct{ ts []T }
			acc := map[string]map[string][]T{}
			for _, t := range x.costs {
				if a := costAccount(t); t.Name != "" && !staffPay(t) {
					if acc[a] == nil {
						acc[a] = map[string][]T{}
					}
					acc[a][ledger.Norm(t.Name)] = append(acc[a][ledger.Norm(t.Name)], t)
				}
			}
			_, end := x.b.Period()
			for _, a := range keys(acc) {
				for _, o := range keys(acc[a]) {
					old := acc[a][o]
					stop := old[len(old)-1].Date
					if len(old) < 5 || end.Sub(stop).Hours() < 90*24 || daysApart(old[0], old[len(old)-1]) < 120 {
						continue
					}
					for _, w := range keys(acc[a]) {
						nw := acc[a][w]
						if w == o || len(nw) < 3 {
							continue
						}
						gap := nw[0].Date.Sub(stop).Hours() / 24
						if gap >= -45 && gap <= 60 && mean(nw) >= 1.3*mean(old) {
							out = append(out, x.f("vendor-switch", "medium", nw[0].Name+" replaced "+old[0].Name+fmt.Sprintf(" at %.1f times the price per invoice", mean(nw)/mean(old)), "On "+a+". "+old[0].Name+" was last used on "+day(stop)+", "+nw[0].Name+" first on "+day(nw[0].Date)+".", sum(nw), []string{nw[0].Name, old[0].Name}, nw...))
						}
					}
				}
			}
			return
		}},
		{ID: "user-vendor", Scheme: "corruption", Name: "One bookkeeper handles one supplier", Looks: "A supplier whose invoices are nearly all entered by one user, although that user enters far less of the rest.", Innocent: "Work divided by project or supplier.", Next: "How work is divided, and any private link between the two.", need: needUsers, run: func(x *ctx) (out []Finding) {
			tot, all := map[string]int{}, 0
			for _, t := range x.costs {
				if t.User != "" && !staffPay(t) {
					tot[t.User]++
					all++
				}
			}
			if all < 40 || len(tot) < 2 {
				return
			}
			for _, n := range keys(x.byName) {
				by := map[string]int{}
				ts := filter(x.byName[n], func(t T) bool { return t.User != "" && !staffPay(t) && !feeOnly(t) })
				for _, t := range ts {
					by[t.User]++
				}
				for _, u := range keys(by) {
					p := float64(tot[u]) / float64(all)
					// Chance of this if work were spread as for other suppliers.
					if len(ts) >= 6 && by[u] == len(ts) && p <= .75 && math.Pow(p, float64(len(ts))) < .02 {
						out = append(out, x.f("user-vendor", "low", fmt.Sprintf("All %d invoices from %s were entered by %s", len(ts), ts[0].Name, u), fmt.Sprintf("%s enters %.0f%% of other supplier costs.", u, 100*p), sum(ts), []string{ts[0].Name}, ts...))
					}
				}
			}
			return
		}},
		{ID: "rush-pay", Scheme: "corruption", Name: "Supplier paid unusually fast", Looks: "A supplier that is paid within two days, while others normally wait a week or more. Favoured suppliers jump the queue.", Innocent: "Payment on delivery was agreed.", Next: "Who asked for the payment, and the delivery note.", need: needTxns, run: func(x *ctx) (out []Finding) {
			by := map[string][]settled{}
			var all []float64
			for _, s := range x.settlements() {
				d := s.pay.Date.Sub(s.bill.Date).Hours() / 24
				all = append(all, d)
				by[ledger.Norm(s.bill.Name)] = append(by[ledger.Norm(s.bill.Name)], s)
			}
			if len(all) < 30 || median(all) < 6 {
				return
			}
			for _, n := range keys(by) {
				var d []float64
				var ts []T
				for _, s := range by[n] {
					d = append(d, s.pay.Date.Sub(s.bill.Date).Hours()/24)
					ts = append(ts, s.bill)
				}
				if len(d) >= 3 && median(d) <= 2 {
					out = append(out, x.f("rush-pay", "medium", fmt.Sprintf("%s is paid within %s, others within %.0f", ts[0].Name, plural(int(max(median(d), 0)+.5), "day", "days"), median(all)), "Median time from invoice to payment, "+plural(len(d), "invoice", "invoices")+".", sum(ts), []string{ts[0].Name}, ts...))
				}
			}
			return
		}},
		{ID: "rotation", Scheme: "corruption", Name: "Suppliers that take turns", Looks: "Two to four suppliers on one cost account that win in a fixed order, at least twice around. A sign of bid rigging.", Innocent: "A framework agreement that prescribes rotation.", Next: "All quotes. Look for the same handwriting, errors, phone numbers or dates.", need: needTxns, run: func(x *ctx) (out []Finding) {
			acc := map[string][]T{}
			for _, t := range x.costs {
				if t.Name != "" && !staffPay(t) && !feeOnly(t) {
					acc[costAccount(t)] = append(acc[costAccount(t)], t)
				}
			}
			for _, a := range keys(acc) {
				ts := acc[a]
				for k := 2; k <= 4; k++ {
					if len(ts) < max(2*k, 6) {
						continue
					}
					ok := true
					u := map[string]bool{}
					for i, t := range ts {
						if i < k {
							u[ledger.Norm(t.Name)] = true
						} else if ledger.Norm(t.Name) != ledger.Norm(ts[i-k].Name) {
							ok = false
							break
						}
					}
					if ok && len(u) == k {
						var nm []string
						for _, t := range ts[:k] {
							nm = append(nm, t.Name)
						}
						out = append(out, x.f("rotation", "medium", strings.Join(nm, ", ")+" take turns on "+a, fmt.Sprintf("%d purchases in the same fixed order.", len(ts)), sum(ts), nm, ts...))
						break
					}
				}
			}
			return
		}},
		{ID: "officials", Scheme: "corruption", Name: "Payments to public officials", Looks: "Allowances, facilitation or per diem for officials, police, ministries or local authorities.", Innocent: "Officials who took part in an activity, at agreed rates.", Next: "Names, signatures, the agreed rate, and whether their employer also paid them.", need: needTxns, run: func(x *ctx) (out []Finding) {
			for _, t := range x.costs {
				if w := officialRe.FindString(memos(t) + " " + t.Name); w != "" {
					out = append(out, x.f("officials", "medium", x.money(t.Amount)+" for officials, paid to "+orBlank(t.Name), day(t.Date)+". "+clip(t.Memo), t.Amount, names(t), t))
				}
			}
			return
		}},

		// Cash, cheques and bank
		{ID: "payee-bank", Scheme: "cash", Name: "Bank shows another payee than the books", Looks: "A payment where the name on the bank statement does not match the name in QuickBooks. This is how altered and self-made payments are found.", Innocent: "The bank shows an account holder's private name or an agent.", Next: "The bank's own payment order and the cleared cheque, front and back.", need: func(x *ctx) string {
			if s := needBank(x); s != "" {
				return s
			}
			x.matchBank()
			n := 0
			for _, p := range x.pairs {
				if nameHit(p.l.Text, p.t.Name) {
					n++
				}
			}
			if n < 10 || n*2 < len(x.pairs) {
				return "This bank statement does not show who was paid. Ask the bank for payment details with beneficiary names."
			}
			return ""
		}, run: func(x *ctx) (out []Finding) {
			x.matchBank()
			for _, p := range x.pairs {
				w := bankWords(p.l.Text)
				if p.l.Amount > 0 || p.t.Name == "" || len(w) == 0 || nameHit(p.l.Text, p.t.Name) || feeOnly(p.t) && p.t.IsCost() {
					continue
				}
				sev, who := "medium", strings.Join(w, " ")
				nm := []string{p.t.Name}
				for _, q := range x.b.Parties {
					if len(strings.Fields(ledger.Norm(q.Name))) >= 2 && nameAll(p.l.Text, q.Name) {
						sev, who = "high", q.Name+", who is on the "+q.Kind+" list"
						nm = append(nm, q.Name)
						break
					}
				}
				out = append(out, x.f("payee-bank", sev, strings.TrimSpace(p.t.Type+" "+p.t.Num)+" is booked to "+p.t.Name+" but the bank paid "+who, "Bank text on "+day(p.l.Date)+": "+clip(p.l.Text)+". Amount "+x.money(p.l.Amount.Abs())+".", p.l.Amount.Abs(), nm, p.t))
			}
			return
		}},
		{ID: "cash-balance", Scheme: "cash", Name: "Cash box below zero or too full", Looks: "A cash account that goes below zero, which is impossible unless payments are invented or receipts are missing. Also cash far above the cash limit for a month or more.", Innocent: "Entries in the wrong order, or a top-up booked late.", Next: "A surprise cash count, the cash book and the signed vouchers.", need: func(x *ctx) string {
			if x.b.Book == nil {
				return "Read the company file directly. An export may lack the opening balance."
			}
			return needTxns(x)
		}, run: func(x *ctx) (out []Finding) {
			type st struct {
				bal, low Money
				at       T
				over     time.Time
				ts       []T
				full     bool
			}
			m := map[string]*st{}
			lim := Money(x.c.CashLimit * 100 * 5)
			for _, t := range x.live() {
				for _, l := range t.Lines {
					if l.Kind != "bank" || !cashAcc.MatchString(l.Account) || undepRe.MatchString(l.Account) {
						continue
					}
					s := m[l.Account]
					if s == nil {
						s = &st{}
						m[l.Account] = s
					}
					if lim > 0 && s.bal > lim {
						if !s.over.IsZero() && t.Date.Sub(s.over).Hours() > 30*24 {
							s.full = true
						}
					}
					s.bal += l.Amount
					if s.bal > lim && s.over.IsZero() {
						s.over = t.Date
					} else if s.bal <= lim {
						s.over = time.Time{}
					}
					if s.bal < s.low {
						s.low, s.at = s.bal, t
						s.ts = append(s.ts, t)
					}
				}
			}
			for _, a := range keys(m) {
				s := m[a]
				if s.low < -100 {
					out = append(out, x.f("cash-balance", "high", a+" falls to "+x.money(s.low), "Lowest on "+day(s.at.Date)+". A cash box cannot hold less than nothing.", s.low.Abs(), names(s.at), s.ts...))
				}
				if s.full {
					out = append(out, x.f("cash-balance", "medium", a+" held more than five times the cash limit for over a month", "Idle cash invites borrowing from the box.", 0, nil))
				}
			}
			return
		}},
		{ID: "undeposited", Scheme: "cash", Name: "Money received but never banked", Looks: "Receipts that stay in undeposited funds or cash in transit for more than 14 days. ACFE calls this skimming or cash larceny.", Innocent: "The deposit was booked straight to the bank and the receipt left behind.", Next: "The receipt book, the bank deposit slip and who held the money.", need: needTxns, run: func(x *ctx) (out []Finding) {
			_, end := x.b.Period()
			type st struct {
				in  []T
				bal Money
			}
			m := map[string]*st{}
			for _, t := range x.live() {
				for _, l := range t.Lines {
					if !undepRe.MatchString(l.Account) {
						continue
					}
					if m[l.Account] == nil {
						m[l.Account] = &st{}
					}
					m[l.Account].bal += l.Amount
					if l.Amount > 0 {
						m[l.Account].in = append(m[l.Account].in, t)
					}
				}
			}
			for _, a := range keys(m) {
				s := m[a]
				old := filter(s.in, func(t T) bool { return end.Sub(t.Date).Hours() > 14*24 })
				if s.bal > 100 && len(old) > 0 {
					// The balance is what the latest receipts left behind.
					var ts []T
					left := s.bal
					for i := len(old) - 1; i >= 0 && left > 0; i-- {
						ts = append([]T{old[i]}, ts...)
						left -= old[i].Amount
					}
					sev := "medium"
					if s.bal > x.p75 {
						sev = "high"
					}
					out = append(out, x.f("undeposited", sev, x.money(s.bal)+" received but not banked", "Still on "+a+" at "+day(end)+". From: "+joinNames(ts)+".", s.bal, nil, ts...))
				}
			}
			return
		}},
		{ID: "paid-before", Scheme: "cash", Name: "Paid before the invoice existed", Looks: "A payment dated more than three days before the invoice it settles.", Innocent: "An agreed advance payment.", Next: "The contract terms, and the metadata of the invoice file.", need: needTxns, run: func(x *ctx) (out []Finding) {
			for _, s := range x.settlements() {
				if d := int(s.bill.Date.Sub(s.pay.Date).Hours() / 24); d > 3 {
					sev := "medium"
					if s.bill.Amount < x.p75/2 {
						sev = "low"
					}
					out = append(out, x.f("paid-before", sev, fmt.Sprintf("%s was paid %d days before invoice %s", s.bill.Name, d, orDash(s.bill.Num)), "Payment "+s.pay.Num+" on "+day(s.pay.Date)+", invoice on "+day(s.bill.Date)+".", s.bill.Amount, []string{s.bill.Name}, s.pay, s.bill))
				}
			}
			return
		}},

		// Payroll and staff
		{ID: "salary-jump", Scheme: "payroll", Name: "Sudden salary increase", Looks: "A salary that rises by 25 percent or more from one month to the next and stays there.", Innocent: "A promotion, or back pay followed by a new level.", Next: "The contract amendment and who approved it.", need: needTxns, run: func(x *ctx) (out []Finding) {
			by := map[string][]T{}
			for _, t := range x.salaries() {
				if t.Name != "" {
					by[ledger.Norm(t.Name)] = append(by[ledger.Norm(t.Name)], t)
				}
			}
			for _, n := range keys(by) {
				ts := by[n]
				for i := 2; i < len(ts)-1; i++ {
					a, b := ts[i-1].PaidOut, ts[i].PaidOut
					if ts[i-2].PaidOut == a && b*4 >= a*5 && ts[i+1].PaidOut*20 >= b*19 {
						out = append(out, x.f("salary-jump", "medium", fmt.Sprintf("%s's salary rose %.0f%% in %s", ts[i].Name, 100*(float64(b)/float64(a)-1), ts[i].Date.Format("January 2006")), "From "+x.money(a)+" to "+x.money(b)+" a month.", (b-a)*Money(len(ts)-i), []string{ts[i].Name}, ts[i:]...))
						break
					}
				}
			}
			return
		}},
		{ID: "statutory", Scheme: "payroll", Name: "Salary taxes and pension not paid over", Looks: "Months with salaries but no payment to the revenue authority or the social security board for more than three months. Withheld money is a common hidden loan.", Innocent: "Quarterly filing, or payment through another account.", Next: "RRA and RSSB clearance certificates and the filing history from their portals.", need: func(x *ctx) string {
			if s := needTxns(x); s != "" {
				return s
			}
			m := map[string]bool{}
			for _, t := range x.salaries() {
				m[t.Date.Format("2006-01")] = true
			}
			if len(m) < 4 {
				return "At least four months of salary payments are needed."
			}
			return ""
		}, run: func(x *ctx) (out []Finding) {
			sal := x.salaries()
			from, to := sal[0].Date, sal[len(sal)-1].Date
			for _, k := range []struct {
				re   *regexp.Regexp
				what string
			}{{taxRe, "salary tax (PAYE)"}, {socialRe, "pension and social security"}} {
				var ds []time.Time
				for _, t := range x.pays {
					s := t.Name + " " + memos(t)
					for _, l := range t.Lines {
						s += " " + l.Account
					}
					if k.re.MatchString(s) {
						ds = append(ds, t.Date)
					}
				}
				_, end := x.b.Period()
				if len(ds) == 0 {
					out = append(out, x.f("statutory", "medium", "No payment of "+k.what+" is found at all", "Salaries run from "+day(from)+" to "+day(to)+".", 0, nil))
					continue
				}
				prev := from
				if ds[0].Before(from) {
					prev = ds[0]
				}
				for _, d := range append(ds, minTime(end, to.AddDate(0, 0, 45))) {
					if g := d.Sub(prev).Hours() / 24; g > 100 {
						n := filter(sal, func(t T) bool { return t.Date.After(prev) && t.Date.Before(d.AddDate(0, 0, -30)) })
						if len(n) > 0 {
							out = append(out, x.f("statutory", "high", fmt.Sprintf("No payment of %s for %.0f days", k.what, g), "Between "+day(prev)+" and "+day(d)+", while "+plural(len(n), "salary was", "salaries were")+" paid.", 0, nil))
						}
					}
					if d.After(prev) {
						prev = d
					}
				}
			}
			return
		}},
		{ID: "staff-contrib", Scheme: "payroll", Name: "Staff paying money back", Looks: "Money received from employees or deducted as staff contribution, solidarity or refund. Salary kickbacks charged to a grant look like this.", Innocent: "A real staff welfare fund with its own account and rules.", Next: "Private interviews with staff, one by one, about what they receive and give back.", need: needTxns, run: func(x *ctx) (out []Finding) {
			staff := x.employees()
			var a, b []T
			for _, t := range x.live() {
				if t.Received <= 0 || t.IsJournal() && t.Received == 0 {
					continue
				}
				adv := false
				for _, l := range t.Lines {
					adv = adv || advRe.MatchString(l.Account)
				}
				if contribRe.MatchString(memos(t)) {
					a = append(a, t)
				} else if staff[ledger.Norm(t.Name)] != "" && !adv {
					b = append(b, t)
				}
			}
			sev := "medium"
			if len(a) >= 3 {
				sev = "high"
			}
			out = append(out, x.group("staff-contrib", sev, plural(len(a), "receipt is", "receipts are")+" described as staff contributions", "From: "+joinNames(a)+". \""+clip(first(a))+"\"", a, uniq(a)...)...)
			if len(b) >= 3 {
				out = append(out, x.group("staff-contrib", "medium", "Employees paid money in "+strconv.Itoa(len(b))+" times", "From: "+joinNames(b)+". None of it is a returned advance.", b, uniq(b)...)...)
			}
			return
		}},
		{ID: "perdiem-overlap", Scheme: "payroll", Name: "Overlapping per diem", Looks: "Two per diem payments to one person for trips within three days of each other. When two donors are charged, one trip was probably claimed twice.", Innocent: "An advance and a final payment for one long trip.", Next: "Attendance lists, hotel receipts, vehicle logs and phone or photo evidence for both trips.", need: needTxns, run: func(x *ctx) (out []Finding) {
			by := map[string][]T{}
			for _, t := range x.costs {
				if t.Name != "" && isStaffCost(t, perdiemRe) && !officialRe.MatchString(memos(t)) {
					by[ledger.Norm(t.Name)] = append(by[ledger.Norm(t.Name)], t)
				}
			}
			for _, n := range keys(by) {
				ts := by[n]
				for i := 1; i < len(ts); i++ {
					p, q := ts[i-1], ts[i]
					if daysApart(p, q) > 3 || p.Memo == q.Memo && slices.Equal(classesOf(p), classesOf(q)) {
						continue
					}
					sev := "medium"
					c := ""
					if len(classesOf(p)) > 0 && len(classesOf(q)) > 0 && !slices.Equal(classesOf(p), classesOf(q)) {
						sev, c = "high", " Charged to "+strings.Join(classesOf(p), ", ")+" and to "+strings.Join(classesOf(q), ", ")+"."
					}
					out = append(out, x.f("perdiem-overlap", sev, p.Name+" received two per diems within "+plural(daysApart(p, q)+1, "day", "days"), "\""+clip(p.Memo)+"\" on "+day(p.Date)+" and \""+clip(q.Memo)+"\" on "+day(q.Date)+"."+c, p.Amount+q.Amount, []string{p.Name}, p, q))
				}
			}
			return
		}},
		{ID: "allowance-high", Scheme: "payroll", Name: "Allowances that rival the salary", Looks: "A month in which one person's per diem and allowances exceed 60 percent of their own salary.", Innocent: "A month of field work.", Next: "Count the travel days against the calendar, leave records and timesheets.", need: needTxns, run: func(x *ctx) (out []Finding) {
			pay := map[string][]float64{}
			for _, t := range x.salaries() {
				pay[ledger.Norm(t.Name)] = append(pay[ledger.Norm(t.Name)], float64(t.PaidOut))
			}
			by := map[string][]T{}
			for _, t := range x.costs {
				if isStaffCost(t, perdiemRe) && len(pay[ledger.Norm(t.Name)]) > 0 && t.Name != "" {
					by[ledger.Norm(t.Name)+"|"+t.Date.Format("2006-01")] = append(by[ledger.Norm(t.Name)+"|"+t.Date.Format("2006-01")], t)
				}
			}
			for _, k := range keys(by) {
				ts := by[k]
				s := median(pay[ledger.Norm(ts[0].Name)])
				if r := float64(sum(ts)) / s; r > .6 && len(ts) >= 2 {
					sev := "medium"
					if r > 1.5 {
						sev = "high"
					}
					out = append(out, x.f("allowance-high", sev, fmt.Sprintf("%s received allowances worth %.0f%% of a salary in %s", ts[0].Name, 100*r, ts[0].Date.Format("January 2006")), plural(len(ts), "payment", "payments")+", together "+x.money(sum(ts))+". The normal salary is "+x.money(Money(s))+".", sum(ts), []string{ts[0].Name}, ts...))
				}
			}
			return
		}},

		// Journal entries
		{ID: "write-off", Scheme: "journals", Name: "Advances or debts written off", Looks: "Journals that move an advance or a debt into costs with words such as write off, cancel or bad debt.", Innocent: "A board decision on a small, old amount.", Next: "The board decision, and what was done to collect the money.", need: needTxns, run: func(x *ctx) (out []Finding) {
			for _, t := range x.live() {
				if !t.IsJournal() || !writeRe.MatchString(memos(t)) || !t.IsCost() {
					continue
				}
				for _, l := range t.Lines {
					if l.Amount < 0 && (l.Kind == "ar" || advRe.MatchString(l.Account)) {
						sev := "medium"
						if -l.Amount > x.p90 {
							sev = "high"
						}
						n := l.Name
						if n == "" {
							n = t.Name
						}
						out = append(out, x.f("write-off", sev, x.money(-l.Amount)+" owed by "+orBlank(n)+" was written off", "Journal "+t.Num+" on "+day(t.Date)+". "+clip(t.Memo), -l.Amount, nameList(n), t))
						break
					}
				}
			}
			return
		}},
		{ID: "loans", Scheme: "journals", Name: "Money lent out or moved to related accounts", Looks: "Money paid into loan, director, related party or interfund accounts. Grant money may not be lent.", Innocent: "Repayment of a real loan that was taken earlier.", Next: "The loan agreement, the board approval and proof of repayment.", need: needTxns, run: func(x *ctx) (out []Finding) {
			by := map[string][]T{}
			for _, t := range x.pays {
				for _, l := range t.Lines {
					if l.Amount > 0 && l.Kind != "expense" && l.Kind != "bank" && loanRe.MatchString(l.Account) && !bankLoanRe.MatchString(l.Account) {
						by[l.Account] = append(by[l.Account], t)
						break
					}
				}
			}
			for _, a := range keys(by) {
				ts := by[a]
				sev := "medium"
				if sum(ts) > x.p90 {
					sev = "high"
				}
				out = append(out, x.f("loans", sev, x.money(sum(ts))+" was paid into "+a, "To: "+joinNames(ts)+".", sum(ts), uniq(ts), ts...))
			}
			return
		}},

		// Donor funds
		{ID: "grant-receipt", Scheme: "donor", Name: "Donor payment missing or short in the books", Looks: "Each payment that you, as donor, made to the partner against the money the books show as received within 45 days. Finds money sent to another account, held back or exchanged at a poor rate.", Innocent: "Bank charges, a normal exchange margin, or a receipt split in two.", Next: "The partner's bank statement and exchange slip for the day the money arrived.", need: func(x *ctx) string {
			d, bad := disbursements(x.c)
			if len(bad) > 0 {
				return "This line under Settings could not be read: " + bad[0] + ". Write date; amount; currency; rate."
			}
			if len(d) == 0 {
				return "Enter your own payments to the partner under Settings. You have them in the contribution's payment plan."
			}
			return needTxns(x)
		}, run: func(x *ctx) (out []Finding) {
			var in []T
			for _, t := range x.live() {
				if t.Received > 0 && !t.IsTransfer() {
					in = append(in, t)
				}
			}
			used := map[T]bool{}
			ds, _ := disbursements(x.c)
			from, to := x.b.Period()
			for _, d := range ds {
				if d.date.Before(from.AddDate(0, 0, -45)) || d.date.After(to) {
					continue // not covered by these books
				}
				var best T
				diff := math.Inf(1)
				for _, t := range in {
					g := t.Date.Sub(d.date).Hours() / 24
					if used[t] || g < -5 || g > 45 {
						continue
					}
					e := g / 1000 // nearest first when no rate is known
					if d.amount > 0 {
						e = math.Abs(float64(t.Received)/float64(d.amount) - 1)
						if e > .35 {
							continue
						}
					} else if t.Received < x.p90 {
						continue
					}
					if e < diff {
						best, diff = t, e
					}
				}
				if best == nil {
					out = append(out, x.f("grant-receipt", "high", d.text+" sent on "+day(d.date)+" is not in the books", "No receipt of about that size within 45 days.", d.amount, nil))
					continue
				}
				used[best] = true
				late := int(best.Date.Sub(d.date).Hours() / 24)
				if d.amount > 0 {
					short := float64(d.amount-best.Received) / float64(d.amount)
					lim := .01
					if d.rated {
						lim = .03
					}
					if short > lim {
						sev := "medium"
						if short > .07 {
							sev = "high"
						}
						w := ""
						if d.rated {
							w = " At the rate you gave. A poor or hidden exchange rate is one explanation."
						}
						out = append(out, x.f("grant-receipt", sev, fmt.Sprintf("%.1f%% is missing from the payment of %s", 100*short, day(d.date)), "Sent "+d.text+". Booked "+x.money(best.Received)+" on "+day(best.Date)+"."+w, d.amount-best.Received, nil, best))
						continue
					}
				}
				if late > 20 {
					out = append(out, x.f("grant-receipt", "medium", fmt.Sprintf("The payment of %s reached the books after %d days", day(d.date), late), "Sent "+d.text+". Ask where the money was in between.", best.Received, nil, best))
				}
			}
			return
		}},
		{ID: "fund-cover", Scheme: "donor", Name: "Unspent donor money not covered by cash", Looks: "What donors have paid in and not yet been charged for, against the money that is really there. A shortfall means donor money was used for something else.", Innocent: "Office costs that were not charged to any donor and are paid from own income later.", Next: "All bank balances for the last day, direct from the bank, and a cash count.", need: needFunds, run: func(x *ctx) (out []Finding) {
			var due, have Money
			var who []string
			var over []string
			for _, f := range x.funds() {
				if u := f.income - f.cost; u > 0 {
					due += u
					who = append(who, f.name+" "+x.money(u))
				} else if u < 0 {
					over = append(over, f.name+" "+x.money(-u))
				}
			}
			for _, t := range x.live() {
				for _, l := range t.Lines {
					// Everything the partner owns or owes counts, except
					// money that was lent out or moved to related accounts.
					if l.Kind != "income" && l.Kind != "expense" && l.Kind != "equity" && !contraRe.MatchString(l.Account) && (l.Kind == "bank" || !loanRe.MatchString(l.Account) || bankLoanRe.MatchString(l.Account)) {
						have += l.Amount
					}
				}
			}
			if gap := due - have; gap > x.p90 && gap*20 > due {
				sev := "medium"
				if gap*4 > due {
					sev = "high"
				}
				_, end := x.b.Period()
				more := ""
				if len(over) > 0 {
					more = " Costs above what was received: " + strings.Join(over, ", ") + "."
				}
				unspent := ""
				if len(who) > 0 {
					unspent = "Unspent: " + strings.Join(who, ", ") + ". "
				}
				out = append(out, x.f("fund-cover", sev, x.money(gap)+" of donor money is not covered", unspent+"Cash, advances and equipment, less debts, come to "+x.money(have)+" on "+day(end)+"."+more, gap, nil))
			}
			return
		}},
		{ID: "fund-borrow", Scheme: "donor", Name: "One donor pays for another", Looks: "A donor's costs that exceed its own payments for more than 30 days. Someone else's money was used in the meantime.", Innocent: "Pre-financing with the partner's own funds or an agreed reimbursement model.", Next: "Written approval from the donor whose money was borrowed.", need: needFunds, run: func(x *ctx) (out []Finding) {
			for _, f := range x.funds() {
				if -f.low > x.p90 && f.below > 30 {
					// Never high: grants paid in arrears look the same.
					out = append(out, x.f("fund-borrow", "medium", f.name+" was overspent by up to "+x.money(-f.low), fmt.Sprintf("Lowest on %s, and below zero for about %d days in all.", day(f.lowDay), f.below), -f.low, nil))
				}
			}
			return
		}},
		{ID: "event-clone", Scheme: "donor", Name: "Activity with copied figures", Looks: "Two workshops or trips on different dates with three or more identical amounts on the same accounts. A sign that one never took place.", Innocent: "A series of events with fixed prices and group size.", Next: "Original attendance lists of both. Compare signatures, and call ten participants.", need: needTxns, run: func(x *ctx) (out []Finding) {
			ts := filter(x.costs, func(t T) bool {
				return precise(t.Amount) && !staffPay(t) && (eventRe.MatchString(costAccount(t)) || eventRe.MatchString(memos(t)))
			})
			type twin struct {
				a, b T
				gap  int
			}
			by := map[string][]T{}
			for _, t := range ts {
				k := fmt.Sprint(int64(t.Amount), costAccount(t))
				by[k] = append(by[k], t)
			}
			var tw []twin
			for _, k := range keys(by) {
				if len(by[k]) > 6 {
					continue // a fixed price, not a copy
				}
				for i, p := range by[k] {
					for _, q := range by[k][i+1:] {
						if g := daysApart(p, q); g >= 10 {
							tw = append(tw, twin{p, q, g})
						}
					}
				}
			}
			sort.SliceStable(tw, func(i, j int) bool { return tw[i].a.Date.Before(tw[j].a.Date) })
			used := map[int]bool{}
			for i, w := range tw {
				if used[i] {
					continue
				}
				// The same distance in days between each pair means that whole
				// activities match, not just single invoices.
				set, hit := []int{}, []T{}
				amts := map[Money]bool{}
				for j := i; j < len(tw) && daysApart(w.a, tw[j].a) <= 4; j++ {
					if d := tw[j].gap - w.gap; !used[j] && d >= -2 && d <= 2 && !amts[tw[j].a.Amount] {
						amts[tw[j].a.Amount] = true
						set, hit = append(set, j), append(hit, tw[j].a, tw[j].b)
					}
				}
				if len(set) < 3 {
					continue
				}
				for _, j := range set {
					used[j] = true
				}
				sort.SliceStable(hit, func(p, q int) bool { return hit[p].Date.Before(hit[q].Date) })
				out = append(out, x.f("event-clone", "high", fmt.Sprintf("Activities around %s and %s share %d identical amounts", day(w.a.Date), day(w.b.Date), len(set)), "Payees: "+joinNames(hit)+".", sum(hit)/2, nil, hit...))
			}
			return
		}},
		{ID: "accrual-open", Scheme: "donor", Name: "Year-end cost that was never paid", Looks: "A journal in the last two weeks of the year or project that books a cost as owed, with nothing paid or reversed in the next four months. Used to report money as spent.", Innocent: "A real debt that is still disputed.", Next: "The contract and invoice behind it, and a letter to the creditor.", need: needTxns, run: func(x *ctx) (out []Finding) {
			_, end := x.b.Period()
			for _, t := range x.live() {
				near := t.Date.Month() == 12 && t.Date.Day() >= 17 || !x.pe.IsZero() && t.Date.After(x.pe.AddDate(0, 0, -15)) && !t.Date.After(x.pe.AddDate(0, 0, 15))
				if !t.IsJournal() || !near || !t.IsCost() || end.Sub(t.Date).Hours() < 60*24 {
					continue
				}
				for _, l := range t.Lines {
					if l.Amount >= 0 || l.Kind != "liability" && l.Kind != "ap" || contraRe.MatchString(l.Account) {
						continue
					}
					ok := false
					for _, u := range x.live() {
						if u.Date.Before(t.Date) || u == t || u.Date.After(t.Date.AddDate(0, 0, 125)) {
							continue
						}
						for _, k := range u.Lines {
							ok = ok || k.Account == l.Account && k.Amount*10 >= -l.Amount*9
						}
					}
					if !ok {
						sev := "medium"
						if -l.Amount > x.p90 {
							sev = "high"
						}
						out = append(out, x.f("accrual-open", sev, x.money(-l.Amount)+" booked as a cost on "+day(t.Date)+" and never paid", "Journal "+t.Num+" against "+l.Account+". "+clip(t.Memo), -l.Amount, names(t), t))
						break
					}
				}
			}
			return
		}},
		{ID: "subgrant", Scheme: "donor", Name: "Doubtful onward grants", Looks: "Money passed on to other organisations that lack registration details, were paid in cash, or were paid in the last 45 days of the project.", Innocent: "A local group that is registered at the district only.", Next: "The sub-agreement, due diligence, the recipient's own bank statement and report.", need: func(x *ctx) string {
			if s := needTxns(x); s != "" {
				return s
			}
			for _, t := range x.costs {
				if isStaffCost(t, subRe) {
					return ""
				}
			}
			return "No onward grants were recognised. If the partner passes money on, check which account it uses."
		}, run: func(x *ctx) (out []Finding) {
			has := map[string]bool{}
			lists := false
			for _, p := range x.b.Parties {
				lists = lists || p.Kind == "vendor"
				if p.TaxID != "" || p.Address != "" {
					has[ledger.Norm(p.Name)] = true
				}
			}
			staff := x.employees()
			by := map[string][]T{}
			for _, t := range x.costs {
				if isStaffCost(t, subRe) {
					by[ledger.Norm(t.Name)] = append(by[ledger.Norm(t.Name)], t)
				}
			}
			for _, n := range keys(by) {
				ts := by[n]
				var why []string
				if lists && !has[n] {
					why = append(why, "no tax number or address")
				}
				if staff[n] != "" {
					why = append(why, "the recipient is an employee")
				}
				if slices.ContainsFunc(ts, func(t T) bool { return t.Cash() }) {
					why = append(why, "paid in cash")
				}
				if slices.ContainsFunc(ts, func(t T) bool {
					return !x.pe.IsZero() && t.Date.After(x.pe.AddDate(0, 0, -45)) && !t.Date.After(x.pe.AddDate(0, 0, 60))
				}) {
					why = append(why, "paid in the last weeks of the project")
				}
				if len(why) > 0 {
					sev := "medium"
					if len(why) >= 2 {
						sev = "high"
					}
					out = append(out, x.f("subgrant", sev, "Onward grant to "+orBlank(ts[0].Name)+": "+strings.Join(why, ", "), plural(len(ts), "payment", "payments")+", the last on "+day(ts[len(ts)-1].Date)+".", sum(ts), names(ts[0]), ts...))
				}
			}
			return
		}},

		// Equipment and stock
		{ID: "asset-out", Scheme: "assets", Name: "Equipment removed from the books", Looks: "Journals that take equipment or vehicles off the books with no money received.", Innocent: "A handover to the state or a beneficiary that the donor approved.", Next: "The disposal decision, handover note, police report if stolen, and who has the item now.", need: needTxns, run: func(x *ctx) (out []Finding) {
			for _, t := range x.live() {
				if t.Received > 0 || t.PaidOut > 0 {
					continue
				}
				for _, l := range t.Lines {
					if l.Amount < 0 && l.Kind == "asset" && assetRe.MatchString(l.Account) && !contraRe.MatchString(l.Account) {
						sev := "medium"
						if -l.Amount > x.p90 {
							sev = "high"
						}
						out = append(out, x.f("asset-out", sev, x.money(-l.Amount)+" of equipment left the books", "Entry "+t.Num+" on "+day(t.Date)+", from "+l.Account+". "+clip(t.Memo), -l.Amount, names(t), t))
						break
					}
				}
			}
			return
		}},
		{ID: "asset-expensed", Scheme: "assets", Name: "Attractive items booked as ordinary costs", Looks: "Laptops, phones, cameras, motorcycles and generators booked as costs instead of equipment. They then appear in no register and can disappear.", Innocent: "The partner's limit for registering equipment is higher.", Next: "Ask to see each item. Check serial numbers against the invoice and the register.", need: needTxns, run: func(x *ctx) []Finding {
			ts := filter(x.costs, func(t T) bool { return t.IsCost() && portable(t) })
			sev := "low"
			if sum(ts) > 2*x.p90 {
				sev = "medium"
			}
			return x.group("asset-expensed", sev, plural(len(ts), "purchase", "purchases")+" of portable equipment booked as ordinary costs", "Together "+x.money(sum(ts))+". From: "+joinNames(ts)+".", ts, uniq(ts)...)
		}},
		{ID: "asset-late", Scheme: "assets", Name: "Equipment bought as the project ends", Looks: "Equipment bought in the last 90 days of the project, when it can no longer serve it.", Innocent: "Agreed handover to beneficiaries.", Next: "The approved budget line, where the item is, and the handover plan.", need: func(x *ctx) string {
			if x.pe.IsZero() {
				return "Enter the project end date under Settings."
			}
			return needTxns(x)
		}, run: func(x *ctx) []Finding {
			ts := filter(x.live(), func(t T) bool {
				if t.IsJournal() || t.Date.Before(x.pe.AddDate(0, 0, -90)) || t.Date.After(x.pe.AddDate(0, 0, 60)) {
					return false
				}
				for _, l := range t.Lines {
					if l.Amount > 0 && l.Kind == "asset" && assetRe.MatchString(l.Account) && !contraRe.MatchString(l.Account) {
						return true
					}
				}
				return t.IsCost() && portable(t)
			})
			sev := "medium"
			if sum(ts) <= x.p75 {
				sev = "low"
			}
			return x.group("asset-late", sev, plural(len(ts), "equipment purchase", "equipment purchases")+" in the last weeks of the project", "From: "+joinNames(ts)+". The project ends on "+day(x.pe)+".", ts, uniq(ts)...)
		}},
		{ID: "stock-loss", Scheme: "assets", Name: "Stock adjusted downwards", Looks: "Inventory adjustments that reduce stock, by value and user.", Innocent: "Breakage, expiry and counting errors.", Next: "Count sheets, waybills and distribution lists for the items.", need: func(x *ctx) string {
			for _, t := range x.b.Txns {
				if strings.HasPrefix(t.T(), "inventory adj") {
					return ""
				}
			}
			return "These books hold no stock adjustments. If the partner distributes goods, ask for the stock cards."
		}, run: func(x *ctx) (out []Finding) {
			by := map[string][]T{}
			for _, t := range x.live() {
				if !strings.HasPrefix(t.T(), "inventory adj") {
					continue
				}
				for _, l := range t.Lines {
					if l.Kind == "asset" && l.Amount < 0 {
						by[t.User] = append(by[t.User], t)
						break
					}
				}
			}
			for _, u := range keys(by) {
				ts := by[u]
				sev := "low"
				if sum(ts) > x.p90 {
					sev = "medium"
				}
				out = append(out, x.f("stock-loss", sev, x.money(sum(ts))+" of stock was adjusted away by "+orDash(u), plural(len(ts), "adjustment", "adjustments")+", the last on "+day(ts[len(ts)-1].Date)+".", sum(ts), nil, ts...))
			}
			return
		}},

		// Changed or hidden records
		{ID: "visit-cleanup", Scheme: "tampering", Name: "Books changed after the visit was announced", Looks: "Old transactions entered, changed or deleted after the partner knew you were coming.", Innocent: "Catching up on a real backlog before an audit.", Next: "Lock a copy of the file now. Ask for the supporting papers of these entries first, with file dates.", need: func(x *ctx) string {
			if x.announced().IsZero() {
				return "Enter the date you announced the visit under Settings, or open an evidence package."
			}
			if s := needUsers(x); s != "" {
				return s
			}
			if !slices.ContainsFunc(x.b.Txns, func(t T) bool { return !t.Entered.IsZero() }) {
				return "Load the Audit Trail report, or read the company file directly."
			}
			return ""
		}, run: func(x *ctx) (out []Finding) {
			a := x.announced()
			old := a.AddDate(0, 0, -30)
			ts := filter(x.live(), func(t T) bool { return !t.Entered.Before(a) && t.Date.Before(old) })
			if len(ts) > 0 {
				sev := "medium"
				if len(ts) >= 5 {
					sev = "high"
				}
				out = append(out, x.f("visit-cleanup", sev, plural(len(ts), "old transaction was", "old transactions were")+" entered after "+day(a), "By: "+joinUsers(ts)+". Entry numbers: "+joinNums(ts)+".", sum(ts), nil, ts...))
			}
			var ch []string
			var m Money
			for _, g := range x.versions() {
				for i := 1; i < len(g); i++ {
					if !g[i].Entered.Before(a) && g[0].Entered.Before(old) {
						ch = append(ch, g[i].Type+" "+g[i].Num+" by "+orDash(g[i].User))
						m += g[i].Amount
						break
					}
				}
			}
			if len(ch) > 0 {
				sev := "medium"
				if len(ch) >= 5 {
					sev = "high"
				}
				out = append(out, x.f("visit-cleanup", sev, plural(len(ch), "older transaction was", "older transactions were")+" changed or deleted after "+day(a), short(ch, 8)+".", m, nil))
			}
			return
		}},
		{ID: "one-hand", Scheme: "tampering", Name: "One person does everything", Looks: "A user who enters nearly all invoices, payments and journals. Nobody then checks the work. This is the control gap behind most small-organisation fraud.", Innocent: "A small office with one accountant. The board should then check bank statements itself.", Next: "Who signs payments, who sees the bank statement first, and who reviews journals.", need: needUsers, run: func(x *ctx) (out []Finding) {
			kinds := map[string]map[string]int{"invoices": {}, "payments": {}, "journals": {}}
			tot := map[string]int{}
			for _, t := range x.live() {
				k := ""
				switch {
				case t.IsBill():
					k = "invoices"
				case t.IsJournal():
					k = "journals"
				case t.IsPayment():
					k = "payments"
				}
				if k != "" && t.User != "" {
					kinds[k][t.User]++
					tot[k]++
				}
			}
			us := map[string]bool{}
			for _, m := range kinds {
				for u := range m {
					us[u] = true
				}
			}
			for _, u := range keys(us) {
				n := 0
				for k, m := range kinds {
					if tot[k] >= 10 && m[u]*100 >= tot[k]*85 {
						n++
					}
				}
				if n >= 2 {
					out = append(out, x.f("one-hand", "low", u+" enters nearly all invoices, payments and journals", fmt.Sprintf("%d of %d invoices, %d of %d payments, %d of %d journals.", kinds["invoices"][u], tot["invoices"], kinds["payments"][u], tot["payments"], kinds["journals"][u], tot["journals"]), 0, nil))
				}
			}
			return
		}},

		// Unusual patterns
		{ID: "benford2", Scheme: "patterns", Name: "First two digits (Benford's law)", Looks: "Pairs of first digits that occur far more often than they should, such as 49 when the limit is 5 million.", Innocent: "A fixed price that occurs often.", Next: "The payees behind the over-used digits.", need: func(x *ctx) string {
			if x.r.BenfordN < 500 {
				return fmt.Sprintf("At least 500 costs are needed. There are %d.", x.r.BenfordN)
			}
			return ""
		}, run: func(x *ctx) (out []Finding) {
			by := map[int][]T{}
			n := 0
			for _, t := range x.costs {
				if staffPay(t) {
					continue
				}
				v := int64(t.Amount / 100)
				if v < 10 {
					continue
				}
				for v >= 100 {
					v /= 10
				}
				by[int(v)] = append(by[int(v)], t)
				n++
			}
			for d := 10; d < 100 && n >= 500; d++ {
				p := math.Log10(1 + 1/float64(d))
				z := (math.Abs(float64(len(by[d]))/float64(n)-p) - 1/(2*float64(n))) / math.Sqrt(p*(1-p)/float64(n))
				if len(by[d]) >= 8 && float64(len(by[d]))/float64(n) > p && z > 4 {
					out = append(out, x.f("benford2", "low", fmt.Sprintf("%d costs start with %d, about %.0f expected", len(by[d]), d, p*float64(n)), "Payees: "+strings.Join(topNames(by[d], 5), ", ")+".", sum(by[d]), topNames(by[d], 3), by[d]...))
				}
			}
			return
		}},
		{ID: "own-pay", Scheme: "payroll", Name: "Bookkeeper pays themselves", Looks: "Payments, other than salary, to an employee whose name matches the user who entered them.", Innocent: "The only accountant claims a real expense. Someone else should still enter and approve it.", Next: "The claim, the receipts and the signature of the approver.", need: needUsers, run: func(x *ctx) (out []Finding) {
			sal := map[T]bool{}
			for _, t := range x.salaries() {
				sal[t] = true
			}
			by := map[string][]T{}
			staff := x.employees()
			for _, t := range x.pays {
				if t.User != "" && !sal[t] && staff[ledger.Norm(t.Name)] != "" && sameUser(t.User, t.Name) {
					by[t.User+"|"+ledger.Norm(t.Name)] = append(by[t.User+"|"+ledger.Norm(t.Name)], t)
				}
			}
			for _, k := range keys(by) {
				ts := by[k]
				sev := "low"
				if sum(ts) > x.p75 {
					sev = "medium"
				}
				out = append(out, x.f("own-pay", sev, ts[0].User+" entered "+plural(len(ts), "payment", "payments")+" to "+ts[0].Name, "Together "+x.money(sum(ts))+", without salary.", sum(ts), []string{ts[0].Name}, ts...))
			}
			return
		}},
		{ID: "ghost", Scheme: "payroll", Name: "Signs of a ghost employee", Looks: "Someone who is paid salary but has no phone, tax number or bank account on file, while most colleagues do.", Innocent: "A new employee whose record was never completed.", Next: "Meet the person. See the identity card, contract, payslip and RSSB registration.", need: func(x *ctx) string {
			if s := needStaff(x); s != "" {
				return s
			}
			n, full := 0, 0
			for _, p := range x.b.PartiesOf("employee") {
				n++
				if p.Phone+p.TaxID+p.Bank != "" {
					full++
				}
			}
			if full*2 < n {
				return "The employee list holds no phone numbers, tax numbers or bank accounts. Ask for the full list."
			}
			return needTxns(x)
		}, run: func(x *ctx) (out []Finding) {
			for _, p := range x.b.PartiesOf("employee") {
				if p.Phone+p.TaxID+p.Bank+p.Email != "" {
					continue
				}
				ts := filter(x.salaries(), func(t T) bool { return ledger.Norm(t.Name) == ledger.Norm(p.Name) })
				if len(ts) == 0 {
					continue
				}
				d := plural(len(ts), "salary", "salaries") + ", first on " + day(ts[0].Date) + "."
				if len(x.payTo(p.Name)) == len(ts) {
					d += " The books show no travel, advance or refund for this person."
				}
				out = append(out, x.f("ghost", "high", p.Name+" is paid salary but has no contact or bank details", d, sum(ts), []string{p.Name}, ts...))
			}
			return
		}},
		{ID: "void-cleared", Scheme: "cash", Name: "Voided cheque that the bank paid", Looks: "Cheque numbers that are void in the books but appear as paid on the bank statement.", Innocent: "The cheque was voided by mistake after it was handed out.", Next: "The cleared cheque from the bank, front and back.", need: needBank, run: func(x *ctx) (out []Finding) {
			for _, ts := range x.cheques() {
				for _, n := range sortedInts(ts) {
					for _, t := range ts[n] {
						if !t.Voided || len(t.Num) < 3 {
							continue
						}
						for _, l := range x.b.Bank {
							if l.Amount < 0 && l.Ref == t.Num && daysApartT(l.Date, t.Date) <= 200 {
								out = append(out, x.f("void-cleared", "high", "Cheque "+t.Num+" is void in the books, but the bank paid "+x.money(-l.Amount), "Bank text on "+day(l.Date)+": "+clip(l.Text)+". Booked payee: "+orBlank(t.Name)+".", -l.Amount, names(t), t))
							}
						}
					}
				}
			}
			return
		}},
	}...)
}

func daysApartT(a, b time.Time) int { return int(math.Abs(a.Sub(b).Hours()) / 24) }

func sortedInts(m map[int][]T) []int {
	var k []int
	for n := range m {
		k = append(k, n)
	}
	sort.Ints(k)
	return k
}

// sameUser compares a login such as "Claire I" with a full name. The first
// name must match, and the rest must fit as initial or name.
func sameUser(user, name string) bool {
	u, n := strings.Fields(ledger.Norm(user)), strings.Fields(ledger.Norm(name))
	if len(u) == 0 || len(n) == 0 || genericUsr.MatchString(user) || len(strings.Join(u, "")) < 4 {
		return false
	}
	for _, w := range u {
		if !slices.ContainsFunc(n, func(v string) bool { return v == w || len(w) == 1 && strings.HasPrefix(v, w) }) {
			return false
		}
	}
	return true
}

func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

func first(ts []T) string {
	if len(ts) == 0 {
		return ""
	}
	return ts[0].Memo
}

func uniq(ts []T) (out []string) {
	for _, t := range ts {
		if t.Name != "" && !slices.Contains(out, t.Name) {
			out = append(out, t.Name)
		}
	}
	return
}

func joinUsers(ts []T) string {
	var v []string
	for _, t := range ts {
		if u := orDash(t.User); !slices.Contains(v, u) {
			v = append(v, u)
		}
	}
	return short(v, 6)
}

// announced is the day the partner learned of the visit. Without it, three
// weeks before the collection is taken.
func (x *ctx) announced() time.Time {
	if t, err := time.Parse("2006-01-02", x.c.Announced); err == nil {
		return t
	}
	if x.man != nil {
		if t, err := time.Parse(time.RFC3339, x.man.Auth.RecordedUTC); err == nil {
			return t.AddDate(0, 0, -21)
		}
	}
	return time.Time{}
}

// bankWords gives the words of a bank text that can be part of a name.
func bankWords(s string) (out []string) {
	for _, w := range strings.FieldsFunc(s, func(r rune) bool { return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r > 127) }) {
		if len(w) >= 3 && !bankNoise.MatchString(w) {
			out = append(out, w)
		}
	}
	return
}

func near(a, b string) bool {
	a, b = strings.ToLower(a), strings.ToLower(b)
	return a == b || len(a) >= 5 && len(b) >= 5 && (lev(a, b) <= 1 || strings.HasPrefix(a, b) || strings.HasPrefix(b, a))
}

func nameHit(text, name string) bool {
	for _, w := range bankWords(text) {
		for _, n := range strings.Fields(ledger.Norm(name)) {
			if len(n) >= 3 && near(w, n) {
				return true
			}
		}
	}
	return false
}

func nameAll(text, name string) bool {
	w := bankWords(text)
	for _, n := range strings.Fields(ledger.Norm(name)) {
		if !slices.ContainsFunc(w, func(v string) bool { return near(v, n) }) {
			return false
		}
	}
	return true
}

// Bills gives the bill that each payment settles.
func Bills(b *ledger.Books) map[int]*ledger.Txn {
	x := &ctx{b: b}
	for _, t := range b.Txns {
		if t.Voided || t.Amount == 0 {
			continue
		}
		if t.IsPayment() {
			x.pays = append(x.pays, t)
		}
		if t.IsCost() || t.IsBill() {
			x.costs = append(x.costs, t)
		}
	}
	m := map[int]*ledger.Txn{}
	for _, s := range x.settlements() {
		m[s.pay.ID] = s.bill
	}
	return m
}
