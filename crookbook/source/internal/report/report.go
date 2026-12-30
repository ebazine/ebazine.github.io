package report

import (
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"

	"crookbook/internal/bestiary"
	"crookbook/internal/core"
	"crookbook/internal/finance"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
	"crookbook/internal/verify"
)

type Triage struct {
	Status string       `json:"status"` // open, followup, explained, confirmed
	Note   string       `json:"note"`   // what the examiner found
	Reply  string       `json:"reply"`  // what the partner said
	Papers string       `json:"papers"` // originals that were seen
	Amount ledger.Money `json:"amount"` // what the evidence supports
	At     string       `json:"at"`

	// The examiner's own severity for this finding, and the reason.
	Level    string `json:"level,omitempty"`
	LevelWhy string `json:"level_why,omitempty"`
}

type Input struct {
	Case, Partner, Examiner, Seal string
	BookOrigin                    string // evidence number of the company file
	Demo                          bool
	Checks                        []core.Check
	Manifest                      *core.Manifest
	Books                         *ledger.Books
	Result                        *fraud.Result
	Triage                        map[string]Triage

	Form     Form
	Exhibits []Exhibit
	Open     func(file string) ([]byte, error) // reads an exhibit
	Log      []core.Entry                      // the examiner's own steps
	LogErr   error
	Issued   []Issued
	Sample   []int // ordinary transactions mixed into the request list

	Finance *finance.Result
	Setup   finance.Setup
	Verify  *verify.Data
}

var statusName = map[string]string{"": "Open", "open": "Open", "followup": "Follow up", "explained": "Explained", "confirmed": "Supported by evidence"}
var strengthName = map[string]string{"strong": "Strong", "moderate": "Moderate", "weak": "Weak"}
var mapName = map[string]string{"found": "Indicators", "clear": "Nothing found", "untested": "Not tested", "outside": "Not visible in books"}

func (in Input) test(id string) fraud.Test {
	for _, t := range in.Result.Tests {
		if t.ID == id {
			return t.Test
		}
	}
	return fraud.Test{}
}

func (in Input) scheme(id string) string {
	for _, s := range fraud.Schemes {
		if s.ID == id {
			return s.Name
		}
	}
	return id
}

var fromPkg = regexp.MustCompile(`^E\d{4}_`)

// origin tells a reader whether a file is covered by the seal.
func (in Input) origin(file string) string {
	if b := in.Books.Book; b != nil && b.File == file {
		if in.BookOrigin != "" {
			return "Sealed package " + in.BookOrigin
		}
		return "Added by examiner"
	}
	if in.Manifest != nil && fromPkg.MatchString(file) {
		return "Sealed package " + file[:5]
	}
	return "Added by examiner"
}

func Workpapers(w io.Writer, in Input) error {
	r := in.Result
	sum := Sheet{Name: "Summary", Widths: []float64{34, 24, 12, 40, 12, 12, 24}, Rows: [][]any{
		{Title("Fraud and corruption indicators")}, {"Case", in.Case}, {"Partner", in.Partner}, {"Examiner", in.Examiner},
		{"Period covered", r.From + " to " + r.To}, {"Transactions read", r.Txns}, {"Run", r.RunUTC}, {},
		{"Indicators show where to ask questions. They are not proof of fraud."}, {},
		{"Area", "Result", "Findings", "Severity", "Tests run", "Not run", "Entries behind the findings"}}}
	if in.Demo {
		sum.Rows[0][0] = Title("Fraud and corruption indicators (invented demo data)")
	}
	for _, s := range r.Schemes {
		sum.Rows = append(sum.Rows, []any{s.Name, mapName[s.Status], s.Findings, r.Grading.CountText(s.Counts), s.Run, s.Skipped, s.Amount})
	}
	fi := Sheet{Name: "Findings", Head: 1, Filter: true, Widths: []float64{8, 14, 40, 30, 32, 52, 60, 18, 24, 20, 40, 40, 36, 12, 18, 44, 44}, Rows: [][]any{{"No.", "Severity", "Reason for the severity", "Area", "Test", "Finding", "Detail", "Amount", "Transactions", "Status", "Examiner's note", "Partner's reply", "Papers seen", "Exhibits", "Amount supported", "Common harmless reason", "What to ask for"}}}
	no := numbers(in)
	for _, f := range r.Findings {
		t, tr := in.test(f.Test), in.Triage[f.ID]
		var ids []string
		for i, n := range f.Txns {
			if i == 40 {
				ids = append(ids, "...")
				break
			}
			ids = append(ids, fmt.Sprint(n))
		}
		var amt any
		if tr.Amount > 0 {
			amt = tr.Amount
		}
		fi.Rows = append(fi.Rows, []any{no[f.ID], in.sevName(f), basis(f), in.scheme(t.Scheme), t.Name, f.Title, f.Detail, f.Amount, strings.Join(ids, ", "), statusName[tr.Status], tr.Note, tr.Reply, tr.Papers, exNos(in.exhibits(f.ID)), amt, t.Innocent, t.Next})
	}
	risk := map[int]fraud.TxnRisk{}
	for _, x := range r.Risks {
		risk[x.ID] = x
	}
	tx := Sheet{Name: "Transactions", Head: 1, Filter: true, Widths: []float64{8, 18, 12, 14, 32, 40, 18, 36, 16, 12, 18, 10, 40, 30, 9}, Rows: [][]any{{"ID", "Type", "Date", "Number", "Name", "Memo", "Amount", "Accounts", "Class", "Entered", "Entered by", "Tests that point at it", "Flagged by", "Source file", "Row"}}}
	for _, t := range in.Books.Txns {
		var acc, cl []string
		for _, l := range t.Lines {
			if len(acc) < 6 {
				acc = append(acc, l.Account)
			}
			if l.Class != "" && !strings.Contains(strings.Join(cl, "|"), l.Class) {
				cl = append(cl, l.Class)
			}
		}
		var by []string
		for _, id := range risk[t.ID].Tests {
			by = append(by, in.test(id).Name)
		}
		tx.Rows = append(tx.Rows, []any{t.ID, t.Type, t.Date, t.Num, t.Name, t.Memo, t.Amount, strings.Join(acc, "\n"), strings.Join(cl, ", "), t.Entered.Truncate(24 * time.Hour), t.User, risk[t.ID].Score, strings.Join(by, "\n"), t.Source, t.Row})
	}
	te := Sheet{Name: "Tests", Head: 1, Filter: true, Widths: []float64{32, 40, 12, 10, 60, 60}, Rows: [][]any{{"Area", "Test", "Status", "Findings", "What it looks for", "Why it was not run"}}}
	for _, t := range r.Tests {
		st := "Run"
		if t.Status == "skipped" {
			st = "Not run"
		}
		te.Rows = append(te.Rows, []any{in.scheme(t.Scheme), t.Name, st, t.Count, t.Looks, t.Reason})
	}
	im := Sheet{Name: "Sources", Head: 1, Widths: []float64{44, 20, 10, 28, 68, 60}, Rows: [][]any{{"File", "Read as", "Rows", "Origin", "SHA-256", "Warnings"}}}
	for _, i := range in.Books.Imports {
		im.Rows = append(im.Rows, []any{i.File, i.Kind, i.Rows, in.origin(i.File), i.SHA256, strings.Join(i.Warnings, " ")})
	}
	byID := map[string]fraud.Finding{}
	for _, f := range r.Findings {
		byID[f.ID] = f
	}
	th := Sheet{Name: "Theories", Head: 1, Filter: true, Widths: []float64{46, 12, 50, 62, 50, 40, 18, 20, 36, 56, 48, 48}, Rows: [][]any{{"Theory", "Support", "Explanation", "What supports it", "What speaks against it", "Also named", "Amount", "Status", "Examiner's note", "How to test it", "Papers to ask for", "Questions for interviews"}}}
	for _, k := range r.Cases {
		var sup, also []string
		for _, g := range k.Kinds {
			for _, id := range g.Findings {
				sup = append(sup, g.Name+": "+byID[id].Title)
			}
		}
		for _, l := range k.Links {
			also = append(also, l.Name+": "+l.Why)
		}
		tr := in.Triage[k.ID]
		th.Rows = append(th.Rows, []any{k.Title, strengthName[k.Strength], k.Story, strings.Join(sup, "\n"), strings.Join(append(append([]string{}, k.Against...), "Harmless explanation: "+k.Innocent), "\n"), strings.Join(also, "\n"), k.Amount, statusName[tr.Status], tr.Note, strings.Join(k.Steps, "\n"), strings.Join(k.Papers, "\n"), strings.Join(k.Ask, "\n")})
	}
	// What to ask the partner for. It names papers and entries, not suspicions.
	rq := Sheet{Name: "Request list", Head: 1, Filter: true, Widths: []float64{12, 18, 14, 34, 18, 60, 16, 40}, Rows: [][]any{{"Date", "Type", "Number", "Name", "Amount", "Papers", "Received", "Comment"}}}
	for _, id := range Requested(in) {
		t := in.Books.Txns[id-1]
		rq.Rows = append(rq.Rows, []any{t.Date, t.Type, t.Num, t.Name, t.Amount, papers(t), "", ""})
	}
	mp := Sheet{Name: "Fraud map", Head: 1, Filter: true, Widths: []float64{34, 36, 50, 20, 10, 36, 11, 60, 56}, Rows: [][]any{{"Group", "Type of fraud", "Meaning", "Result", "Findings", "Severity", "Tests run", "Tests", "What books cannot show"}}}
	for _, m := range r.Map {
		var ts []string
		for _, id := range m.Tests {
			ts = append(ts, in.test(id).Name)
		}
		mp.Rows = append(mp.Rows, []any{m.Branch, m.Name, m.What, mapName[m.Status], m.Findings, r.Grading.CountText(m.Counts), fmt.Sprintf("%d of %d", m.Run, len(m.Tests)), strings.Join(ts, "\n"), m.Blind})
	}
	be := Sheet{Name: "Bestiary", Head: 1, Filter: true, Widths: []float64{9, 26, 32, 24, 24, 60, 52, 20, 44, 60}, Rows: [][]any{{"Card", "Beast", "Method", "Tracks in these books", "Seen", "Signs", "Card's first test", "Status", "Examiner's note", "What to look for"}}}
	for _, t := range in.Tracks() {
		b, _ := bestiary.Get(t.ID)
		var sg []string
		for _, v := range t.Signs {
			sg = append(sg, v.Text+": "+map[string]string{"seen": "seen", "clear": "not seen", "untested": "not tested"}[v.Status])
		}
		seen := ""
		if len(t.Signs) > 0 {
			seen = fmt.Sprintf("%d of %d", t.Seen, len(t.Signs))
		}
		tr := in.Triage[BeastID(t.ID)]
		be.Rows = append(be.Rows, []any{b.Code, b.Name, b.Method, trackName(t), seen, strings.Join(sg, "\n"), b.First, beastStatus[tr.Status], tr.Note, b.Tells})
	}
	xs := Sheet{Name: "Exhibits", Head: 1, Widths: []float64{8, 40, 44, 50, 14, 68, 22}, Rows: [][]any{{"No.", "File", "Description", "Belongs to", "Bytes", "SHA-256", "Added"}}}
	for _, e := range in.Exhibits {
		to := byID[e.Finding].Title
		for _, k := range r.Cases {
			if k.ID == e.Finding {
				to = k.Title
			}
		}
		if b, ok := bestiary.Get(strings.TrimPrefix(e.Finding, "beast-")); ok {
			to = b.Name + ", " + b.Method
		}
		if v := in.VoucherTitle(e.Finding); v != "" {
			to = v
		}
		xs.Rows = append(xs.Rows, []any{e.No, e.Name, e.Caption, to, int(e.Size), e.SHA256, e.Added})
	}
	c := r.Config
	im.Rows = append(im.Rows, []any{}, []any{"Settings used"}, []any{"Limits", fmt.Sprint(c.Limits)}, []any{"Cash limit", c.CashLimit}, []any{"Project period", c.ProjectStart + " to " + c.ProjectEnd}, []any{"Split window, days", c.SplitDays}, []any{"Duplicate window, days", c.DupDays}, []any{"Late entry, days", c.BackdateDays}, []any{"Advance overdue, days", c.AdvanceDays}, []any{"Office hours", fmt.Sprintf("%d to %d", c.OfficeFrom, c.OfficeTo)})
	im.Rows = append(im.Rows, []any{"Donor payments entered", c.Disbursements}, []any{"Related parties entered", c.Watch}, []any{"Visit announced", c.Announced})
	sh := append([]Sheet{sum, th, fi, xs, rq}, verifySheets(in)...)
	sh = append(sh, be, mp, tx, te, im)
	if in.Manifest != nil {
		ev := Sheet{Name: "Evidence", Head: 1, Widths: []float64{9, 60, 26, 14, 68, 36, 22, 22}, Rows: [][]any{{"No.", "Original location", "Type", "Bytes", "SHA-256", "MD5", "Last changed (UTC)", "Collected (UTC)"}}}
		for _, i := range in.Manifest.Items {
			ev.Rows = append(ev.Rows, []any{i.ID, i.Source, i.Type, int(i.Size), i.SHA256, i.MD5, i.Modified, i.Collected})
		}
		ev.Rows = append(ev.Rows, []any{}, []any{"Seal", core.SealGroups(in.Seal)})
		for _, k := range in.Checks {
			s := "OK"
			if !k.OK {
				s = "FAILED"
			}
			ev.Rows = append(ev.Rows, []any{s, k.Item, k.Detail})
		}
		sh = append(sh, ev)
	}
	return WriteXLSX(w, in.Examiner, append(sh, severity(in)))
}

func exNos(es []Exhibit) string {
	var o []string
	for _, e := range es {
		o = append(o, fmt.Sprint(e.No))
	}
	return strings.Join(o, ", ")
}

// papers names what should exist on paper for a transaction.
func papers(t *ledger.Txn) string {
	switch {
	case t.IsJournal():
		return "Signed journal voucher with the calculation and papers behind it"
	case strings.Contains(strings.ToLower(t.Type), "paycheck"):
		return "Contract, payslip, timesheet and bank order for the month"
	case t.Received > 0:
		return "Receipt, deposit slip and bank statement page"
	case t.IsTransfer():
		return "Transfer order and both bank statement pages"
	case strings.Contains(strings.ToLower(t.Type), "bill p"):
		return "Payment voucher, payment order with beneficiary, bank statement page"
	case t.IsBill():
		return "Original invoice with tax receipt, purchase request, quotes, contract, proof of delivery"
	}
	return "Payment voucher, original receipt or invoice, approval, proof of payment"
}

// numbers gives every finding the number that it has in the PDF reports.
func numbers(in Input) map[string]int {
	by, no := findingsBy(in), map[string]int{}
	for _, k := range []string{"confirmed", "followup", "open", "explained"} {
		for _, f := range by[k] {
			no[f.ID] = len(no) + 1
		}
	}
	return no
}

func (in Input) sevName(f fraud.Finding) string {
	l, ok := in.Result.Grading.LevelOf(f.Level)
	if !ok && in.Result.Grading.Ready() {
		return "Not rated"
	}
	return l.Name
}

// basis says where the severity of a finding comes from.
func basis(f fraud.Finding) string {
	switch {
	case f.Own && f.Basis == "":
		return "Set by the examiner, without a reason"
	case f.Own:
		return "Set by the examiner: " + f.Basis
	}
	return f.Basis
}

// severity lists the user's rules, so that a reader can check them.
func severity(in Input) Sheet {
	g := in.Result.Grading
	o := Sheet{Name: "Severity", Widths: []float64{40, 46, 70, 60}, Rows: [][]any{{Title("Severity of findings")}}}
	if !g.Ready() {
		o.Rows = append(o.Rows, []any{"No severity is set in this case. Findings are listed by amount."})
		return o
	}
	for i, l := range g.Levels {
		v, _ := g.LevelOf(l.ID)
		t := ""
		if l.Serious {
			t = "Serious"
		}
		o.Rows = append(o.Rows, []any{fmt.Sprintf("Level %d", i+1), v.Name, t})
	}
	o.Rows = append(o.Rows, []any{}, []any{"Area", "Test", "Rule", "Where the rule comes from"})
	for _, t := range in.Result.Tests {
		r, from := g.RuleOf(t.ID)
		w := g.Words(r)
		if p := g.Problem(r, in.Result.Config.Currency); p != "" {
			w = "Not used. " + p
		}
		note := r.Note
		if note == "" {
			note = map[string]string{"test": "Rule for this test", "area": "Rule for the area", "all": "Rule for all tests"}[from]
		}
		o.Rows = append(o.Rows, []any{in.scheme(t.Scheme), t.Name, w, note})
	}
	return o
}
