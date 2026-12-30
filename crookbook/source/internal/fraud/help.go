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

// move is one movement on a bank account in the books.
type move struct {
	t    T
	m    Money
	used bool
}

// Pair is a line on the bank statement and the entry that it belongs to.
type Pair struct {
	Line ledger.BankLine
	Txn  *ledger.Txn
	Move ledger.Money // on the bank account
}

// Matched is the comparison of one bank account with its statements.
type Matched struct {
	Account string
	Files   []string
	From    time.Time
	To      time.Time
	Pairs   []Pair
	Bank    []ledger.BankLine // on the statement only
	Books   []Pair            // in the books only, from the first day of the statements
}

func movements(b *ledger.Books) map[string][]move {
	acc := map[string][]move{}
	for _, t := range b.Txns {
		if t.Voided {
			continue
		}
		net := map[string]Money{}
		for _, l := range t.Lines {
			if l.Kind == "bank" {
				net[l.Account] += l.Amount
			}
		}
		for a, m := range net {
			if m != 0 {
				acc[a] = append(acc[a], move{t: t, m: m})
			}
		}
	}
	return acc
}

// match pairs lines with movements of the same amount within a week. Each side
// is used once. The cheque number decides first, then the name on the
// statement, then the nearest date, so that equal amounts are not mixed up.
func match(lines []ledger.BankLine, moves []move) (mvs []move, prs []Pair, un []ledger.BankLine) {
	mvs = slices.Clone(moves)
	by := map[Money][]*move{}
	for i := range mvs {
		by[mvs[i].m] = append(by[mvs[i].m], &mvs[i])
	}
	hit := make([]*move, len(lines))
	for pass := range 3 {
		for i, l := range lines {
			if hit[i] != nil {
				continue
			}
			var pick *move
			pd := 8.0
			if pass == 0 {
				pd = 184 // a cheque can be presented months later
			}
			for _, v := range by[l.Amount] {
				d := l.Date.Sub(v.t.Date).Hours() / 24
				if d = max(d, -d); v.used || d >= pd {
					continue
				}
				switch pass {
				case 0:
					if l.Ref == "" || v.t.Num != l.Ref {
						continue
					}
				case 1:
					if n := ledger.Norm(v.t.Name); n == "" || !strings.Contains(ledger.Norm(l.Text), n) {
						continue
					}
				}
				pick, pd = v, d
			}
			if pick != nil {
				pick.used, hit[i] = true, pick
			}
		}
	}
	for i, l := range lines {
		if v := hit[i]; v != nil {
			prs = append(prs, Pair{l, v.t, v.m})
		} else {
			un = append(un, l)
		}
	}
	return
}

// Reconcile compares each bank account with the statements that belong to it.
// A statement belongs to the account that the user chose, or else to the one
// that most of its lines fit.
func Reconcile(b *ledger.Books) (out []Matched) {
	acc := movements(b)
	names := keys(acc)
	files, byFile := []string{}, map[string][]ledger.BankLine{}
	for _, l := range b.Bank {
		if byFile[l.File] == nil {
			files = append(files, l.File)
		}
		byFile[l.File] = append(byFile[l.File], l)
	}
	at := map[string]int{}
	for _, f := range files {
		a := b.BankAccount[f]
		if acc[a] == nil {
			best := -1
			for _, n := range names {
				if _, p, _ := match(byFile[f], acc[n]); len(p) > best {
					best, a = len(p), n
				}
			}
		}
		i, ok := at[a]
		if !ok {
			i = len(out)
			at[a] = i
			out = append(out, Matched{Account: a})
		}
		out[i].Files = append(out[i].Files, f)
	}
	for i := range out {
		v := &out[i]
		var lines []ledger.BankLine
		for _, f := range v.Files {
			lines = append(lines, byFile[f]...)
		}
		v.From, v.To = lines[0].Date, lines[0].Date
		for _, l := range lines {
			if l.Date.Before(v.From) {
				v.From = l.Date
			}
			if l.Date.After(v.To) {
				v.To = l.Date
			}
		}
		var mvs []move
		mvs, v.Pairs, v.Bank = match(lines, acc[v.Account])
		for _, m := range mvs {
			if !m.used && !m.t.Date.Before(v.From) {
				v.Books = append(v.Books, Pair{Txn: m.t, Move: m.m})
			}
		}
	}
	return
}

// matchBank gives the payments that no statement shows, the statement lines
// without an entry, and the names of the bank accounts.
func (x *ctx) matchBank() (books []T, bank []ledger.BankLine, account string) {
	if x.recon == nil {
		x.recon = Reconcile(x.b)
	}
	var names []string
	x.pairs = nil
	for _, v := range x.recon {
		names = append(names, v.Account)
		bank = append(bank, v.Bank...)
		for _, p := range v.Pairs {
			x.pairs = append(x.pairs, pair{p.Line, p.Txn})
		}
		for _, p := range v.Books {
			// The last week may clear on the next statement.
			if p.Move < 0 && !p.Txn.Date.After(v.To.AddDate(0, 0, -7)) {
				books = append(books, p.Txn)
			}
		}
	}
	return books, bank, strings.Join(names, ", ")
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
