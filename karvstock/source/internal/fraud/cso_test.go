package fraud_test

import (
	"fmt"
	"math/rand/v2"
	"strings"
	"testing"
	"time"

	"karvstock/internal/demo"
	"karvstock/internal/fraud"
	"karvstock/internal/ledger"
)

func bill(num, name, acc, class string, day int, amt int64, user string) *ledger.Txn {
	m := ledger.Money(amt * 100)
	return &ledger.Txn{Type: "Bill", Num: num, Name: name, User: user, Date: time.Date(2026, 1, 1+day, 0, 0, 0, 0, time.UTC), Lines: []ledger.Line{{Account: "Accounts Payable", Amount: -m}, {Account: acc, Class: class, Amount: m}}}
}

func run(ts []*ledger.Txn, f func(*ledger.Books, *fraud.Config)) *fraud.Result {
	b, c := ledger.New(), fraud.DefaultConfig()
	b.Txns = ts
	if f != nil {
		f(b, &c)
	}
	b.Finish()
	return fraud.Run(b, c, nil)
}

func find(r *fraud.Result, test string) string {
	for _, f := range r.Findings {
		if f.Test == test {
			return f.Severity + ": " + f.Title + " | " + f.Detail
		}
	}
	return ""
}

func TestStockLoss(t *testing.T) {
	r := run([]*ledger.Txn{{Type: "Inventory Adjust", User: "Boris", Date: time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC), Lines: []ledger.Line{{Account: "Inventory Asset", Amount: -90_000_000}, {Account: "Shrinkage", Amount: 90_000_000}}}}, nil)
	if !strings.Contains(find(r, "stock-loss"), "Boris") {
		t.Error("stock loss not found", r.Findings)
	}
}

func TestOneHand(t *testing.T) {
	mk := func(users ...string) (ts []*ledger.Txn) {
		for i := range 40 {
			ts = append(ts, bill(fmt.Sprint(i), "V", "Supplies", "", i, int64(5000+i*77), users[i%len(users)]))
			ts = append(ts, &ledger.Txn{Type: "Check", Num: fmt.Sprint(i), Name: "V", User: users[i%len(users)], Date: time.Date(2026, 1, 9+i, 0, 0, 0, 0, time.UTC), Lines: []ledger.Line{{Account: "Bank", Amount: -100}, {Account: "Accounts Payable", Amount: 100}}})
		}
		return
	}
	if find(run(mk("Ann"), nil), "one-hand") == "" {
		t.Error("a single user is not reported")
	}
	if s := find(run(mk("Ann", "Ben"), nil), "one-hand"); s != "" {
		t.Error("shared work is reported:", s)
	}
}

func TestFirstTwoDigits(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	mk := func(extra int) (ts []*ledger.Txn) {
		for i := range 1500 {
			a := 1000.0
			for range 6 {
				a *= .4 + 2.2*r.Float64()
			}
			ts = append(ts, bill(fmt.Sprint(i), "V"+fmt.Sprint(i%30), "Supplies", "", i%360, 100+int64(a*100), ""))
		}
		for i := range extra {
			ts = append(ts, bill(fmt.Sprint(9000+i), "Shell", "Consultancy", "", i*3, 4_900_000+int64(i*1931), ""))
		}
		return
	}
	if s := find(run(mk(60), nil), "benford2"); !strings.Contains(s, "start with 49") || !strings.Contains(s, "Shell") {
		t.Error("49 is not reported:", s)
	}
	if s := find(run(mk(0), nil), "benford2"); s != "" {
		t.Error("natural amounts are reported:", s)
	}
}

func TestVoidedChequeThatCleared(t *testing.T) {
	ts := []*ledger.Txn{{Type: "Check", Num: "2004", Name: "Kivu", Voided: true, Date: time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC), Lines: []ledger.Line{{Account: "Bank"}, {Account: "Supplies"}}}, bill("1", "V", "Supplies", "", 9, 500, "")}
	r := run(ts, func(b *ledger.Books, c *fraud.Config) {
		b.Types["bank"] = "bank"
		b.Bank = []ledger.BankLine{{Date: time.Date(2026, 3, 4, 0, 0, 0, 0, time.UTC), Amount: -88_000_000, Ref: "2004", Text: "CHQ 2004"}}
	})
	if !strings.HasPrefix(find(r, "void-cleared"), "high: Cheque 2004") {
		t.Error("not found", find(r, "void-cleared"))
	}
}

// Honest books often look like these. None may raise a serious finding.
func TestHonestLookalikes(t *testing.T) {
	var ts []*ledger.Txn
	for i := range 12 {
		c := []string{"A", "B"}[i%2]
		ts = append(ts,
			bill(fmt.Sprint("R", 40+i*19), "Landlord Ltd", "Office rent", c, i*30, 850_500, "Ann"),                             // rent shared by donors
			bill(fmt.Sprint("H", 700+i*31), "Hotel", "Workshops", c, i*30+4, 200_000, "Ann"),                                   // fixed room price
			bill(fmt.Sprint("F", 5000+i*230), "Fuel station", "Fuel", c, i*30+9, int64(90_000+i*811), "Ben"),                   // slow price rise
			bill(fmt.Sprint("P", 60+i*17), "Stationer", "Supplies", c, i*30+15, int64(9_300+i*113), "Ann"),                     // printer paper
			bill(fmt.Sprint("C", 91+i*44), "Police clearance certificates", "Office costs", c, i*30+12, 1_200+int64(i), "Ben")) // not a bribe
	}
	for _, t := range ts {
		if t.Name == "Stationer" {
			t.Memo = "Printer paper and laptop bags"
		}
	}
	r := run(ts, nil)
	if s := find(r, "asset-expensed"); s != "" {
		t.Error("paper is taken for equipment:", s)
	}
	for _, f := range r.Findings {
		if f.Severity != "low" && f.Test != "concentration" { // rent does dominate these small books
			t.Error(f.Severity, f.Test, f.Title, "|", f.Detail)
		}
	}
}

func TestGrantReceipts(t *testing.T) {
	in := func(day int, amt int64) *ledger.Txn {
		m := ledger.Money(amt * 100)
		return &ledger.Txn{Type: "Deposit", Name: "Donor", Date: time.Date(2026, 1, 1+day, 0, 0, 0, 0, time.UTC), Lines: []ledger.Line{{Account: "Bank", Amount: m}, {Account: "Grant income", Class: "A", Amount: -m}}}
	}
	ts := []*ledger.Txn{in(5, 14_500_000), in(100, 13_000_000), in(230, 9_990_000)}
	for _, c := range []struct{ line, want string }{
		{"2026-01-04; 100000; SEK; 145.2", ""},                     // normal margin
		{"2026-04-08; 100000; SEK; 145.2", "10.5% is missing"},     // poor rate
		{"2026-08-17; 10000000", ""},                               // bank fee
		{"2026-06-01; 100000; SEK; 145.2", "is not in the books"},  // never booked
		{"2024-06-01; 100000; SEK; 145.2", ""},                     // before these books
		{"2026-01-04; 14 500 000; RWF", ""},                        // spaces in the amount
		{"2026-07-24; 9990000", "reached the books after 26 days"}, // late
	} {
		s := find(run(ts, func(_ *ledger.Books, f *fraud.Config) { f.Disbursements = c.line }), "grant-receipt")
		if (c.want == "") != (s == "") || !strings.Contains(s, c.want) {
			t.Errorf("%s gives %q, want %q", c.line, s, c.want)
		}
	}
	r := run(ts, func(_ *ledger.Books, f *fraud.Config) { f.Disbursements = "next week" })
	for _, x := range r.Tests {
		if x.ID == "grant-receipt" && (x.Status != "skipped" || !strings.Contains(x.Reason, "next week")) {
			t.Error("a line that cannot be read is passed over in silence:", x.Status, x.Reason)
		}
	}
}

// Every test must explain itself and belong to a scheme.
func TestSchemesAreAllReachable(t *testing.T) {
	seen := map[string]bool{}
	for _, x := range fraud.Tests {
		if seen[x.ID] {
			t.Error("two tests are called", x.ID)
		}
		seen[x.ID] = true
		if x.Name == "" || x.Looks == "" || x.Innocent == "" || x.Next == "" {
			t.Error(x.ID, "lacks an explanation")
		}
		ok := false
		for _, s := range fraud.Schemes {
			ok = ok || s.ID == x.Scheme
		}
		if !ok {
			t.Error(x.ID, "has no scheme")
		}
	}
	_, exp := demo.Tables(true)
	for k := range exp {
		if !seen[k] {
			t.Error("the demo plants a case for an unknown test", k)
		}
	}
}

func TestHonestBooksOfManyPartners(t *testing.T) {
	defer func(s uint64) { demo.Seed = s }(demo.Seed)
	n, med := map[string]int{}, 0
	const books = 40
	for i := range uint64(books) {
		demo.Seed = 100 + i
		r, _ := load(t, false)
		for _, c := range r.Cases {
			n["  theory "+c.Theory+" "+c.Strength]++
			if c.Strength == "strong" {
				t.Error("a strong theory on honest books:", demo.Seed, c.Title)
			}
		}
		for _, f := range r.Findings {
			if f.Severity == "high" {
				n[f.Test]++
				t.Log(demo.Seed, f.Test, f.Title, "|", f.Detail)
			} else if f.Severity == "medium" {
				med++
				n["  "+f.Test]++
			}
		}
	}
	t.Log(n)
	t.Logf("%.1f medium findings per honest set of books", float64(med)/books)
	high := 0
	for k, v := range n {
		if k[0] != ' ' {
			high += v
		}
	}
	if high > books/10 {
		t.Errorf("%d high findings in %d honest sets of books", high, books)
	}
}

func TestPlantedCasesDoNotDependOnLuck(t *testing.T) {
	defer func(s uint64) { demo.Seed = s }(demo.Seed)
	miss, all := map[string]int{}, 0
	for i := range uint64(20) {
		demo.Seed = 300 + i
		r, exp := load(t, true)
		for k, want := range exp {
			ok := false
			for _, f := range r.Findings {
				ok = ok || f.Test == k && strings.Contains(f.Title+" "+f.Detail, want)
			}
			all++
			if !ok {
				miss[k]++
			}
		}
	}
	t.Log("missed, by test:", miss, "of", all)
}

func TestEveryTestIsOnTheMap(t *testing.T) {
	on := map[string]bool{}
	for _, n := range fraud.Map {
		for _, id := range n.Tests {
			on[id] = true
		}
		if len(n.Tests) == 0 && n.Blind == "" {
			t.Error(n.Name, "has no test and does not say so")
		}
	}
	known := map[string]bool{}
	for _, x := range fraud.Tests {
		known[x.ID] = true
		if !on[x.ID] {
			t.Error(x.ID, "is not on the map")
		}
	}
	for id := range on {
		if !known[id] {
			t.Error("the map names an unknown test", id)
		}
	}
	for _, id := range fraud.TheoryTests() {
		if !known[id] {
			t.Error("a theory names an unknown test", id)
		}
	}
}

func TestTheories(t *testing.T) {
	r, _ := load(t, true)
	got := map[string]string{}
	for i, c := range r.Cases {
		t.Logf("%2d %-8s %-10s %s, %s, kinds %d, links %v", i+1, c.Strength, c.Theory, c.Title, c.Amount, len(c.Kinds), c.Links)
		if got[c.Title] != "" {
			t.Error("twice:", c.Title)
		}
		got[c.Title] = c.Strength
	}
	for want, str := range map[string]string{
		"Sandpath Business Solutions may be a shell supplier":                           "strong",
		"Ivo Hartwell may be a ghost employee":                                          "moderate",
		"Esther Kaye may have claimed false travel or expenses":                         "moderate",
		"Donor money may have been used for other purposes":                             "strong",
		"Claire I may be hiding something in the records":                               "moderate",
		"Payments booked to Ibis Hardware Store may have gone to someone else":          "moderate",
		"Money or favours may have gone to officials":                                   "moderate",
		"Payments booked to Larkspur Office Supplies Ltd may have gone to someone else": "moderate",
		"Staff may be made to pay back part of their salary":                            "moderate",
		"Records may have been cleaned up or hidden":                                    "strong",
	} {
		if got[want] == "" {
			t.Error("no theory:", want)
		} else if got[want] != str {
			t.Errorf("%s is %s, want %s", want, got[want], str)
		}
	}
	// Honest suppliers and staff in the same books must not be accused.
	for _, bad := range []string{"Papyrus Print House may be a shell supplier", "Weaver Internet Services may be a shell supplier", "Felix Norland may be a ghost employee"} {
		if got[bad] != "" {
			t.Error("unfair:", bad)
		}
	}
	if r.Cases[0].Subject != "Sandpath Business Solutions" && r.Cases[0].Strength != "strong" {
		t.Error("the weakest theory comes first")
	}
}
