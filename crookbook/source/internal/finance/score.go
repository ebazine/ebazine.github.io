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

// The three areas that the books themselves can say something about.
const (
	aBooks = "Bookkeeping"
	aMoney = "Financial management"
	aOps   = "Operations"
)

var AreaNames = []string{aBooks, aMoney, aOps}

type Area struct {
	Name   string `json:"name"`
	Rating string `json:"rating"`
	Good   int    `json:"good"`
	Fair   int    `json:"fair"`
	Weak   int    `json:"weak"`
	Other  int    `json:"other"`
}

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
	add := func(area, id, name, value, rating, how, good, why, improve, who string) {
		out = append(out, Rated{id, area, name, value, rating, how, good, why, improve, who})
	}
	none := func(area, id, name, reason, why, improve, who string) {
		add(area, id, name, "Not known", "unknown", reason, "", why, improve, who)
	}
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
	acc := "Accountant"
	if len(late) >= 20 {
		m := median(late)
		n30 := 0
		for _, v := range late {
			if v > 30 {
				n30++
			}
		}
		rt := below(m, 7, 30)
		if rt == "good" && share(n30, len(late)) > 10 {
			rt = "fair"
		}
		add(aBooks, "timely", "Entries are made on time", plural(int(m), "day", "days"), rt, fmt.Sprintf("Half of %d entries were made within %s of their date. %s took more than 30 days.", len(late), plural(int(m), "day", "days"), p0(share(n30, len(late)))), "Good up to 7 days, weak above 30", "Late books cannot be used to steer anything.", "Set a fixed day each week for entering papers, and close every month by the tenth.", acc)
	} else {
		none(aBooks, "timely", "Entries are made on time", "The books do not say when entries were made. Load the audit trail or read the company file.", "Late books cannot be used to steer anything.", "Set a fixed day each week for entering papers.", acc)
	}
	if lines, ok, missing := bankMatch(x.b); lines > 0 {
		v := share(ok, lines)
		add(aBooks, "bank", "Books agree with the bank", p0(v), rate(v, 98, 90), fmt.Sprintf("%d of %d lines on the bank statement have an entry. The statement lacks %s that the books show.", ok, lines, plural(missing, "payment", "payments")), "Good from 98%, weak below 90%", "The bank statement is the best proof that the books are complete.", "Reconcile every account each month. Have someone else check and sign the reconciliation.", acc)
	} else if d, n := x.lastCleared(); n > 0 {
		v := x.to.Sub(d).Hours() / 24
		add(aBooks, "bank", "Bank accounts are reconciled", "Last on "+day(d), below(v, 45, 90), fmt.Sprintf("The newest entry that is marked as reconciled lies %.0f days before the end of the analysis.", v), "Good up to 45 days, weak above 90", "The bank statement is the best proof that the books are complete.", "Reconcile every account each month. Have someone else check and sign the reconciliation.", acc)
	} else {
		none(aBooks, "bank", "Books agree with the bank", "Load the bank statement to find out.", "The bank statement is the best proof that the books are complete.", "Reconcile every account each month, and have it checked and signed.", acc)
	}
	if costSum > 0 {
		v := pct(float64(coded), float64(costSum))
		h := fmt.Sprintf("%s of %s in costs carry a project or donor code.", x.money(coded), x.money(costSum))
		if !useClass {
			h = "No entry carries a project or donor code."
		}
		add(aBooks, "coded", "Costs are coded to a project", p0(v), rate(v, 98, 90), h, "Good from 98%, weak below 90%", "Without codes nobody can report to a donor from the books.", "Make the project code compulsory in QuickBooks, and correct the entries that lack one.", acc)
		v = pct(float64(misc), float64(costSum))
		add(aBooks, "misc", "Few costs end up under Other", p0(v), below(v, 3, 8), fmt.Sprintf("%s was booked to accounts such as other, sundry or miscellaneous.", x.money(misc)), "Good up to 3%, weak above 8%", "A large Other account hides what the money was used for.", "Look through the largest items and give them an account of their own.", acc)
		v = pct(float64(parked), float64(costSum))
		add(aBooks, "parked", "Suspense accounts are cleared", x.money(parked), below(v, 0, .5), "Balance on suspense, uncategorised and reconciliation difference accounts.", "Good at zero, weak above 0.5% of costs", "Amounts that wait for an explanation make every report uncertain.", "Clear these accounts before each month is closed.", acc)
	}
	if costN > 0 {
		v := share(texted, costN)
		add(aBooks, "texts", "Entries say what was bought", p0(v), rate(v, 95, 80), fmt.Sprintf("%d of %d cost entries have a text.", texted, costN), "Good from 95%, weak below 80%", "A reader should understand an entry without the paper.", "Write what, for whom and which activity in every entry.", acc)
	}
	if needNum > 0 {
		v := share(numbered, needNum)
		add(aBooks, "numbers", "Invoices carry a number", p0(v), rate(v, 98, 90), fmt.Sprintf("%d of %d supplier invoices have a number.", numbered, needNum), "Good from 98%, weak below 90%", "The number is how an entry is found again, and how double payment is avoided.", "Enter the supplier's own invoice number each time.", acc)
	}
	add(aBooks, "balanced", "Debits equal credits", plural(off, "entry differs", "entries differ"), below(float64(off), 0, 0), "Entries whose two sides are not equal.", "Good at none", "This cannot happen in QuickBooks itself. It points to a changed export or a damaged file.", "Export the journal again, or read the company file.", acc)
	if groups, changed, gone := x.versions(); groups > 0 {
		v := share(changed+gone, groups)
		add(aBooks, "changes", "Few entries need correction", fmt.Sprintf("%.1f of 100", v), below(v, 5, 15), fmt.Sprintf("%d entries were changed and %d deleted or voided, of %d.", changed, gone, groups), "Good up to 5 of 100, weak above 15", "Some corrections are normal. Many point to work done in haste or without checks.", "Correct mistakes with a new entry and a short reason. Do not delete.", acc)
	} else {
		none(aBooks, "changes", "Few entries need correction", "Load the audit trail to find out.", "Many corrections point to work done in haste or without checks.", "Correct mistakes with a new entry and a short reason.", acc)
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
		add(aBooks, "negative", "No account falls below zero", plural(neg, "day", "days"), below(float64(neg), 0, 3), h, "Good at none, weak above 3 days with entries", "A cash box cannot hold less than nothing. Entries are missing, or in the wrong order.", "Count the cash each week and compare it with the books on the same day.", acc)
	} else {
		none(aBooks, "negative", "No account falls below zero", "The books hold no opening balances, so a balance below zero proves nothing.", "A cash box cannot hold less than nothing.", "Count the cash each week and compare it with the books.", acc)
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
		v := share(n, len(suppliers))
		add(aBooks, "suppliers", "Supplier records are complete", p0(v), rate(v, 90, 70), fmt.Sprintf("%d of %d suppliers with invoices have a tax number and an address or phone.", n, len(suppliers)), "Good from 90%, weak below 70%", "Complete records make it possible to check a supplier and to withhold the right tax.", "Ask every supplier for a registration form before the first payment.", acc)
	} else {
		none(aBooks, "suppliers", "Supplier records are complete", "Load the vendor contact list to find out.", "Complete records make it possible to check a supplier.", "Ask every supplier for a registration form before the first payment.", acc)
	}
	if bk := x.b.Book; bk != nil {
		if bk.Preferences.ClosingDate == nil || *bk.Preferences.ClosingDate == "" {
			add(aBooks, "closed", "Old periods are closed", "Never closed", "weak", "The company file has no closing date.", "Good when closed within 60 days, weak when never closed", "Anyone can then change figures that have been reported.", "Set a closing date with a password after every report.", "Finance manager")
		} else if d, err := time.Parse("2006-01-02", *bk.Preferences.ClosingDate); err == nil {
			v := x.to.Sub(d).Hours() / 24
			add(aBooks, "closed", "Old periods are closed", "Closed to "+day(d), below(v, 60, 400), fmt.Sprintf("The closing date lies %.0f days before the end of the analysis.", max(v, 0)), "Good within 60 days, weak above 400", "Closed periods protect figures that have been reported.", "Move the closing date after every report.", "Finance manager")
		}
	}

	// ---- financial management
	fm := "Finance manager"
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
		v := share(top, userN)
		h := fmt.Sprintf("%s made %d of %d entries. %s in all.", who, top, userN, plural(len(users), "login", "logins"))
		if gen > 0 {
			h += fmt.Sprintf(" %s made with a login that names nobody.", plural(gen, "entry was", "entries were"))
		}
		add(aMoney, "duties", "Work is shared between people", p0(v)+" by one person", below(v, 65, 90), h, "Good up to 65%, weak above 90%", "When one person enters and pays everything, nobody sees the mistakes.", "Let one person enter bills, another prepare payments and a third approve. In a small office, let a board member check each month.", "Director")
	} else {
		none(aMoney, "duties", "Work is shared between people", "The books do not say who made the entries. Load the audit trail or read the company file.", "When one person does everything, nobody sees the mistakes.", "Separate entering, paying and approving.", "Director")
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
		var deep float64
		for _, p := range x.r.Projects {
			if p.Grant && burn > 0 {
				deep = max(deep, float64(-p.Balance)/burn)
			}
		}
		add(aMoney, "grants", "Grants are kept apart", plural(short, "grant overdrawn", "grants overdrawn"), below(deep, 0, .5), h, "Good at none, weak above half a normal month", "One donor's money must not pay for another's project without approval.", "Keep a fund balance for each grant, and take it to the management meeting every month.", fm)
	}
	lines, bad, unb := 0, 0, 0
	for _, p := range x.r.Projects {
		if p.Budget <= 0 {
			continue
		}
		for _, l := range p.Lines {
			switch l.Rating {
			case "over":
				bad++
			case "none":
				unb++
				continue
			}
			lines++
		}
	}
	if lines > 0 {
		v := share(bad, lines)
		add(aMoney, "budget", "Budgets are followed", fmt.Sprintf("%d of %d lines over", bad, lines), below(v, 5, 20), fmt.Sprintf("Budget lines that went more than %.0f%% over. %s no budget line.", x.s.Tolerance, plural(unb, "account in use has", "accounts in use have")), "Good up to 5% of the lines, weak above 20%", "Overspending that is seen early can be agreed with the donor.", "Compare budget and actual costs every month, and explain each large difference in writing.", "Budget holders")
	} else {
		none(aMoney, "budget", "Budgets are followed", "Add budgets on the Projects page to find out.", "Overspending that is seen early can be agreed with the donor.", "Compare budget and actual costs every month.", "Budget holders")
	}
	if adv, old, names := x.advances(); adv > 0 || len(names) > 0 {
		v := 100 * float64(old) / max(burn, 1)
		h := fmt.Sprintf("Open advances are %s. Of these, %s is older than %d days", x.money(adv), x.money(old), x.advDays)
		if len(names) > 0 {
			h += ": " + strings.Join(names[:min(5, len(names))], ", ")
		}
		add(aMoney, "advances", "Advances are settled in time", x.money(old)+" overdue", below(v, 0, 10), h+".", "Good at none, weak above 10% of a normal month", "An open advance is a cost that nobody has reported yet, or money that should come back.", "Give no new advance before the last one is settled. Deduct old ones from salary, if the contract allows it.", fm)
	} else {
		add(aMoney, "advances", "Advances are settled in time", "None open", "good", "No advance is open at the end of the analysis.", "Good at none, weak above 10% of a normal month", "An open advance is a cost that nobody has reported yet.", "Give no new advance before the last one is settled.", fm)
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
			v := share(all-len(miss), all)
			h := fmt.Sprintf("Of %d months with salaries, %d were followed by a tax payment and %d by a pension payment within 60 days. The books cannot show that the amounts were right.", all, okT, okP)
			if len(miss) > 0 {
				h += " Something is missing for " + strings.Join(miss[:min(8, len(miss))], ", ")
				if len(miss) > 8 {
					h += fmt.Sprintf(" and %d more", len(miss)-8)
				}
				h += "."
			}
			add(aMoney, "duties2", "Tax and pension follow salaries", p0(v)+" of months", rate(v, 95, 75), h, "Good from 95%, weak below 75%", "Unpaid tax and pension turn into fines, and staff lose their cover.", "Pay both on the day salaries are paid, and keep the receipts with the payroll.", fm)
		}
	} else {
		none(aMoney, "duties2", "Tax and pension follow salaries", "Too few salary payments were recognised.", "Unpaid tax and pension turn into fines.", "Pay both on the day salaries are paid.", fm)
	}
	if paySum > 0 {
		v := pct(float64(cashPays), float64(paySum))
		add(aMoney, "cashuse", "Little is paid in cash", p0(v), below(v, 5, 15), fmt.Sprintf("%s of %s was paid from cash accounts, salaries not counted.", x.money(cashPays), x.money(paySum)), "Good up to 5%, weak above 15%", "Bank transfers leave a trace. Cash does not, and it can be stolen.", "Pay by bank or mobile money, and keep a small fixed cash box.", fm)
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
			v := slices.Max(full) / mid
			add(aMoney, "rhythm", "Spending is even over the year", fmt.Sprintf("%.1f times", v), below(v, 2.5, 4), "The most expensive month against a normal month.", "Good up to 2.5 times, weak above 4", "Peaks often come from late payments by donors, late planning or a rush to use the budget.", "Make a procurement and activity plan by quarter, and follow it up.", "Programme managers")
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
		v := pct(float64(old), float64(owed))
		rt := below(m, 30, 60)
		if rt == "good" && v > 20 && float64(old) > burn/10 {
			rt = "fair"
		}
		add(aMoney, "paying", "Suppliers are paid on time", fmt.Sprintf("%.0f days", m), rt, fmt.Sprintf("Half of %d invoices were paid within %.0f days. %s is unpaid, of which %s for more than 90 days.", len(wait), m, x.money(owed), x.money(old)), "Good up to 30 days, weak above 60", "Suppliers who wait raise their prices, or stop delivering.", "Pay in fixed weekly or fortnightly runs, oldest invoices first.", fm)
	}

	// ---- operations
	od := "Operations manager"
	months := max(1, x.to.Sub(x.from).Hours()/24/30.44)
	if userN > 0 {
		add(aOps, "load", "Workload in the books", fmt.Sprintf("%.0f entries a month", float64(len(x.tx))/months), "info", fmt.Sprintf("%d entries in %.0f months, by %s.", len(x.tx), months, plural(len(users), "login", "logins")), "Not rated", "Helps to judge whether the finance team has the right size.", "Compare with the hours that the finance team has.", "Director")
	}
	if pays >= 30 {
		var ds []float64
		for _, m := range payDays {
			if len(m) > 0 {
				ds = append(ds, float64(len(m)))
			}
		}
		m := median(ds)
		add(aOps, "runs", "Payments are made in runs", fmt.Sprintf("%.0f days a month", m), below(m, 8, 15), "Days with payments from the bank in a normal month, salaries not counted.", "Good up to 8 days, weak above 15", "Fixed payment days save time, and give approvers a calm moment to look.", "Decide on one payment day a week.", od)
		slices.Sort(sizes)
		var small float64
		for _, v := range sizes[:len(sizes)/2] {
			small += v
		}
		add(aOps, "small", "Weight of small payments", p0(100*small/float64(paySum))+" of the value", "info", fmt.Sprintf("The smaller half of %d payments, each up to %s, makes up this share of the value.", pays, x.money(Money(sizes[len(sizes)/2]))), "Not rated", "Many small payments cost more to handle than they are worth.", "Use framework agreements and monthly invoices for things you buy often.", od)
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
		add(aOps, "base", "Dependence on few suppliers", p0(100*top/tot)+" to the largest five", below(100*top/tot, 60, 80), fmt.Sprintf("%d suppliers sent invoices.", n), "Good up to 60%, weak above 80%", "Few suppliers mean less competition and a larger risk if one fails.", "Invite new suppliers at least once a year for the largest categories.", od)
	}
	if v, n := x.payday(); n >= 6 {
		add(aOps, "payday", "Salaries are paid regularly", fmt.Sprintf("%d late of %d", v, n), below(share(v, n), 0, 5), "Salary payments that came more than ten days too long after the last one to the same person.", "Good at none, weak above 5%", "Staff who are paid late leave, or are tempted.", "Keep one month of salaries in reserve.", "Director")
	}
	fixedBuy, asCost := x.equipment()
	if fixedBuy+asCost > 0 {
		v := pct(float64(fixedBuy), float64(fixedBuy+asCost))
		add(aOps, "assets", "Equipment is recorded as equipment", p0(v), rate(v, 90, 60), fmt.Sprintf("%s was booked as equipment. %s for laptops, phones, vehicles and similar items was booked as an ordinary cost.", x.money(fixedBuy), x.money(asCost)), "Good from 90%, weak below 60%", "What is not recorded as equipment does not reach the asset register.", "Set an amount above which items are equipment, and mark every item with a number.", od)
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

// areas sums up each area. The rule is printed in the report.
func areas(r *Result) (out []Area) {
	for _, n := range AreaNames {
		a := Area{Name: n}
		for _, s := range r.Scores {
			if s.Area != n {
				continue
			}
			switch s.Rating {
			case "good":
				a.Good++
			case "fair":
				a.Fair++
			case "weak":
				a.Weak++
			default:
				a.Other++
			}
		}
		a.Rating = sumUp(a.Good, a.Fair, a.Weak)
		out = append(out, a)
	}
	return
}

// sumUp needs three known measures. Good: at least two thirds are good and at
// most one in eight is weak. Weak: a third or more are weak.
func sumUp(good, fair, weak int) string {
	n := good + fair + weak
	switch {
	case n < 3:
		return "unknown"
	case weak*3 >= n:
		return "weak"
	case good*3 >= n*2 && weak*8 <= n:
		return "good"
	}
	return "fair"
}

// HealthRating sums up the measures of financial health by the same rule.
func (r *Result) HealthRating() string {
	n := map[string]int{}
	for _, h := range r.Health {
		n[h.Rating]++
	}
	return sumUp(n["good"], n["fair"], n["weak"])
}

// The comparison with the bank takes most of the time, and does not depend on
// what the user enters. It is done once for each set of books.
var last struct {
	sync.Mutex
	b       *ledger.Books
	n       [2]int
	l, m, a int
}

func bankMatch(b *ledger.Books) (lines, matched, notAtBank int) {
	last.Lock()
	defer last.Unlock()
	if k := [2]int{len(b.Txns), len(b.Bank)}; last.b != b || last.n != k {
		last.l, last.m, last.a = fraud.BankMatch(b)
		last.b, last.n = b, k
	}
	return last.l, last.m, last.a
}
