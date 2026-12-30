package ledger

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var headers = map[string][]string{
	"no":       {"trans #", "trans no", "transaction id", "transaction number", "trans id", "txn id", "transaction_id"},
	"type":     {"type", "transaction type", "txn type", "kind"},
	"date":     {"date", "transaction date", "txn date", "posting date", "value date"},
	"num":      {"num", "no.", "ref number", "doc number", "check #", "cheque no", "cheque number", "number", "ref no.", "num."},
	"name":     {"name", "payee", "source name", "vendor", "employee", "full name", "vendor name", "supplier", "vendor/payee"},
	"memo":     {"memo", "memo/description", "description", "narration", "details", "particulars", "transaction details"},
	"account":  {"account", "account name", "distribution account", "full account"},
	"split":    {"split", "split account"},
	"class":    {"class", "donor", "project", "location", "class name", "customer/project"},
	"debit":    {"debit", "debits", "withdrawal", "withdrawals", "paid out", "money out", "debit amount"},
	"credit":   {"credit", "credits", "deposit", "deposits", "paid in", "money in", "credit amount"},
	"amount":   {"amount", "home amount", "transaction amount"},
	"balance":  {"balance", "running balance", "closing balance", "ledger balance", "book balance", "solde"},
	"entered":  {"entered/last modified", "last modified", "entered", "create date", "created", "date/time", "date changed", "time created"},
	"user":     {"last modified by", "modified by", "created by", "user", "entered by", "last modified by user"},
	"state":    {"state", "status", "event"},
	"company":  {"company", "company name"},
	"taxid":    {"tax id", "tin", "tax id no.", "vendor tax id", "business id no./social insurance no.", "ss no.", "tax number", "vat number"},
	"phone":    {"phone", "main phone", "phone numbers", "telephone", "mobile", "phone number"},
	"email":    {"email", "main email", "e-mail", "email address"},
	"address":  {"address", "bill from", "bill from 1", "street", "billing address", "street address"},
	"bank":     {"bank account", "account no.", "bank account no.", "account number", "bank account number", "iban", "print on check as account"},
	"ref":      {"reference", "ref", "transaction ref", "bank reference"},
	"acctype":  {"account type", "detail type"},
	"voided":   {"is_voided", "voided"},
	"rowlabel": {"account full name"},
}

type table struct {
	col  map[string]int
	rows [][]string
	at   int // index of the first data row
	head []string
}

func (t table) get(r []string, k string) string {
	if i, ok := t.col[k]; ok && i < len(r) {
		return strings.TrimSpace(r[i])
	}
	return ""
}
func (t table) has(ks ...string) bool {
	for _, k := range ks {
		if _, ok := t.col[k]; !ok {
			return false
		}
	}
	return true
}

func findHeader(rows [][]string) (table, bool) {
	best, bestN := table{}, 0
	for i, r := range rows {
		if i > 25 {
			break
		}
		col := map[string]int{}
		for j, c := range r {
			c = strings.ToLower(strings.Join(strings.Fields(c), " "))
			if c == "" {
				continue
			}
			for k, syn := range headers {
				if _, dup := col[k]; !dup && slices.Contains(syn, c) {
					col[k] = j
				}
			}
		}
		if len(col) > bestN {
			best, bestN = table{col: col, rows: rows, at: i + 1, head: r}, len(col)
		}
	}
	return best, bestN >= 2
}

// ReadFile imports one export and says what it was taken to be.
func (b *Books) ReadFile(p string, dayFirst string) (Import, error) {
	im := Import{File: filepath.Base(p), SHA256: fileHash(p)}
	var rows [][]string
	switch strings.ToLower(filepath.Ext(p)) {
	case ".xlsx", ".xlsm":
		sh, err := readXLSX(p)
		if err != nil {
			return im, err
		}
		best := 0
		for _, s := range sh {
			if t, ok := findHeader(s.rows); ok && len(t.col)*1000+min(len(s.rows), 900) > best {
				best, rows = len(t.col)*1000+min(len(s.rows), 900), s.rows
			}
		}
		if rows == nil {
			return im, errors.New("no table with known column names was found")
		}
	case ".iif":
		raw, err := os.ReadFile(p)
		if err != nil {
			return im, err
		}
		return b.readIIF(im, text(raw), dayFirst)
	case ".qbo", ".ofx", ".qfx":
		raw, err := os.ReadFile(p)
		if err != nil {
			return im, err
		}
		return b.readOFX(im, text(raw))
	case ".csv", ".txt", ".tsv":
		raw, err := os.ReadFile(p)
		if err != nil {
			return im, err
		}
		if rows, err = readCSV(text(raw)); err != nil {
			return im, err
		}
	case ".xls":
		return im, errors.New("open this file in Excel and save it as .xlsx first")
	case ".qbw", ".qbb", ".qbm", ".qba", ".qbx":
		return im, errors.New("backups and accountant's files cannot be read directly. Restore the file in QuickBooks first, then add the .qbw file")
	default:
		return im, errors.New("this file type is not supported. Use .xlsx, .csv, .iif, .qbo or .ofx")
	}
	t, ok := findHeader(rows)
	if !ok {
		return im, errors.New("no table with known column names was found. The first rows must contain headings such as Date, Name, Account and Amount")
	}
	dp, warn := dateOrder(t, dayFirst)
	if warn != "" {
		im.Warnings = append(im.Warnings, warn)
	}
	lowName := strings.ToLower(im.File)
	switch {
	case t.has("entered", "user") && (t.has("state") || strings.Contains(lowName, "audit")):
		if b.Book != nil && b.AuditHas["amount"] {
			im.Kind, im.Rows = "Audit trail", len(t.rows)-t.at
			im.Warnings = append(im.Warnings, "The audit trail inside the company file is used instead.")
			break
		}
		b.Audit = nil
		b.readAudit(&im, t, dp)
		b.AuditHas = map[string]bool{"time": true, "user": true, "deleted": true, "date": true, "number": true, "name": true, "amount": true}
	case t.has("acctype") && t.has("account") && !t.has("date"):
		im.Kind = "Account list"
		for _, r := range t.rows[t.at:] {
			if k := typeKind(t.get(r, "acctype")); k != "" && t.get(r, "account") != "" {
				b.Types[strings.ToLower(t.get(r, "account"))] = k
				im.Rows++
			}
		}
	case t.has("date") && (t.has("debit") || t.has("credit") || t.has("amount")) && (t.has("account") || t.has("split") || t.has("type")):
		before := len(b.Txns)
		b.readJournal(&im, t, dp)
		if b.Book != nil && im.Rows > 0 {
			// The company file is the source. The export is checked against it.
			add := b.Txns[before:]
			b.Txns = b.Txns[:before:before]
			if overlap(b.Exported, add) {
				return im, errors.New("most of these transactions are already loaded from another export")
			}
			b.Exported = append(b.Exported, add...)
			im.Kind += ", compared with the company file"
			break
		}
		if im.Rows == 0 && t.has("memo") {
			b.readBank(&im, t, dp)
		} else if overlap(b.Txns[:before], b.Txns[before:]) {
			b.Txns = b.Txns[:before]
			return im, errors.New("most of these transactions are already loaded from another file. Loading them twice would create false duplicates")
		}
	case t.has("date") && (t.has("debit", "credit") || t.has("amount")):
		b.readBank(&im, t, dp)
	case !t.has("date") && t.has("name") && (t.has("taxid") || t.has("phone") || t.has("address") || t.has("bank") || t.has("email")):
		b.readParties(&im, t, lowName)
	default:
		return im, errors.New("the columns were not recognised as a journal, audit trail, contact list or bank statement")
	}
	if im.Rows == 0 {
		return im, fmt.Errorf("the file was read as %s but had no usable rows", strings.ToLower(im.Kind))
	}
	b.Imports = append(b.Imports, im)
	return im, nil
}

func readCSV(s string) ([][]string, error) {
	r := csv.NewReader(strings.NewReader(s))
	r.FieldsPerRecord, r.LazyQuotes = -1, true
	first := ""
	for l := range strings.Lines(s) { // a title can stand above the table
		if strings.ContainsAny(l, ";,\t") {
			first = l
			break
		}
	}
	if strings.Count(first, ";") > strings.Count(first, ",") {
		r.Comma = ';'
	} else if strings.Count(first, "\t") > strings.Count(first, ",") {
		r.Comma = '\t'
	}
	// The reader skips empty lines. They are kept here, so that row numbers are
	// the same as in Excel.
	var out [][]string
	for {
		for rest := s[r.InputOffset():]; ; {
			if strings.HasPrefix(rest, "\r\n") {
				rest = rest[2:]
			} else if strings.HasPrefix(rest, "\n") {
				rest = rest[1:]
			} else {
				break
			}
			out = append(out, []string{})
		}
		row, err := r.Read()
		if err == io.EOF {
			return out, nil
		}
		if err != nil {
			return out, err
		}
		out = append(out, row)
	}
}

func fileHash(p string) string {
	f, err := os.Open(p)
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))
}

func text(b []byte) string {
	b = bytes.TrimPrefix(b, []byte("\xef\xbb\xbf"))
	if len(b) > 1 && b[0] == 0xff && b[1] == 0xfe {
		b = bytes.ReplaceAll(b[2:], []byte{0}, nil)
	}
	if utf8.Valid(b) {
		return string(b)
	}
	r := make([]rune, len(b)) // Windows Western text
	for i, c := range b {
		r[i] = rune(c)
	}
	return string(r)
}

var slashDate = regexp.MustCompile(`^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})`)

// dateOrder decides whether 03/04/2026 means 3 April or March 4.
func dateOrder(t table, pref string) (dayFirst bool, warn string) {
	if pref == "dmy" {
		return true, ""
	}
	if pref == "mdy" {
		return false, ""
	}
	n := 0
	for _, r := range t.rows[t.at:] {
		m := slashDate.FindStringSubmatch(t.get(r, "date"))
		if m == nil {
			continue
		}
		n++
		a, _ := strconv.Atoi(m[1])
		c, _ := strconv.Atoi(m[2])
		if a > 12 {
			return true, ""
		}
		if c > 12 {
			return false, ""
		}
	}
	if n > 0 {
		return true, "Every date in this file could be read as day/month or month/day. Day first was assumed. Change it under Settings if that is wrong."
	}
	return true, ""
}

var layouts = []string{"2006-01-02T15:04:05", "2006-01-02 15:04:05", "2006-01-02 15:04", "2006-01-02", "2 Jan 2006", "2 January 2006", "Jan 2, 2006", "January 2, 2006", "2-Jan-2006", "2-Jan-06", "20060102"}

func ParseDate(s string, dayFirst bool) (time.Time, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Time{}, false
	}
	if f, err := strconv.ParseFloat(s, 64); err == nil {
		if f > 20000 && f < 80000 { // Excel serial
			days := math.Floor(f)
			sec := math.Round((f - days) * 86400)
			return time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC).AddDate(0, 0, int(days)).Add(time.Duration(sec) * time.Second), sec > 0
		}
	}
	if m := slashDate.FindStringSubmatch(s); m != nil {
		a, _ := strconv.Atoi(m[1])
		c, _ := strconv.Atoi(m[2])
		y, _ := strconv.Atoi(m[3])
		if y < 100 {
			y += 2000
		}
		d, mo := a, c
		if !dayFirst {
			d, mo = c, a
		}
		if mo > 12 && d <= 12 {
			d, mo = mo, d
		}
		if mo < 1 || mo > 12 || d < 1 || d > 31 {
			return time.Time{}, false
		}
		base := time.Date(y, time.Month(mo), d, 0, 0, 0, 0, time.UTC)
		rest := strings.TrimSpace(s[len(m[0]):])
		for _, l := range []string{"15:04:05", "15:04", "3:04:05 PM", "3:04 PM", "03:04:05 PM", "03:04 PM"} {
			if x, err := time.Parse(l, strings.ToUpper(rest)); err == nil {
				return base.Add(time.Duration(x.Hour())*time.Hour + time.Duration(x.Minute())*time.Minute + time.Duration(x.Second())*time.Second), true
			}
		}
		return base, false
	}
	for _, l := range layouts {
		if t, err := time.Parse(l, s); err == nil {
			return t, strings.Contains(l, "15")
		}
	}
	return time.Time{}, false
}

func ParseMoney(s string) (Money, bool) {
	s = strings.TrimSpace(s)
	if s == "" || s == "-" {
		return 0, false
	}
	neg := false
	if strings.HasPrefix(s, "(") && strings.HasSuffix(s, ")") {
		neg, s = true, s[1:len(s)-1]
	}
	if strings.HasSuffix(s, "-") {
		neg, s = true, s[:len(s)-1]
	}
	if f, err := strconv.ParseFloat(s, 64); err == nil && !math.IsNaN(f) && math.Abs(f) < 9e15 { // plain or 1.2E7
		if neg {
			f = -f
		}
		return Money(math.Round(f * 100)), true
	}
	var d strings.Builder
	for _, r := range s {
		if (r >= '0' && r <= '9') || r == '.' || r == ',' || r == '-' {
			d.WriteRune(r)
		}
	}
	x := d.String()
	if x == "" {
		return 0, false
	}
	// The last separator is a decimal mark only if one or two digits follow it.
	i := strings.LastIndexAny(x, ".,")
	if i >= 0 && len(x)-i-1 <= 2 && strings.Count(x, x[i:i+1]) == 1 {
		x = strings.NewReplacer(".", "", ",", "").Replace(x[:i]) + "." + x[i+1:]
	} else {
		x = strings.NewReplacer(".", "", ",", "").Replace(x)
	}
	f, err := strconv.ParseFloat(x, 64)
	if err != nil {
		return 0, false
	}
	if neg {
		f = -f
	}
	return Money(math.Round(f * 100)), true
}

func (t table) amount(r []string) (Money, bool) {
	d, ok1 := ParseMoney(t.get(r, "debit"))
	c, ok2 := ParseMoney(t.get(r, "credit"))
	if ok1 || ok2 {
		return d - c, true
	}
	return ParseMoney(t.get(r, "amount"))
}

func only(r []string) string {
	v := ""
	for _, c := range r {
		if c = strings.TrimSpace(c); c != "" {
			if v != "" {
				return ""
			}
			v = c
		}
	}
	return v
}

func (b *Books) readJournal(im *Import, t table, dayFirst bool) {
	im.Kind = "Journal"
	byAccount := t.has("balance") || !t.has("account") // ledger layout, grouped by account
	if byAccount {
		im.Kind = "General ledger"
	}
	var cur *Txn
	keyed := map[string]*Txn{}
	section := ""
	bad, unbal := 0, 0
	var made []*Txn
	for i, r := range t.rows[t.at:] {
		row := t.at + i + 1
		if v := only(r); v != "" {
			low := strings.ToLower(v)
			if _, isNum := ParseMoney(v); !strings.HasPrefix(low, "total") && !(isNum && Digits(v) == v) {
				section = v
			}
			if t.has("no") && !byAccount { // Journal layout puts the number on its own row
				if strings.TrimSpace(t.get(r, "no")) != "" {
					cur = nil
				}
			}
			if t.get(r, "account") == "" {
				continue
			}
		}
		if len(r) > 0 && strings.HasPrefix(strings.ToLower(strings.TrimSpace(strings.Join(r[:min(3, len(r))], ""))), "total") && t.get(r, "date") == "" && t.get(r, "name") == "" {
			if !byAccount {
				cur = nil
			}
			continue
		}
		acc := t.get(r, "account")
		if acc == "" && byAccount {
			acc = section
		}
		amt, ok := t.amount(r)
		if acc == "" {
			// A subtotal or blank line closes the running transaction.
			if !byAccount {
				cur = nil
			}
			continue
		}
		if !ok {
			amt = 0
		}
		ds, no := t.get(r, "date"), t.get(r, "no")
		dt, _ := ParseDate(ds, dayFirst)
		if ds != "" && dt.IsZero() {
			bad++
			continue
		}
		if ds == "" && cur == nil {
			continue // opening balance and similar
		}
		mk := func() *Txn {
			x := &Txn{No: no, Type: t.get(r, "type"), Date: dt, Num: t.get(r, "num"), Name: t.get(r, "name"), Memo: t.get(r, "memo"), User: t.get(r, "user"), Source: im.File, Row: row}
			x.Entered, _ = ParseDate(t.get(r, "entered"), dayFirst)
			v := strings.ToLower(t.get(r, "voided"))
			x.Voided = v == "true" || v == "1" || v == "yes" || strings.HasPrefix(strings.ToUpper(x.Memo), "VOID")
			made = append(made, x)
			return x
		}
		if byAccount {
			k := no
			if k == "" {
				k = strings.Join([]string{ds, t.get(r, "type"), t.get(r, "num"), t.get(r, "name")}, "|")
			}
			if keyed[k] == nil {
				keyed[k] = mk()
			}
			cur = keyed[k]
		} else if cur == nil || (no != "" && no != cur.No) || (ds != "" && no == "" && (t.get(r, "type") != "" && t.get(r, "type") != cur.Type || !dt.Equal(cur.Date) || t.get(r, "num") != cur.Num || balanced(cur))) {
			cur = mk()
		}
		cur.Lines = append(cur.Lines, Line{Account: acc, Name: t.get(r, "name"), Memo: t.get(r, "memo"), Class: t.get(r, "class"), Amount: amt})
		im.Rows++
	}
	for _, x := range made {
		if !balanced(x) {
			unbal++
		}
	}
	b.Txns = append(b.Txns, made...)
	if bad > 0 {
		im.Warnings = append(im.Warnings, fmt.Sprintf("%d rows had a date that could not be read and were left out.", bad))
	}
	if unbal > 0 {
		im.Warnings = append(im.Warnings, fmt.Sprintf("%d of %d transactions do not balance. If that is most of them, the export is missing accounts or has a filter on.", unbal, len(made)))
	}
}

func balanced(t *Txn) bool {
	var s Money
	for _, l := range t.Lines {
		s += l.Amount
	}
	return s == 0 && len(t.Lines) > 1
}

var groupRe = regexp.MustCompile(`(?i)entered or modified by (.+)$`)

func (b *Books) readAudit(im *Import, t table, dayFirst bool) {
	im.Kind = "Audit trail"
	user, ty, num := "", "", ""
	group := len(b.Audit) + 1
	var last *Audit
	for i, r := range t.rows[t.at:] {
		row := t.at + i + 1
		if v := only(r); v != "" && t.get(r, "account") == "" && t.get(r, "amount") == "" {
			if m := groupRe.FindStringSubmatch(v); m != nil {
				user = strings.TrimSpace(m[1])
			} else if !strings.HasPrefix(strings.ToLower(v), "total") {
				// "Check 1042" or "Bill Pmt -Check 1042"
				group++
				last = nil
				ty, num = v, ""
				if j := strings.LastIndex(v, " "); j > 0 && Digits(v[j:]) != "" {
					ty, num = v[:j], v[j+1:]
				}
			}
			continue
		}
		en, hasT := ParseDate(t.get(r, "entered"), dayFirst)
		amt, okAmt := t.amount(r)
		if en.IsZero() {
			// Further split lines of the same version add nothing the tests use.
			if last != nil && okAmt && last.Amount == 0 {
				last.Amount = amt.Abs()
			}
			continue
		}
		a := Audit{Type: t.get(r, "type"), Num: t.get(r, "num"), Entered: en, HasTime: hasT, User: t.get(r, "user"), State: t.get(r, "state"), Name: t.get(r, "name"), Memo: t.get(r, "memo"), Account: t.get(r, "account"), Amount: amt.Abs(), Group: group, Row: row}
		a.Date, _ = ParseDate(t.get(r, "date"), dayFirst)
		if a.Type == "" {
			a.Type = ty
		}
		if a.Num == "" {
			a.Num = num
		}
		if a.User == "" {
			a.User = user
		}
		b.Audit = append(b.Audit, a)
		last = &b.Audit[len(b.Audit)-1]
		im.Rows++
	}
	// Flat exports have no group rows. Group by type and number instead.
	if ty == "" {
		ids := map[string]int{}
		for i := range b.Audit {
			a := &b.Audit[i]
			if a.Num == "" {
				a.Group = 1_000_000 + i
				continue
			}
			k := strings.ToLower(a.Type) + "|" + a.Num
			if ids[k] == 0 {
				ids[k] = 2_000_000 + i
			}
			a.Group = ids[k]
		}
	}
}

func (b *Books) readBank(im *Import, t table, dayFirst bool) {
	im.Kind = "Bank statement"
	for i, r := range t.rows[t.at:] {
		dt, _ := ParseDate(t.get(r, "date"), dayFirst)
		if dt.IsZero() {
			continue
		}
		amt, ok := t.amount(r)
		if t.has("debit") || t.has("credit") {
			amt = -amt // a bank's debit is money out
		}
		if !ok || amt == 0 {
			continue
		}
		ref := t.get(r, "ref")
		if ref == "" {
			ref = t.get(r, "num")
		}
		l := BankLine{Date: dt.Truncate(24 * time.Hour), Amount: amt, Text: strings.TrimSpace(t.get(r, "memo") + " " + t.get(r, "name")), Ref: ref, Row: t.at + i + 1, File: im.File}
		if m, ok := ParseMoney(t.get(r, "balance")); ok {
			l.Balance = &m
		}
		b.Bank = append(b.Bank, l)
		im.Rows++
	}
}

func (b *Books) readParties(im *Import, t table, file string) {
	kind := "vendor"
	h := strings.ToLower(strings.Join(t.head, " "))
	switch {
	case strings.Contains(h, "employee") || strings.Contains(file, "employee") || strings.Contains(file, "staff") || strings.Contains(file, "payroll"):
		kind = "employee"
	case strings.Contains(h, "customer") || strings.Contains(file, "customer"):
		kind = "customer"
	}
	im.Kind = map[string]string{"vendor": "Vendor list", "employee": "Employee list", "customer": "Customer list"}[kind]
	for _, r := range t.rows[t.at:] {
		n := t.get(r, "name")
		if n == "" || (strings.HasPrefix(strings.ToLower(n), "total") && only(r) != "") {
			continue
		}
		b.mergeParty(Party{Kind: kind, Name: n, Company: t.get(r, "company"), TaxID: t.get(r, "taxid"), Phone: t.get(r, "phone"), Email: t.get(r, "email"), Address: t.get(r, "address"), Bank: t.get(r, "bank")})
		im.Rows++
	}
}

func (b *Books) readIIF(im Import, s, pref string) (Import, error) {
	im.Kind = "IIF export"
	cols := map[string]map[string]int{}
	var recs [][]string
	var dates table
	dates.col = map[string]int{"date": 0}
	for _, l := range strings.Split(s, "\n") {
		f := strings.Split(strings.TrimRight(l, "\r"), "\t")
		for i := range f {
			f[i] = strings.Trim(strings.TrimSpace(f[i]), `"`)
		}
		if strings.HasPrefix(f[0], "!") {
			m := map[string]int{}
			for i, c := range f {
				m[strings.ToUpper(c)] = i
			}
			cols[f[0][1:]] = m
			continue
		}
		recs = append(recs, f)
		if f[0] == "TRNS" {
			if i, ok := cols["TRNS"]["DATE"]; ok && i < len(f) {
				dates.rows = append(dates.rows, []string{f[i]})
			}
		}
	}
	df, warn := dateOrder(dates, pref)
	if warn != "" {
		im.Warnings = append(im.Warnings, warn)
	}
	g := func(f []string, k string) string {
		if i, ok := cols[f[0]][k]; ok && i < len(f) {
			return f[i]
		}
		return ""
	}
	var cur *Txn
	for n, f := range recs {
		switch f[0] {
		case "ACCNT":
			if k := typeKind(g(f, "ACCNTTYPE")); k != "" {
				b.Types[strings.ToLower(g(f, "NAME"))] = k
				im.Rows++
			}
		case "VEND", "EMP", "CUST":
			k := map[string]string{"VEND": "vendor", "EMP": "employee", "CUST": "customer"}[f[0]]
			ad := strings.TrimSpace(strings.Join([]string{g(f, "ADDR1"), g(f, "ADDR2"), g(f, "ADDR3")}, " "))
			b.Parties = append(b.Parties, Party{Kind: k, Name: g(f, "NAME"), Company: g(f, "COMPANYNAME"), TaxID: g(f, "TAXID"), Phone: g(f, "PHONE1"), Email: g(f, "EMAIL"), Address: ad, Bank: g(f, "NOTEPAD_BANK")})
			im.Rows++
		case "TRNS", "SPL":
			if f[0] == "TRNS" {
				d, _ := ParseDate(g(f, "DATE"), df)
				cur = &Txn{No: g(f, "TRNSID"), Type: iifType(g(f, "TRNSTYPE")), Date: d, Num: g(f, "DOCNUM"), Name: g(f, "NAME"), Memo: g(f, "MEMO"), Source: im.File, Row: n + 1}
				if !d.IsZero() {
					b.Txns = append(b.Txns, cur)
				}
			}
			if cur != nil {
				a, _ := ParseMoney(g(f, "AMOUNT"))
				cur.Lines = append(cur.Lines, Line{Account: g(f, "ACCNT"), Name: g(f, "NAME"), Memo: g(f, "MEMO"), Class: g(f, "CLASS"), Amount: a})
				im.Rows++
			}
		case "ENDTRNS":
			cur = nil
		}
	}
	if im.Rows == 0 {
		return im, errors.New("the IIF file had no accounts, names or transactions")
	}
	b.Imports = append(b.Imports, im)
	return im, nil
}

func iifType(s string) string {
	switch strings.ToUpper(s) {
	case "CHECK":
		return "Check"
	case "BILL":
		return "Bill"
	case "BILLPMT":
		return "Bill Pmt -Check"
	case "GENERAL JOURNAL":
		return "General Journal"
	case "DEPOSIT":
		return "Deposit"
	case "TRANSFER":
		return "Transfer"
	}
	return s
}

var (
	ofxTrn = regexp.MustCompile(`(?i)<STMTTRN>`)
	ofxTag = regexp.MustCompile(`(?i)<([A-Z0-9.]+)>([^<\r\n]*)`)
)

func (b *Books) readOFX(im Import, s string) (Import, error) {
	im.Kind = "Bank feed"
	for i, m := range ofxTrn.Split(s, -1)[1:] {
		v := map[string]string{}
		for _, t := range ofxTag.FindAllStringSubmatch(m, -1) {
			if _, dup := v[strings.ToUpper(t[1])]; dup {
				continue // the tail after the last transaction repeats some tags
			}
			v[strings.ToUpper(t[1])] = strings.TrimSpace(t[2])
		}
		d := v["DTPOSTED"]
		if len(d) < 8 {
			continue
		}
		dt, err := time.Parse("20060102", d[:8])
		a, ok := ParseMoney(v["TRNAMT"])
		if err != nil || !ok {
			continue
		}
		ref := v["CHECKNUM"]
		if ref == "" {
			ref = v["FITID"]
		}
		b.Bank = append(b.Bank, BankLine{Date: dt, Amount: a, Text: strings.TrimSpace(v["NAME"] + " " + v["MEMO"]), Ref: ref, Row: i + 1, File: im.File})
		im.Rows++
	}
	if im.Rows == 0 {
		return im, errors.New("the bank feed had no transactions")
	}
	b.Imports = append(b.Imports, im)
	return im, nil
}

// overlap reports whether most new transactions are already in the books.
func overlap(old, add []*Txn) bool {
	if len(old) == 0 || len(add) == 0 {
		return false
	}
	key := func(t *Txn) string {
		var d Money
		for _, l := range t.Lines {
			if l.Amount > 0 {
				d += l.Amount
			}
		}
		return fmt.Sprintf("%s|%s|%s|%d", t.Date.Format("20060102"), t.T(), t.Num, d)
	}
	have := map[string]bool{}
	for _, t := range old {
		have[key(t)] = true
	}
	n := 0
	for _, t := range add {
		if have[key(t)] {
			n++
		}
	}
	return n*2 > len(add)
}
