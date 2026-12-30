// Package ledger reads QuickBooks exports into one common form.
package ledger

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// Money is an amount in hundredths of the ledger currency.
type Money int64

func (m Money) Abs() Money {
	if m < 0 {
		return -m
	}
	return m
}
func (m Money) Float() float64 { return float64(m) / 100 }
func (m Money) String() string {
	n := m.Abs()
	s := strconv.FormatInt(int64(n/100), 10)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	if n%100 != 0 {
		s += fmt.Sprintf(".%02d", n%100)
	}
	if m < 0 {
		s = "-" + s
	}
	return s
}

type Line struct {
	Account string `json:"account"`
	Kind    string `json:"kind"` // bank, ap, ar, income, expense, equity, asset, liability
	Name    string `json:"name,omitempty"`
	Memo    string `json:"memo,omitempty"`
	Class   string `json:"class,omitempty"`
	Amount  Money  `json:"amount"`            // debit positive
	Cleared string `json:"cleared,omitempty"` // state on the bank statement, from a company file
}

type Txn struct {
	ID       int       `json:"id"`
	BookID   string    `json:"-"`
	No       string    `json:"no"` // QuickBooks transaction number
	Type     string    `json:"type"`
	Date     time.Time `json:"date"`
	Num      string    `json:"num"`
	Name     string    `json:"name"`
	Memo     string    `json:"memo"`
	Lines    []Line    `json:"lines"`
	Entered  time.Time `json:"entered"`
	User     string    `json:"user"`
	Voided   bool      `json:"voided"`
	Source   string    `json:"source"`
	Row      int       `json:"row"`
	Amount   Money     `json:"amount"`   // gross size
	PaidOut  Money     `json:"paid_out"` // money that left bank or cash
	Received Money     `json:"received"`

	// Key stays the same when files are loaded again, unlike ID.
	Key string `json:"key"`
}

func (t *Txn) T() string { return strings.ToLower(t.Type) }
func (t *Txn) IsJournal() bool {
	s := t.T()
	return strings.Contains(s, "journal")
}
func (t *Txn) IsBill() bool {
	s := t.T()
	return s == "bill" || s == "credit card charge" || s == "vendor bill" || s == "item receipt"
}
func (t *Txn) IsPayment() bool { return t.PaidOut > 0 && !t.IsTransfer() }
func (t *Txn) IsTransfer() bool {
	if t.T() == "transfer" {
		return true
	}
	for _, l := range t.Lines {
		if l.Kind != "bank" {
			return false
		}
	}
	return len(t.Lines) > 0
}

// IsCost reports whether the document charges an expense or asset directly.
func (t *Txn) IsCost() bool {
	for _, l := range t.Lines {
		if l.Kind == "expense" && l.Amount > 0 {
			return true
		}
	}
	return false
}

// Cash reports whether money left a cash or petty cash account.
func (t *Txn) Cash() bool {
	for _, l := range t.Lines {
		if l.Kind == "bank" && l.Amount < 0 && cashRe.MatchString(l.Account) {
			return true
		}
	}
	return false
}

type Audit struct {
	BookID  string    `json:"-"`
	Type    string    `json:"type"`
	Num     string    `json:"num"`
	Entered time.Time `json:"entered"`
	HasTime bool      `json:"has_time"`
	User    string    `json:"user"`
	State   string    `json:"state"`
	Date    time.Time `json:"date"`
	Name    string    `json:"name"`
	Memo    string    `json:"memo"`
	Account string    `json:"account"`
	Amount  Money     `json:"amount"`
	Group   int       `json:"group"` // versions of the same transaction
	Row     int       `json:"row"`
}

type Party struct {
	Kind    string `json:"kind"` // vendor, employee, customer
	Name    string `json:"name"`
	Company string `json:"company,omitempty"`
	TaxID   string `json:"tax_id,omitempty"`
	Phone   string `json:"phone,omitempty"`
	Email   string `json:"email,omitempty"`
	Address string `json:"address,omitempty"`
	Bank    string `json:"bank,omitempty"`
	// Only a company file tells these.
	Created  time.Time `json:"created"`
	Inactive bool      `json:"inactive,omitempty"`
}

type BankLine struct {
	Date   time.Time `json:"date"`
	Amount Money     `json:"amount"` // money in positive
	Text   string    `json:"text"`
	Ref    string    `json:"ref"`
	Row    int       `json:"row"`

	File    string `json:"file"`
	Balance *Money `json:"balance"` // as printed after this line, if it is
}

type Import struct {
	File     string   `json:"file"`
	SHA256   string   `json:"sha256"`
	Kind     string   `json:"kind"`
	Rows     int      `json:"rows"`
	Warnings []string `json:"warnings"`
}

type Books struct {
	Txns    []*Txn     `json:"txns"`
	Audit   []Audit    `json:"audit"`
	Parties []Party    `json:"parties"`
	Bank    []BankLine `json:"bank"`
	Types   map[string]string
	Imports []Import `json:"imports"`

	// The ledger account of each statement file, when the user has chosen one.
	BankAccount map[string]string `json:"-"`

	Book     *Book           `json:"-"` // set when a company file was read directly
	Exported []*Txn          `json:"-"` // a journal export, to compare with the company file
	AuditHas map[string]bool `json:"-"` // what the audit trail tells of each version
}

func New() *Books { return &Books{Types: map[string]string{}} }

var (
	cashRe    = regexp.MustCompile(`(?i)\b(petty|cash|caisse|kassa|imprest)\b`)
	bankRe    = regexp.MustCompile(`(?i)\b(bank|banque|petty|cash|caisse|checking|current account|savings|momo|mobile money|airtel money|undeposited|ecobank|i&m|kcb|bpr|cogebanque|bk|imprest)\b`)
	notBankRe = regexp.MustCompile(`(?i)(bank (charge|fee|commission|interest)|charges|fees|loan|cash (transfers?|assistance|grants?|support|for work|vouchers?)|monetaires?)`)
	apRe      = regexp.MustCompile(`(?i)(accounts? payable|creditors|\ba/p\b)`)
	arRe      = regexp.MustCompile(`(?i)(accounts? receivable|debtors|\ba/r\b)`)
	incomeRe  = regexp.MustCompile(`(?i)\b(income|revenue|sales|grants? (received|income)|donations? received|contributions? received)\b`)
	equityRe  = regexp.MustCompile(`(?i)(equity|retained earnings|fund balance|opening balance|net assets)`)
	liabRe    = regexp.MustCompile(`(?i)(payable|liabilit|accru|loan|paye|rssb|withholding|deferred|unearned)`)
	lentRe    = regexp.MustCompile(`(?i)(loans? (to|receivable)|due from|lent to)`)
	assetRe   = regexp.MustCompile(`(?i)(advance|prepaid|receivable|deposits? paid|fixed asset|accumulated|inventory|staff loan|equipment at cost|vehicles? at cost)`)
)

// Charts of accounts almost always number balance sheet assets from 1000.
var asset1Re = regexp.MustCompile(`^1\d{3,4}\b`)

func typeKind(t string) string {
	switch strings.ToUpper(strings.TrimSpace(t)) {
	case "BANK":
		return "bank"
	case "AP", "ACCOUNTS PAYABLE":
		return "ap"
	case "AR", "ACCOUNTS RECEIVABLE":
		return "ar"
	case "INC", "EXINC", "INCOME", "OTHER INCOME":
		return "income"
	case "EXP", "EXEXP", "COGS", "EXPENSE", "OTHER EXPENSE", "COST OF GOODS SOLD":
		return "expense"
	case "EQUITY":
		return "equity"
	case "OCLIAB", "LTLIAB", "CCARD", "OTHER CURRENT LIABILITY", "LONG TERM LIABILITY", "CREDIT CARD":
		return "liability"
	case "OCASSET", "FIXASSET", "OASSET", "OTHER CURRENT ASSET", "FIXED ASSET", "OTHER ASSET":
		return "asset"
	}
	return ""
}

func (b *Books) kindOf(acc string) string {
	if k := b.Types[strings.ToLower(acc)]; k != "" {
		return k
	}
	switch {
	case apRe.MatchString(acc):
		return "ap"
	case arRe.MatchString(acc):
		return "ar"
	case lentRe.MatchString(acc):
		return "asset"
	case equityRe.MatchString(acc) && !regexp.MustCompile(`(?i)equity bank`).MatchString(acc):
		return "equity"
	case (bankRe.MatchString(acc) || regexp.MustCompile(`(?i)equity bank`).MatchString(acc)) && !notBankRe.MatchString(acc):
		return "bank"
	case assetRe.MatchString(acc):
		return "asset"
	case liabRe.MatchString(acc):
		return "liability"
	case incomeRe.MatchString(acc):
		return "income"
	case asset1Re.MatchString(acc):
		return "asset"
	}
	return "expense"
}

// Finish classifies accounts, sizes every transaction and orders the books.
func (b *Books) Finish() {
	// Transaction types tell which account is the bank, whatever it is called.
	inferred := map[string]string{}
	for _, t := range b.Txns {
		ty := t.T()
		for i, l := range t.Lines {
			k := strings.ToLower(l.Account)
			if b.Types[k] != "" || inferred[k] != "" {
				continue
			}
			switch {
			case strings.HasPrefix(ty, "bill pmt") && l.Amount < 0, ty == "check" && i == 0 && l.Amount < 0, ty == "paycheck" && i == 0 && l.Amount < 0, ty == "deposit" && i == 0 && l.Amount > 0:
				if !liabRe.MatchString(l.Account) {
					inferred[k] = "bank"
				}
			case ty == "bill" && i == 0 && l.Amount < 0:
				inferred[k] = "ap"
			case ty == "invoice" && i == 0 && l.Amount > 0:
				inferred[k] = "ar"
			}
		}
	}
	for k, v := range inferred {
		b.Types[k] = v
	}
	sort.SliceStable(b.Txns, func(i, j int) bool { return b.Txns[i].Date.Before(b.Txns[j].Date) })
	for i, t := range b.Txns {
		t.ID = i + 1
		var deb, out, in Money
		for j := range t.Lines {
			l := &t.Lines[j]
			l.Kind = b.kindOf(l.Account)
			if l.Amount > 0 {
				deb += l.Amount
			}
			if l.Kind == "bank" {
				if l.Amount < 0 {
					out -= l.Amount
				} else {
					in += l.Amount
				}
			}
			if t.Name == "" && l.Name != "" {
				t.Name = l.Name
			}
			if t.Memo == "" {
				t.Memo = l.Memo
			}
		}
		t.Amount = deb
		if deb == 0 {
			t.Amount = out
		}
		t.PaidOut, t.Received = max(out-in, 0), max(in-out, 0)
	}
	b.setKeys()
	if b.Book == nil {
		b.joinAudit()
	}
	for _, t := range b.Exported {
		for _, l := range t.Lines {
			if l.Amount > 0 {
				t.Amount += l.Amount
			}
		}
	}
}

// setKeys names every entry by its content. Equal entries are numbered.
func (b *Books) setKeys() {
	n := map[string]int{}
	for _, t := range b.Txns {
		h := sha256.Sum256([]byte(fmt.Sprintf("%s|%s|%s|%s|%d", t.Date.Format("20060102"), t.T(), t.Num, Norm(t.Name), t.Amount)))
		k := hex.EncodeToString(h[:7])
		if n[k]++; n[k] > 1 {
			t.Key = fmt.Sprintf("%s-%d", k, n[k])
		} else {
			t.Key = k
		}
	}
}

// ByKey finds an entry again.
func (b *Books) ByKey() map[string]*Txn {
	m := make(map[string]*Txn, len(b.Txns))
	for _, t := range b.Txns {
		m[t.Key] = t
	}
	return m
}

func (b *Books) joinAudit() {
	type k struct{ ty, num, name string }
	first := map[k]Audit{}
	for _, a := range b.Audit {
		if a.Entered.IsZero() || a.Num == "" {
			continue
		}
		key := k{strings.ToLower(a.Type), a.Num, Norm(a.Name)}
		if p, ok := first[key]; !ok || a.Entered.Before(p.Entered) {
			first[key] = a
		}
	}
	for _, t := range b.Txns {
		if a, ok := first[k{t.T(), t.Num, Norm(t.Name)}]; ok && t.Num != "" {
			if t.Entered.IsZero() || a.Entered.Before(t.Entered) {
				t.Entered = a.Entered
			}
			if t.User == "" {
				t.User = a.User
			}
		}
	}
}

func (b *Books) Period() (from, to time.Time) {
	for _, t := range b.Txns {
		if t.Date.IsZero() {
			continue
		}
		if from.IsZero() || t.Date.Before(from) {
			from = t.Date
		}
		if t.Date.After(to) {
			to = t.Date
		}
	}
	return
}

func (b *Books) PartiesOf(kind string) []Party {
	var out []Party
	for _, p := range b.Parties {
		if p.Kind == kind {
			out = append(out, p)
		}
	}
	return out
}

var legal = map[string]bool{"ltd": true, "limited": true, "llc": true, "inc": true, "plc": true, "co": true, "company": true, "sarl": true, "ab": true, "the": true, "and": true, "enterprise": true, "enterprises": true}

// Norm reduces a name to its telling words so small spelling changes match.
func Norm(s string) string {
	f := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
	var k []string
	for _, w := range f {
		if !legal[w] {
			k = append(k, w)
		}
	}
	slices.Sort(k)
	return strings.Join(k, " ")
}

func Digits(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsDigit(r) {
			return r
		}
		return -1
	}, s)
}

// Round drops the hundredths.
func (m Money) Round() Money { return m / 100 * 100 }
