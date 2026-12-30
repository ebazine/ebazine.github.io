package fraud_test

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"crookbook/internal/bestiary"
	"crookbook/internal/demo"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
)

func books(t *testing.T, plant bool) *ledger.Books {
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
	return b
}

func TestEveryBeastHasACard(t *testing.T) {
	if len(bestiary.All.Beasts) != 70 || len(bestiary.All.Families) != 14 {
		t.Error("the Bestiary is not complete:", len(bestiary.All.Beasts), len(bestiary.All.Families))
	}
	known := map[string]bool{}
	for _, x := range fraud.Tests {
		known[x.ID] = true
	}
	kinds := map[string]int{}
	for _, tr := range fraud.Tracks(&fraud.Result{}, ledger.New(), nil) {
		b, _ := bestiary.Get(tr.ID)
		kinds[tr.Kind]++
		if p, err := bestiary.Card(tr.ID); err != nil || len(p) < 5000 {
			t.Error(tr.ID, "has no picture", err)
		}
		if b.MO == "" || b.Tells == "" || b.Identify == "" || b.First == "" || bestiary.FamilyOf(b.Family).Color == "" {
			t.Error(tr.ID, "lacks text")
		}
		if b.Family == "VIII" && tr.Kind != "safeguarding" {
			t.Error(tr.ID, "is about abuse and must not be hunted in books")
		}
	}
	t.Log(kinds)
	if kinds["safeguarding"] != 5 {
		t.Error("safeguarding cards:", kinds)
	}
	for id := range fraud.Hunted() {
		if _, ok := bestiary.Get(id); !ok {
			t.Error("unknown beast", id)
		}
		for _, x := range fraud.Hunted()[id] {
			if !known[x] {
				t.Error(id, "names an unknown test", x)
			}
		}
	}
	for th, id := range fraud.BeastOfTheory {
		if _, ok := bestiary.Get(id); !ok {
			t.Error(th, "points to an unknown beast", id)
		}
	}
}

func TestTracks(t *testing.T) {
	r, _ := load(t, true)
	b := books(t, true)
	lv := map[string]string{}
	for _, x := range fraud.Tracks(r, b, nil) {
		lv[x.ID] = x.Level
		t.Logf("%-9s %-22s %d of %d %v", x.Level, x.ID, x.Seen, len(x.Signs), x.Around)
	}
	for _, id := range []string{"nesting-cuckoo", "hermit-crab", "famine-buffalo", "clipped-sparrow", "turnstile-lynx", "hoarding-monitor"} {
		if lv[id] != "clear" {
			t.Error(id, "left", lv[id], "tracks")
		}
	}
	// An explained finding no longer counts.
	for _, x := range fraud.Tracks(r, b, func(string) bool { return true }) {
		if x.Seen > 0 {
			t.Error(x.ID, "still has tracks although everything is explained")
		}
	}
}

func TestHonestBooksDoNotRaiseBeasts(t *testing.T) {
	defer func(s uint64) { demo.Seed = s }(demo.Seed)
	n := map[string]int{}
	for i := range uint64(20) {
		demo.Seed = 500 + i
		r, _ := load(t, false)
		for _, x := range fraud.Tracks(r, books(t, false), nil) {
			if x.Level == "clear" {
				t.Error("clear tracks in honest books:", demo.Seed, x.ID)
			}
			if x.Level == "some" {
				t.Log("some tracks in honest books:", demo.Seed, x.ID)
			}
			if x.Level == "some" || x.Level == "faint" {
				n[x.Level+" "+x.ID]++
			}
		}
	}
	t.Log(n)
}

func cost(name, acc, memo string, m, d int, amt int64) *ledger.Txn {
	x := bill(fmt.Sprint(m, d, amt), name, acc, "", 0, amt, "")
	x.Date, x.Memo = time.Date(2026, time.Month(m), d, 0, 0, 0, 0, time.UTC), memo
	return x
}

func TestSharesOfSpending(t *testing.T) {
	var work, talk, pass, fuel, trips []*ledger.Txn
	for m := 1; m <= 12; m++ {
		for d := 1; d <= 3; d++ {
			work = append(work, cost("Farm Supply", "Seeds", "Seeds for farmers", m, d*7, int64(300_000+m*1370+d*911)))
			talk = append(talk, cost("Hotel", "Workshops", "Validation workshop", m, d*7, int64(900_000+m*1370+d*911)))
			f := int64(100_000)
			if m > 6 {
				f = 300_000
			}
			fuel = append(fuel, cost("Station", "Fuel", "Diesel", m, d*6, f+int64(m*371+d*97)))
		}
		pass = append(pass, cost("Village Group", "Sub-grants", "Onward grant", m, 9, int64(4_000_000+m*771)))
		trips = append(trips, cost("Anna", "Travel", "Per diem field visit", m, 11, int64(80_000+m*571)))
	}
	cat := func(v ...[]*ledger.Txn) (o []*ledger.Txn) {
		for _, x := range v {
			for _, t := range x {
				c := *t
				c.Lines = append([]ledger.Line{}, t.Lines...)
				o = append(o, &c)
			}
		}
		return
	}
	for _, c := range []struct {
		test, want string
		ts         []*ledger.Txn
	}{
		{"talk-heavy", "medium: 75%", cat(work, talk)}, {"talk-heavy", "", cat(work, trips)},
		{"pass-through", "medium: 81%", cat(work, pass)}, {"pass-through", "", cat(work, talk, pass[:3])},
		{"fuel-rise", "medium: Fuel costs rose", cat(work, fuel, trips)}, {"fuel-rise", "", cat(work, fuel[:12], trips)},
	} {
		if s := find(run(c.ts, nil), c.test); (c.want == "") != (s == "") || !strings.HasPrefix(s, c.want) {
			t.Errorf("%s gives %q, want %q", c.test, s, c.want)
		}
	}
}

// Ordinary entries that resemble the new schemes.
func TestLookalikesOfBeasts(t *testing.T) {
	var ts []*ledger.Txn
	for i := range 12 {
		x := cost("Fx", "Exchange Differences", "Exchange difference", 1+i%12, 9, 20_000)
		if i%2 == 0 {
			x.Lines[0].Amount, x.Lines[1].Amount = -x.Lines[0].Amount, -x.Lines[1].Amount
		}
		ts = append(ts, x)
	}
	ts = append(ts, cost("Radio", "Outreach", "Vaccination campaign", 3, 3, 500_000), cost("School", "Outreach", "Cooking demonstrations", 3, 4, 90_000),
		cost("Hillside Bank", "Bank Charges", "Account management fee", 4, 4, 12_000), cost("Trust", "Civic", "Electoral education in schools", 4, 9, 250_000))
	for _, n := range []string{"Household 1", "Household 2"} {
		x := cost(n, "Cash Transfers", "MoMo 0700 000 0"+n[len(n)-1:]+"4", 5, 5, 48_000)
		x.Type, x.Lines[0].Account = "Check", "Bank"
		ts = append(ts, x)
	}
	for i := range 8 {
		x := cost("Rent House", "Rent", "Office rent", 1+i, 5, 800_000)
		s := ledger.Money(48_000_000)
		if i > 4 { // one change with the new budget year
			s = 40_000_000
		}
		x.Lines = []ledger.Line{x.Lines[0], {Account: "Rent", Class: "A", Amount: s}, {Account: "Rent", Class: "B", Amount: 80_000_000 - s}}
		ts = append(ts, x)
	}
	r := run(ts, nil)
	for _, id := range []string{"one-way", "campaign", "vague-fee", "phone-shared", "alloc-shift", "hidden-account"} {
		if s := find(r, id); s != "" {
			t.Error("unfair:", id, s)
		}
	}
}
