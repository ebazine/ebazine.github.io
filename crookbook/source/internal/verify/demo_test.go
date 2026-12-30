package verify_test

import (
	"path/filepath"
	"strings"
	"testing"

	"crookbook/internal/demo"
	"crookbook/internal/ledger"
	"crookbook/internal/verify"
)

// Keys stay the same when files are loaded again with others before them.
func TestKeys(t *testing.T) {
	dir := t.TempDir()
	if _, err := demo.Generate(dir, true); err != nil {
		t.Fatal(err)
	}
	load := func(names ...string) *ledger.Books {
		b := ledger.New()
		for _, n := range names {
			if _, err := b.ReadFile(filepath.Join(dir, n), ""); err != nil {
				t.Fatal(err)
			}
		}
		b.Finish()
		return b
	}
	a, c := load("Journal.xlsx", "Bank Statement.csv"), load("Bank Statement.csv", "Journal.xlsx")
	ka, kc := a.ByKey(), c.ByKey()
	if len(ka) != len(a.Txns) || len(ka) != len(kc) {
		t.Fatalf("%d keys for %d entries", len(ka), len(a.Txns))
	}
	for k, x := range ka {
		if y := kc[k]; y == nil || y.Amount != x.Amount || !strings.EqualFold(y.Name, x.Name) {
			t.Fatal("a key points at another entry")
		}
	}
	r := verify.New().Bank(a, verify.Opening(a, 120e6))
	if len(r) != 1 || len(r[0].Files[0].Breaks) != 1 {
		t.Fatalf("%+v", r)
	}
	if d := *r[0].Months[0].Diff; d != 0 {
		t.Errorf("the demo books and bank start %s apart", d)
	}
	if n := len(r[0].Steps); n != 1 || r[0].Steps[0].To != -186_000_000 {
		t.Errorf("%+v", r[0].Steps)
	}
}
