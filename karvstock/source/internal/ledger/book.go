package ledger

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
)

// Book is what the reader said about a company file besides its entries.
type Book struct {
	Company struct {
		Name string `json:"name"`
		Year int    `json:"year"`
	} `json:"company"`
	Preferences struct {
		ClosingDate *string `json:"closing_date"`
	} `json:"preferences"`
	AuditColumns []string `json:"audit_columns"`
	Integrity    struct {
		OK       bool     `json:"ok"`
		Problems []string `json:"problems"`
	} `json:"integrity"`
	LeftOut struct {
		Rows, Pages, Tables int
	} `json:"ledger_left_out"`
	Transactions struct {
		Count, Damaged int
	} `json:"transactions"`
	Check struct {
		Findings []BookCheck `json:"findings"`
	} `json:"check"`
	Gaps []struct {
		Part, Reason string
	} `json:"gaps"`
	Accounts []struct {
		Name   string `json:"name"`
		Type   string `json:"type"`
		Number string `json:"number"`
	} `json:"accounts"`
	Seqs   []SeqNo `json:"-"`
	SHA256 string  `json:"-"`
	File   string  `json:"-"`
}

// BookCheck is a figure in the file that its own entries do not lead to.
type BookCheck struct {
	What        string `json:"what"`
	Subject     string `json:"subject"`
	Transaction string `json:"transaction"`
	Computed    string `json:"computed"`
	Stored      string `json:"stored"`
	Explained   bool   `json:"explained"`
}

// SeqNo is the running number that QuickBooks gives every transaction.
type SeqNo struct {
	No   int
	Text string
}

func (b *Book) Sound() bool {
	return b.Integrity.OK && b.LeftOut.Rows+b.LeftOut.Pages+b.LeftOut.Tables+b.Transactions.Damaged == 0
}

func eachLine(p string, f func([]byte) error) error {
	r, err := os.Open(p)
	if err != nil {
		return err
	}
	defer r.Close()
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 1<<20), 1<<28)
	for sc.Scan() {
		if err := f(sc.Bytes()); err != nil {
			return err
		}
	}
	return sc.Err()
}

var (
	taxField  = regexp.MustCompile(`(?i)\b(tin|tax|vat|nif)\b`)
	bankField = regexp.MustCompile(`(?i)\b(bank|account|acct|iban|momo|compte)\b`)
)

// LoadBook reads what the company file reader wrote. The file keeps times in
// UTC. zone is the partner's distance from it, so office hours come out right.
func (b *Books) LoadBook(dir string, zone time.Duration) error {
	raw, err := os.ReadFile(filepath.Join(dir, "book.json"))
	if err != nil {
		return err
	}
	bk := &Book{}
	if err := json.Unmarshal(raw, bk); err != nil {
		return errors.New("the content of the company file could not be loaded")
	}
	at := func(s int64) time.Time {
		if s <= 0 {
			return time.Time{}
		}
		return time.Unix(s, 0).UTC().Add(zone)
	}
	label := map[string]string{}
	for _, a := range bk.Accounts {
		n := a.Name
		if a.Number != "" {
			n = a.Number + " · " + a.Name
		}
		label[a.Name] = n
		if k := typeKind(a.Type); k != "" {
			b.Types[strings.ToLower(n)] = k
		}
	}
	acc := func(s string) string {
		if l := label[s]; l != "" {
			return l
		}
		return s
	}

	err = eachLine(filepath.Join(dir, "names.jsonl"), func(l []byte) error {
		var n struct {
			Kind    string            `json:"kind"`
			Name    string            `json:"name"`
			Active  bool              `json:"active"`
			Created int64             `json:"created"`
			TaxID   string            `json:"tax_id"`
			Fields  map[string]string `json:"fields"`
			Contact *struct {
				Company, Phone, Mobile, Email, Address string
				AltPhone                               string `json:"alt_phone"`
				Account                                string `json:"account_number"`
			} `json:"contact"`
		}
		if err := json.Unmarshal(l, &n); err != nil {
			return err
		}
		p := Party{Kind: n.Kind, Name: n.Name, TaxID: n.TaxID, Created: at(n.Created), Inactive: !n.Active}
		if c := n.Contact; c != nil {
			p.Company, p.Email, p.Address, p.Bank = c.Company, c.Email, c.Address, c.Account
			for _, x := range []string{c.Phone, c.Mobile, c.AltPhone} {
				if p.Phone == "" {
					p.Phone = x
				}
			}
		}
		for k, v := range n.Fields {
			if taxField.MatchString(k) && p.TaxID == "" {
				p.TaxID = v
			} else if bankField.MatchString(k) && len(Digits(v)) >= 6 {
				p.Bank = v
			}
		}
		b.Parties = append(b.Parties, p)
		return nil
	})
	if err != nil {
		return err
	}

	type live struct {
		t        *Txn
		modified time.Time
		by       string
	}
	byID := map[string]live{}
	err = eachLine(filepath.Join(dir, "txns.jsonl"), func(l []byte) error {
		var x struct {
			ID, Type, Date, Num, Name, Memo, User, Action, State string
			No                                                   int
			Created, Modified                                    int64
			Lines                                                []struct {
				Account, Name, Memo, Class, Amount, Cleared string
				Own                                         bool
			}
		}
		if err := json.Unmarshal(l, &x); err != nil {
			return err
		}
		dt, _ := time.Parse("2006-01-02", x.Date)
		if x.No > 0 {
			bk.Seqs = append(bk.Seqs, SeqNo{x.No, strings.TrimSpace(x.Type+" "+x.Num) + " of " + dt.Format("2 Jan 2006")})
		}
		void := x.Action == "voided"
		if x.State != "posted" && !void {
			return nil // estimates, orders, pending and memorised entries
		}
		t := &Txn{BookID: x.ID, No: fmt.Sprint(x.No), Type: x.Type, Date: dt, Num: x.Num, Name: x.Name, Memo: x.Memo, Entered: at(x.Created), User: x.User, Voided: void, Source: "Company file", Row: x.No}
		for _, y := range x.Lines {
			m, _ := ParseMoney(y.Amount)
			t.Lines = append(t.Lines, Line{Account: acc(y.Account), Name: y.Name, Memo: y.Memo, Class: y.Class, Amount: m, Cleared: y.Cleared})
		}
		b.Txns = append(b.Txns, t)
		byID[x.ID] = live{t, at(x.Modified), x.User}
		return nil
	})
	if err != nil {
		return err
	}

	group := map[string]int{}
	last := map[string]Audit{}
	rev := map[string]int{}
	err = eachLine(filepath.Join(dir, "audit.jsonl"), func(l []byte) error {
		var x struct {
			ID, Type, User, Date, Num, Memo, Name, Amount, Account string
			Revision                                               int
			Time                                                   int64
			DeleteTime                                             int64  `json:"delete_time"`
			DeleteUser                                             string `json:"delete_user"`
		}
		if err := json.Unmarshal(l, &x); err != nil {
			return err
		}
		if group[x.ID] == 0 {
			group[x.ID] = len(group) + 1
		}
		m, _ := ParseMoney(x.Amount)
		dt, _ := time.Parse("2006-01-02", x.Date)
		a := Audit{BookID: x.ID, Type: x.Type, Num: x.Num, Entered: at(x.Time), HasTime: x.Time > 0, User: x.User, State: "Saved", Date: dt, Name: x.Name, Memo: x.Memo, Account: acc(x.Account), Amount: m.Abs(), Group: group[x.ID], Row: x.Revision}
		if v, ok := byID[x.ID]; ok {
			// What the audit row leaves out, the entry itself can say, but only
			// what cannot have changed between versions.
			if a.Type == "" {
				a.Type = v.t.Type
			}
			if a.Num == "" && !slices.Contains(bk.AuditColumns, "number") {
				a.Num = v.t.Num
			}
			if x.Revision <= rev[x.ID] || rev[x.ID] == 0 {
				if x.User != "" {
					v.t.User = x.User // who entered it first
				}
				rev[x.ID] = x.Revision
			}
		}
		b.Audit = append(b.Audit, a)
		if p, ok := last[x.ID]; !ok || a.Entered.After(p.Entered) {
			last[x.ID] = a
		}
		if x.DeleteTime > 0 {
			d := a
			d.State, d.Entered, d.HasTime, d.User = "Deleted", at(x.DeleteTime), true, x.DeleteUser
			b.Audit = append(b.Audit, d)
		}
		return nil
	})
	if err != nil {
		return err
	}
	// The audit trail may hold only the versions that were replaced. Add the
	// present one, so the last change is seen too.
	ids := make([]string, 0, len(last))
	for id := range last {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		v, ok := byID[id]
		if a := last[id]; ok && v.modified.After(a.Entered.Add(2*time.Minute)) {
			var m Money
			if len(v.t.Lines) > 0 {
				m = v.t.Lines[0].Amount.Abs()
			}
			b.Audit = append(b.Audit, Audit{BookID: id, Type: v.t.Type, Num: v.t.Num, Entered: v.modified, HasTime: true, User: v.by, State: "Latest", Date: v.t.Date, Name: v.t.Name, Memo: v.t.Memo, Amount: m, Group: a.Group})
		}
	}
	b.AuditHas = map[string]bool{}
	for _, c := range bk.AuditColumns {
		b.AuditHas[c] = true
	}
	sort.Slice(bk.Seqs, func(i, j int) bool { return bk.Seqs[i].No < bk.Seqs[j].No })
	b.Book = bk
	return nil
}

// ImportNote describes the company file among the sources.
func (b *Books) ImportNote() Import {
	k := b.Book
	im := Import{File: k.File, SHA256: k.SHA256, Kind: "Company file", Rows: len(b.Txns)}
	if !k.Integrity.OK {
		im.Warnings = append(im.Warnings, "The file is damaged or incomplete, so entries may be missing. "+strings.Join(k.Integrity.Problems[:min(3, len(k.Integrity.Problems))], "; ")+".")
	}
	if n := k.LeftOut.Rows + k.Transactions.Damaged; n > 0 || k.LeftOut.Pages > 0 {
		im.Warnings = append(im.Warnings, fmt.Sprintf("%d rows and %d pages could not be read.", n, k.LeftOut.Pages))
	}
	if k.LeftOut.Tables > 0 {
		im.Warnings = append(im.Warnings, fmt.Sprintf("%d tables with postings are of a kind that the reader does not know.", k.LeftOut.Tables))
	}
	for _, g := range k.Gaps {
		im.Warnings = append(im.Warnings, "Not available: "+strings.ReplaceAll(g.Part, "_", " ")+" ("+g.Reason+").")
	}
	return im
}

// mergeParty adds a listed name, or fills in what the company file lacks.
func (b *Books) mergeParty(p Party) {
	for i := range b.Parties {
		q := &b.Parties[i]
		if q.Kind != p.Kind || !strings.EqualFold(strings.TrimSpace(q.Name), strings.TrimSpace(p.Name)) {
			continue
		}
		for _, f := range []struct {
			to   *string
			from string
		}{{&q.TaxID, p.TaxID}, {&q.Phone, p.Phone}, {&q.Email, p.Email}, {&q.Address, p.Address}, {&q.Bank, p.Bank}, {&q.Company, p.Company}} {
			if *f.to == "" {
				*f.to = f.from
			}
		}
		return
	}
	b.Parties = append(b.Parties, p)
}
