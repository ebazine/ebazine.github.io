package verify

import (
	"math"
	"testing"

	"crookbook/internal/finance"
	"crookbook/internal/ledger"
)

func TestMonths(t *testing.T) {
	for in, want := range map[string]string{"2026-01": "2026-01", "01/2026": "2026-01", "January 2026": "2026-01", "Jan-26": "2026-01", "Payroll Feb 2026": "2026-02", "Août 2025": "2025-08", "45992": "2025-12", "31/12/2025": "2025-12", "2026-03-31": "2026-03", "Sheet1": "", "Summary": "", "Marketing 2026": "", "May": "", "MAY 2026": "2026-05", "déc. 2025": "2025-12"} {
		if m, _ := month(in); m != want {
			t.Errorf("%q gives %q, want %q", in, m, want)
		}
	}
	pay := func(y, m, d int, memo string) string {
		x := cost(day(1, 1), "", "x", "Salaries", "A", 1)
		x.Date, x.Memo = x.Date.AddDate(y-2026, m-1, d-1), memo
		return PayMonth(x)
	}
	for _, c := range []struct{ got, want string }{{pay(2026, 3, 25, "Net salary"), "2026-03"}, {pay(2026, 3, 5, "Net salary"), "2026-02"}, {pay(2026, 3, 25, "PAYE February 2026"), "2026-02"}, {pay(2026, 1, 14, "Salary December"), "2025-12"}, {pay(2026, 1, 5, ""), "2025-12"}, {pay(2026, 6, 25, "may include bonus"), "2026-06"}} {
		if c.got != c.want {
			t.Errorf("%s, want %s", c.got, c.want)
		}
	}
}

// Worked by hand: tax on 500,000 is 4,000 + 20,000 + 90,000 = 114,000. Pension
// and maternity take 6.3 percent, 31,500. Of the 354,500 left, health
// insurance takes 0.5 percent, 1,772.50.
func TestPayRules(t *testing.T) {
	rs := Rwanda()
	if err := CheckRules(rs); err != nil {
		t.Fatal(err)
	}
	tax, staff, emp := rs[0].Pay(money(500_000), 0)
	if tax != money(114_000) || staff != money(33_272.5) || emp != money(41_500) {
		t.Errorf("%s %s %s", tax, staff, emp)
	}
	for g, want := range map[float64]float64{50_000: 0, 60_000: 0, 100_000: 4_000, 200_000: 24_000} {
		if x, _, _ := rs[0].Pay(money(g), 0); x != money(want) {
			t.Errorf("tax on %v is %s", g, x)
		}
	}
	// A contribution taken off before tax, on basic pay.
	r := RuleSet{From: "2025-01", Bands: []Band{{0, 10}}, Parts: []Part{{Name: "Pension", Base: "basic", Staff: 5, Employer: 8, Before: true}}}
	if a, b, c := r.Pay(money(1000), money(800)); a != money(96) || b != money(40) || c != money(64) {
		t.Errorf("%s %s %s", a, b, c)
	}
	p := &Payroll{Rules: rs}
	if p.rule("2024-12") != nil || p.rule("2026-12").Parts[0].Staff != 6 || p.rule("2027-01").Parts[0].Staff != 7 {
		t.Error("the wrong rules apply")
	}
	rs[1].From = "2025-01"
	if CheckRules(rs) == nil || CheckRules([]RuleSet{{From: "2025-01", Bands: []Band{{100, 1}, {50, 2}}}}) == nil {
		t.Error("bad rules were accepted")
	}
}

var register = [][]string{{"Tamarind"}, {"Payroll for January 2026"}, {},
	{"No.", "Employee name", "Basic salary", "Gross salary", "PAYE", "Pension 5%", "Advances", "Net pay", "Employer pension"},
	{"1", "Underhill Alice", "900", "1,000", "200", "50", "", "750", "50"},
	{"2", "Boris Halloran", "2000", "2,000", "300", "100", "100", "1,500", "100"},
	{"3", "Nadia Quill", "400", "400", "80", "20", "", "350", "20"},
	{"", "TOTAL", "3300", "3,400", "580", "170", "100", "2,600", "170"}, {}, {"", "Prepared by", ""}}

func paycheck(m, d int, name, class string, amt float64) *ledger.Txn {
	x := cost(day(m, d), "", name, "Salaries", class, amt)
	x.Type, x.Memo = "Paycheck", "Net salary"
	return x
}

func TestRegister(t *testing.T) {
	names, sheets := []string{"Sheet1"}, [][][]string{register}
	c, err := GuessPay(names, sheets)
	if err != nil || c.Head != 4 || c.Month != "2026-01" || c.Cols["name"][0] != 1 || c.Cols["gross"][0] != 3 || c.Cols["net"][0] != 7 || c.Cols["employer"][0] != 8 || c.Cols["contrib"][0] != 5 || c.Cols["other"][0] != 6 {
		t.Fatalf("%+v %v", c, err)
	}
	ls, skip := PickPay(names, sheets, c)
	if len(ls) != 3 || skip != 0 || ls[1].Net != money(1500) || ls[1].Other != money(100) || ls[1].Row != 6 {
		t.Fatalf("%+v", ls)
	}
	b := books(paycheck(1, 25, "Alice Underhill", "A", 750), paycheck(1, 25, "Boris Halloran", "A", 1500), paycheck(2, 3, "Boris Halloran", "B", 1500), paycheck(1, 26, "Henri Bisset", "B", 600), paycheck(2, 25, "Alice Underhill", "A", 750), cost(day(1, 15), "9", "Revenue Authority", "Payroll Taxes", "A", 580))
	p := &Payroll{Rules: []RuleSet{{From: "2025-01", Bands: []Band{{0, 20}}, Parts: []Part{{Name: "Pension", Base: "gross", Staff: 5, Employer: 5}}}}, Files: []PayFile{{ID: "f", Name: "Jan", Layout: c, Rows: ls}}}
	p.fill()
	r := p.Of(b)
	if r.People != 3 || r.Lines != 3 || !r.Named {
		t.Fatalf("%+v", r)
	}
	// Boris: tax 300 instead of 400. Nadia: 400 - 80 - 20 is 300, not 350.
	if len(r.Faults) != 2 || r.Faults[0].What != "tax" || r.Faults[0].Diff != money(-100) || r.Faults[1].What != "net" || r.Faults[1].Diff != money(50) {
		t.Errorf("%+v", r.Faults)
	}
	// Alice agrees. Boris was paid twice for January, on 25 January and
	// 3 February. Henri is not on the register, Nadia not in the books.
	if r.Same != 1 || len(r.Paid) != 3 {
		t.Fatalf("%d %+v", r.Same, r.Paid)
	}
	if q := r.Paid[0]; q.Name != "Boris Halloran" || q.Diff != money(1500) || q.Double != 2 || q.In != "both" {
		t.Errorf("%+v", q)
	}
	if q := r.Paid[1]; q.In != "books" || q.Books != money(600) {
		t.Errorf("%+v", q)
	}
	if q := r.Paid[2]; q.In != "register" || q.Diff != money(-350) {
		t.Errorf("%+v", q)
	}
	// Register 3,400 + 170. Books 750 + 1,500 + 1,500 + 600 + 580.
	if len(r.Costs) != 1 || r.Costs[0].Register != money(3570) || r.Costs[0].Books != money(4930) {
		t.Errorf("%+v", r.Costs)
	}
	if len(r.Names) != 1 || r.Names[0].Name != "Nadia Quill" {
		t.Errorf("%+v", r.Names)
	}
	// The user says that Nadia is Henri.
	p.Names[ledger.Norm("Nadia Quill")] = "Henri Bisset"
	if r = p.Of(b); len(r.Paid) != 2 || r.Paid[1].In != "both" || r.Paid[1].Diff != money(250) || len(r.Names) != 0 {
		t.Errorf("%+v", r.Paid)
	}
	// Books that hold one salary entry for everybody.
	j := &ledger.Txn{Type: "General Journal", Date: day(1, 28), Lines: []ledger.Line{{Account: "Salaries", Kind: "expense", Class: "A", Amount: money(3400)}, {Account: "Bank", Kind: "bank", Amount: -money(3400)}}}
	if r = p.Of(books(j)); r.Named || len(r.Paid) != 0 || r.Costs[0].Books != money(3400) {
		t.Errorf("%+v", r)
	}
	// A month on each sheet.
	c, err = GuessPay([]string{"Jan 2026", "Feb 2026"}, [][][]string{register[3:], register[3:]})
	if ls, _ := PickPay([]string{"Jan 2026", "Feb 2026"}, [][][]string{register[3:], register[3:]}, c); err != nil || len(ls) != 6 || ls[5].Month != "2026-02" {
		t.Errorf("%+v %+v", c, ls)
	}
}

func TestTimeRecords(t *testing.T) {
	wide := [][]string{{"Timesheet summary, % of time"}, {"Staff", "Month", "A", "B", "Total"}, {"Alice Underhill", "Jan 2026", "0.6", "0.4", "1"}, {"Boris Halloran", "Jan 2026", "1", "", "1"}, {"Boris Halloran", "Feb 2026", "0.5", "", "0.5"}}
	c, unit, err := GuessTime([]string{"S"}, [][][]string{wide})
	if err != nil || unit != "percent" || len(c.Cols["wide"]) != 2 || c.Month != "column" {
		t.Fatalf("%+v %s %v", c, unit, err)
	}
	ls, _ := PickTime([]string{"S"}, [][][]string{wide}, c, unit)
	if len(ls) != 4 || ls[0].Value != 60 || ls[1].Project != "B" {
		t.Fatalf("%+v", ls)
	}
	long := [][]string{{"Employee", "Date", "Project", "Hours"}, {"Boris Halloran", "05/01/2026", "Harbour", "8"}, {"", "06/01/2026", "Harbour", "10"}, {"Boris Halloran", "06/01/2026", "A", "15"}, {"Boris Halloran", "07/01/2026", "Harbour", "62"}}
	d, u2, err := GuessTime([]string{"S"}, [][][]string{long})
	if err != nil || u2 != "hours" || len(d.Cols["value"]) != 1 {
		t.Fatalf("%+v %s %v", d, u2, err)
	}
	l2, _ := PickTime([]string{"S"}, [][][]string{long}, d, u2)
	if len(l2) != 4 || l2[1].Name != "Boris Halloran" || l2[1].Day != "2026-01-06" {
		t.Fatalf("%+v", l2)
	}
	b := books(paycheck(1, 25, "Alice Underhill", "A", 1000), paycheck(1, 25, "Boris Halloran", "A", 1000), paycheck(2, 25, "Boris Halloran", "A", 1000), paycheck(2, 25, "Alice Underhill", "B", 400), paycheck(4, 25, "Alice Underhill", "A", 1000))
	// Boris worked 95 hours for Harbour and A in January, of 160 a month.
	p := &Payroll{Hours: 160, Times: []TimeFile{{ID: "1", Name: "Main", Kind: "time", Unit: "percent", Rows: ls}, {ID: "2", Name: "Harbour", Kind: "time", Unit: "hours", Rows: l2}, {ID: "3", Name: "Budget", Kind: "plan", Unit: "percent", From: "2026-01", To: "2026-03", Rows: []TimeLine{{Name: "Alice Underhill", Project: "A", Value: 70}, {Name: "Alice Underhill", Project: "B", Value: 50}}}}}
	p.fill()
	r := p.Of(b)
	over := map[string]float64{}
	for _, l := range r.Loads {
		if l.Over {
			over[l.Kind+l.Name+l.Month] = l.Total
		}
	}
	if len(over) != 4 || math.Abs(over["timeBoris Halloran2026-01"]-159.375) > 1e-9 || over["planAlice Underhill2026-02"] != 120 {
		t.Errorf("%+v", over)
	}
	// 25 hours on 6 January and 62 on the 7th.
	if len(r.Days) != 2 || r.Days[0].Total != 25 || r.Days[1].Total != 62 {
		t.Errorf("%+v", r.Days)
	}
	got := map[string]ChargeR{}
	for _, q := range r.Charges {
		got[q.Name[:1]+q.Month+q.Project] = q
	}
	// Alice: 60 percent on A supports 600 of 1,000. February has records for
	// others but none for her. April has none for anybody.
	if q := got["A2026-01A"]; q.Backed != money(600) || q.Over != money(400) || q.Missing {
		t.Errorf("%+v", q)
	}
	if q := got["A2026-02B"]; !q.Missing || q.Over != money(400) {
		t.Errorf("%+v", q)
	}
	// Boris: A has 109.375 of 159.375, so 686.27 is supported.
	if q := got["B2026-01A"]; q.Backed != money(686.27) || q.Over != money(313.73) {
		t.Errorf("%+v", q)
	}
	// In February he recorded half his time. The other half supports nothing.
	if q := got["B2026-02A"]; q.Backed != money(500) {
		t.Errorf("%+v", q)
	}
	if len(got) != 4 || r.Over != money(400+313.73+500) || r.NoTime != money(400) {
		t.Errorf("%d %s %s", len(got), r.Over, r.NoTime)
	}
	if len(r.Labels) != 3 {
		t.Errorf("%+v", r.Labels)
	}
	// Salary that is not accepted goes into the claim, once.
	v := New()
	v.Payroll = p
	p.Reject[got["A2026-01A"].Key] = true
	p.Reject[got["A2026-02B"].Key] = true
	cm := v.ClaimOf(b, []Loss{{"f", "x", money(100), []int{got["A2026-01A"].Txns[0]}}}, &finance.Setup{}, "RWF")
	if len(cm.Rows) != 2 || cm.Total != money(800) || cm.Rows[0].Reason != NoTimeReason || !cm.Rows[0].Shared {
		t.Errorf("%s %+v", cm.Total, cm.Rows)
	}
	// Hours without the length of a month cannot be judged.
	p.Hours = 0
	if r = p.Of(b); r.Need == "" {
		t.Error("the program guessed how long a month is")
	}
	for _, l := range r.Loads {
		if l.Over {
			t.Errorf("%+v", l)
		}
	}
	// A date that stands for a month is not a day.
	one := [][]string{{"Name", "Month", "Project", "Hours"}, {"Alice Underhill", "46023", "A", "160"}, {"Alice Underhill", "46054", "A", "160"}}
	c, unit, _ = GuessTime([]string{"S"}, [][][]string{one})
	if ls, _ = PickTime([]string{"S"}, [][][]string{one}, c, unit); len(ls) != 2 || ls[0].Day != "" || ls[0].Month != "2026-01" {
		t.Errorf("%+v", ls)
	}
}

func TestPayHeads(t *testing.T) {
	h := []string{"Employee No", "Employee name", "Bank account", "Date", "Basic", "Transport", "Taxable pay", "Gross pay", "Employee pension 6%", "Employer pension 6%", "Employee maternity", "PAYE", "Staff loan", "Net pay"}
	c, err := GuessPay([]string{"S"}, [][][]string{{h, {"1", "A B"}}})
	want := map[string]int{"name": 1, "month": 3, "basic": 4, "gross": 7, "employer": 9, "tax": 11, "other": 12, "net": 13, "contrib": 8}
	for k, v := range want {
		if err != nil || len(c.Cols[k]) == 0 || c.Cols[k][0] != v {
			t.Errorf("%s: %v, want %d", k, c.Cols[k], v)
		}
	}
	if len(c.Cols["contrib"]) != 2 {
		t.Error(c.Cols)
	}
}
