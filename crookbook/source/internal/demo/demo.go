// Package demo invents a partner's books, laid out like QuickBooks exports, so
// the program can be tried and tested. No real organisation or person is used.
package demo

import (
	"encoding/csv"
	"fmt"
	"math"
	"math/rand/v2"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"crookbook/internal/ledger"
	"crookbook/internal/report"
)

type line struct {
	acc, class, memo string
	amt              float64
	name             string
}
type txn struct {
	typ, num, name, memo string
	date                 time.Time
	lines                []line
	entered              time.Time
	user                 string
	extra                []ver  // later versions
	gone                 bool   // deleted: only in the audit trail
	noBank               bool   // never reached the bank
	pays                 *txn   // the bill that a payment settles
	bankText             string // what the bank wrote, when it differs
}

type vend struct {
	name, acc, tin, phone, addr, bank string
	mean                              float64
}
type emp struct {
	name, phone, bank string
	pay               float64
}

// model is the invented partner before it is written in any format.
type model struct {
	ts             []*txn
	vs             []vend
	es             []emp
	extraV, extraE [][]string
	bankExtra      [][]string
	exp            Expect
	sent           []string // what the donor says it paid
	r              *rand.Rand
}
type ver struct {
	at                      time.Time
	user, state, name, memo string
	date                    time.Time
	amt                     float64
}

const (
	bank  = "1010 · Main Bank"
	petty = "1050 · Petty Cash"
	undep = "1020 · Undeposited Funds"
	equip = "1500 · Office Equipment"
	ap    = "2000 · Accounts Payable"
	adv   = "1300 · Staff Advances"
)

// Expect maps a test to text that must appear in one of its findings.
type Expect map[string]string

func d(y, m, dd int) time.Time { return time.Date(y, time.Month(m), dd, 0, 0, 0, 0, time.UTC) }

func work(t time.Time) time.Time {
	for t.Weekday() == 0 || t.Weekday() == 6 || (t.Month() == 1 && t.Day() <= 2) || (t.Month() == 12 && t.Day() >= 25 && t.Day() <= 26) || (t.Month() == 7 && (t.Day() == 1 || t.Day() == 4)) || (t.Month() == 5 && t.Day() == 1) || (t.Month() == 4 && t.Day() == 7) {
		t = t.AddDate(0, 0, 1)
	}
	return t
}

// Seed varies the invented amounts. The delivered demo uses 7.
var Seed uint64 = 7

func build(plant bool) *model {
	r := rand.New(rand.NewPCG(2026, Seed))
	exp := Expect{}
	vs := []vend{
		{"Larkspur Office Supplies Ltd", "6100 · Office Supplies", "102345671", "0555300101", "OT 4 Ave 12 Old Town", "4401234567", 180e3},
		{"Ridgeway Transport Coop", "6200 · Transport", "102345672", "0555300102", "NW 11 Ave 88 North Ward", "4401234568", 240e3},
		{"Marula Conference Hotel", "6300 · Workshops and Training", "102345673", "0555300103", "SW 15 Rd 7 South Ward", "4401234569", 900e3},
		{"Papyrus Print House", "6400 · Printing", "102345674", "0555300104", "OT 2 St 45 Old Town", "4401234570", 320e3},
		{"Weaver Internet Services", "6500 · Communication", "102345675", "0555300105", "NW 7 Ave 3 North Ward", "4401234571", 150e3},
		{"Acacia Fuel Station", "6250 · Fuel", "102345676", "0555300106", "RN 3 km 12 Station Road", "4401234572", 130e3},
		{"Heron Security Services", "6600 · Security", "102345677", "0555300107", "NW 9 Ave 21 North Ward", "4401234573", 260e3},
		{"Baobab Consulting Group", "6700 · Consultancy", "102345678", "0555300108", "OT 78 St 5 Old Town", "4401234574", 1.6e6},
		{"Tilapia Catering Services", "6300 · Workshops and Training", "102345679", "0555300109", "Avenue 14 no 9 Lakeshore", "4401234575", 280e3},
		{"Ibis Hardware Store", "6100 · Office Supplies", "102345680", "0555300110", "NG 155 St 2 Northgate", "4401234576", 95e3},
		{"Sorghum Translation Bureau", "6700 · Consultancy", "102345681", "0555300111", "SG 20 St 8 Southgate", "4401234577", 210e3},
		{"Kite Filling Station", "6250 · Fuel", "102345682", "0555300112", "NW 17 Ave 60 North Ward", "4401234578", 140e3},
	}
	es := []emp{{"Alice Underhill", "0555111001", "7700000001", 1.25e6}, {"Boris Halloran", "0555111002", "7700000002", 980e3}, {"Claire Ingram", "0555111003", "7700000003", 860e3}, {"David Munro", "0555111004", "7700000004", 740e3}, {"Esther Kaye", "0555111005", "7700000005", 690e3}, {"Felix Norland", "0555111006", "7700000006", 540e3}}
	users := []string{"Claire I", "Boris H"}
	var ts []*txn
	inv := map[string]int{}
	at := func(t time.Time, days int) time.Time {
		return work(t.AddDate(0, 0, days)).Add(time.Duration(8*60+r.IntN(8*60))*time.Minute + time.Duration(r.IntN(60))*time.Second)
	}
	add := func(t *txn) *txn {
		if t.entered.IsZero() {
			t.entered = at(t.date, r.IntN(3))
		}
		if t.user == "" {
			t.user = users[r.IntN(2)]
		}
		ts = append(ts, t)
		return t
	}
	chq := 1200
	type pend struct {
		when time.Time
		name string
		amt  float64
		bill *txn
	}
	var due []pend
	bill := func(v, acc, num, memo, class string, when time.Time, amt float64) *txn {
		t := add(&txn{typ: "Bill", num: num, name: v, memo: memo, date: when, lines: []line{{ap, "", memo, -amt, v}, {acc, class, memo, amt, v}}})
		due = append(due, pend{work(when.AddDate(0, 0, 5+r.IntN(12))), v, amt, t})
		return t
	}
	classes := []string{"Aurora Fund", "Meridian Fund"}
	var sent []string
	cheque := func(name, acc, memo, class string, when time.Time, amt float64) *txn {
		return add(&txn{typ: "Check", name: name, memo: memo, date: when, lines: []line{{bank, "", memo, -amt, name}, {acc, class, memo, amt, name}}})
	}
	start := d(2025, 1, 1)
	for m := 0; m < 18; m++ {
		m0 := start.AddDate(0, m, 0)
		if m%3 == 0 {
			for i, c := range classes {
				amt := []float64{54e6, 44e6}[i] + float64(r.IntN(9))*5e5 + 417e3
				when := work(m0.AddDate(0, 0, 3+i))
				if m == 0 {
					amt += 22e6
				}
				if c == "Aurora Fund" { // sent in Swedish kronor, booked after a normal exchange margin
					const rate = 145.2
					sent = append(sent, fmt.Sprintf("%s; %.0f; SEK; %g", work(when.AddDate(0, 0, -4)).Format("2006-01-02"), amt*1.008/rate, rate))
				}
				if plant && c == "Aurora Fund" && m == 9 { // a tenth of the money is lost at the exchange
					amt = math.Round(amt * .9)
					exp["grant-receipt"] = "10.7% is missing"
				}
				if plant && c == "Meridian Fund" && (m == 9 || m == 12) {
					continue // arrived late: the other donor paid in the meantime
				}
				add(&txn{typ: "Deposit", num: "", name: c + " grant account", memo: "Grant instalment", date: when, lines: []line{{bank, "", "Grant instalment", amt, ""}, {"4000 · Grant Income", c, "Grant instalment", -amt, c + " grant account"}}})
			}
		}
		for _, v := range vs {
			for range 1 + r.IntN(3) {
				amt := math.Round(v.mean*math.Exp(r.NormFloat64()*.75)/10) * 10
				inv[v.name] += 7 + r.IntN(60)
				bill(v.name, v.acc, fmt.Sprintf("INV-%d", 3000+inv[v.name]), "Services "+m0.Format("January 2006"), classes[r.IntN(2)], work(m0.AddDate(0, 0, r.IntN(25))), amt)
			}
		}
		pay := work(m0.AddDate(0, 0, 24))
		for _, e := range es {
			if plant && (m == 6 || m == 10) && (e.name == "Esther Kaye" || e.name == "Felix Norland") {
				exp["pay-dates"] = "Salaries came late for 2 people"
				continue
			}
			if plant && e.name == "Felix Norland" && m >= 13 {
				e.pay = 780e3
				exp["salary-jump"] = "rose 44% in February 2026"
			}
			add(&txn{typ: "Paycheck", num: "", name: e.name, memo: "Net salary " + m0.Format("January 2006"), date: pay, lines: []line{{bank, "", "Net salary", -e.pay, e.name}, {"6000 · Salaries", classes[r.IntN(2)], "Net salary", e.pay, e.name}}})
		}
		fee := 4200 + float64(r.IntN(900))
		add(&txn{typ: "Check", num: "", name: "Hillside Bank", memo: "Monthly bank charges", date: work(m0.AddDate(0, 0, 27)), lines: []line{{bank, "", "Bank charges", -fee, ""}, {"6900 · Bank Charges", "Aurora Fund", "Bank charges", fee, ""}}})
		dep := math.Round((1.1e6+r.Float64()*8e5)/100) * 100
		add(&txn{typ: "General Journal", num: fmt.Sprintf("GJ-%03d", 101+m), memo: "Monthly depreciation", date: work(m0.AddDate(0, 0, 26)), lines: []line{{"6950 · Depreciation", "Aurora Fund", "Monthly depreciation", dep, ""}, {"1590 · Accumulated Depreciation", "", "Monthly depreciation", -dep, ""}}})
		// Taxes, pension, cash box, field visits and staff refunds of a normal month.
		due15 := work(m0.AddDate(0, 0, 13))
		cheque("National Revenue Authority", "6010 · Payroll Taxes", "PAYE "+m0.Format("January 2006"), classes[m%2], due15, 1_412_600)
		if plant && m >= 11 {
			exp["statutory"] = "No payment of pension and social security for"
		} else {
			cheque("Social Security Board", "6020 · Pension Contributions", "RSSB "+m0.Format("January 2006"), classes[m%2], due15, 706_300)
		}
		add(&txn{typ: "Check", name: "Petty cash", memo: "Cash box top-up", date: work(m0.AddDate(0, 0, 1)), lines: []line{{bank, "", "Cash box top-up", -200e3, "Petty cash"}, {petty, "", "Cash box top-up", 200e3, "Petty cash"}}})
		for i := range 3 {
			a := math.Round((15e3+r.Float64()*45e3)/10) * 10
			add(&txn{typ: "Check", num: fmt.Sprintf("PC-%03d", 100+m*3+i), name: "Corner Market", memo: []string{"Tea and water", "Cleaning materials", "Moto transport"}[i], date: work(m0.AddDate(0, 0, 5+i*8)), lines: []line{{petty, "", "Petty cash", -a, ""}, {"6800 · Other Costs", classes[r.IntN(2)], "Petty cash", a, ""}}})
		}
		for i := range 3 {
			e := es[(m+i*2)%len(es)]
			cheque(e.name, "6350 · Travel and Per Diem", "Per diem field visit "+[]string{"north", "coast", "valley"}[m%3], classes[m%2], work(m0.AddDate(0, 0, 8)), 90e3)
		}
		if m%5 == 2 {
			bill("Weaver Internet Services", equip, fmt.Sprintf("INV-%d", 8100+m), "Laptops and router, asset register updated", "Meridian Fund", work(m0.AddDate(0, 0, 11)), 1_745_800+float64(m)*10_370)
		}
		// One advance, settled within weeks.
		e := es[m%len(es)]
		a := math.Round((150e3+r.Float64()*250e3)/10) * 10
		add(&txn{typ: "Check", num: "ADV", name: e.name, memo: "Field visit advance", date: work(m0.AddDate(0, 0, 2)), lines: []line{{bank, "", "Field visit advance", -a, e.name}, {adv, "", "Field visit advance", a, e.name}}})
		add(&txn{typ: "General Journal", num: fmt.Sprintf("ADV-%03d", 1+m), name: e.name, memo: "Field visit report approved", date: work(m0.AddDate(0, 0, 18)), lines: []line{{"6200 · Transport", "Meridian Fund", "Field visit report approved", a, e.name}, {adv, "", "Field visit report approved", -a, e.name}}})
	}
	extraV := [][]string{
		{"National Revenue Authority", "100000001", "3004", "NW 4 Ave 8 Hilltop", "1000000001"},
		{"Social Security Board", "100000002", "4044", "OT 3 Rd 6 Old Town", "1000000002"},
		{"Corner Market", "102345690", "0555300120", "NW 5 St 1 Mill Lane", ""},
	}
	var extraE [][]string
	var bankExtra [][]string
	if plant {
		sup, trn, con, prt := "6100 · Office Supplies", "6300 · Workshops and Training", "6700 · Consultancy", "6400 · Printing"
		// Same invoice twice with a different style of number.
		bill("Papyrus Print House", prt, "INV-8841", "Annual report printing", "Aurora Fund", d(2025, 9, 9), 1_486_350)
		bill("Papyrus Print House", prt, "INV 08841", "Printing annual report", "Aurora Fund", d(2025, 10, 21), 1_486_350)
		exp["dup-invoice"] = "Papyrus Print House"
		bill("Marula Conference Hotel", trn, "INV-7120", "Training venue", "Aurora Fund", d(2025, 11, 5), 2_318_700)
		bill("Marula Conference Hotel", trn, "INV-7120", "Training venue", "Meridian Fund", d(2025, 11, 27), 2_318_700)
		exp["double-fund"] = "Marula Conference Hotel"
		bill("Ibis Hardware Store", sup, "INV-5530", "Water tanks", "Meridian Fund", d(2025, 6, 3), 1_275_400)
		bill("Tilapia Catering Services", trn, "INV-5530", "Water tanks", "Meridian Fund", d(2025, 6, 17), 1_275_400)
		exp["cross-vendor"] = "Ibis Hardware Store"
		bill("Larkspur Office Supplies Ltd", sup, "INV-9001", "Toner", "Aurora Fund", d(2026, 2, 3), 412_360)
		bill("Larkspur Office Supplies Ltd", sup, "INV-9044", "Toner", "Aurora Fund", d(2026, 2, 9), 412_360)
		exp["dup-payment"] = "Larkspur Office Supplies"
		// A shell supplier: numbers in sequence, just under the limit, staff bank account.
		for i := range 7 {
			inz := bill("Sandpath Business Solutions", con, fmt.Sprintf("%03d", 11+i), "Capacity building support", "Aurora Fund", work(d(2025, 7+i, 0).AddDate(0, 0, 12)), []float64{4_850_000, 4_920_000, 4_780_000, 4_900_000, 4_950_000, 4_870_000, 4_990_000}[i])
			inz.user, due[len(due)-1].when = "Boris H", work(inz.date.AddDate(0, 0, 1))
		}
		exp["user-vendor"], exp["rush-pay"] = "Sandpath", "Sandpath Business Solutions is paid within 1 day"
		extraV = append(extraV, []string{"Sandpath Business Solutions", "", "0555999555", "", "7700000003"})
		exp["seq-invoice"], exp["vendor-staff"], exp["below-limit"], exp["round"] = "Sandpath", "Sandpath", "Sandpath", "Sandpath"
		for i, a := range []float64{1_930_200, 1_875_500, 1_960_800} {
			bill("Ridgeway Transport Coop", "6200 · Transport", fmt.Sprintf("INV-88%02d", 10+i*9), "Vehicle hire", "Meridian Fund", d(2026, 3, 10+i), a)
		}
		exp["split"] = "Ridgeway Transport"
		bill("Ibis Hardwear Store", sup, "INV-6120", "Tools", "Aurora Fund", d(2025, 8, 14), 640_210)
		extraV = append(extraV, []string{"Ibis Hardwear Store", "", "", "", ""})
		exp["similar-vendor"], exp["bare-vendor"] = "Hardwear", "Hardwear"
		bill("Moonrise Events Ltd", trn, "INV-77", "Closing ceremony", "Meridian Fund", d(2025, 12, 12), 14_720_300)
		exp["one-time"], exp["unlisted"] = "Moonrise", "Moonrise"
		bill("Ibis Hardware Store", sup, "INV-7301", "Repairs", "Meridian Fund", d(2026, 1, 20), 16_540_000)
		exp["size-jump"] = "Ibis Hardware Store"
		extraV = append(extraV, []string{"Fernhill Supplies", "102345699", "0555300199", "NW 201 St 4 North Ward", "4401234567"})
		bill("Fernhill Supplies", sup, "INV-410", "Stationery", "Aurora Fund", d(2025, 5, 13), 388_450)
		exp["vendor-vendor"] = "Fernhill"
		extraV = append(extraV, []string{"Munro David Services", "102345698", "0555300198", "NW 203 St 9 North Ward", "4401239998"})
		bill("Munro David Services", con, "INV-23", "Data entry", "Aurora Fund", d(2025, 10, 7), 890_600)
		exp["staff-vendor"] = "David Munro"
		add(&txn{typ: "Check", num: "1998", name: "J. Karlow", memo: "Facilitation fee for permit", date: d(2025, 9, 18), lines: []line{{bank, "", "Facilitation fee for permit", -750e3, ""}, {"6800 · Other Costs", "Aurora Fund", "Facilitation fee for permit", 750e3, ""}}})
		exp["words"] = "Facilitation"
		add(&txn{typ: "Check", num: "PC-44", name: "Cash", memo: "", date: d(2025, 11, 14), lines: []line{{petty, "", "", -2.4e6, ""}, {"6800 · Other Costs", "Meridian Fund", "", 2.4e6, ""}}})
		exp["cash-large"], exp["no-payee"] = "2,400,000", "2,400,000"
		add(&txn{typ: "Check", num: "ADV", name: "Felix Norland", memo: "Advance for survey", date: d(2025, 12, 3), lines: []line{{bank, "", "Advance for survey", -3.85e6, "Felix Norland"}, {adv, "", "Advance for survey", 3.85e6, "Felix Norland"}}})
		exp["advances"] = "Felix Norland"
		extraE = append(extraE, []string{"Grace Mundy", "0555111007", "7700000006"})
		exp["staff-shared"] = "Grace Mundy"
		for m := 0; m < 5; m++ {
			add(&txn{typ: "Paycheck", name: "Henri Bisset", memo: "Net salary", date: work(d(2025, 8+m, 25)), lines: []line{{bank, "", "Net salary", -610e3, ""}, {"6000 · Salaries", "Meridian Fund", "Net salary", 610e3, ""}}})
		}
		exp["salary-unlisted"] = "Henri Bisset"
		add(&txn{typ: "Paycheck", name: "Boris Halloran", memo: "Net salary March", date: d(2026, 3, 30), lines: []line{{bank, "", "Net salary", -980e3, ""}, {"6000 · Salaries", "Meridian Fund", "Net salary", 980e3, ""}}})
		exp["salary-twice"] = "Boris Halloran"
		add(&txn{typ: "General Journal", num: "GJ-900", memo: "", date: d(2025, 12, 30), lines: []line{{"6800 · Other Costs", "Aurora Fund", "", 5.6e6, ""}, {bank, "", "", -5.6e6, ""}}})
		exp["je-bank"], exp["je-blank"] = "GJ-900", "no explanation"
		add(&txn{typ: "General Journal", num: "GJ-901", memo: "Reallocation", date: d(2025, 12, 31), lines: []line{{trn, "Aurora Fund", "Reallocation", 6.2e6, ""}, {trn, "Meridian Fund", "Reallocation", -6.2e6, ""}}})
		exp["cost-move"] = "from Meridian Fund to Aurora Fund"
		add(&txn{typ: "General Journal", num: "GJ-902", memo: "Accrued consultancy", date: d(2026, 3, 31), lines: []line{{con, "Meridian Fund", "Accrued consultancy", 3.3e6, ""}, {"2100 · Accrued Liabilities", "", "Accrued consultancy", -3.3e6, ""}}})
		add(&txn{typ: "General Journal", num: "GJ-903", memo: "Reverse accrual", date: d(2026, 4, 9), lines: []line{{"2100 · Accrued Liabilities", "", "Reverse accrual", 3.3e6, ""}, {con, "Meridian Fund", "Reverse accrual", -3.3e6, ""}}})
		exp["reversal"] = "reversed"
		add(&txn{typ: "General Journal", num: "GJ-904", memo: "To be sorted", date: d(2026, 1, 15), lines: []line{{"8000 · Reconciliation Discrepancies", "", "To be sorted", 1.12e6, ""}, {"6800 · Other Costs", "Aurora Fund", "To be sorted", -1.12e6, ""}}})
		exp["parked"] = "Reconciliation Discrepancies"
		add(&txn{typ: "General Journal", num: "GJ-905", memo: "Adjustment", date: d(2026, 2, 17), lines: []line{{"6800 · Other Costs", "Aurora Fund", "Adjustment", 910e3, ""}, {"2100 · Accrued Liabilities", "", "Adjustment", -190e3, ""}}})
		exp["unbalanced"] = "not balance"
		bill("Marula Conference Hotel", trn, "INV-7404", "Dinner with wine and beer", "Aurora Fund", d(2026, 4, 23), 731_500)
		exp["ineligible"] = "731,500"
		t := bill("Baobab Consulting Group", con, "INV-6001", "Baseline study", "Aurora Fund", d(2025, 5, 20), 6_900_000)
		t.entered, t.user = at(d(2025, 5, 21), 0), "Boris H"
		t.extra = []ver{{at: at(d(2025, 9, 16), 0), user: "Admin", state: "Latest", amt: 9_900_000}}
		t.lines[0].amt, t.lines[1].amt = -9_900_000, 9_900_000
		exp["changed-amount"], exp["late-edit"], exp["generic-login"] = "9,900,000", "Admin", "Admin"
		t = add(&txn{typ: "Check", num: "1999", name: "Claire Ingram", memo: "Stationery", date: d(2025, 10, 2), user: "Claire I", lines: []line{{bank, "", "Stationery", -1.34e6, ""}, {sup, "Meridian Fund", "Stationery", 1.34e6, ""}}})
		t.extra = []ver{{at: at(d(2025, 10, 20), 0), user: "Claire I", state: "Latest", name: "Larkspur Office Supplies Ltd", amt: 1.34e6}}
		exp["changed-payee"] = "from Claire Ingram to Larkspur"
		t = add(&txn{typ: "Check", num: "2000", name: "Sorghum Translation Bureau", memo: "Translation", date: d(2025, 8, 5), user: "Claire I", gone: true, lines: []line{{bank, "", "Translation", -2.75e6, ""}, {con, "Meridian Fund", "Translation", 2.75e6, ""}}})
		t.extra = []ver{{at: at(d(2025, 10, 28), 0), user: "Claire I", state: "Deleted", amt: 0}}
		exp["deleted"], exp["bank-only"] = "Check 2000", "2,750,000"
		t = bill("Weaver Internet Services", "6500 · Communication", "INV-6555", "Equipment", "Aurora Fund", d(2025, 12, 29), 845_900)
		t.entered = at(d(2026, 1, 27), 0)
		t.extra = []ver{{at: at(d(2026, 1, 28), 0), user: "Boris H", state: "Latest", date: d(2025, 12, 29), amt: 845_900}}
		exp["changed-date"] = "INV-6555"
		for i := range 6 {
			t := bill("Sorghum Translation Bureau", con, fmt.Sprintf("INV-98%02d", 3+i*11), "Translation", "Aurora Fund", work(d(2025, 10, 6+i*4)), 700_130+float64(i*83_470))
			t.user, t.entered = "Claire I", d(2026, 2, 7+i%2).Add(time.Duration(21*60+i*7)*time.Minute)
		}
		exp["backdated"], exp["odd-hours"] = "Claire I", "Claire I"
		bill("Kite Filling Station", "6250 · Fuel", "INV-9911", "Generator fuel", "Meridian Fund", d(2026, 5, 17), 1_190_870) // Sunday
		exp["weekend"] = "Kite Filling"
		add(&txn{typ: "Check", num: "2001", name: "Baobab Consulting Group", memo: "Final report", date: d(2026, 2, 24), noBank: true, lines: []line{{bank, "", "Final report", -7.45e6, ""}, {con, "Meridian Fund", "Final report", 7.45e6, ""}}})
		exp["books-only"] = "7,450,000"
		bill("Marula Conference Hotel", trn, "INV-7650", "Regional conference", "Aurora Fund", d(2026, 6, 15), 71_870_500)
		bill("Ridgeway Transport Coop", "6200 · Transport", "INV-8999", "Regional conference transport", "Aurora Fund", d(2026, 6, 18), 48_640_300)
		exp["spend-spike"], exp["outside-period"], exp["outlier"] = "June 2026", "after the project ended", "Cash: RWF 2,400,000"
		bankExtra = append(bankExtra, []string{d(2026, 4, 14).Format("02/01/2006"), "TRF SANDPATH BUSINESS SOLUTIONS", "FT26104", "1650000", ""})

		// Schemes that are typical of civil society organisations.
		wks, trv, oth := "6300 · Workshops and Training", "6350 · Travel and Per Diem", "6800 · Other Costs"
		bill("Larkspur Office Supplies Ltd", sup, "INV-9120", "Printer paper", "Aurora Fund", d(2025, 7, 8), 318_460)
		cheque("Esther Kaye", sup, "Refund of purchase", "Meridian Fund", d(2025, 7, 22), 318_460)
		exp["two-routes"] = "Esther Kaye"
		for i, v := range []string{"Papyrus Print House", "Tilapia Catering Services", "Weaver Internet Services"} {
			bill(v, sup, fmt.Sprintf("INV-76%02d", 11+i*17), "Supplies for outreach", "Aurora Fund", d(2026, 3, 3+i*7), 463_720)
		}
		exp["same-amount"] = "3 suppliers charged exactly RWF 463,720"
		bill("Sorghum Translation Bureau", con, "INV-9950", "", "Meridian Fund", d(2025, 11, 18), 5_210_900)
		exp["thin-text"] = "Sorghum Translation Bureau"
		exp["related-party"] = "owned by the director's brother"
		for i := range 9 {
			bill("Sunrise Cleaning Ltd", "6610 · Cleaning", fmt.Sprintf("SC-%d", 220+i*13), "Office cleaning", classes[i%2], work(d(2025, 6+i, 9)), 210_300+float64(i*i)*7_410+float64(i)*3_120)
		}
		extraV = append(extraV, []string{"Sunrise Cleaning Ltd", "102345691", "0555300121", "NW 33 St 7 North Ward", "4401234590"})
		exp["price-creep"] = "Sunrise Cleaning"
		for i := range 7 {
			bill("Plover Couriers", "6550 · Courier", fmt.Sprintf("KC-%d", 410+i*9), "Courier services", classes[i%2], work(d(2025, 1+i, 15)), 141_200+float64(i%3)*9_340)
		}
		for i := range 6 {
			bill("Swift Kestrel Couriers", "6550 · Courier", fmt.Sprintf("SK-%d", 57+i*11), "Courier services", classes[i%2], work(d(2025, 8+i, 15)), 268_400+float64(i%3)*14_210)
		}
		extraV = append(extraV, []string{"Plover Couriers", "102345692", "0555300122", "OT 7 Rd 14 Old Town", "4401234591"}, []string{"Swift Kestrel Couriers", "102345693", "0555300123", "SW 6 Ave 2 South Ward", "4401234592"})
		exp["vendor-switch"] = "Swift Kestrel Couriers replaced Plover Couriers"
		for i := range 9 {
			bill([]string{"Garage Amber", "Garage Cobalt", "Garage Ochre"}[i%3], "6560 · Vehicle Repairs", fmt.Sprintf("G-%d", 31+i*23), "Vehicle repair", "Aurora Fund", work(d(2025, 3+i, 12)), 332_500+float64(i*37%11)*21_430)
		}
		extraV = append(extraV, []string{"Garage Amber", "102345694", "0555300124", "NW 8 Ave 3 North Ward", "4401234593"}, []string{"Garage Cobalt", "102345695", "0555300125", "SW 2 Ave 9 South Ward", "4401234594"}, []string{"Garage Ochre", "102345696", "0555300126", "OT 9 Rd 5 Old Town", "4401234595"})
		exp["rotation"] = "take turns on 6560"
		cheque("Felix Norland", oth, "Facilitation for district officials", "Meridian Fund", d(2025, 9, 24), 640e3)
		exp["officials"] = "for officials"
		cheque("Ibis Hardware Store", sup, "Roof sheets", "Aurora Fund", d(2026, 2, 12), 1_183_250).bankText = "TRF GRACE MUNDY"
		exp["payee-bank"] = "Grace Mundy, who is on the employee list"
		for i := range 4 {
			add(&txn{typ: "Deposit", name: "Training participants", memo: "Participant fees", date: d(2026, 4, 6+i*7), lines: []line{{undep, "", "Participant fees", 410_500 + float64(i)*52_300, ""}, {"4100 · Other Income", "", "Participant fees", -410_500 - float64(i)*52_300, "Training participants"}}})
		}
		exp["undeposited"] = "received but not banked"
		bill("Baobab Consulting Group", con, "INV-6420", "Endline survey", "Meridian Fund", d(2026, 3, 24), 3_884_100)
		due[len(due)-1].when = d(2026, 3, 2)
		exp["paid-before"] = "paid 22 days before invoice INV-6420"
		for i := range 4 {
			e := es[i+1]
			add(&txn{typ: "Deposit", name: e.name, memo: "Staff salary contribution", date: d(2026, 1+i, 29), lines: []line{{bank, "", "Staff salary contribution", 85e3, ""}, {"4100 · Other Income", "", "Staff salary contribution", -85e3, e.name}}})
		}
		exp["staff-contrib"] = "described as staff contributions"
		cheque("David Munro", trv, "Per diem coast mission", "Aurora Fund", d(2026, 2, 10), 164_500)
		cheque("David Munro", trv, "Per diem valley mission", "Meridian Fund", d(2026, 2, 11), 171_200)
		exp["perdiem-overlap"] = "Charged to Aurora Fund and to Meridian Fund"
		for i, day := range []int{2, 9, 15, 21, 28} {
			cheque("Esther Kaye", trv, "Per diem monitoring visit "+strconv.Itoa(i+1), classes[i%2], d(2026, 4, day), 231_400+float64(i)*4_300)
		}
		exp["allowance-high"] = "Esther Kaye received allowances worth"
		cheque("Olive Keats", adv, "Advance for community meeting", "", d(2025, 6, 11), 1_720_000)
		add(&txn{typ: "General Journal", num: "GJ-910", name: "Olive Keats", memo: "Write off old advance, staff left", date: d(2025, 11, 20), lines: []line{{oth, "Meridian Fund", "Write off old advance, staff left", 1.72e6, ""}, {adv, "", "Write off old advance, staff left", -1.72e6, "Olive Keats"}}})
		exp["write-off"] = "Olive Keats"
		cheque("Jean Karlow", "1400 · Loan to Director", "Short-term loan", "", d(2025, 12, 8), 24_000_000)
		exp["loans"] = "Loan to Director"
		exp["fund-cover"], exp["fund-borrow"] = "of donor money is not covered", "Meridian Fund was overspent"
		for _, w := range []struct {
			day time.Time
			c   string
			n   int
		}{{d(2025, 7, 15), "Aurora Fund", 0}, {d(2025, 9, 23), "Meridian Fund", 1}} {
			bill("Marula Conference Hotel", wks, fmt.Sprintf("INV-72%02d", 10+w.n*45), "Youth training, hall", w.c, w.day, 1_184_350)
			bill("Tilapia Catering Services", wks, fmt.Sprintf("INV-41%02d", 13+w.n*38), "Youth training, lunch", w.c, w.day, 463_190)
			bill("Ridgeway Transport Coop", wks, fmt.Sprintf("INV-85%02d", 21+w.n*29), "Youth training, buses", w.c, w.day.AddDate(0, 0, 1), 287_440)
		}
		exp["event-clone"] = "15 Jul 2025 and 23 Sep 2025"
		add(&txn{typ: "General Journal", num: "GJ-911", memo: "Accrued evaluation fee", date: d(2025, 12, 29), lines: []line{{con, "Aurora Fund", "Accrued evaluation fee", 7.4e6, ""}, {"2150 · Accrued Evaluation", "", "Accrued evaluation fee", -7.4e6, ""}}})
		exp["accrual-open"] = "GJ-911"
		cheque("Blue Door Youth Cooperative", "6960 · Sub-grants", "Onward grant, second phase", "Meridian Fund", d(2026, 5, 20), 6_150_000)
		exp["subgrant"] = "Blue Door Youth Cooperative"
		add(&txn{typ: "General Journal", num: "GJ-912", memo: "Laptops removed", date: d(2026, 3, 18), lines: []line{{oth, "Aurora Fund", "Laptops removed", 2_620_000, ""}, {equip, "", "Laptops removed", -2_620_000, ""}}})
		exp["asset-out"] = "GJ-912"
		bill("Larkspur Office Supplies Ltd", sup, "INV-9180", "4 laptops and a projector", "Aurora Fund", d(2025, 8, 26), 4_318_600)
		exp["asset-expensed"] = "Larkspur Office Supplies"
		bill("Weaver Internet Services", equip, "INV-8190", "Tablets", "Aurora Fund", d(2026, 5, 12), 5_207_300)
		exp["asset-late"] = "Weaver Internet Services"
		for i, day := range []int{3, 4, 10, 12, 17, 19} {
			t := bill([]string{"Papyrus Print House", "Sorghum Translation Bureau"}[i%2], []string{prt, con}[i%2], fmt.Sprintf("INV-99%02d", 31+i*7), "Materials", "Aurora Fund", d(2025, 11, day), 214_310+float64(i)*33_170)
			t.user, t.entered = "Boris H", d(2026, 7, 6).Add(time.Duration(9*60+i*11)*time.Minute)
		}
		exp["visit-cleanup"] = "6 old transactions were entered after 1 Jul 2026"
		cheque("Claire Ingram", sup, "Refund office items", "Aurora Fund", d(2026, 1, 13), 296_800)
		ts[len(ts)-1].user, ts[len(ts)-1].num = "Claire I", "2005"
		exp["own-pay"] = "Claire I entered"
		extraE = append(extraE, []string{"Ivo Hartwell", "", ""})
		for m := 0; m < 6; m++ {
			add(&txn{typ: "Paycheck", name: "Ivo Hartwell", memo: "Net salary", date: work(d(2025, 9+m, 25)), lines: []line{{bank, "", "Net salary", -480e3, ""}, {"6000 · Salaries", "Aurora Fund", "Net salary", 480e3, ""}}})
		}
		exp["ghost"] = "Ivo Hartwell"

		// Tracks of beasts that the tests above do not follow.
		for i := range 11 {
			cheque("Hillside Bank", "6970 · Exchange Differences", "Exchange difference", classes[i%2], work(d(2025, 3+i, 28)), 21_300+float64(i*37%7)*1_910)
		}
		exp["one-way"] = "11 of 11 differences"
		for i, share := range []float64{.5, .5, .72, .4, .4, .81, .55, .3} {
			when, amt := work(d(2025, 6+i, 5)), 820_000.0
			t := add(&txn{typ: "Bill", num: fmt.Sprintf("HR-%d", 31+i*11), name: "Heritage House Rentals", memo: "Office rent", date: when, lines: []line{{ap, "", "Office rent", -amt, "Heritage House Rentals"}, {"6620 · Office Rent", classes[0], "Office rent", amt * share, ""}, {"6620 · Office Rent", classes[1], "Office rent", amt - amt*share, ""}}})
			due = append(due, pend{work(when.AddDate(0, 0, 6)), t.name, amt, t})
		}
		extraV = append(extraV, []string{"Heritage House Rentals", "102345683", "0555300113", "OT 6 Ave 30 Old Town", "4401234579"})
		exp["alloc-shift"] = "6620 · Office Rent"
		cheque("Hillside Bank", oth, "Transfer to savings account", "Aurora Fund", d(2025, 10, 30), 3_250_400)
		exp["hidden-account"] = "Transfer to savings account"
		for i, rate := range []int{1448, 1452, 1457, 1628, 1461, 1466} {
			cheque("Osprey Air Travel", "6370 · Flights", fmt.Sprintf("Air ticket USD %d at rate %d", 410+i*35, rate), classes[i%2], d(2025, 9, 8+i*9), float64((410+i*35)*rate))
		}
		extraV = append(extraV, []string{"Osprey Air Travel", "102345684", "0555300114", "SW 1 Ave 4 South Ward", "4401234580"})
		exp["fx-rate"] = "Exchanged at 1628"
		bill("Ledgerwell Partners", "6710 · Audit", "LP-204", "External audit 2024", "Aurora Fund", d(2025, 4, 22), 3_180_700)
		bill("Ledgerwell Partners", con, "LP-219", "Bookkeeping support and tax advice", "Meridian Fund", d(2025, 8, 19), 1_930_400)
		extraV = append(extraV, []string{"Ledgerwell Partners", "102345685", "0555300115", "NW 5 Ave 17 North Ward", "4401234581"})
		exp["auditor"] = "Ledgerwell Partners audits the books"
		bill("Harbourline Holdings", con, "HH-9", "Management fee", "Meridian Fund", d(2025, 9, 11), 2_412_300)
		bill("Harbourline Holdings", con, "HH-14", "Coordination services", "Meridian Fund", d(2026, 1, 22), 2_655_800)
		extraV = append(extraV, []string{"Harbourline Holdings", "", "", "", "4401234582"})
		exp["vague-fee"] = "Harbourline Holdings"
		cheque("Lakeshore Banner Shop", oth, "Banners for party members rally", "Meridian Fund", d(2026, 2, 19), 487_600)
		exp["campaign"] = "party members rally"
		for i := range 3 {
			bill("Umber Law Chambers", "6720 · Legal Fees", fmt.Sprintf("UL-%d", 61+i*8), "Legal opinion", "Aurora Fund", d(2026, 1+i*2, 21), 1_640_300+float64(i)*212_600)
			bill("Bright Reel Media", "6730 · Publicity", fmt.Sprintf("BR-%d", 340+i*17), "Film about our results", "Meridian Fund", d(2026, 1+i*2, 27), 1_390_800+float64(i)*305_900)
		}
		extraV = append(extraV, []string{"Umber Law Chambers", "102345686", "0555300116", "OT 11 St 2 Old Town", "4401234583"}, []string{"Bright Reel Media", "102345687", "0555300117", "SG 4 Ave 19 Southgate", "4401234584"})
		exp["legal-rise"], exp["publicity-rise"] = "Legal costs rose", "Publicity costs rose"
		for i, h := range []string{"Household 114", "Household 221", "Household 305"} {
			cheque(h, "6980 · Cash Transfers", "Cash transfer MoMo 0700 000 014", "Aurora Fund", d(2026, 3, 16+i), 48_000)
		}
		exp["phone-shared"] = "3 recipients share"
		cheque("Copper Lane Trading", con, "Services as per contract", "Aurora Fund", d(2026, 7, 6), 8_745_200)
		exp["rush-out"] = "Copper Lane Trading, 5 days after"
	}
	// Pay the bills with cheques in number order.
	sort.SliceStable(due, func(i, j int) bool { return due[i].when.Before(due[j].when) })
	for _, p := range due {
		chq++
		if plant && chq == 1300 {
			chq += 3
			exp["cheque-gap"] = "1300, 1301, 1302"
		}
		n := chq
		if plant && chq == 1360 {
			n = 1359
			exp["cheque-dup"] = "Cheque 1359"
		}
		add(&txn{typ: "Bill Pmt -Check", pays: p.bill, num: strconv.Itoa(n), name: p.name, memo: "Payment of invoice", date: p.when, lines: []line{{bank, "", "Payment of invoice", -p.amt, p.name}, {ap, "", "Payment of invoice", p.amt, p.name}}})
	}
	sort.SliceStable(ts, func(i, j int) bool { return ts[i].date.Before(ts[j].date) })
	return &model{ts, vs, es, extraV, extraE, bankExtra, exp, sent, r}
}

// Generate writes the export files to dir. With plant it adds known problems.
func Generate(dir string, plant bool) (Expect, error) {
	b := build(plant)
	ts, vs, es, extraV, extraE, bankExtra, exp, r := b.ts, b.vs, b.es, b.extraV, b.extraE, b.bankExtra, b.exp, b.r
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	m := func(f float64) ledger.Money { return ledger.Money(math.Round(f * 100)) }
	x := func(name string, s report.Sheet) error {
		f, err := os.Create(filepath.Join(dir, name))
		if err != nil {
			return err
		}
		defer f.Close()
		return report.WriteXLSX(f, "Crookbook demo", []report.Sheet{{Name: "QuickBooks Desktop Export Tips", Rows: [][]any{{"Exported by QuickBooks"}}}, s})
	}
	// Journal, laid out with QuickBooks Desktop's empty spacer columns.
	jr := [][]any{{nil, "Trans #", nil, "Type", nil, "Date", nil, "Num", nil, "Name", nil, "Memo", nil, "Account", nil, "Class", nil, "Debit", nil, "Credit"}}
	no := 0
	for _, t := range ts {
		if t.gone {
			continue
		}
		no++
		var td, tc float64
		for i, l := range t.lines {
			row := make([]any, 20)
			if i == 0 {
				row[1], row[3], row[5], row[7] = no, t.typ, t.date, t.num
			}
			nm := l.name
			last := t.name
			for _, v := range t.extra {
				if v.name != "" {
					last = v.name
				}
			}
			if i == 0 || nm == "" {
				nm = last
			}
			row[9], row[11], row[13], row[15] = nm, l.memo, l.acc, l.class
			if l.amt >= 0 {
				row[17] = m(l.amt)
				td += l.amt
			} else {
				row[19] = m(-l.amt)
				tc -= l.amt
			}
			jr = append(jr, row)
		}
		s := make([]any, 20)
		s[17], s[19] = m(td), m(tc)
		jr = append(jr, s, []any{})
	}
	if err := x("Journal.xlsx", report.Sheet{Name: "Sheet1", Rows: jr}); err != nil {
		return nil, err
	}
	// Audit trail, grouped by transaction.
	ar := [][]any{{nil, nil, "Num", "Entered/Last Modified", "Last modified by", "State", "Date", "Name", "Memo", "Account", "Split", "Amount"}, {"Transactions entered or modified by All users"}}
	stamp := func(t time.Time) string { return t.Format("02/01/2006 15:04:05") }
	for _, t := range ts {
		h := t.typ
		if t.num != "" {
			h += " " + t.num
		}
		ar = append(ar, []any{nil, h})
		row := func(v ver) {
			sp := "-SPLIT-"
			if len(t.lines) == 2 {
				sp = t.lines[1].acc
			}
			ar = append(ar, []any{nil, nil, t.num, stamp(v.at), v.user, v.state, v.date.Format("02/01/2006"), v.name, v.memo, t.lines[0].acc, sp, m(-v.amt)}, []any{nil, nil, t.num, nil, nil, nil, nil, v.name, v.memo, sp, t.lines[0].acc, m(v.amt)})
		}
		first := ver{t.entered, t.user, "Latest", t.name, t.memo, t.date, math.Abs(t.lines[0].amt)}
		if len(t.extra) > 0 {
			first.state = "Prior"
		}
		if t.num == "INV-6001" {
			first.amt = 6_900_000
		}
		if t.num == "INV-6555" {
			first.date = d(2026, 1, 26)
		}
		// QuickBooks lists the latest version first.
		for i := len(t.extra) - 1; i >= 0; i-- {
			v := t.extra[i]
			if v.name == "" {
				v.name = t.name
			}
			if v.date.IsZero() {
				v.date = t.date
			}
			v.memo = t.memo
			row(v)
		}
		row(first)
	}
	if err := x("Audit Trail.xlsx", report.Sheet{Name: "Sheet1", Rows: ar}); err != nil {
		return nil, err
	}
	vr := [][]any{{nil, "Vendor", nil, "Tax ID", nil, "Main Phone", nil, "Bill from", nil, "Account No."}}
	for _, v := range vs {
		vr = append(vr, []any{nil, v.name, nil, v.tin, nil, v.phone, nil, v.addr, nil, v.bank})
	}
	for _, v := range extraV {
		vr = append(vr, []any{nil, v[0], nil, v[1], nil, v[2], nil, v[3], nil, v[4]})
	}
	if err := x("Vendor Contact List.xlsx", report.Sheet{Name: "Sheet1", Rows: vr}); err != nil {
		return nil, err
	}
	csvf := func(name string, rows [][]string) error {
		f, err := os.Create(filepath.Join(dir, name))
		if err != nil {
			return err
		}
		defer f.Close()
		w := csv.NewWriter(f)
		w.WriteAll(rows)
		return w.Error()
	}
	er := [][]string{{"Employee", "Phone", "Bank Account No."}}
	for _, e := range es {
		er = append(er, []string{e.name, e.phone, e.bank})
	}
	if err := csvf("Employee Contact List.csv", append(er, extraE...)); err != nil {
		return nil, err
	}
	br := [][]string{{"Date", "Description", "Reference", "Debit", "Credit"}}
	var body [][]string
	f2 := func(f float64) string { return strconv.FormatFloat(f, 'f', 2, 64) }
	for _, t := range ts {
		if t.noBank {
			continue
		}
		for _, l := range t.lines {
			if l.acc != bank {
				continue
			}
			when := work(t.date.AddDate(0, 0, r.IntN(4))).Format("02/01/2006")
			if l.amt < 0 {
				text := "CHQ " + t.num + " " + t.name
				if t.bankText != "" {
					text = t.bankText
				}
				body = append(body, []string{when, text, t.num, f2(-l.amt), ""})
			} else {
				body = append(body, []string{when, "CREDIT " + t.name, "", "", f2(l.amt)})
			}
		}
	}
	body = append(body, bankExtra...)
	key := func(r []string) string { return r[0][6:] + r[0][3:5] + r[0][:2] }
	sort.SliceStable(body, func(i, j int) bool { return key(body[i]) < key(body[j]) })
	br[0] = append(br[0], "Balance")
	bal := 120e6
	for i, r := range body {
		v := func(s string) float64 { f, _ := strconv.ParseFloat(s, 64); return f }
		bal += v(r[4]) - v(r[3])
		// An edited statement: the bank paid more than the line now says.
		if plant && i == len(body)*3/5 {
			bal -= 1_860_000
			exp["statement-math"] = "1,860,000"
		}
		body[i] = append(r, f2(bal))
	}
	if err := csvf("Bank Statement.csv", append(br, body...)); err != nil {
		return nil, err
	}
	return exp, nil
}

// Settings are what a controller would type in before running the tests.
type Settings struct{ Sent, Watch, Announced string }

// Notes gives the donor's own payments, the related parties and the day the
// visit was announced.
func Notes(plant bool) Settings {
	b := build(plant)
	s := Settings{Sent: strings.Join(b.sent, "\n"), Watch: "Alan Ruskin; board chair\nTwin Cedar Holdings; owned by the board chair", Announced: "2026-07-20"}
	if plant {
		s.Watch += "\nMoonrise Events; owned by the director's brother"
		s.Announced = "2026-07-01"
	}
	return s
}
