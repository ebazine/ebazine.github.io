package fraud

import (
	"fmt"
	"math"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"crookbook/internal/core"
	"crookbook/internal/ledger"
)

type T = *ledger.Txn

var (
	salaryRe   = regexp.MustCompile(`(?i)(salar|\bwages?\b|payroll|net pay|traitement|remuneration|per ?diem|allowance)`)
	purePayRe  = regexp.MustCompile(`(?i)(salar|\bwages?\b|payroll|net pay|traitement|remuneration)`)
	bribeRe    = regexp.MustCompile(`(?i)\b(bribe|kick ?back|ruswa|rushwa|kitu kidogo|bakchich|baksheesh|pots? de vin|pot-de-vin|facilitation (fee|payment)s?|speed money|under the table|grease)\b`)
	softRe     = regexp.MustCompile(`(?i)\b(gifts?|cadeaux?|impano|token of|appreciation|thank ?you|motivation|tips?|expedite|special (payment|arrangement)|as agreed|consultancy fee as discussed|donations?|campaign|political|hospitality|commission)\b`)
	exclRe     = regexp.MustCompile(`(?i)\b(alcohol|beer|wine|whisky|liquor|bar bill|fines|penalt(y|ies)|amendes?|personal|school fees|tuition fees?|minerval|jewell?ery|cosmetics|salon|birthday|wedding|entertainment|loan (repayment|interest)|interest expense|bad debts?|provisions?)\b`)
	parkRe     = regexp.MustCompile(`(?i)(ask my accountant|uncategori[sz]ed|suspense|unclassified|unknown|to be allocated|sundry|miscellaneous)`)
	reconRe    = regexp.MustCompile(`(?i)reconciliation discrepanc`)
	cashName   = regexp.MustCompile(`(?i)^\s*(cash|petty cash|self|bearer|various|sundry|misc(ellaneous)?|n/?a|unknown|caisse|divers)?\s*$`)
	cashAcc    = regexp.MustCompile(`(?i)\b(petty|cash|caisse|kassa|imprest)\b`)
	advRe      = regexp.MustCompile(`(?i)(advance|imprest|staff loan)`)
	feeRe      = regexp.MustCompile(`(?i)(fee|charge|commission|sms|levy|excise|interest|tax)`)
	genericUsr = regexp.MustCompile(`(?i)^(admin(istrator)?|user ?\d*|qb ?user|quickbooks|test|guest|accountant|finance|external accountant)( .*)?$`)
)

func needTxns(x *ctx) string {
	if len(x.b.Txns) == 0 {
		return "Load the Journal report."
	}
	return ""
}
func needAudit(x *ctx) string {
	if len(x.b.Audit) == 0 {
		return "Load the Audit Trail report."
	}
	return ""
}

// needAudit2 also asks that the audit trail tells what a test compares. A
// company file can hold times and users only, and a test on nothing would
// look like a clean result.
func needAudit2(what string) func(*ctx) string {
	return func(x *ctx) string {
		if s := needAudit(x); s != "" {
			return s
		}
		if x.b.AuditHas != nil && !x.b.AuditHas[what] {
			return "The audit trail in this company file does not show the " + what + " of earlier versions. Export the Audit Trail report from QuickBooks."
		}
		return ""
	}
}
func needBook(x *ctx) string {
	if x.b.Book == nil {
		return "Read the company file directly on the Evidence or Books page."
	}
	return needTxns(x)
}
func needVendors(x *ctx) string {
	if s := needTxns(x); s != "" {
		return s
	}
	if len(x.b.PartiesOf("vendor")) == 0 {
		return "Load the vendor contact list."
	}
	return ""
}
func needStaff(x *ctx) string {
	if len(x.b.PartiesOf("employee")) == 0 {
		return "Load the employee contact list."
	}
	return ""
}
func needBothLists(x *ctx) string {
	if len(x.b.PartiesOf("vendor")) == 0 || len(x.b.PartiesOf("employee")) == 0 {
		return "Load both the vendor and the employee contact list."
	}
	return ""
}
func needLimits(x *ctx) string {
	if len(x.c.Limits) == 0 {
		return "Enter the partner's approval or procurement limits under Settings."
	}
	return needTxns(x)
}
func needClass(x *ctx) string {
	if s := needTxns(x); s != "" {
		return s
	}
	m := map[string]bool{}
	for _, t := range x.b.Txns {
		for _, l := range t.Lines {
			if l.Class != "" {
				m[l.Class] = true
			}
		}
	}
	if len(m) < 2 {
		return "Add the Class (donor or project) column to the Journal report."
	}
	return ""
}
func needBank(x *ctx) string {
	if len(x.b.Bank) == 0 {
		return "Load a bank statement (.csv, .xlsx, .qbo or .ofx)."
	}
	return needTxns(x)
}
func needManifest(x *ctx) string {
	if x.man == nil {
		return "Open an evidence package from the Collector."
	}
	return ""
}

var canonRe = regexp.MustCompile(`[^a-z0-9]+`)

func canonNum(s string) string {
	s = canonRe.ReplaceAllString(strings.ToLower(s), "")
	if d := strings.TrimLeft(ledger.Digits(s), "0"); len(d) >= 3 {
		return d
	}
	return strings.TrimLeft(s, "0")
}

func classesOf(t T) []string {
	var c []string
	for _, l := range t.Lines {
		if l.Class != "" && !slices.Contains(c, l.Class) {
			c = append(c, l.Class)
		}
	}
	slices.Sort(c)
	return c
}

func daysApart(a, b T) int { return int(math.Abs(b.Date.Sub(a.Date).Hours()) / 24) }

func lev(a, b string) int {
	ra, rb := []rune(a), []rune(b)
	p := make([]int, len(rb)+1)
	for j := range p {
		p[j] = j
	}
	for i, ca := range ra {
		prev := p[0]
		p[0] = i + 1
		for j, cb := range rb {
			cur := p[j+1]
			c := prev
			if ca != cb {
				c++
			}
			p[j+1] = min(c, p[j]+1, cur+1)
			prev = cur
		}
	}
	return p[len(rb)]
}

func phoneKey(s string) string {
	d := ledger.Digits(s)
	if len(d) < 8 {
		return ""
	}
	return d[len(d)-8:]
}
func addrKey(s string) string {
	n := ledger.Norm(s)
	if len(n) < 10 || ledger.Digits(n) == "" {
		return "" // a district name alone is not a match
	}
	return n
}

type link struct{ what, val string }

func shared(a, b ledger.Party) []link {
	var out []link
	if k := ledger.Digits(a.Bank); len(k) >= 6 && k == ledger.Digits(b.Bank) {
		out = append(out, link{"bank account", "ending " + k[len(k)-4:]})
	}
	if k := ledger.Digits(a.TaxID); len(k) >= 6 && k == ledger.Digits(b.TaxID) {
		out = append(out, link{"tax number", a.TaxID})
	}
	if k := phoneKey(a.Phone); k != "" && k == phoneKey(b.Phone) {
		out = append(out, link{"phone number", a.Phone})
	}
	if a.Email != "" && strings.EqualFold(a.Email, b.Email) {
		out = append(out, link{"e-mail address", a.Email})
	}
	if k := addrKey(a.Address); k != "" && k == addrKey(b.Address) {
		out = append(out, link{"address", a.Address})
	}
	return out
}

func linkText(ls []link) string {
	var s []string
	for _, l := range ls {
		s = append(s, l.what+" ("+l.val+")")
	}
	return strings.Join(s, ", ")
}

// group collects many small hits into one finding.
func (x *ctx) group(test, sev, title, detail string, ts []T, names ...string) []Finding {
	if len(ts) == 0 {
		return nil
	}
	return []Finding{x.f(test, sev, title, detail, sum(ts), names, ts...)}
}

func filter(ts []T, f func(T) bool) []T {
	var o []T
	for _, t := range ts {
		if f(t) {
			o = append(o, t)
		}
	}
	return o
}

func (x *ctx) live() []T { return filter(x.b.Txns, func(t T) bool { return !t.Voided }) }

func keys[V any](m map[string]V) []string {
	var k []string
	for s := range m {
		k = append(k, s)
	}
	sort.Strings(k)
	return k
}

var Tests = []Test{
	// Suppliers and invoices
	{ID: "dup-invoice", Scheme: "suppliers", Name: "Same invoice recorded twice", Looks: "One supplier with the same invoice number more than once, also when dashes, spaces or leading zeros differ.", Innocent: "Instalments on one invoice, or a corrected entry where the first was not voided.", Next: "Both original invoices, proof of payment for each, and the supplier's own statement.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, n := range keys(x.byName) {
			by := map[string][]T{}
			for _, t := range x.byName[n] {
				// Cheque numbers are not invoice numbers.
				if t.IsBill() && t.Num != "" {
					by[canonNum(t.Num)] = append(by[canonNum(t.Num)], t)
				}
			}
			for _, k := range keys(by) {
				ts := by[k]
				if len(ts) < 2 || k == "" {
					continue
				}
				sev, same := "medium", ts[0].Amount == ts[1].Amount
				if same {
					sev = "high"
				}
				var nums []string
				for _, t := range ts {
					nums = append(nums, t.Num+" on "+day(t.Date)+" for "+x.money(t.Amount))
				}
				out = append(out, x.f("dup-invoice", sev, "Invoice "+ts[0].Num+" from "+ts[0].Name+" recorded "+strconv.Itoa(len(ts))+" times", strings.Join(nums, "; ")+".", sum(ts[1:]), []string{ts[0].Name}, ts...))
			}
		}
		return
	}},
	{ID: "dup-payment", Scheme: "suppliers", Name: "Same payee and amount close together", Looks: "Two costs to one payee for exactly the same amount within the number of days in Settings, with different numbers.", Innocent: "Fixed fees, rent, or two real deliveries at the same price.", Next: "Invoice and delivery note for each payment.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, n := range keys(x.byName) {
			by := map[string][]T{}
			for _, t := range x.byName[n] {
				if !staffPay(t) {
					k := fmt.Sprint(t.IsBill(), t.Amount)
					by[k] = append(by[k], t)
				}
			}
			for _, k := range keys(by) {
				ts := by[k]
				var hit []T
				for i := 1; i < len(ts); i++ {
					if daysApart(ts[i-1], ts[i]) <= x.c.DupDays && (ts[i].Num == "" || canonNum(ts[i].Num) != canonNum(ts[i-1].Num)) {
						if len(hit) == 0 || hit[len(hit)-1] != ts[i-1] {
							hit = append(hit, ts[i-1])
						}
						hit = append(hit, ts[i])
					}
				}
				if len(hit) < 2 || (len(ts) >= 8 && len(hit)*2 > len(ts)) { // a standing small order
					continue
				}
				sev := "medium"
				if hit[0].Amount < x.p75/2 {
					sev = "low"
				}
				out = append(out, x.f("dup-payment", sev, hit[0].Name+" charged "+x.money(hit[0].Amount)+" "+strconv.Itoa(len(hit))+" times within days", "First on "+day(hit[0].Date)+", last on "+day(hit[len(hit)-1].Date)+".", sum(hit[1:]), []string{hit[0].Name}, hit...))
			}
		}
		return
	}},
	{ID: "cross-vendor", Scheme: "suppliers", Name: "Same invoice under two suppliers", Looks: "The same invoice number and amount recorded for different suppliers.", Innocent: "Coincidence with short numbers, or a supplier entered under the wrong name first.", Next: "The original invoice and the bank account paid.", need: needTxns, run: func(x *ctx) (out []Finding) {
		by := map[string][]T{}
		for _, t := range x.costs {
			if t.IsBill() && len(canonNum(t.Num)) >= 3 {
				k := canonNum(t.Num) + "|" + fmt.Sprint(int64(t.Amount))
				by[k] = append(by[k], t)
			}
		}
		for _, k := range keys(by) {
			ts, names := by[k], []string{}
			for _, t := range ts {
				if !slices.ContainsFunc(names, func(s string) bool { return ledger.Norm(s) == ledger.Norm(t.Name) }) {
					names = append(names, t.Name)
				}
			}
			if len(names) > 1 {
				out = append(out, x.f("cross-vendor", "high", "Invoice "+ts[0].Num+" appears under "+strings.Join(names, " and "), "Both for "+x.money(ts[0].Amount)+".", sum(ts[1:]), names, ts...))
			}
		}
		return
	}},
	{ID: "seq-invoice", Scheme: "suppliers", Name: "Supplier invoices in unbroken sequence", Looks: "A supplier whose invoice numbers to this partner follow one after another, as if the partner is its only customer.", Innocent: "The number was assigned by the partner, or a supplier that numbers per customer.", Next: "Company registration, EBM receipts, a visit to the premises and other customers.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, n := range keys(x.byName) {
			var ts []T
			var v []int
			for _, t := range x.byName[n] {
				d := ledger.Digits(t.Num)
				if t.IsBill() && d != "" && len(d) <= 9 {
					i, _ := strconv.Atoi(d)
					ts, v = append(ts, t), append(v, i)
				}
			}
			if len(ts) < 5 || daysApart(ts[0], ts[len(ts)-1]) < 30 {
				continue
			}
			c := 0
			for i := 1; i < len(v); i++ {
				if v[i]-v[i-1] == 1 {
					c++
				}
			}
			if c*4 >= (len(v)-1)*3 {
				out = append(out, x.f("seq-invoice", "high", ts[0].Name+" sent "+strconv.Itoa(len(ts))+" invoices in near-unbroken sequence", fmt.Sprintf("Numbers %s to %s between %s and %s.", ts[0].Num, ts[len(ts)-1].Num, day(ts[0].Date), day(ts[len(ts)-1].Date)), sum(ts), []string{ts[0].Name}, ts...))
			}
		}
		return
	}},
	{ID: "similar-vendor", Scheme: "suppliers", Name: "Supplier names that look alike", Looks: "Two payees whose names differ by a letter, word order or legal form.", Innocent: "A spelling mistake that created a second record.", Next: "Registration number and bank account for both records.", need: needTxns, run: func(x *ctx) (out []Finding) {
		disp := map[string]string{}
		staff := map[string]bool{}
		for _, p := range x.b.Parties {
			if p.Kind == "employee" {
				staff[strings.ToLower(p.Name)] = true
			}
		}
		add := func(s string) {
			if s != "" && !staff[strings.ToLower(s)] {
				disp[strings.ToLower(strings.TrimSpace(s))] = s
			}
		}
		for _, p := range x.b.PartiesOf("vendor") {
			add(p.Name)
		}
		for _, t := range x.costs {
			if !staffPay(t) {
				add(t.Name)
			}
		}
		ks := keys(disp)
		if len(ks) > 4000 {
			ks = ks[:4000]
		}
		norm := make([]string, len(ks))
		for i, k := range ks {
			norm[i] = ledger.Norm(k)
		}
		for i := range ks {
			for j := i + 1; j < len(ks); j++ {
				a, b := norm[i], norm[j]
				if a == "" || b == "" {
					continue
				}
				same := a == b
				if !same && (len(a) < 8 || len(b) < 8 || len(a)-len(b) > 2 || len(b)-len(a) > 2 || ledger.Digits(a) != ledger.Digits(b)) {
					continue
				}
				if same || lev(a, b) <= 2 {
					ts := slices.Clone(x.byName[a])
					if !same {
						ts = append(ts, x.byName[b]...)
					}
					out = append(out, x.f("similar-vendor", "medium", disp[ks[i]]+" and "+disp[ks[j]]+" look like one supplier", "Payments can be split across two records to stay under a limit or hide a duplicate.", sum(ts), []string{disp[ks[i]], disp[ks[j]]}, ts...))
				}
			}
		}
		return
	}},
	{ID: "one-time", Scheme: "suppliers", Name: "Large payment to a one-time payee", Looks: "A payee used only once, for an amount among the top tenth of all costs.", Innocent: "A one-off purchase such as equipment or an event.", Next: "Quotes, contract, delivery note and registration.", need: needTxns, run: func(x *ctx) (out []Finding) {
		if len(x.costs) < 40 {
			return
		}
		for _, n := range keys(x.byName) {
			if ts := x.byName[n]; len(ts) == 1 && ts[0].Amount > x.p90 && !staffPay(ts[0]) {
				t := ts[0]
				out = append(out, x.f("one-time", "low", t.Name+" was used once, for "+x.money(t.Amount), "Recorded on "+day(t.Date)+".", t.Amount, []string{t.Name}, t))
			}
		}
		return
	}},
	{ID: "bare-vendor", Scheme: "suppliers", Name: "Supplier without basic details", Looks: "A supplier that has been paid but has no tax number and no address or phone in QuickBooks.", Innocent: "Details kept on paper only.", Next: "TIN certificate and RDB registration.", need: needVendors, run: func(x *ctx) (out []Finding) {
		for _, p := range x.b.PartiesOf("vendor") {
			ts := x.byName[ledger.Norm(p.Name)]
			if len(ts) > 0 && p.TaxID == "" && p.Address == "" && p.Phone == "" {
				sev := "low"
				if sum(ts) > x.p90 {
					sev = "medium"
				}
				out = append(out, x.f("bare-vendor", sev, p.Name+" has no tax number, address or phone", "Paid "+plural(len(ts), "time", "times")+".", sum(ts), []string{p.Name}, ts...))
			}
		}
		return
	}},
	{ID: "unlisted", Scheme: "suppliers", Name: "Payee missing from the lists", Looks: "A payee that is in neither the vendor nor the employee list, for example one typed in under Other Names.", Innocent: "The list was exported with active names only, or the payee sits under Other Names.", Next: "A list that includes inactive names, and who created the payee.", need: needVendors, run: func(x *ctx) (out []Finding) {
		have := map[string]bool{}
		for _, p := range x.b.Parties {
			if p.Kind != "other" { // a payee added in passing, without a vendor record
				have[ledger.Norm(p.Name)], have[ledger.Norm(p.Company)] = true, true
			}
		}
		for _, n := range keys(x.byName) {
			ts := x.byName[n]
			fees := len(filter(ts, func(t T) bool { return !feeOnly(t) })) == 0
			if !have[n] && !fees && !cashName.MatchString(ts[0].Name) {
				sev := "low"
				if sum(ts) > x.p90 {
					sev = "medium"
				}
				out = append(out, x.f("unlisted", sev, ts[0].Name+" is not in the vendor or employee list", "Paid "+plural(len(ts), "time", "times")+".", sum(ts), []string{ts[0].Name}, ts...))
			}
		}
		return
	}},
	{ID: "size-jump", Scheme: "suppliers", Name: "Amount far above the supplier's normal", Looks: "A supplier's largest cost is ten or more times its second largest.", Innocent: "A different type of purchase.", Next: "The invoice. An extra zero is a common error.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, n := range keys(x.byName) {
			ts := slices.Clone(x.byName[n])
			if len(ts) < 4 {
				continue
			}
			sort.Slice(ts, func(i, j int) bool { return ts[i].Amount > ts[j].Amount })
			if a, b := ts[0].Amount, ts[1].Amount; b > 0 && a >= 10*b && a > x.p75 {
				out = append(out, x.f("size-jump", "medium", ts[0].Name+" jumped to "+x.money(a), fmt.Sprintf("The next largest is %s, so this one is %.0f times bigger.", x.money(b), float64(a)/float64(b)), a, []string{ts[0].Name}, ts[0]))
			}
		}
		return
	}},
	{ID: "new-vendor", Scheme: "suppliers", Name: "Supplier created just before a large payment", Looks: "A supplier record made at most three days before its first cost was entered, with a total among the top tenth of costs.", Innocent: "A new supplier chosen in a proper procurement.", Next: "The procurement file, and who created the supplier.", need: needBook, run: func(x *ctx) (out []Finding) {
		start, _ := x.b.Period()
		for _, p := range x.b.PartiesOf("vendor") {
			ts := x.byName[ledger.Norm(p.Name)]
			if len(ts) == 0 || p.Created.IsZero() || ts[0].Date.Before(start.AddDate(0, 0, 60)) {
				continue
			}
			first := ts[0]
			for _, t := range ts {
				if !t.Entered.IsZero() && t.Entered.Before(first.Entered) {
					first = t
				}
			}
			if d := first.Entered.Sub(p.Created); !first.Entered.IsZero() && d >= 0 && d <= 72*time.Hour && sum(ts) > x.p90 {
				out = append(out, x.f("new-vendor", "medium", p.Name+" was created on "+day(p.Created)+" and used within "+hours(d), "Paid "+plural(len(ts), "time", "times")+" since, "+x.money(sum(ts))+" in total. The first entry was made by "+orDash(first.User)+".", sum(ts), []string{p.Name}, ts...))
			}
		}
		return
	}},
	{ID: "inactive-vendor", Scheme: "suppliers", Name: "Paid supplier later hidden", Looks: "A supplier that has been paid and then made inactive, which takes it off the normal lists.", Innocent: "Tidying up old suppliers.", Next: "Who made it inactive, when, and why.", need: needBook, run: func(x *ctx) (out []Finding) {
		for _, p := range x.b.PartiesOf("vendor") {
			if ts := x.byName[ledger.Norm(p.Name)]; p.Inactive && len(ts) > 0 {
				sev := "low"
				if sum(ts) > x.p90 {
					sev = "medium"
				}
				out = append(out, x.f("inactive-vendor", sev, p.Name+" was paid and is now inactive", "Last cost on "+day(ts[len(ts)-1].Date)+".", sum(ts), []string{p.Name}, ts...))
			}
		}
		return
	}},
	// Corruption and conflict of interest
	{ID: "vendor-staff", Scheme: "corruption", Name: "Supplier linked to an employee", Looks: "A supplier that shares a bank account, tax number, phone, e-mail or street address with an employee.", Innocent: "Staff registered as payees so expenses can be refunded.", Next: "Ownership records from RDB and the staff member's conflict of interest declaration.", need: needBothLists, run: func(x *ctx) (out []Finding) {
		for _, v := range x.b.PartiesOf("vendor") {
			for _, e := range x.b.PartiesOf("employee") {
				if ledger.Norm(v.Name) == ledger.Norm(e.Name) {
					continue // same person, covered by the next test
				}
				if l := shared(v, e); len(l) > 0 {
					ts := x.byName[ledger.Norm(v.Name)]
					out = append(out, x.f("vendor-staff", "high", v.Name+" shares details with employee "+e.Name, "Same "+linkText(l)+". Paid "+plural(len(ts), "time", "times")+".", sum(ts), []string{v.Name, e.Name}, ts...))
				}
			}
		}
		return
	}},
	{ID: "staff-vendor", Scheme: "corruption", Name: "Employee also registered as supplier", Looks: "The same name in the vendor and the employee list, or an employee's surname and first name inside a supplier's name.", Innocent: "Expense refunds are often paid this way.", Next: "What each payment was for. Sales by staff need a conflict of interest approval.", need: needBothLists, run: func(x *ctx) (out []Finding) {
		for _, v := range x.b.PartiesOf("vendor") {
			vn := strings.Fields(ledger.Norm(v.Name))
			for _, e := range x.b.PartiesOf("employee") {
				en := strings.Fields(ledger.Norm(e.Name))
				in := len(en) >= 2
				for _, w := range en {
					in = in && slices.Contains(vn, w)
				}
				if in {
					ts := x.byName[ledger.Norm(v.Name)]
					sev := "low"
					if len(vn) > len(en) || sum(ts) > x.p90 {
						sev = "medium"
					}
					out = append(out, x.f("staff-vendor", sev, "Employee "+e.Name+" is also supplier "+v.Name, "Paid as a supplier "+plural(len(ts), "time", "times")+".", sum(ts), []string{v.Name, e.Name}, ts...))
				}
			}
		}
		return
	}},
	{ID: "vendor-vendor", Scheme: "corruption", Name: "Suppliers that share details", Looks: "Two suppliers with the same bank account, tax number, phone, e-mail or address. They may bid against each other for show.", Innocent: "One owner with two registered companies, which still matters if both gave quotes.", Next: "Quotes from the same procurements and ownership records.", need: needVendors, run: func(x *ctx) (out []Finding) {
		v := x.b.PartiesOf("vendor")
		for i := range v {
			for j := i + 1; j < len(v); j++ {
				if l := shared(v[i], v[j]); len(l) > 0 {
					sev := "medium"
					if l[0].what == "bank account" {
						sev = "high"
					}
					a, b := ledger.Norm(v[i].Name), ledger.Norm(v[j].Name)
					ts := slices.Clone(x.byName[a])
					if a != b {
						ts = append(ts, x.byName[b]...)
					}
					out = append(out, x.f("vendor-vendor", sev, v[i].Name+" and "+v[j].Name+" share details", "Same "+linkText(l)+".", sum(ts), []string{v[i].Name, v[j].Name}, ts...))
				}
			}
		}
		return
	}},
	{ID: "below-limit", Scheme: "corruption", Name: "Amounts just below a limit", Looks: "Costs between 90 and 100 percent of an approval or procurement limit.", Innocent: "Prices that happen to land there. A pattern with one payee is the signal.", Next: "Who approved them, and whether quotes were needed at the next level.", need: needLimits, run: func(x *ctx) (out []Finding) {
		for _, lf := range x.c.Limits {
			l := Money(lf * 100)
			by := map[string][]T{}
			below, above := 0, 0
			for _, t := range x.costs {
				if t.Amount >= l*9/10 && t.Amount < l {
					below++
					by[ledger.Norm(t.Name)] = append(by[ledger.Norm(t.Name)], t)
				} else if t.Amount >= l && t.Amount < l*11/10 {
					above++
				}
			}
			for _, n := range keys(by) {
				ts := by[n]
				if len(ts) < 2 || staffPay(ts[0]) {
					continue
				}
				sev := "medium"
				if len(ts) >= 3 {
					sev = "high"
				}
				out = append(out, x.f("below-limit", sev, ts[0].Name+": "+strconv.Itoa(len(ts))+" costs just under "+x.money(l), "All between 90 and 100 percent of the limit.", sum(ts), []string{ts[0].Name}, ts...))
			}
			if below >= 8 && below >= 3*max(above, 1) {
				out = append(out, x.f("below-limit", "medium", fmt.Sprintf("Costs gather below %s across all payees", x.money(l)), fmt.Sprintf("%d fall just below the limit and %d just above. Without steering the two would be close.", below, above), 0, nil))
			}
		}
		return
	}},
	{ID: "split", Scheme: "corruption", Name: "Purchase split under a limit", Looks: "Several costs to one payee within a few days, each under a limit but together over it.", Innocent: "Regular deliveries such as fuel or catering.", Next: "Purchase requests and quotes. Ask why it was not one order.", need: needLimits, run: func(x *ctx) (out []Finding) {
		for _, lf := range x.c.Limits {
			l := Money(lf * 100)
			for _, n := range keys(x.byName) {
				ts := filter(x.byName[n], func(t T) bool { return t.Amount < l && t.Amount >= l/5 && !staffPay(t) })
				for i := 0; i < len(ts); {
					j, s := i, Money(0)
					for j < len(ts) && daysApart(ts[i], ts[j]) <= x.c.SplitDays {
						s += ts[j].Amount
						j++
					}
					if j-i >= 2 && s >= l {
						sev := "medium"
						lo, hi := ts[i].Amount, ts[i].Amount
						for _, t := range ts[i:j] {
							lo, hi = min(lo, t.Amount), max(hi, t.Amount)
						}
						// One order cut in parts gives parts of about one size.
						if j-i >= 3 && daysApart(ts[i], ts[j-1]) <= j-i && hi*2 <= lo*3 {
							sev = "high"
						}
						out = append(out, x.f("split", sev, fmt.Sprintf("%s: %d costs in %d days total %s", ts[i].Name, j-i, daysApart(ts[i], ts[j-1])+1, x.money(s)), "Each is under the limit of "+x.money(l)+". Together they pass it.", s, []string{ts[i].Name}, ts[i:j]...))
						i = j
					} else {
						i++
					}
				}
			}
		}
		return
	}},
	{ID: "words", Scheme: "corruption", Name: "Wording linked to bribes and favours", Looks: "Words such as facilitation, gift, motivation, commission, ruswa or pot-de-vin in descriptions and account names.", Innocent: "Many of these words have ordinary uses. Read the text.", Next: "Who received the money, what for, and who approved it.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, t := range x.live() {
			s := t.Memo
			fee := false
			for _, l := range t.Lines {
				s += " " + l.Memo
				if l.Kind == "expense" {
					s += " " + l.Account
					fee = fee || (feeRe.MatchString(l.Account) && strings.Contains(strings.ToLower(l.Account), "bank"))
				}
			}
			if !t.IsCost() || fee {
				continue
			}
			if w := bribeRe.FindString(s); w != "" {
				out = append(out, x.f("words", "high", "\""+w+"\" in a payment to "+orBlank(t.Name), "Text: "+clip(t.Memo), t.Amount, names(t), t))
			} else if w := softRe.FindString(s); w != "" {
				out = append(out, x.f("words", "medium", "\""+w+"\" in a payment to "+orBlank(t.Name), "Text: "+clip(t.Memo), t.Amount, names(t), t))
			}
		}
		return
	}},
	{ID: "concentration", Scheme: "corruption", Name: "One supplier takes a large share", Looks: "A supplier that receives more than a quarter of all supplier costs.", Innocent: "A landlord, a sub-grantee or a framework contract.", Next: "The procurement file and how long the supplier has been used.", need: needTxns, run: func(x *ctx) (out []Finding) {
		tot := Money(0)
		sup := filter(x.costs, func(t T) bool { return !staffPay(t) })
		if len(sup) < 40 {
			return
		}
		tot = sum(sup)
		for _, n := range keys(x.byName) {
			ts := filter(x.byName[n], func(t T) bool { return !staffPay(t) })
			if s := sum(ts); s*4 > tot {
				sev := "low"
				if s*5 > tot*2 {
					sev = "medium"
				}
				out = append(out, x.f("concentration", sev, fmt.Sprintf("%s receives %.0f%% of supplier costs", ts[0].Name, 100*float64(s)/float64(tot)), "Paid "+plural(len(ts), "time", "times")+".", s, []string{ts[0].Name}, ts...))
			}
		}
		return
	}},
	// Cash, cheques and bank
	{ID: "cash-large", Scheme: "cash", Name: "Cash payment above the cash limit", Looks: "A single payment from a cash account above the limit in Settings.", Innocent: "Field activities in places without bank access.", Next: "Signed list of recipients and the approval.", need: func(x *ctx) string {
		if x.c.CashLimit <= 0 {
			return "Enter the partner's cash payment limit under Settings."
		}
		return needTxns(x)
	}, run: func(x *ctx) (out []Finding) {
		for _, t := range x.pays {
			if t.Cash() && t.PaidOut > Money(x.c.CashLimit*100) {
				out = append(out, x.f("cash-large", "medium", "Cash payment of "+x.money(t.PaidOut)+" to "+orBlank(t.Name), day(t.Date)+". "+clip(t.Memo), t.PaidOut, names(t), t))
			}
		}
		return
	}},
	{ID: "no-payee", Scheme: "cash", Name: "Payment without a real payee", Looks: "Money out where the payee is empty or only says cash, bearer or various.", Innocent: "Petty cash top-ups and bank fees.", Next: "The cheque copy or bank order. It shows who was paid.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, t := range x.pays {
			fee := false
			for _, l := range t.Lines {
				fee = fee || (l.Kind == "expense" && feeRe.MatchString(l.Account))
			}
			if cashName.MatchString(t.Name) && !fee && !staffPay(t) {
				sev := "medium"
				if t.PaidOut > x.p90 {
					sev = "high"
				} else if t.PaidOut < x.p75/4 {
					sev = "low"
				}
				out = append(out, x.f("no-payee", sev, "Payment of "+x.money(t.PaidOut)+" with payee "+orBlank(t.Name), t.Type+" "+t.Num+" on "+day(t.Date)+". "+clip(t.Memo), t.PaidOut, nil, t))
			}
		}
		return
	}},
	{ID: "cheque-dup", Scheme: "cash", Name: "Cheque number used twice", Looks: "The same cheque number on one bank account more than once.", Innocent: "Typing error, or a transfer reference entered as a number.", Next: "Cheque stubs and the bank statement.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for acc, m := range x.cheques() {
			ks := make([]int, 0)
			for k := range m {
				ks = append(ks, k)
			}
			sort.Ints(ks)
			for _, k := range ks {
				if ts := m[k]; len(ts) > 1 {
					out = append(out, x.f("cheque-dup", "high", fmt.Sprintf("Cheque %d used %d times on %s", k, len(ts), acc), "Payees: "+joinNames(ts)+".", sum(ts), nil, ts...))
				}
			}
		}
		return
	}},
	{ID: "cheque-gap", Scheme: "cash", Name: "Missing cheque numbers", Looks: "Gaps in the cheque series of a bank account.", Innocent: "Spoiled cheques that were kept but not recorded.", Next: "The spoiled cheques themselves, and the bank statement for each missing number.", need: needTxns, run: func(x *ctx) (out []Finding) {
		cs := x.cheques()
		for _, acc := range keys(cs) {
			var ks []int
			for k := range cs[acc] {
				ks = append(ks, k)
			}
			sort.Ints(ks)
			var miss []string
			n := 0
			for i := 1; i < len(ks); i++ {
				if g := ks[i] - ks[i-1]; g > 1 && g <= 15 { // a larger jump is a new cheque book
					for m := ks[i-1] + 1; m < ks[i]; m++ {
						n++
						if len(miss) < 25 {
							miss = append(miss, strconv.Itoa(m))
						}
					}
				}
			}
			if len(ks) >= 10 && n > 0 && n*4 < len(ks) {
				more := ""
				if n > len(miss) {
					more = fmt.Sprintf(" and %d more", n-len(miss))
				}
				out = append(out, x.f("cheque-gap", "medium", plural(n, "cheque", "cheques")+" missing from the series on "+acc, "Numbers "+strings.Join(miss, ", ")+more+".", 0, nil))
			}
		}
		return
	}},
	{ID: "bank-only", Scheme: "cash", Name: "On the bank statement, not in the books", Looks: "Money that left or entered the bank with no matching amount in QuickBooks within a week.", Innocent: "Bank fees, timing, or one bank line that covers several entries.", Next: "The bank's payment order for each line.", need: needBank, run: func(x *ctx) (out []Finding) {
		_, bl, acc := x.matchBank()
		for _, l := range bl {
			if feeRe.MatchString(l.Text) && l.Amount < 0 && l.Amount.Abs() < max(x.p75/4, 1) {
				continue
			}
			w, sev := "left the bank", "high"
			if l.Amount > 0 {
				w, sev = "came into the bank", "medium"
			}
			out = append(out, x.f("bank-only", sev, x.money(l.Amount.Abs())+" "+w+" on "+day(l.Date)+" but is not in the books", "Bank text: "+clip(l.Text+" "+l.Ref)+". Compared with "+acc+".", l.Amount.Abs(), nil))
		}
		return
	}},
	{ID: "books-only", Scheme: "cash", Name: "In the books, not on the bank statement", Looks: "Payments recorded from the bank account that never appear on its statement.", Innocent: "Cheques not yet cashed.", Next: "Cheque copies and the next month's statement.", need: needBank, run: func(x *ctx) (out []Finding) {
		tl, _, acc := x.matchBank()
		for _, t := range tl {
			sev := "medium"
			if t.PaidOut > x.p90 {
				sev = "high"
			}
			out = append(out, x.f("books-only", sev, "Payment of "+x.money(t.PaidOut)+" to "+orBlank(t.Name)+" is not on the statement", t.Type+" "+t.Num+" on "+day(t.Date)+" from "+acc+".", t.PaidOut, names(t), t))
		}
		return
	}},
	{ID: "advances", Scheme: "cash", Name: "Advances not accounted for", Looks: "People with an advance older than the number of days in Settings and no matching return or report.", Innocent: "Activity still running, or the report is waiting to be entered.", Next: "The activity report and receipts, or repayment.", need: needTxns, run: func(x *ctx) (out []Finding) {
		_, end := x.b.Period()
		cut := end.AddDate(0, 0, -x.c.AdvanceDays)
		type bal struct {
			old, settled, open Money
			ts                 []T
		}
		by := map[string]*bal{}
		for _, t := range x.live() {
			for _, l := range t.Lines {
				if !advRe.MatchString(l.Account) || l.Kind == "expense" || l.Kind == "bank" {
					continue
				}
				n := l.Name
				if n == "" {
					n = t.Name
				}
				if n == "" {
					continue
				}
				b := by[n]
				if b == nil {
					b = &bal{}
					by[n] = b
				}
				b.open += l.Amount
				if l.Amount < 0 {
					b.settled -= l.Amount
				} else if t.Date.Before(cut) {
					b.old += l.Amount
				}
				b.ts = append(b.ts, t)
			}
		}
		for _, n := range keys(by) {
			// Every settlement is counted against the oldest advances first, so
			// what remains here is overdue even in the most favourable reading.
			b := by[n]
			if over := b.old - b.settled; over > 0 {
				sev := "medium"
				if over > x.p90 {
					sev = "high"
				}
				out = append(out, x.f("advances", sev, n+" has "+x.money(over)+" in overdue advances", fmt.Sprintf("Older than %d days with no report or repayment. Total open, including recent advances: %s.", x.c.AdvanceDays, x.money(b.open)), over, []string{n}, b.ts...))
			}
		}
		return
	}},
	{ID: "uncleared", Scheme: "cash", Name: "Payment never seen by the bank", Looks: "Payments that are still not cleared 90 days before the last payment that was reconciled on the same bank account.", Innocent: "A cheque that was lost or never cashed.", Next: "The bank statement for the period, and the cheque or transfer order.", need: func(x *ctx) string {
		if s := needBook(x); s != "" {
			return s
		}
		if len(x.cleared()) == 0 {
			return "No bank account in this company file has been reconciled in QuickBooks. That is a control weakness in itself."
		}
		return ""
	}, run: func(x *ctx) (out []Finding) {
		last := x.cleared()
		for _, t := range x.pays {
			for _, l := range t.Lines {
				if l.Kind != "bank" || l.Amount >= 0 || cashAcc.MatchString(l.Account) {
					continue
				}
				end, ok := last[l.Account]
				if ok && l.Cleared == "Not cleared" && t.Date.Before(end.AddDate(0, 0, -90)) {
					sev := "medium"
					if t.PaidOut > x.p90 {
						sev = "high"
					}
					out = append(out, x.f("uncleared", sev, t.Type+" "+t.Num+" to "+orBlank(t.Name)+" for "+x.money(-l.Amount)+" never cleared the bank", day(t.Date)+". The last reconciled payment on the account is dated "+day(end)+".", -l.Amount, names(t), t))
				}
			}
		}
		return
	}},
	// Payroll and staff
	{ID: "staff-shared", Scheme: "payroll", Name: "Employees that share details", Looks: "Two employees with the same bank account, tax number, phone or e-mail. A sign of a ghost employee.", Innocent: "Spouses on one account, or a shared office phone.", Next: "Contracts, ID copies, RSSB records and a head count.", need: needStaff, run: func(x *ctx) (out []Finding) {
		e := x.b.PartiesOf("employee")
		for i := range e {
			for j := i + 1; j < len(e); j++ {
				l := slices.DeleteFunc(shared(e[i], e[j]), func(l link) bool { return l.what == "address" })
				if len(l) == 0 {
					continue
				}
				sev := "medium"
				if l[0].what == "bank account" || l[0].what == "tax number" {
					sev = "high"
				}
				ts := append(slices.Clone(x.payTo(e[i].Name)), x.payTo(e[j].Name)...)
				out = append(out, x.f("staff-shared", sev, e[i].Name+" and "+e[j].Name+" share details", "Same "+linkText(l)+".", sum(ts), []string{e[i].Name, e[j].Name}, ts...))
			}
		}
		return
	}},
	{ID: "salary-unlisted", Scheme: "payroll", Name: "Salary to someone not on the staff list", Looks: "Salary payments to a name that is not in the employee list.", Innocent: "A former employee missing because only active staff were exported.", Next: "The contract and the payroll approval for that month.", need: func(x *ctx) string {
		if s := needStaff(x); s != "" {
			return s
		}
		return needTxns(x)
	}, run: func(x *ctx) (out []Finding) {
		have := map[string]bool{}
		for _, p := range x.b.PartiesOf("employee") {
			have[ledger.Norm(p.Name)] = true
		}
		by := map[string][]T{}
		for _, t := range x.salaries() {
			if n := ledger.Norm(t.Name); n != "" && !have[n] && !cashName.MatchString(t.Name) {
				by[n] = append(by[n], t)
			}
		}
		for _, n := range keys(by) {
			ts := by[n]
			out = append(out, x.f("salary-unlisted", "high", ts[0].Name+" was paid salary but is not on the staff list", plural(len(ts), "payment", "payments")+", first on "+day(ts[0].Date)+".", sum(ts), []string{ts[0].Name}, ts...))
		}
		return
	}},
	{ID: "salary-twice", Scheme: "payroll", Name: "Two salaries in one month", Looks: "More than one salary payment to a person in the same month.", Innocent: "A correction, a 13th month, or a split between donors.", Next: "Payslips and bank orders for that month.", need: needTxns, run: func(x *ctx) (out []Finding) {
		by := map[string][]T{}
		for _, t := range x.salaries() {
			if t.Name != "" {
				k := ledger.Norm(t.Name) + "|" + t.Date.Format("2006-01")
				by[k] = append(by[k], t)
			}
		}
		for _, k := range keys(by) {
			if ts := by[k]; len(ts) > 1 {
				sev := "medium"
				if ts[0].Amount == ts[1].Amount {
					sev = "high"
				}
				out = append(out, x.f("salary-twice", sev, ts[0].Name+" was paid "+strconv.Itoa(len(ts))+" salaries in "+ts[0].Date.Format("January 2006"), "Dates: "+joinDates(ts)+".", sum(ts[1:]), []string{ts[0].Name}, ts...))
			}
		}
		return
	}},
	// Journal entries
	{ID: "je-bank", Scheme: "journals", Name: "Manual journal that moves bank or cash", Looks: "A general journal entry with a line on a bank or cash account. Money should move through payments and deposits.", Innocent: "Bank charges, payroll posted as a journal, opening balances.", Next: "The bank document behind the entry and who posted it.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, t := range x.live() {
			if !t.IsJournal() || t.IsTransfer() || t.Amount == 0 || staffPay(t) {
				continue
			}
			skip := false
			for _, l := range t.Lines {
				skip = skip || l.Kind == "equity" || (l.Kind == "expense" && feeRe.MatchString(l.Account))
			}
			if t.PaidOut+t.Received > 0 && !skip {
				sev := "medium"
				if t.PaidOut > x.p90 {
					sev = "high"
				}
				out = append(out, x.f("je-bank", sev, "Journal "+t.Num+" moves "+x.money(t.PaidOut+t.Received)+" on a bank account", day(t.Date)+". "+clip(t.Memo), t.PaidOut+t.Received, names(t), t))
			}
		}
		return
	}},
	{ID: "je-blank", Scheme: "journals", Name: "Journals without an explanation", Looks: "General journal entries with no text at all.", Innocent: "Poor routine rather than fraud, but it hides the reason.", Next: "Supporting papers for the largest ones.", need: needTxns, run: func(x *ctx) []Finding {
		ts := filter(x.live(), func(t T) bool { return t.IsJournal() && strings.TrimSpace(t.Memo) == "" && t.Amount > 0 })
		sev := "low"
		if sum(ts) > 3*x.p90 {
			sev = "medium"
		}
		return x.group("je-blank", sev, plural(len(ts), "journal entry has", "journal entries have")+" no explanation", "Entry numbers: "+joinNums(ts)+".", ts)
	}},
	{ID: "unbalanced", Scheme: "journals", Name: "Entries that do not balance", Looks: "Transactions whose debits and credits differ. QuickBooks does not allow this, so the export may have been edited.", Innocent: "The report was filtered to some accounts.", Next: "A new export made while you watch.", need: func(x *ctx) string {
		if s := needTxns(x); s != "" {
			return s
		}
		if n := len(x.unbalanced()); n*10 > len(x.b.Txns)*3 {
			return "Most entries do not balance, so the export looks filtered. Export the full Journal report."
		}
		return ""
	}, run: func(x *ctx) []Finding {
		ts := x.unbalanced()
		return x.group("unbalanced", "high", plural(len(ts), "entry does", "entries do")+" not balance", "The file may have been changed after export. Numbers: "+joinNums(ts)+".", ts)
	}},
	{ID: "parked", Scheme: "journals", Name: "Costs parked in unclear accounts", Looks: "Amounts in suspense, uncategorised, miscellaneous or reconciliation discrepancy accounts.", Innocent: "Items waiting for the month-end review.", Next: "A breakdown with receipts. Reconciliation discrepancies mean a closed month was changed.", need: needTxns, run: func(x *ctx) (out []Finding) {
		by := map[string][]T{}
		am := map[string]Money{}
		for _, t := range x.live() {
			for _, l := range t.Lines {
				if parkRe.MatchString(l.Account) || reconRe.MatchString(l.Account) {
					if s := by[l.Account]; len(s) == 0 || s[len(s)-1] != t {
						by[l.Account] = append(by[l.Account], t)
					}
					am[l.Account] += l.Amount.Abs()
				}
			}
		}
		for _, a := range keys(by) {
			sev := "low"
			if am[a] > x.p90 {
				sev = "medium"
			}
			if reconRe.MatchString(a) {
				sev = "high"
			}
			out = append(out, x.f("parked", sev, x.money(am[a])+" posted to "+a, plural(len(by[a]), "entry", "entries")+".", am[a], nil, by[a]...))
		}
		return
	}},
	{ID: "reversal", Scheme: "journals", Name: "Entries reversed after period end", Looks: "A journal in the last five days of a month that is reversed in the first half of the next.", Innocent: "Normal accruals. Check the ones at the date of a donor report.", Next: "The accrual list and the later invoice.", need: needTxns, run: func(x *ctx) []Finding {
		var hit []T
		var je []T
		for _, t := range x.live() {
			if t.IsJournal() && t.Amount > 0 {
				je = append(je, t)
			}
		}
		for i, a := range je {
			if a.Date.AddDate(0, 0, 5).Month() == a.Date.Month() {
				continue
			}
			for _, b := range je[i+1:] {
				if daysApart(a, b) > 20 {
					break
				}
				if b.Amount == a.Amount && b.Date.Day() <= 15 && b.Date.Month() != a.Date.Month() && mirrored(a, b) {
					hit = append(hit, a, b)
					break
				}
			}
		}
		return x.group("reversal", "low", plural(len(hit)/2, "journal was", "journals were")+" reversed just after month end", "Entry numbers: "+joinNums(hit)+".", hit)
	}},
	// Donor funds
	{ID: "double-fund", Scheme: "donor", Name: "Same cost charged to two donors", Looks: "One supplier and one amount, within 60 days, charged to different classes or donors.", Innocent: "Monthly costs that alternate between donors by agreement.", Next: "The original invoice with its donor stamp, and the other donor's report.", need: needClass, run: func(x *ctx) (out []Finding) {
		for _, n := range keys(x.byName) {
			by := map[Money][]T{}
			for _, t := range x.byName[n] {
				if !staffPay(t) && len(classesOf(t)) > 0 {
					by[t.Amount] = append(by[t.Amount], t)
				}
			}
			for _, a := range sortedMoney(by) {
				ts := by[a]
				for i := 1; i < len(ts); i++ {
					p, q := ts[i-1], ts[i]
					if daysApart(p, q) > 60 || slices.Equal(classesOf(p), classesOf(q)) {
						continue
					}
					if len(ts) >= 4 && daysApart(p, q) > 20 {
						continue // a fixed monthly cost that donors share in turn
					}
					sev := "medium"
					if p.Num != "" && canonNum(p.Num) == canonNum(q.Num) {
						sev = "high"
					}
					out = append(out, x.f("double-fund", sev, p.Name+": "+x.money(a)+" charged to "+strings.Join(classesOf(p), ", ")+" and to "+strings.Join(classesOf(q), ", "), fmt.Sprintf("Invoice %s on %s and %s on %s.", orDash(p.Num), day(p.Date), orDash(q.Num), day(q.Date)), a, []string{p.Name}, p, q))
				}
			}
		}
		return
	}},
	{ID: "cost-move", Scheme: "donor", Name: "Costs moved between donors by journal", Looks: "A journal that takes a cost from one class and puts it on another.", Innocent: "Correction of a coding error with approval.", Next: "The approval, and whether the receiving budget was about to expire.", need: needClass, run: func(x *ctx) (out []Finding) {
		for _, t := range x.live() {
			if !t.IsJournal() {
				continue
			}
			net := map[string]Money{}
			for _, l := range t.Lines {
				if l.Kind == "expense" {
					net[l.Class] += l.Amount
				}
			}
			var from, to []string
			var m Money
			for _, c := range keys(net) {
				if net[c] < 0 {
					from = append(from, orNone(c))
				} else if net[c] > 0 {
					to = append(to, orNone(c))
					m += net[c]
				}
			}
			if len(from) > 0 && len(to) > 0 {
				sev := "medium"
				if m > x.p90 && (t.Memo == "" || t.Date.Month() == 12 || (!x.pe.IsZero() && math.Abs(x.pe.Sub(t.Date).Hours()) < 45*24)) {
					sev = "high"
				}
				out = append(out, x.f("cost-move", sev, x.money(m)+" moved from "+strings.Join(from, ", ")+" to "+strings.Join(to, ", "), "Journal "+t.Num+" on "+day(t.Date)+". "+clip(t.Memo), m, nil, t))
			}
		}
		return
	}},
	{ID: "outside-period", Scheme: "donor", Name: "Costs outside the project period", Looks: "Costs dated before the start or after the end of the project.", Innocent: "The file also holds other projects.", Next: "Whether these costs are in the financial report to the donor.", need: func(x *ctx) string {
		if x.ps.IsZero() && x.pe.IsZero() {
			return "Enter the project start and end date under Settings."
		}
		return needTxns(x)
	}, run: func(x *ctx) (out []Finding) {
		a := filter(x.costs, func(t T) bool { return !x.ps.IsZero() && t.Date.Before(x.ps) })
		b := filter(x.costs, func(t T) bool { return !x.pe.IsZero() && t.Date.After(x.pe) })
		out = append(out, x.group("outside-period", "medium", plural(len(a), "cost", "costs")+" before the project started", "The first is dated "+firstDay(a)+".", a)...)
		return append(out, x.group("outside-period", "medium", plural(len(b), "cost", "costs")+" after the project ended", "The first is dated "+firstDay(b)+".", b)...)
	}},
	{ID: "spend-spike", Scheme: "donor", Name: "Spending spike", Looks: "A month with more than two and a half times the normal monthly cost.", Innocent: "A planned event, audit fee or equipment purchase.", Next: "The largest items that month against the activity plan.", need: func(x *ctx) string {
		if len(x.r.Months) < 6 {
			return "At least six months of transactions are needed."
		}
		return ""
	}, run: func(x *ctx) (out []Finding) {
		var v []Money
		for _, m := range x.r.Months {
			v = append(v, m.Cost)
		}
		med := quantile(v, .5)
		for i, m := range x.r.Months {
			if med > 0 && m.Cost*2 > med*5 {
				sev := "low"
				if i == len(x.r.Months)-1 || strings.HasSuffix(m.Month, "-12") {
					sev = "medium"
				}
				d, _ := time.Parse("2006-01", m.Month)
				ts := filter(x.costs, func(t T) bool { return t.Date.Format("2006-01") == m.Month && t.Amount > x.p90 })
				out = append(out, x.f("spend-spike", sev, fmt.Sprintf("Costs in %s were %.1f times a normal month", d.Format("January 2006"), float64(m.Cost)/float64(med)), x.money(m.Cost)+" against a median of "+x.money(med)+". The largest items are listed.", m.Cost, nil, ts...))
			}
		}
		return
	}},
	{ID: "ineligible", Scheme: "donor", Name: "Costs donors often do not accept", Looks: "Words for alcohol, fines, penalties, personal items, entertainment, loans and provisions.", Innocent: "Charged to the partner's own funds.", Next: "Which funding source carried the cost.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, t := range x.costs {
			s := t.Memo
			for _, l := range t.Lines {
				s += " " + l.Memo + " " + l.Account
			}
			if w := exclRe.FindString(s); w != "" {
				out = append(out, x.f("ineligible", "medium", "\""+w+"\" in a cost of "+x.money(t.Amount), t.Name+", "+day(t.Date)+". "+clip(t.Memo), t.Amount, names(t), t))
			}
		}
		return
	}},
	// Changed or hidden records
	{ID: "deleted", Scheme: "tampering", Name: "Deleted or voided transactions", Looks: "Transactions that were removed or voided after entry.", Innocent: "Entry mistakes fixed the same day.", Next: "Why each was removed, and whether the money still left the bank.", need: func(x *ctx) string {
		if len(x.b.Audit) == 0 && !slices.ContainsFunc(x.b.Txns, func(t T) bool { return t.Voided }) {
			return "Load the Audit Trail report."
		}
		return ""
	}, run: func(x *ctx) (out []Finding) {
		for _, g := range x.versions() {
			for i, a := range g {
				st := strings.ToLower(a.State)
				del := strings.Contains(st, "delet") || strings.Contains(st, "void") || strings.HasPrefix(strings.ToUpper(a.Memo), "VOID")
				if !del {
					continue
				}
				amt := a.Amount
				first := a
				for _, p := range g[:i+1] {
					amt = max(amt, p.Amount)
					if p.Entered.Before(first.Entered) {
						first = p
					}
				}
				late := int(a.Entered.Sub(first.Entered).Hours() / 24)
				sev := "low"
				if amt > x.p75 || late > 7 {
					sev = "medium"
				}
				if amt > x.p75 && late > 7 {
					sev = "high"
				}
				d := "Removed by " + orDash(a.User) + " on " + day(a.Entered) + "."
				if late > 0 {
					d += " It had been in the books for " + plural(late, "day", "days") + "."
				}
				out = append(out, x.f("deleted", sev, orDash(a.Type)+" "+a.Num+" to "+orBlank(a.Name)+" for "+x.money(amt)+" was removed", d, amt, nameList(a.Name)))
				break
			}
		}
		if len(x.b.Audit) == 0 {
			ts := filter(x.b.Txns, func(t T) bool { return t.Voided })
			out = append(out, x.group("deleted", "medium", plural(len(ts), "transaction is", "transactions are")+" marked void", "Load the Audit Trail to see who did it and when.", ts)...)
		}
		return
	}},
	{ID: "changed-amount", Scheme: "tampering", Name: "Amount changed after entry", Looks: "A transaction whose amount is different in a later version.", Innocent: "Correction of a typing error before payment.", Next: "The invoice, and whether the change came after approval or after the bank paid.", need: needAudit2("amount"), run: func(x *ctx) (out []Finding) {
		for _, g := range x.versions() {
			for i := 1; i < len(g); i++ {
				p, q := g[i-1], g[i]
				if p.Amount > 0 && q.Amount > 0 && p.Amount != q.Amount {
					df := (p.Amount - q.Amount).Abs()
					sev := "medium"
					if df > x.p75 || df*2 > p.Amount {
						sev = "high"
					}
					out = append(out, x.fa("changed-amount", sev, q.Type+" "+q.Num+" to "+orBlank(q.Name)+" changed from "+x.money(p.Amount)+" to "+x.money(q.Amount), "By "+orDash(q.User)+" on "+day(q.Entered)+", "+plural(int(q.Entered.Sub(p.Entered).Hours()/24), "day", "days")+" after the earlier version.", df, q))
				}
			}
		}
		return
	}},
	{ID: "changed-payee", Scheme: "tampering", Name: "Payee changed after entry", Looks: "A payment that was entered to one name and later changed to another. A known way to hide a cheque to oneself.", Innocent: "Wrong name picked from the list.", Next: "The cleared cheque or bank order. It shows the real payee.", need: needAudit2("name"), run: func(x *ctx) (out []Finding) {
		for _, g := range x.versions() {
			for i := 1; i < len(g); i++ {
				p, q := g[i-1], g[i]
				if a, b := ledger.Norm(p.Name), ledger.Norm(q.Name); a != "" && b != "" && a != b {
					out = append(out, x.fa("changed-payee", "high", q.Type+" "+q.Num+": payee changed from "+p.Name+" to "+q.Name, "By "+orDash(q.User)+" on "+day(q.Entered)+". Amount "+x.money(q.Amount)+".", q.Amount, q))
				}
			}
		}
		return
	}},
	{ID: "changed-date", Scheme: "tampering", Name: "Date moved to another month", Looks: "A transaction whose date was later changed into a different month.", Innocent: "Correction to the invoice date.", Next: "Whether the move put a cost inside a project or reporting period.", need: needAudit2("date"), run: func(x *ctx) (out []Finding) {
		for _, g := range x.versions() {
			for i := 1; i < len(g); i++ {
				p, q := g[i-1], g[i]
				if !p.Date.IsZero() && !q.Date.IsZero() && p.Date.Format("2006-01") != q.Date.Format("2006-01") {
					out = append(out, x.fa("changed-date", "medium", q.Type+" "+q.Num+" moved from "+day(p.Date)+" to "+day(q.Date), "By "+orDash(q.User)+" on "+day(q.Entered)+". Payee "+orBlank(q.Name)+".", q.Amount, q))
				}
			}
		}
		return
	}},
	{ID: "late-edit", Scheme: "tampering", Name: "Old transactions edited", Looks: "Changes made more than 60 days after first entry, counted per user.", Innocent: "Audit adjustments.", Next: "Whether the books were closed for the period, and who holds the closing password.", need: needAudit, run: func(x *ctx) (out []Finding) {
		by := map[string][]string{}
		am := map[string]Money{}
		for _, g := range x.versions() {
			for i := 1; i < len(g); i++ {
				if d := g[i].Entered.Sub(g[0].Entered).Hours() / 24; d > 60 {
					by[g[i].User] = append(by[g[i].User], fmt.Sprintf("%s %s (%.0f days)", g[i].Type, g[i].Num, d))
					am[g[i].User] += g[i].Amount
				}
			}
		}
		for _, u := range keys(by) {
			l := by[u]
			sev := "medium"
			if len(l) >= 10 {
				sev = "high"
			}
			out = append(out, x.f("late-edit", sev, orDash(u)+" changed "+plural(len(l), "old transaction", "old transactions"), strings.Join(l[:min(8, len(l))], ", ")+".", am[u], nil))
		}
		return
	}},
	{ID: "backdated", Scheme: "tampering", Name: "Entered long after the date", Looks: "Transactions entered later than their own date by more than the days in Settings.", Innocent: "A bookkeeping backlog.", Next: "Whether the late entries came just before a report, audit or visit.", need: func(x *ctx) string {
		if s := needTxns(x); s != "" {
			return s
		}
		if !slices.ContainsFunc(x.b.Txns, func(t T) bool { return !t.Entered.IsZero() }) {
			return "Load the Audit Trail report, or add Entered/Last Modified to the Journal."
		}
		return ""
	}, run: func(x *ctx) (out []Finding) {
		by := map[string][]T{}
		for _, t := range x.live() {
			if !t.Entered.IsZero() && t.Entered.Sub(t.Date).Hours()/24 > float64(x.c.BackdateDays) {
				by[t.User] = append(by[t.User], t)
			}
		}
		for _, u := range keys(by) {
			ts := by[u]
			sev := "medium"
			if sum(ts) > 5*x.p90 {
				sev = "high"
			}
			out = append(out, x.f("backdated", sev, orDash(u)+" entered "+plural(len(ts), "transaction", "transactions")+" more than "+strconv.Itoa(x.c.BackdateDays)+" days late", "Entry numbers: "+joinNums(ts)+".", sum(ts), nil, ts...))
		}
		return
	}},
	{ID: "odd-hours", Scheme: "tampering", Name: "Work at odd hours", Looks: "Entries made at night or on Saturdays and Sundays, counted per user.", Innocent: "Month-end work, or a computer clock in the wrong time zone.", Next: "What was entered at those times, and who was in the office.", need: func(x *ctx) string {
		if !slices.ContainsFunc(x.b.Audit, func(a ledger.Audit) bool { return a.HasTime }) {
			return "Load an Audit Trail report that shows time of day."
		}
		return ""
	}, run: func(x *ctx) (out []Finding) {
		tot, odd, am, ex := map[string]int{}, map[string]int{}, map[string]Money{}, map[string][]string{}
		for _, a := range x.b.Audit {
			if !a.HasTime {
				continue
			}
			tot[a.User]++
			h, w := a.Entered.Hour(), a.Entered.Weekday()
			if h < x.c.OfficeFrom || h >= x.c.OfficeTo || w == 0 || w == 6 {
				odd[a.User]++
				am[a.User] += a.Amount
				if len(ex[a.User]) < 6 {
					ex[a.User] = append(ex[a.User], a.Type+" "+a.Num+" "+a.Entered.Format("Mon 2 Jan 15:04"))
				}
			}
		}
		for _, u := range keys(odd) {
			if odd[u] < 3 {
				continue
			}
			sev := "low"
			if odd[u]*5 > tot[u] {
				sev = "medium"
			}
			out = append(out, x.f("odd-hours", sev, fmt.Sprintf("%s made %d of %d entries outside office hours", orDash(u), odd[u], tot[u]), strings.Join(ex[u], ", ")+".", am[u], nil))
		}
		return
	}},
	{ID: "generic-login", Scheme: "tampering", Name: "Shared or generic login", Looks: "Entries by Admin or another login that does not name a person.", Innocent: "A small office with one user. It still means nobody can be held to an entry.", Next: "Who knows the password.", need: needAudit, run: func(x *ctx) (out []Finding) {
		n, tot := map[string]int{}, 0
		for _, a := range x.b.Audit {
			if a.User != "" {
				tot++
				if genericUsr.MatchString(strings.TrimSpace(a.User)) {
					n[a.User]++
				}
			}
		}
		for _, u := range keys(n) {
			out = append(out, x.f("generic-login", "low", fmt.Sprintf("Login %q made %d of %d recorded changes", u, n[u], tot), "The entries cannot be tied to a person.", 0, nil))
		}
		return
	}},
	{ID: "missing-file", Scheme: "tampering", Name: "Company file known to QuickBooks but not collected", Looks: "Company files named in QuickBooks settings and logs that the search did not find.", Innocent: "Old copies, other clients, or a disconnected drive.", Next: "Ask for each file. Compare its balances with the one you were given.", need: needManifest, run: func(x *ctx) (out []Finding) {
		for _, l := range x.man.Leads {
			if l.Kind == "file" && l.Status == "missing" {
				out = append(out, x.f("missing-file", "high", "Company file not handed over: "+l.Value, "Named in "+l.Source+".", 0, nil))
			}
		}
		return
	}},
	{ID: "hidden-file", Scheme: "tampering", Name: "Renamed or extra company files", Looks: "Company files saved under another type of name, and more than one company file on the computer.", Innocent: "Separate files per project or year, and manual copies.", Next: "Open each one and compare bank balances for the same date.", need: needManifest, run: func(x *ctx) (out []Finding) {
		var co []string
		for _, i := range x.man.Items {
			b := filepath.Base(strings.ReplaceAll(i.Source, `\`, "/"))
			if i.Renamed {
				out = append(out, x.f("hidden-file", "high", b+" is a company file under another name", "Found at "+i.Source+". Evidence "+i.ID+".", 0, nil))
			} else if i.Category == core.CatCompany && strings.HasSuffix(strings.ToLower(b), ".qbw") {
				co = append(co, i.ID+" "+b)
			}
		}
		if len(co) > 1 {
			out = append(out, x.f("hidden-file", "medium", plural(len(co), "company file", "company files")+" on the same computer", strings.Join(co[:min(12, len(co))], ", ")+".", 0, nil))
		}
		return
	}},
	{ID: "export-match", Scheme: "tampering", Name: "Export differs from the company file", Looks: "Entries that are in the company file but not in the exported journal, or the other way round.", Innocent: "The export had a filter, or the books changed between the two.", Next: "A new export made while you watch, with all dates and no filter.", need: func(x *ctx) string {
		if x.b.Book == nil || len(x.b.Exported) == 0 {
			return "Read the company file directly and also load an exported Journal."
		}
		return ""
	}, run: func(x *ctx) (out []Finding) {
		key := func(t T) string {
			d := Money(0)
			for _, l := range t.Lines {
				if l.Amount > 0 {
					d += l.Amount
				}
			}
			return t.Date.Format("20060102") + "|" + t.T() + "|" + t.Num + "|" + fmt.Sprint(int64(d))
		}
		from, to := x.b.Exported[0].Date, x.b.Exported[0].Date
		have := map[string][]T{}
		for _, t := range x.b.Exported {
			if t.Date.Before(from) {
				from = t.Date
			}
			if t.Date.After(to) {
				to = t.Date
			}
			have[key(t)] = append(have[key(t)], t)
		}
		var gone []T
		n := 0
		for _, t := range x.b.Txns {
			if t.Date.Before(from) || t.Date.After(to) || t.Voided || t.Amount == 0 {
				continue
			}
			n++
			if k := key(t); len(have[k]) > 0 {
				have[k] = have[k][1:]
			} else {
				gone = append(gone, t)
			}
		}
		sev := "high"
		note := ""
		if len(gone)*5 > n {
			sev, note = "medium", " So many are missing that the export was probably filtered."
		}
		for i, t := range gone {
			if sev == "medium" || i >= 60 {
				out = append(out, x.group("export-match", sev, plural(len(gone)-i, "entry is", "entries are")+" in the company file but not in the export", "Numbers: "+joinNums(gone[i:])+"."+note, gone[i:])...)
				break
			}
			out = append(out, x.f("export-match", sev, t.Type+" "+t.Num+" to "+orBlank(t.Name)+" for "+x.money(t.Amount)+" is not in the export", "Dated "+day(t.Date)+". It is in the company file only.", t.Amount, names(t), t))
		}
		for _, k := range keys(have) {
			for _, t := range have[k] {
				out = append(out, x.f("export-match", sev, "The export has "+t.Type+" "+t.Num+" to "+orBlank(t.Name)+" for "+x.money(t.Amount)+", the company file does not", "Dated "+day(t.Date)+", row "+strconv.Itoa(t.Row)+" of "+t.Source+".", t.Amount, names(t)))
			}
		}
		return
	}},
	{ID: "book-check", Scheme: "tampering", Name: "Figures in the company file disagree", Looks: "Balances and totals that QuickBooks stores but that the entries in the file do not lead to.", Innocent: "Damage to the file, or an old QuickBooks error. QuickBooks has its own Verify Data tool.", Next: "Verify Data in QuickBooks, and the transactions named here.", need: needBook, run: func(x *ctx) (out []Finding) {
		by := map[string][]ledger.BookCheck{}
		for _, c := range x.b.Book.Check.Findings {
			if !c.Explained {
				by[c.What] = append(by[c.What], c)
			}
		}
		id := map[string]T{}
		for _, t := range x.b.Txns {
			id[t.BookID] = t
		}
		for _, w := range keys(by) {
			var ts []T
			var ex []string
			for _, c := range by[w] {
				s := c.Subject
				if t := id[c.Transaction]; c.Transaction != "" && t != nil {
					ts = append(ts, t)
					s = t.Type + " " + t.Num + " to " + orBlank(t.Name)
				}
				a, _ := ledger.ParseMoney(c.Computed)
				b, _ := ledger.ParseMoney(c.Stored)
				ex = append(ex, s+": "+a.String()+" by the entries, "+b.String()+" stored")
			}
			sev := "medium"
			if strings.HasPrefix(w, "transactions that come to zero") {
				sev = "high"
			}
			out = append(out, x.f("book-check", sev, "Check failed for "+plural(len(by[w]), "item", "items")+": "+w, short(ex, 5)+".", sum(ts), nil, ts...))
		}
		return
	}},
	{ID: "number-gap", Scheme: "tampering", Name: "Missing internal transaction numbers", Looks: "Gaps in the running number that QuickBooks gives every transaction. The user cannot choose it, so a gap often means a deleted transaction.", Innocent: "Entries deleted the same day, or a file that was condensed.", Next: "Compare with the Audit Trail for the days around each gap.", need: needBook, run: func(x *ctx) (out []Finding) {
		s := x.b.Book.Seqs
		if len(s) < 20 {
			return
		}
		n := 0
		var ex []string
		for i := 1; i < len(s); i++ {
			if g := s[i].No - s[i-1].No; g > 1 {
				n += g - 1
				w := strconv.Itoa(s[i-1].No + 1)
				if g > 2 {
					w += " to " + strconv.Itoa(s[i].No-1)
				}
				if len(ex) < 8 {
					ex = append(ex, w+" (after "+s[i-1].Text+")")
				}
			}
		}
		if n == 0 {
			return
		}
		sev := "medium"
		if n*10 > len(s) {
			sev = "low"
		}
		more := "."
		if len(ex) == 8 {
			more = ", and possibly more."
		}
		return append(out, x.f("number-gap", sev, plural(n, "internal number is", "internal numbers are")+" missing among "+strconv.Itoa(len(s))+" transactions", strings.Join(ex, "; ")+more, 0, nil))
	}},
	{ID: "no-closing", Scheme: "tampering", Name: "Books never closed", Looks: "No closing date in a company file that covers more than a year. Anyone can then change old periods without a password.", Innocent: "A small office that does not know the function.", Next: "Ask for a closing date and password after each audited year.", need: needBook, run: func(x *ctx) (out []Finding) {
		from, to := x.b.Period()
		if c := x.b.Book.Preferences.ClosingDate; (c == nil || *c == "") && to.Sub(from) > 400*24*time.Hour {
			out = append(out, x.f("no-closing", "low", "The company file has no closing date", "It covers "+day(from)+" to "+day(to)+".", 0, nil))
		}
		return
	}},
	// Unusual patterns
	{ID: "benford", Scheme: "patterns", Name: "First digits (Benford's law)", Looks: "Whether first digits of cost amounts follow the spread that natural amounts have. Invented amounts often do not.", Innocent: "Fixed rates, salaries and small price ranges.", Next: "Which payees create the extra digits.", need: func(x *ctx) string {
		if x.r.BenfordN < 300 {
			return fmt.Sprintf("At least 300 costs are needed. There are %d.", x.r.BenfordN)
		}
		return ""
	}, run: func(x *ctx) (out []Finding) {
		if x.r.MAD <= .015 || x.r.chi2 < 20.09 { // 1 percent level, 8 degrees of freedom
			return
		}
		sort.Slice(x.r.Benford, func(i, j int) bool { return x.r.Benford[i].D < x.r.Benford[j].D })
		w := x.r.Benford[0]
		for _, d := range x.r.Benford {
			if d.Actual-d.Expected > w.Actual-w.Expected {
				w = d
			}
		}
		ts := filter(x.costs, func(t T) bool {
			v := int64(t.Amount / 100)
			for v >= 10 {
				v /= 10
			}
			return int(v) == w.D
		})
		return append(out, x.f("benford", "low", fmt.Sprintf("Too many costs start with %d", w.D), fmt.Sprintf("%.1f%% against an expected %.1f%%. The average deviation is %.4f. Above 0.015 counts as no conformity.", 100*w.Actual, 100*w.Expected, x.r.MAD), 0, topNames(ts, 5)))
	}},
	{ID: "weekend", Scheme: "patterns", Name: "Dated on a weekend or public holiday", Looks: "Supplier costs dated on a Saturday, Sunday or holiday.", Innocent: "Hotels, transport and events.", Next: "Large ones only. Ask what was delivered that day.", need: needTxns, run: func(x *ctx) (out []Finding) {
		ts := filter(x.costs, func(t T) bool {
			_, h := x.hol[t.Date.Format("2006-01-02")]
			return t.Amount > x.p75 && !staffPay(t) && (h || t.Date.Weekday() == 0 || t.Date.Weekday() == 6)
		})
		if len(ts) == 0 {
			return
		}
		return x.group("weekend", "low", plural(len(ts), "larger cost is", "larger costs are")+" dated on a non-working day", "Payees: "+joinNames(ts)+".", ts)
	}},
	{ID: "round", Scheme: "patterns", Name: "Payee with mostly round amounts", Looks: "A supplier with five or more costs where nearly all are whole tens of thousands.", Innocent: "Common for services in Rwandan francs. VAT-registered suppliers seldom land on round totals.", Next: "EBM receipts for the round ones.", need: needTxns, run: func(x *ctx) (out []Finding) {
		for _, n := range keys(x.byName) {
			ts := filter(x.byName[n], func(t T) bool { return !staffPay(t) })
			r := filter(ts, func(t T) bool {
				v := int64(t.Amount / 100)
				z := 0
				for v > 0 && v%10 == 0 {
					v /= 10
					z++
				}
				return z >= 4 && v < 1000
			})
			if len(ts) >= 5 && len(r)*10 >= len(ts)*9 {
				out = append(out, x.f("round", "low", fmt.Sprintf("%s: %d of %d amounts are round", ts[0].Name, len(r), len(ts)), "Together "+x.money(sum(r))+".", sum(r), []string{ts[0].Name}, r...))
			}
		}
		return
	}},
	{ID: "outlier", Scheme: "patterns", Name: "Amount far outside the account's normal range", Looks: "A posting that is extreme compared with others on the same cost account.", Innocent: "Annual payments on an account with small monthly ones.", Next: "The invoice.", need: needTxns, run: func(x *ctx) (out []Finding) {
		type p struct {
			t T
			v float64
		}
		by := map[string][]p{}
		for _, t := range x.costs {
			for _, l := range t.Lines {
				if l.Kind == "expense" && l.Amount > 100 {
					by[l.Account] = append(by[l.Account], p{t, math.Log(l.Amount.Float())})
				}
			}
		}
		for _, a := range keys(by) {
			v := by[a]
			if len(v) < 20 {
				continue
			}
			var s []float64
			for _, q := range v {
				s = append(s, q.v)
			}
			med := median(s)
			for i := range s {
				s[i] = math.Abs(s[i] - med)
			}
			mad := max(median(s), .05)
			for _, q := range v {
				if z := .6745 * (q.v - med) / mad; z > 5 {
					out = append(out, x.f("outlier", "low", q.t.Name+": "+x.money(q.t.Amount)+" is unusual for "+a, "A typical posting there is "+x.money(Money(math.Round(math.Exp(med)*100)))+".", q.t.Amount, names(q.t), q.t))
				}
			}
		}
		return
	}},
}
