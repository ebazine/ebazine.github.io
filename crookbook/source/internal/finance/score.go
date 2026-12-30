package finance

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
)

var (
	parkRe = regexp.MustCompile(`(?i)(ask my accountant|uncategori[sz]ed|suspense|unclassified|unknown|to be allocated|reconciliation discrepanc|opening bal(ance)? equity)`)
	miscRe = regexp.MustCompile(`(?i)(miscell|sundry|other (cost|expense)|\bmisc\b|divers)`)
	payRe  = regexp.MustCompile(`(?i)(salar|\bwages?\b|net pay|remuneration)`)
	paidRe = regexp.MustCompile(`(?i)(\brra\b|revenue (authority|service|board)|\bpaye\b|rssb|social security|pension|nssf|income tax)`)
	taxRe  = regexp.MustCompile(`(?i)(\brra\b|revenue (authority|service|board)|\bpaye\b|income tax)`)
	pensRe = regexp.MustCompile(`(?i)(rssb|social security|pension|nssf)`)
	genRe  = regexp.MustCompile(`(?i)^(admin(istrator)?|user ?\d*|qb ?user|quickbooks|test|guest)$`)
)

func share(n, of int) float64 { return pct(float64(n), float64(of)) }

func median(v []float64) float64 {
	if len(v) == 0 {
		return 0
	}
	slices.Sort(v)
	return v[len(v)/2]
}

func (x *ctx) scores() []Rated {
	out := []Rated{}
	add := func(id string, v float64, how string) { out = append(out, got(id, v, how)) }
	none := func(id, reason string) { out = append(out, missing(id, reason)) }
	burn := float64(x.r.Burn)

	// ---- one pass over the entries
	var late []float64
	var costN, texted, numbered, needNum, off int
	var coded, costSum, parked, misc Money
	users := map[string]int{}
	userN := 0
	pays, cashPays := 0, Money(0)
	var paySum Money
	payDays := map[string]map[int]bool{}
	var sizes []float64
	bills := map[string][]T{}
	settle := map[string][]T{}
	salaryM, taxM, pensM := map[string]time.Time{}, []time.Time{}, []time.Time{}
	low := map[string]Money{}
	run := map[string]Money{}
	negative := map[string]map[string]bool{}
	useClass := false
	if x.busy != "" {
		run[x.busy] = x.opening()
	}
	suppliers := map[string]string{}
	bySupplier := map[string]Money{}
	for _, t := range x.tx {
		var bal, exp Money
		staff := strings.Contains(t.T(), "paycheck")
		for _, l := range t.Lines {
			bal += l.Amount
			if l.Kind == "expense" && !contraRe.MatchString(l.Account) {
				exp += l.Amount
				if l.Class != "" {
					useClass = true
					coded += l.Amount.Abs()
				}
				costSum += l.Amount.Abs()
				if miscRe.MatchString(l.Account) {
					misc += l.Amount.Abs()
				}
				staff = staff || payRe.MatchString(l.Account)
			}
			if l.Kind == "bank" {
				run[l.Account] += l.Amount
			}
		}
		for _, l := range t.Lines {
			// A day is negative when its last balance is.
			if l.Kind == "bank" {
				if negative[l.Account] == nil {
					negative[l.Account] = map[string]bool{}
				}
				d := t.Date.Format("2006-01-02")
				if run[l.Account] < -100 {
					negative[l.Account][d] = true
					low[l.Account] = min(low[l.Account], run[l.Account])
				} else {
					delete(negative[l.Account], d)
				}
			}
		}
		if bal.Abs() > 1 {
			off++
		}
		if !t.Entered.IsZero() {
			late = append(late, max(0, math.Floor(t.Entered.Sub(t.Date).Hours()/24)))
		}
		if t.User != "" {
			users[t.User]++
			userN++
		}
		if exp > 0 {
			costN++
			if strings.TrimSpace(t.Memo) != "" || slices.ContainsFunc(t.Lines, func(l ledger.Line) bool { return strings.TrimSpace(l.Memo) != "" }) {
				texted++
			}
		}
		if t.IsBill() {
			needNum++
			if t.Num != "" {
				numbered++
			}
			k := ledger.Norm(t.Name) + fmt.Sprint(int64(t.Amount))
			bills[k] = append(bills[k], t)
			if t.Name != "" {
				suppliers[ledger.Norm(t.Name)] = t.Name
				bySupplier[ledger.Norm(t.Name)] += t.Amount
			}
		}
		if t.IsPayment() {
			if strings.Contains(t.T(), "bill p") {
				k := ledger.Norm(t.Name) + fmt.Sprint(int64(t.PaidOut))
				settle[k] = append(settle[k], t)
			}
			if staff {
				if m := t.Date.Format("2006-01"); salaryM[m].IsZero() {
					salaryM[m] = t.Date
				}
			} else {
				pays++
				sizes = append(sizes, float64(t.PaidOut))
				paySum += t.PaidOut
				if t.Cash() {
					cashPays += t.PaidOut
				}
				m := t.Date.Format("2006-01")
				if payDays[m] == nil {
					payDays[m] = map[int]bool{}
				}
				if !t.Cash() {
					payDays[m][t.Date.Day()] = true
				}
			}
			s := t.Name + " " + t.Memo
			for _, l := range t.Lines {
				s += " " + l.Account
			}
			// The name of the payee decides. An account can be called PAYE and pension.
			for _, v := range []string{t.Name, s} {
				a, b := taxRe.MatchString(v), pensRe.MatchString(v)
				if a {
					taxM = append(taxM, t.Date)
				}
				if b {
					pensM = append(pensM, t.Date)
				}
				if a || b {
					break
				}
			}
		}
	}
	for a, m := range x.bal {
		if parkRe.MatchString(a) {
			parked += m.Abs()
		}
	}

	// ---- bookkeeping
	if len(late) >= 20 {
		m := median(late)
		n30 := 0
		for _, v := range late {
			if v > 30 {
				n30++
			}
		}
		add("timely", m, fmt.Sprintf("Half of %d entries were made within %s of their date. %s took more than 30 days.", len(late), plural(int(m), "day", "days"), p1(share(n30, len(late)))))
	} else {
		none("timely", "The books do not say when entries were made. Load the audit trail or read the company file.")
	}
	if lines, ok, notThere := bankMatch(x.b); lines > 0 {
		add("bank", share(ok, lines), fmt.Sprintf("%d of %d lines on the bank statement have an entry. The statement lacks %s that the books show.", ok, lines, plural(notThere, "payment", "payments")))
	} else if d, n := x.lastCleared(); n > 0 {
		add("bank2", math.Floor(x.to.Sub(d).Hours()/24), fmt.Sprintf("The newest entry that is marked as reconciled is from %s.", day(d)))
	} else {
		none("bank", "Load the bank statement to find out.")
	}
	if costSum > 0 {
		h := fmt.Sprintf("%s of %s in costs carry a project or donor code.", x.money(coded), x.money(costSum))
		if !useClass {
			h = "No entry carries a project or donor code."
		}
		add("coded", pct(float64(coded), float64(costSum)), h)
		add("misc", pct(float64(misc), float64(costSum)), fmt.Sprintf("%s was booked to accounts such as other, sundry or miscellaneous.", x.money(misc)))
		add("parked", pct(float64(parked), float64(costSum)), fmt.Sprintf("%s stands on suspense, uncategorised and reconciliation difference accounts.", x.money(parked)))
	}
	if costN > 0 {
		add("texts", share(texted, costN), fmt.Sprintf("%d of %d cost entries have a text.", texted, costN))
	}
	if needNum > 0 {
		add("numbers", share(numbered, needNum), fmt.Sprintf("%d of %d supplier invoices have a number.", numbered, needNum))
	}
	add("balanced", float64(off), "Entries whose two sides are not equal.")
	if groups, changed, gone := x.versions(); groups > 0 {
		add("changes", share(changed+gone, groups), fmt.Sprintf("%d entries were changed and %d deleted or voided, of %d.", changed, gone, groups))
	} else {
		none("changes", "Load the audit trail to find out.")
	}
	neg := 0
	var where []string
	for _, a := range keys(negative) {
		if n := len(negative[a]); n > 0 {
			neg += n
			where = append(where, fmt.Sprintf("%s, lowest %s", a, x.money(low[a])))
		}
	}
	if x.opens() || x.opening() != 0 || neg == 0 {
		h := "No bank or cash account shows a balance below zero."
		if neg > 0 {
			h = "Below zero: " + strings.Join(where, "; ") + "."
		}
		add("negative", float64(neg), h)
	} else {
		none("negative", "The books hold no opening balances, so a balance below zero proves nothing.")
	}
	if vs := x.b.PartiesOf("vendor"); len(vs) > 0 && len(suppliers) > 0 {
		ok := map[string]bool{}
		for _, v := range vs {
			if v.TaxID != "" && (v.Address != "" || v.Phone != "") {
				ok[ledger.Norm(v.Name)] = true
			}
		}
		n := 0
		for k := range suppliers {
			if ok[k] {
				n++
			}
		}
		add("suppliers", share(n, len(suppliers)), fmt.Sprintf("%d of %d suppliers with invoices have a tax number and an address or phone.", n, len(suppliers)))
	} else {
		none("suppliers", "Load the vendor contact list to find out.")
	}
	if bk := x.b.Book; bk != nil {
		if bk.Preferences.ClosingDate == nil || *bk.Preferences.ClosingDate == "" {
			never := got("closed", 99999, "The company file has no closing date. This counts as longer ago than any limit.")
			never.Value = "Never closed"
			out = append(out, never)
		} else if d, err := time.Parse("2006-01-02", *bk.Preferences.ClosingDate); err == nil {
			add("closed", max(0, math.Floor(x.to.Sub(d).Hours()/24)), fmt.Sprintf("The closing date is %s.", day(d)))
		}
	}

	// ---- financial management
	if userN >= 50 {
		top, who := 0, ""
		gen := 0
		for _, u := range keys(users) {
			if users[u] > top {
				top, who = users[u], u
			}
			if genRe.MatchString(strings.TrimSpace(u)) {
				gen += users[u]
			}
		}
		h := fmt.Sprintf("%s made %d of %d entries. %s in all.", who, top, userN, plural(len(users), "login", "logins"))
		if gen > 0 {
			h += fmt.Sprintf(" %s made with a login that names nobody.", plural(gen, "entry was", "entries were"))
		}
		add("duties", share(top, userN), h)
	} else {
		none("duties", "The books do not say who made the entries. Load the audit trail or read the company file.")
	}
	short := 0
	var over []string
	for _, p := range x.r.Projects {
		if p.Grant && p.Balance < 0 && p.Received > 0 {
			short++
			over = append(over, fmt.Sprintf("%s by %s", p.Name, x.money(-p.Balance)))
		}
	}
	if len(x.r.Projects) > 0 && x.r.Projects[0].Grant {
		h := "No grant has been charged more than the donor has paid."
		if short > 0 {
			h = "Charged more than the donor has paid: " + strings.Join(over, "; ") + "."
		}
		var deep Money
		for _, p := range x.r.Projects {
			if p.Grant && p.Received > 0 {
				deep += max(0, -p.Balance)
			}
		}
		add("grants", pct(float64(deep), burn), h)
	}
	lines, bad, unb := 0, 0, 0
	for _, p := range x.r.Projects {
		if p.Budget <= 0 {
			continue
		}
		for _, l := range p.Lines {
			if l.Unplanned {
				unb++
				continue
			}
			if l.Budget > 0 && pct(float64(l.Actual), float64(l.Budget)) > 100+x.s.Tolerance || l.Budget <= 0 && l.Actual > 0 {
				bad++
			}
			lines++
		}
	}
	if lines > 0 {
		h := fmt.Sprintf("%d of %d budget lines cost more than their budget", bad, lines)
		if x.s.Tolerance > 0 {
			h += fmt.Sprintf(" by more than %s", p1(x.s.Tolerance))
		}
		h += "."
		if unb > 0 {
			h += fmt.Sprintf(" %s no budget line.", plural(unb, "account in use has", "accounts in use have"))
		}
		add("budget", share(bad, lines), h)
	} else {
		none("budget", "Add budgets on the Projects page to find out.")
	}
	if adv, old, names := x.advances(); adv > 0 || len(names) > 0 {
		h := fmt.Sprintf("Open advances are %s. Of these, %s is older than %d days", x.money(adv), x.money(old), x.advDays)
		if len(names) > 0 {
			h += ": " + strings.Join(names[:min(5, len(names))], ", ")
		}
		add("advances", pct(float64(old), burn), h+".")
	} else {
		add("advances", 0, "No advance is open at the end of the analysis.")
	}
	if len(salaryM) >= 4 {
		all, okT, okP := 0, 0, 0
		var miss []string
		paid := func(l []time.Time, d time.Time) bool {
			return slices.ContainsFunc(l, func(t time.Time) bool { return !t.Before(d.AddDate(0, 0, -25)) && !t.After(d.AddDate(0, 0, 60)) })
		}
		for _, m := range keys(salaryM) {
			d := salaryM[m]
			if x.to.Sub(d).Hours() < 24*60 {
				continue
			}
			all++
			a, b := paid(taxM, d), paid(pensM, d)
			if a {
				okT++
			}
			if b {
				okP++
			}
			if !a || !b {
				miss = append(miss, d.Format("Jan 2006"))
			}
		}
		if all > 0 {
			h := fmt.Sprintf("Of %d months with salaries, %d were followed by a tax payment and %d by a pension payment within 60 days. The books cannot show that the amounts were right.", all, okT, okP)
			if len(miss) > 0 {
				h += " Something is missing for " + strings.Join(miss[:min(8, len(miss))], ", ")
				if len(miss) > 8 {
					h += fmt.Sprintf(" and %d more", len(miss)-8)
				}
				h += "."
			}
			add("duties2", share(all-len(miss), all), h)
		}
	} else {
		none("duties2", "Too few salary payments were recognised.")
	}
	if paySum > 0 {
		add("cashuse", pct(float64(cashPays), float64(paySum)), fmt.Sprintf("%s of %s was paid from cash accounts, salaries not counted.", x.money(cashPays), x.money(paySum)))
	}
	var full []float64
	for _, m := range x.r.Months {
		if m.Full {
			full = append(full, float64(m.Cost))
		}
	}
	if len(full) >= 6 {
		mid := median(slices.Clone(full))
		if mid > 0 {
			add("rhythm", slices.Max(full)/mid, fmt.Sprintf("The most expensive month cost %s, and a normal one %s.", x.money(Money(slices.Max(full))), x.money(Money(mid))))
		}
	}
	// Days from invoice to payment, and what is still unpaid.
	var wait []float64
	for _, k := range keys(bills) {
		ps := slices.Clone(settle[k])
		for _, b := range bills[k] {
			for i, p := range ps {
				if d := p.Date.Sub(b.Date).Hours() / 24; d >= 0 && d < 366 {
					wait = append(wait, d)
					ps = slices.Delete(ps, i, i+1)
					break
				}
			}
		}
	}
	if len(wait) >= 10 {
		m := median(wait)
		_, old := x.unpaid()
		owed := max(0, x.total(x.r.Debts, "Unpaid suppliers"))
		old = min(old, owed)
		add("paying", math.Round(m), fmt.Sprintf("Half of %d invoices were paid within %.0f days. %s is unpaid, of which %s for more than 90 days.", len(wait), m, x.money(owed), x.money(old)))
	}

	// ---- operations
	months := max(1, x.to.Sub(x.from).Hours()/24/30.44)
	if userN > 0 {
		add("load", math.Round(float64(len(x.tx))/months), fmt.Sprintf("%d entries in %.0f months, by %s.", len(x.tx), months, plural(len(users), "login", "logins")))
	}
	if pays >= 30 {
		var ds []float64
		for _, m := range payDays {
			if len(m) > 0 {
				ds = append(ds, float64(len(m)))
			}
		}
		m := median(ds)
		add("runs", m, "Days with payments from the bank in a normal month, salaries not counted.")
		slices.Sort(sizes)
		var small float64
		for _, v := range sizes[:len(sizes)/2] {
			small += v
		}
		add("small", 100*small/float64(paySum), fmt.Sprintf("The smaller half of %d payments, each up to %s, makes up this share of the value.", pays, x.money(Money(sizes[len(sizes)/2]))))
	}
	if n := len(bySupplier); n >= 5 {
		var v []float64
		tot := 0.0
		for _, m := range bySupplier {
			v = append(v, float64(m))
			tot += float64(m)
		}
		sort.Sort(sort.Reverse(sort.Float64Slice(v)))
		top := 0.0
		for _, f := range v[:min(5, n)] {
			top += f
		}
		add("base", 100*top/tot, fmt.Sprintf("%d suppliers sent invoices.", n))
	}
	if v, n := x.payday(); n >= 6 {
		add("payday", share(v, n), fmt.Sprintf("%d of %d salary payments came more than ten days too long after the last one to the same person.", v, n))
	}
	fixedBuy, asCost := x.equipment()
	if fixedBuy+asCost > 0 {
		add("assets", pct(float64(fixedBuy), float64(fixedBuy+asCost)), fmt.Sprintf("%s was booked as equipment. %s for laptops, phones, vehicles and similar items was booked as an ordinary cost.", x.money(fixedBuy), x.money(asCost)))
	}
	return out
}

func (x *ctx) lastCleared() (last time.Time, n int) {
	for _, t := range x.tx {
		for _, l := range t.Lines {
			if l.Kind == "bank" && l.Cleared != "" && l.Cleared != "Not cleared" {
				n++
				if t.Date.After(last) {
					last = t.Date
				}
			}
		}
	}
	return
}

// versions counts the entries in the audit trail and those that were changed.
func (x *ctx) versions() (all, changed, gone int) {
	type g struct {
		n    int
		gone bool
	}
	m := map[int]*g{}
	for _, a := range x.b.Audit {
		if a.Entered.IsZero() {
			continue
		}
		if m[a.Group] == nil {
			m[a.Group] = &g{}
		}
		m[a.Group].n++
		s := strings.ToLower(a.State)
		m[a.Group].gone = m[a.Group].gone || strings.Contains(s, "delet") || strings.Contains(s, "void")
	}
	for _, v := range m {
		all++
		if v.gone {
			gone++
		} else if v.n > 1 {
			changed++
		}
	}
	return
}

// advances gives open advances and those older than the limit. Repayments
// settle the oldest advance first.
func (x *ctx) advances() (open, old Money, names []string) {
	type lot struct {
		d time.Time
		m Money
	}
	m := map[string][]lot{}
	label := map[string]string{}
	for _, t := range x.tx {
		for _, l := range t.Lines {
			if l.Kind != "asset" || !advRe.MatchString(l.Account) {
				continue
			}
			n := l.Name
			if n == "" {
				n = t.Name
			}
			k := ledger.Norm(n)
			label[k] = n
			if l.Amount > 0 {
				m[k] = append(m[k], lot{t.Date, l.Amount})
				continue
			}
			back := -l.Amount
			for len(m[k]) > 0 && back > 0 {
				u := min(back, m[k][0].m)
				m[k][0].m -= u
				back -= u
				if m[k][0].m == 0 {
					m[k] = m[k][1:]
				}
			}
		}
	}
	for _, k := range keys(m) {
		var o Money
		for _, l := range m[k] {
			open += l.m
			if x.to.Sub(l.d).Hours() > float64(24*x.advDays) {
				o += l.m
			}
		}
		if o > 0 {
			old += o
			names = append(names, label[k])
		}
	}
	return
}

// unpaid ages what is owed to suppliers. Payments settle the oldest bill first.
func (x *ctx) unpaid() (owed, old Money) {
	type lot struct {
		d time.Time
		m Money
	}
	m := map[string][]lot{}
	for _, t := range x.tx {
		for _, l := range t.Lines {
			if l.Kind != "ap" {
				continue
			}
			k := ledger.Norm(t.Name)
			if l.Amount < 0 {
				m[k] = append(m[k], lot{t.Date, -l.Amount})
				continue
			}
			pay := l.Amount
			for len(m[k]) > 0 && pay > 0 {
				u := min(pay, m[k][0].m)
				m[k][0].m -= u
				pay -= u
				if m[k][0].m == 0 {
					m[k] = m[k][1:]
				}
			}
		}
	}
	for _, ls := range m {
		for _, l := range ls {
			owed += l.m
			if x.to.Sub(l.d).Hours() > 24*90 {
				old += l.m
			}
		}
	}
	return
}

func (x *ctx) payday() (late, all int) {
	last := map[string]time.Time{}
	for _, t := range x.tx {
		if !t.IsPayment() || !(strings.Contains(t.T(), "paycheck") || slices.ContainsFunc(t.Lines, func(l ledger.Line) bool {
			return l.Kind != "bank" && l.Amount > 0 && payRe.MatchString(l.Account) && !dutyRe.MatchString(l.Account)
		})) || paidRe.MatchString(t.Name) {
			continue
		}
		k := ledger.Norm(t.Name)
		if p := last[k]; !p.IsZero() {
			all++
			if d := t.Date.Sub(p).Hours() / 24; d > 41 && d < 200 {
				late++
			}
		}
		last[k] = t.Date
	}
	return
}

var itemRe = regexp.MustCompile(`(?i)\b(laptops?|computers?|tablets?|smart ?phones?|cameras?|projectors?|printers?|motor(cycle|bike)s?|generators?|vehicles?|televisions?)\b`)
var notItemRe = regexp.MustCompile(`(?i)(paper|toner|ink|repair|mainten|rental|\brent\b|hire|insurance|fuel|spare|cable|batter|bag|servic)`)

func (x *ctx) equipment() (asset, cost Money) {
	for _, t := range x.tx {
		if t.IsJournal() {
			continue
		}
		for _, l := range t.Lines {
			if l.Amount <= 0 {
				continue
			}
			s := t.Memo + " " + l.Memo
			switch {
			case fixed(l) && !contraRe.MatchString(l.Account):
				asset += l.Amount
			case l.Kind == "expense" && itemRe.MatchString(s) && !notItemRe.MatchString(s):
				cost += l.Amount
			}
		}
	}
	return
}

// The comparison with the bank takes most of the time, and does not depend on
// what the user enters. It is done once for each set of books.
var last struct {
	sync.Mutex
	b       *ledger.Books
	n       string
	l, m, a int
}

func bankMatch(b *ledger.Books) (lines, matched, notAtBank int) {
	last.Lock()
	defer last.Unlock()
	if k := fmt.Sprint(len(b.Txns), len(b.Bank), b.BankAccount); last.b != b || last.n != k {
		last.l, last.m, last.a = fraud.BankMatch(b)
		last.b, last.n = b, k
	}
	return last.l, last.m, last.a
}
