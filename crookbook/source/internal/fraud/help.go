package fraud

import (
	"fmt"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"crookbook/internal/ledger"
)

func median(v []float64) float64 {
	s := slices.Clone(v)
	slices.Sort(s)
	if len(s)%2 == 1 {
		return s[len(s)/2]
	}
	return (s[len(s)/2-1] + s[len(s)/2]) / 2
}
func orDash(s string) string {
	if strings.TrimSpace(s) == "" {
		return "(not stated)"
	}
	return s
}
func orBlank(s string) string {
	if strings.TrimSpace(s) == "" {
		return "(no name)"
	}
	return s
}
func orNone(s string) string {
	if s == "" {
		return "(no class)"
	}
	return s
}
func clip(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) == 0 {
		return "No text."
	}
	if len(r) > 140 {
		return string(r[:140]) + "..."
	}
	return string(r)
}
func nameList(s string) []string {
	if s == "" {
		return nil
	}
	return []string{s}
}
func names(t T) []string { return nameList(t.Name) }

func short(v []string, n int) string {
	if len(v) > n {
		return strings.Join(v[:n], ", ") + " and " + strconv.Itoa(len(v)-n) + " more"
	}
	return strings.Join(v, ", ")
}
func joinNames(ts []T) string {
	var v []string
	for _, t := range ts {
		if n := orBlank(t.Name); !slices.Contains(v, n) {
			v = append(v, n)
		}
	}
	return short(v, 8)
}
func joinNums(ts []T) string {
	var v []string
	for _, t := range ts {
		n := t.Num
		if n == "" {
			n = "row " + strconv.Itoa(t.Row)
		}
		v = append(v, n)
	}
	return short(v, 15)
}
func joinDates(ts []T) string {
	var v []string
	for _, t := range ts {
		v = append(v, day(t.Date))
	}
	return short(v, 8)
}
func firstDay(ts []T) string {
	if len(ts) == 0 {
		return ""
	}
	return day(ts[0].Date)
}
func topNames(ts []T, n int) []string {
	c := map[string]int{}
	for _, t := range ts {
		if t.Name != "" {
			c[t.Name]++
		}
	}
	k := keys(c)
	sort.SliceStable(k, func(i, j int) bool { return c[k[i]] > c[k[j]] })
	return k[:min(n, len(k))]
}
func sortedMoney(m map[Money][]T) []Money {
	var k []Money
	for a := range m {
		k = append(k, a)
	}
	slices.Sort(k)
	return k
}

// fa makes a finding from an audit trail row and links the live transaction.
func (x *ctx) fa(test, sev, title, detail string, amt Money, a ledger.Audit) Finding {
	var ts []T
	for _, t := range x.b.Txns {
		if a.BookID != "" {
			if a.BookID == t.BookID {
				ts = append(ts, t)
			}
			continue
		}
		if a.Num != "" && t.Num == a.Num && t.T() == strings.ToLower(a.Type) && ledger.Norm(t.Name) == ledger.Norm(a.Name) {
			ts = append(ts, t)
		}
	}
	return x.f(test, sev, title, detail, amt, nameList(a.Name), ts...)
}

// versions returns the audit trail grouped per transaction, oldest first.
func (x *ctx) versions() [][]ledger.Audit {
	m := map[int][]ledger.Audit{}
	var ids []int
	for _, a := range x.b.Audit {
		if m[a.Group] == nil {
			ids = append(ids, a.Group)
		}
		m[a.Group] = append(m[a.Group], a)
	}
	sort.Ints(ids)
	var out [][]ledger.Audit
	for _, i := range ids {
		g := m[i]
		sort.SliceStable(g, func(a, b int) bool { return g[a].Entered.Before(g[b].Entered) })
		out = append(out, g)
	}
	return out
}

func (x *ctx) unbalanced() []T {
	return filter(x.b.Txns, func(t T) bool {
		var s Money
		for _, l := range t.Lines {
			s += l.Amount
		}
		return s.Abs() > 1
	})
}

func (x *ctx) salaries() []T {
	return filter(x.pays, func(t T) bool {
		// Tax and pension on salaries go to an authority, not to staff.
		if taxRe.MatchString(t.Name) || socialRe.MatchString(t.Name) {
			return false
		}
		if strings.Contains(t.T(), "paycheck") {
			return true
		}
		for _, l := range t.Lines {
			if l.Kind != "bank" && l.Amount > 0 && purePayRe.MatchString(l.Account) && !payTaxRe.MatchString(l.Account) {
				return true
			}
		}
		return false
	})
}
func (x *ctx) payTo(n string) []T {
	n = ledger.Norm(n)
	return filter(x.pays, func(t T) bool { return ledger.Norm(t.Name) == n })
}

func (x *ctx) cheques() map[string]map[int][]T {
	m := map[string]map[int][]T{}
	for _, t := range x.b.Txns {
		ty := t.T()
		if ty != "check" && ty != "bill pmt -check" && ty != "bill payment (check)" && ty != "cheque" {
			continue
		}
		n, err := strconv.Atoi(t.Num)
		if err != nil || n <= 0 {
			continue
		}
		for _, l := range t.Lines {
			if l.Kind == "bank" && (l.Amount < 0 || t.Voided) && !cashAcc.MatchString(l.Account) {
				if m[l.Account] == nil {
					m[l.Account] = map[int][]T{}
				}
				m[l.Account][n] = append(m[l.Account][n], t)
				break
			}
		}
	}
	return m
}

func mirrored(a, b T) bool {
	m := map[string]Money{}
	for _, l := range a.Lines {
		m[l.Account] += l.Amount
	}
	for _, l := range b.Lines {
		m[l.Account] += l.Amount
	}
	for _, v := range m {
		if v != 0 {
			return false
		}
	}
	return true
}

// matchBank pairs statement lines with ledger movements on the bank account
// that fits best. Each side is used once, nearest date first, within 7 days.
func (x *ctx) matchBank() (books []T, bank []ledger.BankLine, account string) {
	from, to := x.b.Bank[0].Date, x.b.Bank[0].Date
	for _, l := range x.b.Bank {
		if l.Date.Before(from) {
			from = l.Date
		}
		if l.Date.After(to) {
			to = l.Date
		}
	}
	type mv struct {
		t    T
		m    Money
		used bool
	}
	acc := map[string][]*mv{}
	for _, t := range x.live() {
		net := map[string]Money{}
		for _, l := range t.Lines {
			if l.Kind == "bank" {
				net[l.Account] += l.Amount
			}
		}
		for a, m := range net {
			if m != 0 {
				acc[a] = append(acc[a], &mv{t: t, m: m})
			}
		}
	}
	best := -1
	for _, a := range keys(acc) {
		mvs := acc[a]
		by := map[Money][]*mv{}
		for _, v := range mvs {
			by[v.m] = append(by[v.m], v)
		}
		var un []ledger.BankLine
		var prs []pair
		hit := 0
		for _, l := range x.b.Bank {
			var pick *mv
			pd := 8.0
			for _, v := range by[l.Amount] {
				// A cheque number decides between equal amounts.
				if l.Ref != "" && v.t.Num == l.Ref && !v.used {
					pick, pd = v, -1
				}
				if d := l.Date.Sub(v.t.Date).Hours() / 24; !v.used && max(d, -d) < pd {
					pick, pd = v, max(d, -d)
				}
			}
			if pick != nil {
				pick.used = true
				prs = append(prs, pair{l, pick.t})
				hit++
			} else {
				un = append(un, l)
			}
		}
		if hit > best {
			best, account, bank, books = hit, a, un, nil
			x.pairs = prs
			for _, v := range mvs {
				// The last week may clear on the next statement.
				if !v.used && v.m < 0 && !v.t.Date.Before(from) && !v.t.Date.After(to.AddDate(0, 0, -7)) {
					books = append(books, v.t)
				}
			}
		}
	}
	return
}

// feeOnly reports whether every cost line is a bank fee or similar.
func feeOnly(t T) bool {
	for _, l := range t.Lines {
		if l.Kind == "expense" && !feeRe.MatchString(l.Account) {
			return false
		}
	}
	return true
}

func hours(d time.Duration) string {
	if d < 24*time.Hour {
		return "a day"
	}
	return fmt.Sprintf("%d days", int(d.Hours()/24)+1)
}

// cleared gives the date of the last cleared payment of each bank account that
// has been reconciled in QuickBooks.
func (x *ctx) cleared() map[string]time.Time {
	n, last := map[string]int{}, map[string]time.Time{}
	for _, t := range x.pays {
		for _, l := range t.Lines {
			if l.Kind == "bank" && l.Amount < 0 && l.Cleared != "" && l.Cleared != "Not cleared" {
				n[l.Account]++
				if t.Date.After(last[l.Account]) {
					last[l.Account] = t.Date
				}
			}
		}
	}
	for a := range last {
		if n[a] < 10 {
			delete(last, a)
		}
	}
	return last
}

// BankMatch compares the bank statement with the books: how many lines there
// are, how many of them have an entry, and how many payments the bank lacks.
func BankMatch(b *ledger.Books) (lines, matched, notAtBank int) {
	if len(b.Bank) == 0 || len(b.Txns) == 0 {
		return
	}
	books, bank, _ := (&ctx{b: b}).matchBank()
	return len(b.Bank), len(b.Bank) - len(bank), len(books)
}
