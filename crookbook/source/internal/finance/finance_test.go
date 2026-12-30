package finance_test

import (
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"crookbook/internal/demo"
	"crookbook/internal/finance"
	"crookbook/internal/ledger"
)

func d(m, day int) time.Time { return time.Date(2026, time.Month(m), day, 0, 0, 0, 0, time.UTC) }

func tx(typ, name string, at time.Time, ls ...ledger.Line) *ledger.Txn {
	return &ledger.Txn{Type: typ, Name: name, Memo: "text", Num: "1", Date: at, Lines: ls}
}
func ln(acc, class string, amt int64) ledger.Line {
	return ledger.Line{Account: acc, Class: class, Amount: ledger.Money(amt * 100)}
}

// A year that can be worked out by hand. One grant of 1,200 and 120 of own
// income. Costs are 100 a month, of which 20 are rent. A laptop costs 60.
func small() *ledger.Books {
	b := ledger.New()
	b.Txns = append(b.Txns, tx("Deposit", "Donor", d(1, 2), ln("Bank", "", 1200), ln("Grant income", "Water", -1200)),
		tx("Deposit", "Members", d(1, 3), ln("Bank", "", 120), ln("Membership income", "", -120)),
		tx("Check", "Shop", d(2, 5), ln("Bank", "", -60), ln("1500 Equipment at cost", "Water", 60)),
		tx("General Journal", "", d(12, 31), ln("Depreciation", "", 30), ln("1590 Accumulated depreciation", "", -30)),
		tx("Bill", "Supplier", d(12, 20), ln("Accounts Payable", "", -50), ln("Training materials", "Water", 50)),
		tx("Check", "Anna", d(12, 1), ln("Bank", "", -40), ln("Staff Advances", "", 40)))
	for m := 1; m <= 12; m++ {
		b.Txns = append(b.Txns, tx("Check", "Anna", d(m, 25), ln("Bank", "", -80), ln("Salaries", "Water", 80)), tx("Check", "Landlord", d(m, 5), ln("Bank", "", -20), ln("Office rent", "", 20)))
	}
	b.Finish()
	return b
}

func get(l []finance.Rated, id string) finance.Rated {
	for _, r := range l {
		if r.ID == id {
			return r
		}
	}
	return finance.Rated{}
}

func TestASmallYearByHand(t *testing.T) {
	b, s := small(), finance.DefaultSetup()
	s.Projects = map[string]finance.Project{"Water": {Start: "2026-01-01", End: "2027-06-30", Lines: []finance.Line{{"Pay", 1000, []string{"Salaries"}}, {"Materials", 40, []string{"training materials"}}, {"Travel", 200, []string{"Travel"}}},
		Results: []finance.Outcome{{"People trained", 100, 50, ""}, {"Kits", 10, 5, "Materials"}}}}
	r := finance.Run(b, s, "RWF", 10, "", "")
	m := func(v int64) ledger.Money { return ledger.Money(v * 100) }
	eq := func(what string, got, want ledger.Money) {
		t.Helper()
		if got != want {
			t.Errorf("%s is %s, want %s", what, got, want)
		}
	}
	// Bank: 1200 + 120 - 60 - 40 - 1200 = 20. Equipment 60 - 30. Advance 40. Debt 50.
	eq("assets", r.TotalA, m(90))
	eq("debts", r.TotalD, m(50))
	eq("net assets", r.TotalN, m(40))
	// Grant: 1200 - 960 salaries - 60 laptop - 50 materials = 130 unspent.
	p := r.Projects[0]
	if len(r.Projects) != 1 || p.Name != "Water" || !p.Grant {
		t.Fatalf("projects %+v", r.Projects)
	}
	eq("spent", p.Spent, m(1070))
	eq("unspent", p.Balance, m(130))
	eq("free funds", r.Net[1].Amount, m(-90))
	y := r.Years[0]
	eq("income", y.In, m(1320))
	eq("costs", y.Out, m(960+240+50+30))
	if !y.Whole {
		t.Error("the year is whole")
	}
	// Months cost 100, December 150. Average (11 x 100 + 150) / 12 = 104.17.
	if math.Abs(r.Burn.Float()-104.17) > .02 {
		t.Error("a normal month costs", r.Burn)
	}
	for id, want := range map[string]string{"cash": "0.2 months weak", "current": "1.2 to 1 fair", "cover": "15% weak", "dependency": "91% of income weak", "own": "9% weak", "result": "Surplus of 3% good"} {
		if h := get(r.Health, id); h.Value+" "+h.Rating != want {
			t.Errorf("%s is %s %s, want %s. %s", id, h.Value, h.Rating, want, h.How)
		}
	}
	// Rent 240 and depreciation 30 of 1,280 are support.
	if h := get(r.Health, "support"); h.Value != "21%" {
		t.Error("support", h.Value, h.How)
	}
	// Budget 1,240. Time: 364 of 545 days. Pace of the last six months:
	// (5 x 80 + 130) / 6 = 88.33. Six months are left: about 1,070 + 525.
	eq("budget", p.Budget, m(1240))
	if math.Abs(p.Elapsed-66.8) > .2 || math.Abs(p.Used-86.3) > .1 || math.Abs(p.Pace.Float()-88.33) > .01 || math.Abs(p.Forecast.Float()-1595) > 8 || p.Rating != "weak" {
		t.Errorf("elapsed %.1f used %.1f pace %s forecast %s %s %s", p.Elapsed, p.Used, p.Pace, p.Forecast, p.Rating, p.Verdict)
	}
	got := map[string]string{}
	for _, l := range p.Lines {
		got[l.Name] = l.Rating + " " + l.Actual.String()
	}
	for n, w := range map[string]string{"Pay": "ok 960", "Materials": "over 50", "Travel": "low 0", "1500 Equipment at cost": "none 60"} {
		if got[n] != w {
			t.Errorf("line %s is %q, want %q", n, got[n], w)
		}
	}
	// 1,070 / 50 = 21.40 each, planned 12.40. Kits: 50 / 5 = 10, planned 4.
	if o := p.Results; o[0].Unit.String() != "21.40" || o[0].Plan.String() != "12.40" || o[0].Share != 50 || o[1].Unit != m(10) || o[1].Plan != m(4) {
		t.Errorf("results %+v", o)
	}
	if a := get(r.Scores, "advances"); a.Rating != "weak" || !strings.Contains(a.How, "Anna") {
		t.Error("the open advance", a.Value, a.How)
	}
	if c := get(r.Scores, "coded"); c.Value != "81%" { // 1,010 of 1,250
		t.Error("coded", c.Value, c.How)
	}
	if h := get(r.Scores, "duties2"); h.Value != "0% of months" {
		t.Error("tax and pension", h.Value, h.How)
	}
}

func TestCashAhead(t *testing.T) {
	s := finance.DefaultSetup()
	s.Expected = "2027-01-15; 500; Donor\n2027-03-01; 1 000"
	r := finance.Run(small(), s, "RWF", 60, "", "")
	// 20 left, 104.17 a month, 500 in January and 1,000 in March.
	want := []float64{20, 415.83, 311.67, 1207.5}
	for i, w := range want {
		if math.Abs(r.Ahead[i].Cash.Float()-w) > .1 {
			t.Errorf("month %s ends with %s, want %.2f", r.Ahead[i].Month, r.Ahead[i].Cash, w)
		}
	}
	if len(r.Ahead) != 13 || r.Dry != "" {
		t.Error(len(r.Ahead), r.Dry)
	}
	s.Expected = ""
	if r = finance.Run(small(), s, "RWF", 60, "", ""); r.Dry != "2027-01" {
		t.Error("the cash runs out in", r.Dry)
	}
	s.Expected = "soon; 5"
	if s.Check() == nil {
		t.Error("a line that cannot be read is accepted")
	}
}

func TestOpeningBalanceAndDate(t *testing.T) {
	s := finance.DefaultSetup()
	s.Opening, s.AsOf = 1000, "2026-06-30"
	r := finance.Run(small(), s, "RWF", 60, "", "")
	if r.TotalA.Float() != 1000+1320-60-600+60 || r.To != "2026-06-30" || len(r.Months) != 6 || r.Months[5].Cash.Float() != 1660 {
		t.Error(r.TotalA, r.To, r.Months)
	}
	s = finance.DefaultSetup()
	s.YearStart = 7
	r = finance.Run(small(), s, "RWF", 60, "", "")
	if len(r.Years) != 2 || r.Years[0].Name != "2025/26" || r.Years[1].Name != "2026/27" || r.Years[0].Whole || r.Years[0].In.Float() != 1320 {
		t.Errorf("%+v", r.Years)
	}
}

func TestBooksWithoutCodes(t *testing.T) {
	b := ledger.New()
	b.Txns = []*ledger.Txn{tx("Deposit", "D", d(1, 5), ln("Bank", "", 500), ln("Grant income", "", -500)), tx("Check", "S", d(2, 5), ln("Bank", "", -100), ln("Training", "", 100))}
	b.Finish()
	r := finance.Run(b, finance.DefaultSetup(), "USD", 60, "", "")
	if len(r.Projects) != 1 || r.Projects[0].Grant || r.Projects[0].Spent.Float() != 100 || get(r.Scores, "coded").Rating != "weak" {
		t.Errorf("%+v", r.Projects)
	}
	r = finance.Run(ledger.New(), finance.DefaultSetup(), "USD", 60, "", "")
	if len(r.Check) != 6 || len(r.Health) != 0 {
		t.Error("empty books")
	}
}

func TestReadBudget(t *testing.T) {
	ps := []string{"Water", "Food"}
	got, err := finance.ReadBudget([][][]string{{{"note"}}, {{"Budget 2026"}, {}, {"Project", "Budget line", "Accounts", "Budget", "Spent so far"}, {"Water", "Pay", "Salaries; Pension", "1,000", "9"}, {"water", "Rent", "", "200"}, {"Food", "Seeds", "Seeds", "50.5"}, {"", "Total", "", "1250"}, {"Food", "No amount yet", "", ""}}}, ps)
	if err != nil || len(got["Water"]) != 2 || got["Water"][0].Amount != 1000 || len(got["Water"][0].Accounts) != 2 || got["Food"][0].Amount != 50.5 || len(got["Food"]) != 1 {
		t.Errorf("%+v %v", got, err)
	}
	for _, bad := range [][][]string{{{"Project", "Budget line", "Budget"}, {"Fire", "Pay", "5"}}, {{"Project", "Budget line", "Budget"}, {"Water", "Pay", "much"}}, {{"a", "b"}}, {{"Project", "Budget line", "Budget"}}} {
		if _, err := finance.ReadBudget([][][]string{bad}, ps); err == nil {
			t.Error("accepted:", bad)
		} else {
			t.Log(err)
		}
	}
}

func TestChecklist(t *testing.T) {
	s := finance.DefaultSetup()
	s.Answers = map[string]finance.Answer{"p1": {Is: "yes"}, "p2": {Is: "partly"}, "c1": {Is: "no"}, "s1": {Is: "na"}, "s2": {Is: "yes"}, "s3": {Is: "yes"}}
	r := finance.Run(small(), s, "RWF", 60, "", "")
	if c := r.Check[0]; c.Score != 75 || c.Rating != "fair" || c.Answered != 2 {
		t.Errorf("%+v", c)
	}
	if r.Check[3].Rating != "unknown" || r.Check[5].Rating != "good" {
		t.Error(r.Check[3].Rating, r.Check[5].Rating)
	}
	found := false
	for _, a := range r.Advice() {
		found = found || a.ID == "c1" && a.Rating == "weak"
	}
	if !found {
		t.Error("no advice for a missing control")
	}
}

// Good books must come out well, and the words must stay neutral.
func TestDemoBooks(t *testing.T) {
	for _, plant := range []bool{false, true} {
		dir := t.TempDir()
		if _, err := demo.Generate(dir, plant); err != nil {
			t.Fatal(err)
		}
		b := ledger.New()
		fs, _ := os.ReadDir(dir)
		for _, f := range fs {
			if _, err := b.ReadFile(filepath.Join(dir, f.Name()), ""); err != nil {
				t.Fatal(err)
			}
		}
		b.Finish()
		r := finance.Run(b, finance.DefaultSetup(), "RWF", 60, "2025-01-01", "2026-05-31")
		t.Log(plant, r.Areas)
		if !plant && (r.Areas[0].Rating != "good" || r.Areas[1].Rating != "good") {
			t.Error("honest books are rated", r.Areas)
		}
		weak := 0
		for _, s := range append(r.Health, r.Scores...) {
			if s.Rating == "weak" {
				weak++
				t.Log(plant, s.Name, s.Value)
			}
			low := strings.ToLower(s.Name + s.How + s.Why + s.Improve + s.Good)
			for _, w := range []string{"fraud", "suspic", "corrupt", "crook", "steal"} {
				if strings.Contains(low, w) {
					t.Errorf("%s says %q", s.ID, w)
				}
			}
			if strings.Contains(low, "nan") && !strings.Contains(low, "finan") && !strings.Contains(low, "tenan") || strings.Contains(low, "%!") {
				t.Error("broken text:", s.How)
			}
		}
		if plant && weak < 6 {
			t.Error("books full of problems have only", weak, "weak points")
		}
	}
}
