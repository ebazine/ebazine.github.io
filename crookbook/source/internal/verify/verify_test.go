package verify

import (
	"math"
	"reflect"
	"testing"
	"time"

	"crookbook/internal/finance"
	"crookbook/internal/ledger"
)

func day(m, d int) time.Time { return time.Date(2026, time.Month(m), d, 0, 0, 0, 0, time.UTC) }

func books(ts ...*ledger.Txn) *ledger.Books {
	b := ledger.New()
	b.Txns = ts
	b.Finish()
	return b
}

func cost(d time.Time, no, name, acc, class string, amt float64) *ledger.Txn {
	m := money(amt)
	return &ledger.Txn{Type: "Check", Date: d, Num: no, Name: name, Lines: []ledger.Line{{Account: "Bank", Kind: "bank", Amount: -m}, {Account: acc, Kind: "expense", Class: class, Amount: m}}}
}

func bill(d time.Time, no, name, class string, amt float64) (*ledger.Txn, *ledger.Txn) {
	m := money(amt)
	return &ledger.Txn{Type: "Bill", Date: d, Num: no, Name: name, Lines: []ledger.Line{{Account: "Payables", Kind: "payable", Amount: -m}, {Account: "Consultants", Kind: "expense", Class: class, Amount: m}}},
		&ledger.Txn{Type: "Bill Payment", Date: d.AddDate(0, 0, 5), Num: "P" + no, Name: name, Lines: []ledger.Line{{Account: "Bank", Kind: "bank", Amount: -m}, {Account: "Payables", Kind: "payable", Amount: m}}}
}

func id(b *ledger.Books, num string) int {
	for _, t := range b.Txns {
		if t.Num == num {
			return t.ID
		}
	}
	return 0
}

func TestTotal(t *testing.T) {
	b1, p1 := bill(day(1, 5), "1", "Sandpath", "A", 100)
	b2, p2 := bill(day(2, 5), "2", "Sandpath", "A", 300)
	b := books(b1, p1, b2, p2, cost(day(3, 1), "3", "Shop", "Supplies", "A", 50))
	B1, P1, B2, P2, C := id(b, "1"), id(b, "P1"), id(b, "2"), id(b, "P2"), id(b, "3")
	for _, c := range []struct {
		name        string
		ls          []Loss
		sum, shared float64
	}{
		{"same entries", []Loss{{"a", "", money(400), []int{B1, B2}}, {"b", "", money(400), []int{B1, B2}}}, 400, 400},
		{"bills and their payments", []Loss{{"a", "", money(400), []int{B1, B2}}, {"b", "", money(400), []int{P1, P2}}}, 400, 400},
		{"a bill and its payment in one finding", []Loss{{"a", "", money(400), []int{B1, P1, B2, P2}}}, 400, 0},
		{"no entry in common", []Loss{{"a", "", money(100), []int{B1}}, {"b", "", money(50), []int{C}}}, 150, 0},
		{"one in common", []Loss{{"a", "", money(400), []int{B1, B2}}, {"b", "", money(150), []int{B1, C}}}, 450, 100},
		{"without entries", []Loss{{"a", "", money(70), nil}, {"b", "", money(30), nil}}, 100, 0},
		// 200 on entries of 400 gives 50 and 150. The other finding says 100 for
		// the first of them, so 100 + 150.
		{"part of the entries", []Loss{{"a", "", money(200), []int{B1, B2}}, {"b", "", money(100), []int{B1}}}, 250, 50},
		{"no amount", []Loss{{"a", "", 0, []int{B1}}}, 0, 0},
	} {
		if s, sh := Total(b, c.ls); s != money(c.sum) || sh != money(c.shared) {
			t.Errorf("%s: %s and %s, want %v and %v", c.name, s, sh, c.sum, c.shared)
		}
	}
}

func TestCompare(t *testing.T) {
	b := books(cost(day(1, 10), "1", "x", "Salaries", "A", 1000), cost(day(2, 10), "2", "x", "Fuel", "A", 200), cost(day(2, 11), "3", "x", "Flights", "A", 300), cost(day(2, 12), "4", "x", "Salaries", "B", 999), cost(day(4, 1), "5", "x", "Salaries", "A", 5000), cost(day(3, 1), "6", "x", "Printing", "A", 40))
	r := Report{ID: "r", Name: "Q1", Project: "A", From: "2026-01-01", To: "2026-03-31", Currency: "SEK", Rate: 10, Lines: []RepLine{{Name: "Staff", Amount: 120, Accounts: []string{"Salaries"}}, {Name: "Travel", Amount: 45, Accounts: []string{"Fuel", "Flights"}}}}
	if err := r.Check(); err != nil {
		t.Fatal(err)
	}
	c := r.Compare(b)
	if c.Lines[0].Reported != money(1200) || c.Lines[0].Books != money(1000) || c.Lines[0].Diff != money(200) || *c.Lines[0].Pct != 20 {
		t.Errorf("staff: %+v", c.Lines[0])
	}
	if c.Lines[1].Books != money(500) || c.Lines[1].Diff != money(-50) || len(c.Lines[1].Txns) != 2 {
		t.Errorf("travel: %+v", c.Lines[1])
	}
	if len(c.Missing) != 1 || c.Missing[0].Name != "Printing" || c.Missing[0].Books != money(40) {
		t.Errorf("missing: %+v", c.Missing)
	}
	if c.Reported != money(1650) || c.Books != money(1540) || c.Diff != money(110) || c.Above != money(200) {
		t.Errorf("totals: %+v", c)
	}
	r.Lines[1].Accounts = []string{"Salaries"}
	if r.Check() == nil {
		t.Error("an account on two lines was accepted")
	}
}

func TestReadReport(t *testing.T) {
	sheets := [][][]string{{{"Notes"}, {"Prepared by the finance officer"}}, {
		{"Tamarind Development Initiative"}, {"Financial report", "", "", ""}, {},
		{"Code", "Budget line", "Approved budget", "Actual expenditure", "Variance"},
		{"1", "Staff", "62,000", "51,500.50", "10,499.50"},
		{"1.1", "Travel", "25,000", "20,000", "5,000"},
		{"", "Sub-total", "87,000", "71,500.50", ""},
		{"2", "Supplies and printing", "26,000", "9,000", "17,000"},
		{"", "Grand total", "113,000", "80,500.50", ""}}}
	l, err := Guess(sheets)
	if err != nil || l != (Layout{1, 4, 1, 3}) {
		t.Fatalf("%+v %v", l, err)
	}
	ls := Pick(sheets, l)
	if len(ls) != 3 || ls[0].Name != "Staff" || ls[0].Amount != 51500.5 || ls[2].Name != "Supplies and printing" {
		t.Fatalf("%+v", ls)
	}
	b := books(cost(day(1, 10), "1", "x", "6000 · Salaries", "A", 1000), cost(day(2, 10), "2", "x", "6350 · Travel and Per Diem", "A", 200), cost(day(2, 11), "3", "x", "6400 · Printing", "A", 300))
	s := &finance.Setup{Projects: map[string]finance.Project{"A": {Lines: []finance.Line{{Name: "Staff", Accounts: []string{"6000 · Salaries"}}}}}}
	Link(ls, "A", s, b)
	if !reflect.DeepEqual([][]string{ls[0].Accounts, ls[1].Accounts, ls[2].Accounts}, [][]string{{"6000 · Salaries"}, {"6350 · Travel and Per Diem"}, {"6400 · Printing"}}) {
		t.Fatalf("%+v", ls)
	}
	if _, err := Guess([][][]string{{{"a", "b"}}}); err == nil {
		t.Error("a sheet without amounts was accepted")
	}
}

func TestStatistics(t *testing.T) {
	// Known values: 0 of 59 gives 4.95 percent, 1 of 30 gives 14.9 percent.
	for _, c := range []struct {
		k, n int
		want float64
	}{{0, 59, .0495}, {1, 30, .1486}, {5, 100, .1023}, {3, 3, 1}} {
		if u := Upper(c.k, c.n); math.Abs(u-c.want) > .0003 {
			t.Errorf("%d of %d: %.4f, want %.4f", c.k, c.n, u, c.want)
		}
	}
	// The Poisson factors in every audit handbook.
	for k, want := range []float64{3.00, 4.74, 6.30, 7.75, 9.15} {
		if f := reliability(k); math.Abs(f-want) > .006 {
			t.Errorf("factor %d: %.3f, want %.2f", k, f, want)
		}
	}
}

func many() *ledger.Books {
	var ts []*ledger.Txn
	for i := range 200 {
		ts = append(ts, cost(day(1, 1).AddDate(0, 0, i), string(rune('A'+i%26))+string(rune('0'+i%10)), "Payee", "Supplies", "A", float64(100+i)))
	}
	ts = append(ts, cost(day(5, 5), "BIG", "Payee", "Supplies", "A", 50000), cost(day(5, 6), "OTHER", "Payee", "Supplies", "B", 9000))
	return books(ts...)
}

func answer(s *Sample, wrong map[int]float64) {
	n := 0
	for i := range s.Items {
		it := &s.Items[i]
		is := map[string]string{}
		for _, c := range s.Checks {
			is[c] = "yes"
		}
		f := 0.0
		if !it.All {
			f = wrong[n]
			n++
		}
		if f > 0 {
			is[s.Checks[0]] = "no"
		}
		if err := s.Test(it.Key, is, it.Amount.Float()*f, "", true); err != nil {
			panic(err)
		}
	}
}

func TestSample(t *testing.T) {
	b := many()
	s := Sample{ID: "s", Name: "One", Method: "amount", Project: "A", Count: 20, Seed: 7, Checks: Checks}
	if err := s.Draw(b); err != nil {
		t.Fatal(err)
	}
	// 200 entries from 100 to 299 make 39,900. The large one stands alone, so
	// 19 are drawn from the rest at 2,100 each.
	if s.Entries != 201 || s.Total != money(89900) || s.Rest != money(39900) || s.Interval != money(2100) || s.RestN != 200 {
		t.Fatalf("%+v", s)
	}
	all := 0
	for _, i := range s.Items {
		if i.All {
			all++
		}
	}
	if all != 1 || len(s.Items) != 20 {
		t.Fatalf("%d of %d are certain", all, len(s.Items))
	}
	if r := s.Result(b); r.Likely != nil || r.Left != 20 {
		t.Error("an estimate was made before the vouchers were tested")
	}
	answer(&s, map[int]float64{3: 1, 8: .5})
	r := s.Result(b)
	// Likely: (1 + 0.5) x 2,100. Upper: 2,100 x (3.00 + 1.75 x 1 + 1.55 x 0.5).
	if *r.Likely != money(3150) || math.Abs(r.Upper.Float()-2100*(2.9957+1.7481+1.5519*.5)) > 1 {
		t.Errorf("likely %s, upper %s", r.Likely, r.Upper)
	}
	if r.Wrong != 2 || r.Checks[0].No != 2 || r.Checks[0].Share != nil {
		t.Errorf("%+v", r)
	}
	again := s
	if err := again.Draw(b); err != nil {
		t.Fatal(err)
	}
	for i := range again.Items {
		if again.Items[i].Key != s.Items[i].Key {
			t.Fatal("the same seed gave other vouchers")
		}
	}

	q := Sample{ID: "q", Name: "Two", Method: "random", Project: "A", Count: 40, Above: 10000, Seed: 9, Checks: Checks}
	if err := q.Draw(b); err != nil || len(q.Items) != 41 {
		t.Fatal(err, len(q.Items))
	}
	answer(&q, map[int]float64{0: 1, 1: 1})
	r = q.Result(b)
	var v, e Money
	for _, i := range q.Items {
		if !i.All {
			v += i.Amount
			e += i.Error
		}
	}
	if want := float64(e) / float64(v) * 39900; math.Abs(r.Likely.Float()-want) > .01 || r.Upper != nil {
		t.Errorf("likely %s, want %.2f", r.Likely, want)
	}
	if *r.Checks[0].Share != 5 || math.Abs(*r.Checks[0].Upper-100*Upper(2, 40)) > 1e-9 {
		t.Errorf("%+v", r.Checks[0])
	}
	if q.Test(q.Items[0].Key, map[string]string{}, 0, "", true) == nil {
		t.Error("a voucher without answers was marked as tested")
	}
	if q.Test(q.Items[0].Key, q.Items[0].Is, 1e9, "", true) == nil {
		t.Error("more than the cost was not accepted")
	}
	// Every entry has a fair chance: over many draws the share of the money
	// follows the size of the entry.
	hit := map[string]int{}
	for seed := range 4000 {
		x := Sample{Name: "x", Method: "amount", Project: "A", Count: 11, Seed: uint64(seed + 1)}
		if err := x.Draw(b); err != nil {
			t.Fatal(err)
		}
		for _, i := range x.Items {
			hit[i.Key]++
		}
	}
	for _, p := range population(b, "A", "", "") {
		if p.Amount == money(50000) {
			if hit[p.Key] != 4000 {
				t.Error("the largest entry was not always drawn")
			}
			continue
		}
		want := 4000 * p.Amount.Float() / 3990
		if d := float64(hit[p.Key]) - want; math.Abs(d) > 5*math.Sqrt(want) {
			t.Errorf("%s was drawn %d times, want %.0f", p.Amount, hit[p.Key], want)
		}
	}
}

func bank(d time.Time, amt, bal float64, ref string) ledger.BankLine {
	b := money(bal)
	return ledger.BankLine{Date: d, Amount: money(amt), Ref: ref, File: "s.csv", Balance: &b}
}

func TestBank(t *testing.T) {
	in := &ledger.Txn{Type: "Deposit", Date: day(1, 2), Lines: []ledger.Line{{Account: "Bank", Kind: "bank", Amount: money(1000)}, {Account: "Grants", Kind: "income", Class: "A", Amount: -money(1000)}}}
	b := books(in, cost(day(1, 30), "10", "x", "Fuel", "A", 100), cost(day(2, 10), "11", "x", "Fuel", "A", 60), cost(day(2, 11), "12", "x", "Fuel", "A", 25))
	// Cheque 10 clears in February, 12 never, and a fee of 5 is not booked.
	b.Bank = []ledger.BankLine{bank(day(1, 2), 1000, 1500, ""), bank(day(2, 3), -100, 1400, "10"), bank(day(2, 12), -60, 1340, "11"), bank(day(2, 27), -5, 1335, "")}
	r := New().Bank(b, map[string]Money{"Bank": money(500)})
	if len(r) != 1 || r[0].Matched != 3 || len(r[0].OnlyBank) != 1 || len(r[0].OnlyBooks) != 1 || len(r[0].Files[0].Breaks) != 0 {
		t.Fatalf("%+v", r)
	}
	j, f := r[0].Months[0], r[0].Months[1]
	if *j.Bank != money(1500) || j.Out != money(-100) || j.Books != money(1400) || *j.Diff != 0 {
		t.Errorf("January %+v diff %s", j, j.Diff)
	}
	if *f.Bank != money(1335) || f.Out != money(-25) || f.In != money(-5) || f.Books != money(1315) || *f.Diff != 0 {
		t.Errorf("February %+v diff %s", f, f.Diff)
	}
	// Someone changes a printed amount: 160 left the bank, not 60.
	for i := 2; i < 4; i++ {
		v := *b.Bank[i].Balance - money(100)
		b.Bank[i].Balance = &v
	}
	r = New().Bank(b, map[string]Money{"Bank": money(500)})
	if k := r[0].Files[0].Breaks; len(k) != 1 || k[0].Want != money(1340) || k[0].Shown != money(1240) {
		t.Errorf("%+v", k)
	}
	if len(r[0].Steps) != 1 || r[0].Steps[0].To != money(-100) {
		t.Errorf("%+v", r[0].Steps)
	}
	// Newest line first gives the same result.
	for i, j := 0, len(b.Bank)-1; i < j; i, j = i+1, j-1 {
		b.Bank[i], b.Bank[j] = b.Bank[j], b.Bank[i]
	}
	if k := New().Bank(b, nil)[0].Files[0]; len(k.Breaks) != 1 || *k.Opening != money(500) || *k.Closing != money(1235) {
		t.Errorf("%+v", k)
	}
	// Without printed balances the user gives the opening balance.
	for i := range b.Bank {
		b.Bank[i].Balance = nil
	}
	d := New()
	if d.Bank(b, nil)[0].Months[0].Bank != nil {
		t.Error("a balance was made up")
	}
	o := 500.0
	d.Statements["s.csv"] = Statement{Opening: &o}
	if m := d.Bank(b, map[string]Money{"Bank": money(500)})[0].Months; *m[1].Bank != money(1335) || *m[1].Diff != 0 {
		t.Errorf("%+v", m)
	}
}

func TestClaim(t *testing.T) {
	b1, p1 := bill(day(1, 5), "1", "Sandpath", "A", 100)
	two := &ledger.Txn{Type: "Check", Date: day(2, 1), Num: "2", Name: "Shop", Lines: []ledger.Line{{Account: "Bank", Kind: "bank", Amount: -money(90)}, {Account: "Fuel", Kind: "expense", Class: "A", Amount: money(60)}, {Account: "Fuel", Kind: "expense", Class: "B", Amount: money(30)}}}
	loan := &ledger.Txn{Type: "Check", Date: day(3, 1), Num: "3", Name: "Director", Lines: []ledger.Line{{Account: "Bank", Kind: "bank", Amount: -money(500)}, {Account: "Staff Loans", Kind: "asset", Amount: money(500)}}}
	b := books(b1, p1, two, loan)
	key := map[string]string{}
	for _, x := range b.Txns {
		key[x.Num] = x.Key
	}
	d := New()
	d.Samples = []Sample{{ID: "s", Name: "One", Project: "A", Checks: Checks, Items: []Item{{Entry: Entry{Key: key["2"]}, Amount: money(60), Done: true, Error: money(40), Is: map[string]string{Checks[0]: "no"}}, {Entry: Entry{Key: key["1"]}, Amount: money(100), Done: true, Error: money(100), Is: map[string]string{}}}}}
	ls := []Loss{{"f1", "Shell company", money(100), []int{id(b, "P1")}}, {"f2", "Loan", money(500), []int{id(b, "3")}}, {"f3", "Cash", money(7), nil}}
	s := &finance.Setup{Projects: map[string]finance.Project{"A": {Lines: []finance.Line{{Name: "Travel", Accounts: []string{"Fuel"}}}}}}
	c := d.ClaimOf(b, ls, s, "RWF")
	if len(c.Rows) != 4 || c.Total != money(100+40+500+7) {
		t.Fatalf("%s %+v", c.Total, c.Rows)
	}
	for _, r := range c.Rows {
		switch r.Num {
		case "1":
			if r.Type != "Bill" || r.Amount != money(100) || !r.Shared || r.Project != "A" || r.Account != "Consultants" {
				t.Errorf("%+v", r)
			}
		case "2":
			if r.Project != "A" || r.Line != "Travel" || r.Amount != money(40) || r.Full != money(60) || r.Reason != Reasons[0] {
				t.Errorf("%+v", r)
			}
		case "3":
			if r.Account != "Staff Loans" || r.Project != None {
				t.Errorf("%+v", r)
			}
		}
	}
	amt := 10.0
	d.Claim[key["2"]+"|A|Fuel"] = Edit{Amount: &amt, Reason: Reasons[1]}
	d.Claim["f:f3"] = Edit{Out: true}
	d.Rates["A"] = Rate{"SEK", 10}
	d.Added = []string{key["2"]}
	c = d.ClaimOf(b, ls, s, "RWF")
	// 100 and 10 for A, 30 for B, 500 without a project.
	if c.Total != money(640) || len(c.ByDonor) != 3 || *c.ByDonor[0].Foreign != money(11) || c.ByDonor[0].Currency != "SEK" {
		t.Fatalf("%s %+v", c.Total, c.ByDonor)
	}
	var l, y Money
	for i := range c.ByLine {
		l += c.ByLine[i].Amount
	}
	for i := range c.ByYear {
		y += c.ByYear[i].Amount
	}
	if l != c.Total || y != c.Total {
		t.Errorf("the tables add up to %s and %s, not %s", l, y, c.Total)
	}
}
