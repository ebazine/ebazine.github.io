package ledger

import (
	"os"
	"path/filepath"
	"testing"
)

func put(t *testing.T, name, s string) string {
	p := filepath.Join(t.TempDir(), name)
	os.WriteFile(p, []byte(s), 0o600)
	return p
}

func TestMoney(t *testing.T) {
	for s, w := range map[string]Money{"1,234.50": 123450, "1.234,50": 123450, "1 234 567": 123456700, "(500)": -50000, "1,234,567": 123456700, "RWF 5,000": 500000, "12.5": 1250, "-3": -300, "1.5E6": 150000000, "1,234": 123400} {
		if g, ok := ParseMoney(s); !ok || g != w {
			t.Errorf("%q gave %d, want %d", s, g, w)
		}
	}
}

func TestDates(t *testing.T) {
	for s, w := range map[string]string{"13/02/2026": "2026-02-13", "02/13/2026": "2026-02-13", "2026-02-13": "2026-02-13", "46066": "2026-02-13", "13-Feb-2026": "2026-02-13", "13.02.26": "2026-02-13"} {
		if g, _ := ParseDate(s, true); g.Format("2006-01-02") != w {
			t.Errorf("%q gave %s", s, g)
		}
	}
	if g, h := ParseDate("02/13/2026 9:05:10 PM", false); !h || g.Hour() != 21 {
		t.Error("time of day lost", g)
	}
}

func TestOnlineJournal(t *testing.T) { // QuickBooks Online: date only on the first line
	b := New()
	im, err := b.ReadFile(put(t, "j.csv", "Acme\nJournal\n,Date,Transaction Type,Num,Name,Memo/Description,Account,Debit,Credit\n,01/20/2026,Expense,12,Shop,Pens,BK Bank,,\"1,000.00\"\n,,,,Shop,Pens,Office,\"1,000.00\",\n,,,,,,,\"1,000.00\",\"1,000.00\"\n,01/21/2026,Expense,13,Shop,Ink,BK Bank,,500\n,,,,,,Office,500,\n"), "")
	if err != nil || len(b.Txns) != 2 {
		t.Fatal(err, im, len(b.Txns))
	}
	b.Finish()
	if x := b.Txns[0]; x.PaidOut != 100000 || !x.IsCost() || x.Date.Day() != 20 {
		t.Errorf("%+v", x)
	}
}

func TestGeneralLedgerLayout(t *testing.T) { // grouped by account, each side in its own section
	b := New()
	_, err := b.ReadFile(put(t, "gl.csv", `,Type,Date,Num,Name,Memo,Split,Amount,Balance
1010 BK Bank,,,,,,,,
,Check,20/01/2026,5,Kite Filling,Fuel,Fuel,-700,300
Total 1010 BK Bank,,,,,,,-700,300
Fuel,,,,,,,,
,Check,20/01/2026,5,Kite Filling,Fuel,1010 BK Bank,700,700
Total Fuel,,,,,,,700,700
`), "")
	if err != nil {
		t.Fatal(err)
	}
	b.Finish()
	if len(b.Txns) != 1 || len(b.Txns[0].Lines) != 2 || b.Txns[0].PaidOut != 70000 {
		t.Fatalf("%+v", b.Txns)
	}
}

func TestIIF(t *testing.T) {
	b := New()
	_, err := b.ReadFile(put(t, "x.iif", "!ACCNT\tNAME\tACCNTTYPE\nACCNT\tMain\tBANK\nACCNT\tPens\tEXP\n!VEND\tNAME\tADDR1\tPHONE1\tTAXID\nVEND\tShop\tKN 1\t0788\t123456\n!TRNS\tTRNSID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\n!SPL\tSPLID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\n!ENDTRNS\nTRNS\t1\tCHECK\t1/20/2026\tMain\tShop\t-900\t77\tpens\nSPL\t2\tCHECK\t1/20/2026\tPens\tShop\t900\t\t\nENDTRNS\n"), "")
	if err != nil {
		t.Fatal(err)
	}
	b.Finish()
	if len(b.Txns) != 1 || b.Txns[0].PaidOut != 90000 || b.Txns[0].Date.Day() != 20 || len(b.PartiesOf("vendor")) != 1 {
		t.Fatalf("%+v %+v", b.Txns[0], b.Parties)
	}
}

func TestBankFeed(t *testing.T) {
	b := New()
	_, err := b.ReadFile(put(t, "f.qbo", "OFXHEADER:100\n<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260120120000<TRNAMT>-900.00<FITID>1<NAME>SHOP\n<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260121<TRNAMT>50<FITID>2<NAME>X\n</BANKTRANLIST></OFX>"), "")
	if err != nil || len(b.Bank) != 2 || b.Bank[0].Amount != -90000 || b.Bank[1].Amount != 5000 {
		t.Fatal(err, b.Bank)
	}
}

func TestSameDataTwiceIsRefused(t *testing.T) {
	b := New()
	j := "Date,Type,Num,Name,Account,Debit,Credit\n20/01/2026,Check,1,A,Bank,,5\n20/01/2026,Check,1,A,Pens,5,\n"
	if _, err := b.ReadFile(put(t, "a.csv", j), ""); err != nil {
		t.Fatal(err)
	}
	if _, err := b.ReadFile(put(t, "b.csv", j), ""); err == nil || len(b.Txns) != 1 {
		t.Error("the same journal was loaded twice")
	}
}

func TestSupplierCalledTotalIsKept(t *testing.T) {
	b := New()
	b.ReadFile(put(t, "vendors.csv", "Vendor,Phone\nKite Filling,0788\nShop,0789\n"), "")
	if len(b.Parties) != 2 {
		t.Error("supplier dropped", b.Parties)
	}
}
