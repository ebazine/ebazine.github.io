package report

import (
	"fmt"
	"io"
	"path/filepath"
	"strings"
	"time"

	"crookbook/internal/core"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
	"crookbook/internal/pdf"
	"crookbook/internal/verify"
)

const (
	cInk    pdf.Color = 0x17171c
	cSoft   pdf.Color = 0x5e5e68
	cRule   pdf.Color = 0xcacad0
	cAccent pdf.Color = 0x9c3609
	cDeep   pdf.Color = 0x141418
	cEmber  pdf.Color = 0xc1440e
	cBone   pdf.Color = 0xede7dc
	cFill   pdf.Color = 0xf3f3f5
	cHigh   pdf.Color = 0xa61f2b
	cMed    pdf.Color = 0x8a5200
	cOK     pdf.Color = 0x1f6b45
	cHiFill pdf.Color = 0xfbebec
	cYeFill pdf.Color = 0xfcf4e1
	cGrFill pdf.Color = 0xeaf5ee
)

// Kinds are the reports that can be saved.
var Kinds = []struct{ ID, Name string }{
	{"full", "Examination report"}, {"summary", "Summary for management"}, {"request", "Request for documents"}, {"evidence", "Evidence record"}, {"review", "Financial review"}, {"claim", "Costs not accepted"},
}

type doc struct {
	*pdf.Flow
	in   Input
	kind string
	name string
	no   map[string]int // finding numbers
	same map[string]int // transaction lists that were printed
	pics map[string]int // cards that are already in the file
}

func date(s string) string {
	for _, l := range []string{"2006-01-02", time.RFC3339, time.RFC3339Nano} {
		if t, err := time.Parse(l, s); err == nil {
			if l != "2006-01-02" {
				t = t.Local()
			}
			return t.Format("2 January 2006")
		}
	}
	return s
}
func dateTime(s string) string {
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t.UTC().Format("2006-01-02 15:04") + " UTC"
	}
	return s
}

// mark draws the sign of the program: a book that looks back at you.
func mark(d *pdf.Doc, x, y, k float64, book, spine, eye pdf.Color) {
	p := func(c pdf.Color, v ...float64) {
		for i := range v {
			if i%2 == 0 {
				v[i] = x + v[i]*k
			} else {
				v[i] = y + v[i]*k
			}
		}
		d.Poly(c, v...)
	}
	p(book, 10, 4, 54, 4, 56, 6, 56, 58, 54, 60, 10, 60, 8, 58, 8, 6)
	p(spine, 10, 4, 15, 4, 15, 60, 10, 60, 8, 58, 8, 6)
	p(eye, 20, 21, 34, 29, 34, 38, 33, 41.500, 30.500, 44, 27, 45, 23.500, 44, 21, 41.500, 20, 38)
	p(eye, 52, 21, 38, 29, 38, 38, 39, 41.500, 41.500, 44, 45, 45, 48.500, 44, 51, 41.500, 52, 38)
	p(book, 26, 31, 31, 31, 31, 38.500, 30.300, 40.300, 28.500, 41, 26.700, 40.300, 26, 38.500)
	p(book, 41, 31, 46, 31, 46, 38.500, 45.300, 40.300, 43.500, 41, 41.700, 40.300, 41, 38.500)
}

// Write saves one report as a PDF.
func Write(w io.Writer, kind string, in Input) error {
	var hide func(string) string
	if in.Form.HideNames && kind != "request" && kind != "claim" {
		hide, _ = Codes(in)
	}
	now := time.Now()
	return pdf.Build(w, func(d *pdf.Doc) error {
		x := &doc{in: in, kind: kind, same: map[string]int{}, pics: map[string]int{}, Flow: &pdf.Flow{Doc: d, L: 62, R: 58, Top: 66, Bot: 62, Ink: cInk, Soft: cSoft, Rule: cRule, Accent: cAccent, Size: 9.6, Filter: hide}}
		for _, k := range Kinds {
			if k.ID == kind {
				x.name = k.Name
			}
		}
		d.Created = now
		if kind != "request" && kind != "review" && kind != "claim" { // these go to the partner
			d.Tool = "Crookbook " + core.Version
		}
		d.Title, d.Author = x.name+": "+in.Partner, in.Examiner
		if hide != nil {
			d.Title = hide(d.Title)
		}
		by := findingsBy(in)
		x.no = numbers(in)
		var err error
		switch kind {
		case "full":
			d.Subject = "Fraud examination"
			err = x.full(by)
		case "summary":
			d.Subject = "Fraud examination"
			x.summary(by)
		case "request":
			d.Subject = "Request for documents"
			x.request()
		case "evidence":
			d.Subject = "Evidence record"
			x.evidenceRecord()
		case "review":
			d.Subject = "Financial review"
			err = x.review()
		case "claim":
			d.Subject = "Costs not accepted"
			err = x.claim()
		default:
			return fmt.Errorf("unknown report")
		}
		if err != nil {
			return err
		}
		x.frame()
		return nil
	})
}

// frame adds the running header and footer when the number of pages is known.
func (x *doc) frame() {
	f, total := x.in.Form, x.Page()
	for i := 1; i <= total; i++ {
		x.SetPage(i)
		if !f.Final && x.kind != "request" {
			x.Big("DRAFT", 150, cDeep)
		}
		if i == 1 && (x.kind == "full" || x.kind == "review") {
			continue
		}
		left := f.Number
		if x.kind != "request" {
			left = strings.TrimSpace(x.name + "  " + f.Number)
		}
		if i > 1 {
			x.Text(x.L, 38, pdf.Body, 8, cSoft, x.short(x.clean(x.in.Partner), 300))
			if x.kind != "request" && x.kind != "claim" && f.Marking != "" {
				x.Text(pdf.W-x.R-x.Width(pdf.Bold, 8, f.Marking), 38, pdf.Bold, 8, cSoft, f.Marking)
			}
			x.Line(x.L, 45, pdf.W-x.R, 45, .5, cRule)
		}
		y := pdf.H - 34
		x.Line(x.L, y-12, pdf.W-x.R, y-12, .5, cRule)
		x.Text(x.L, y, pdf.Body, 8, cSoft, x.short(left, 330))
		p := fmt.Sprintf("Page %d of %d", i, total)
		x.Text(pdf.W-x.R-x.Width(pdf.Body, 8, p), y, pdf.Body, 8, cSoft, p)
	}
}

func (x *doc) clean(s string) string {
	if x.Filter != nil {
		return x.Filter(s)
	}
	return s
}

func (x *doc) short(s string, w float64) string {
	r := []rune(s)
	for len(r) > 1 && x.Width(pdf.Body, 8, string(r)) > w {
		r = r[:len(r)-1]
	}
	return string(r)
}

func (x *doc) money(m ledger.Money) string { return x.in.Result.Config.Currency + " " + m.String() }

// supported adds up what the examiner says the evidence supports. An entry
// that several findings name counts once.
func (x *doc) supported(fs []fraud.Finding) (sum ledger.Money, without int) {
	ls := x.in.losses(fs)
	sum, _ = verify.Total(x.in.Books, ls)
	return sum, len(fs) - len(ls)
}

// once explains the total when findings concern the same entries.
func (x *doc) once(fs []fraud.Finding) {
	if _, sh := verify.Total(x.in.Books, x.in.losses(fs)); sh > 0 {
		x.S("Some findings concern the same entries. The total counts each entry once, so it is " + x.money(sh) + " lower than the amounts of the findings added together.")
	}
}

func (x *doc) cover() {
	in, f := x.in, x.in.Form
	x.AddPage()
	x.Rect(0, 0, pdf.W, 330, cDeep)
	mark(x.Doc, x.L-9, 52, 1.1, cEmber, 0x7d2a07, cBone)
	y := 190.0
	for _, l := range x.lines(x.clean(in.Partner), pdf.Head, 36, x.In()) {
		x.Text(x.L, y, pdf.Head, 36, 0xffffff, l)
		y += 39
	}
	x.Text(x.L, y+2, pdf.Body, 15, cBone, "Fraud examination report")
	x.Y = 366
	st := "Draft. Not for distribution as a final report"
	if f.Final {
		st = "Final"
	}
	x.KV(.28, [2]string{"Report number", f.Number}, [2]string{"Status", st}, [2]string{"Marking", f.Marking}, [2]string{"Case", in.Case}, [2]string{"Period in the books", date(in.Result.From) + " to " + date(in.Result.To)}, [2]string{"Prepared for", f.Recipient}, [2]string{"Examiner", join(in.Examiner, f.Role, f.Org)}, [2]string{"Reviewer", f.Reviewer}, [2]string{"Date", time.Now().Format("2 January 2006")})
	if in.Demo {
		x.Note(cEmber, cYeFill, pdf.B("Invented demo data. "), pdf.T("No real organisation or person is described here."))
	}
	if f.HideNames {
		x.P(pdf.Run{Text: "Names of staff, users and related people are replaced by codes. The examiner keeps the key.", C: cSoft})
	}
	x.P(pdf.Run{Text: "An indicator marks something that needs an explanation. Only findings listed as supported by evidence rest on papers that the examiner has seen. Whether anyone is guilty of an offence is for the authorities and courts to decide.", C: cSoft})
}

func (x *doc) lines(s string, face pdf.Face, size, w float64) (out []string) {
	cur := ""
	for _, v := range strings.Fields(s) {
		if cur != "" && x.Width(face, size, cur+" "+v) > w {
			out = append(out, cur)
			cur = v
		} else {
			cur = strings.TrimSpace(cur + " " + v)
		}
	}
	return append(out, cur)
}

func join(v ...string) string {
	var o []string
	for _, s := range v {
		if strings.TrimSpace(s) != "" {
			o = append(o, strings.TrimSpace(s))
		}
	}
	return strings.Join(o, ", ")
}

// figures shows the state of the findings as a small table.
func (x *doc) figures(by map[string][]fraud.Finding) {
	g := x.in.Result.Grading
	cnt := func(k, lv string) (c int) {
		for _, f := range by[k] {
			if f.Level == lv {
				c++
			}
		}
		return
	}
	var lv []string // the levels, and one for findings without
	cols := []pdf.Col{{Head: "Findings", W: 30}}
	if g.Ready() {
		for _, l := range g.Levels {
			lv = append(lv, l.ID)
		}
		for k := range by {
			if cnt(k, "") > 0 {
				lv = append(lv, "")
				break
			}
		}
		for _, id := range lv {
			h := "Not rated"
			if l, ok := g.LevelOf(id); ok {
				h = l.Name
			}
			cols = append(cols, pdf.Col{Head: h, W: 38 / float64(len(lv)), Right: true})
		}
	}
	cols = append(cols, pdf.Col{Head: "All", W: 8, Right: true}, pdf.Col{Head: "Amount supported", W: 24, Right: true})
	var rows [][][]pdf.Run
	for _, k := range []string{"confirmed", "followup", "explained", "open"} {
		amt := ""
		if k == "confirmed" {
			if s, _ := x.supported(by[k]); s > 0 {
				amt = x.money(s)
			}
		}
		nm := statusName[k]
		if k == "open" {
			nm = "Not assessed"
		}
		row := [][]pdf.Run{{pdf.B(nm)}}
		for _, id := range lv {
			row = append(row, []pdf.Run{pdf.T(fmt.Sprint(cnt(k, id)))})
		}
		rows = append(rows, append(row, []pdf.Run{pdf.T(fmt.Sprint(len(by[k])))}, []pdf.Run{pdf.T(amt)}))
	}
	x.Table(9, cols, rows)
}

func sevHead(r *fraud.Result) string {
	if r.Grading.Ready() {
		return "Severity"
	}
	return ""
}

func (x *doc) opening(by map[string][]fraud.Finding) {
	r := x.in.Result
	run := 0
	for _, t := range r.Tests {
		if t.Status == "run" {
			run++
		}
	}
	x.S(fmt.Sprintf("The examination covered %s transactions from %s to %s, with costs of %s. %d of %d tests for fraud and corruption could be run.", thousands(r.Txns), date(r.From), date(r.To), x.money(r.Spend), run, len(r.Tests)))
	s, w := x.supported(by["confirmed"])
	switch c := len(by["confirmed"]); {
	case c == 0:
		x.S("No finding has been marked as supported by evidence.")
	case s > 0 && w > 0:
		x.S(fmt.Sprintf("%s supported by evidence. For %d of them the examiner could put an amount on it, together %s.", n(c, "finding is", "findings are"), c-w, x.money(s)))
	case s > 0:
		x.S(fmt.Sprintf("%s supported by evidence, with a total amount of %s.", n(c, "finding is", "findings are"), x.money(s)))
	default:
		x.S(n(c, "finding is", "findings are") + " supported by evidence. No amount has been stated.")
	}
	x.once(by["confirmed"])
}

func thousands(v int) string { return strings.TrimSuffix(ledger.Money(v*100).String(), ".00") }

// sev writes the severity of a finding, if the user has set any.
func (x *doc) sev(f fraud.Finding) []pdf.Run {
	l, ok := x.in.Result.Grading.LevelOf(f.Level)
	if !ok {
		return []pdf.Run{pdf.T(x.in.sevName(f))}
	}
	var c pdf.Color
	fmt.Sscanf(l.Color, "#%06x", &c)
	return []pdf.Run{{Text: l.Name, Bold: true, Sw: &c}}
}

// severity explains whose levels and rules were used.
func (x *doc) severity() {
	r := x.in.Result
	g := r.Grading
	if !g.Ready() {
		x.S("No severity was set for the findings.")
		return
	}
	t := []pdf.Run{pdf.T("The severity of findings follows levels and rules that the examiner set. The levels, from the most serious, are ")}
	for i, l := range g.Levels {
		if i > 0 {
			t = append(t, pdf.T(", "))
		}
		t = append(t, x.sev(fraud.Finding{Level: l.ID})...)
	}
	x.P(append(t, pdf.T("."))...)
	own, moved := 0, 0
	for _, v := range r.Tests {
		if _, from := g.RuleOf(v.ID); from != "all" {
			own++
		}
	}
	for _, f := range r.Findings {
		if f.Own {
			moved++
		}
	}
	x.S("The rule for all tests is: " + g.Words(g.All) + ".")
	if own > 0 {
		x.S(n(own, "test has", "tests have") + " another rule. All rules are listed in the Excel workpapers.")
	}
	if moved > 0 {
		x.S(n(moved, "finding has", "findings have") + " a severity that the examiner set by judgement.")
	}
}

// finding writes one finding with everything that supports it.
func (x *doc) finding(f fraud.Finding, full bool) {
	t, tr := x.in.test(f.Test), x.in.Triage[f.ID]
	x.H2(fmt.Sprintf("Finding %d. %s", x.no[f.ID], f.Title), "f"+f.ID)
	var line []pdf.Run
	if x.in.Result.Grading.Ready() {
		line = append(x.sev(f), pdf.T(". "))
	}
	line = append(line, pdf.T(x.in.scheme(t.Scheme)+", test \""+t.Name+"\""))
	if f.Amount > 0 {
		line = append(line, pdf.T(", "+x.money(f.Amount)))
	}
	x.Para(9, 0, 4, cSoft, append(line, pdf.T("."))...)
	if f.Own {
		x.Para(9, 0, 4, cSoft, pdf.T("Severity "+strings.ToLower(basis(f)[:1])+basis(f)[1:]+"."))
	}
	x.S(f.Detail)
	if !full {
		return
	}
	row := func(k, v string) {
		if strings.TrimSpace(v) != "" {
			x.H3(k)
			x.Prose(v)
		}
	}
	row("What the examiner found", tr.Note)
	if tr.Amount > 0 {
		x.P(pdf.B("Amount that the evidence supports: "), pdf.T(x.money(tr.Amount)))
	}
	row("The partner's reply", tr.Reply)
	ex := x.in.exhibits(f.ID)
	if strings.TrimSpace(tr.Papers) != "" || len(ex) > 0 {
		x.H3("Papers and exhibits")
		if strings.TrimSpace(tr.Papers) != "" {
			x.Prose(tr.Papers)
		}
		for _, e := range ex {
			x.Bullet(pdf.Run{Text: fmt.Sprintf("Exhibit %d", e.No), To: fmt.Sprintf("x%d", e.No)}, pdf.T(". "+e.title()))
		}
	} else if x.in.status(f.ID) == "confirmed" {
		x.P(pdf.Run{Text: "No paper or exhibit is named for this finding.", Bold: true, C: cHigh})
	}
	if x.in.status(f.ID) == "followup" {
		x.H3("Still needed")
		x.S(t.Next)
	}
	if len(f.Txns) > 0 && x.in.Form.Txns && x.kind == "full" {
		x.P(pdf.Run{Text: n(len(f.Txns), "transaction", "transactions") + " in appendix A", To: "a" + f.ID})
	}
}

func (e Exhibit) title() string {
	if strings.TrimSpace(e.Caption) != "" {
		return e.Caption + " (" + e.Name + ")"
	}
	return e.Name
}

func (x *doc) full(by map[string][]fraud.Finding) error {
	in, f, r := x.in, x.in.Form, x.in.Result
	x.cover()

	// Contents, one page.
	type part struct{ title, key string }
	var toc []part
	x.New()
	contents := x.Page()
	h := func(title, key string) {
		toc = append(toc, part{title, key})
		x.H1(title, key)
	}

	x.New()
	h("Summary", "s-sum")
	if strings.TrimSpace(f.Conclusion) != "" {
		x.Prose(f.Conclusion)
	}
	x.opening(by)
	x.figures(by)
	if len(by["confirmed"]) > 0 {
		var rows [][][]pdf.Run
		for _, k := range by["confirmed"] {
			a := ""
			if v := in.Triage[k.ID].Amount; v > 0 {
				a = v.String()
			}
			rows = append(rows, [][]pdf.Run{{{Text: fmt.Sprint(x.no[k.ID]), To: "f" + k.ID}}, {pdf.T(k.Title)}, x.sev(k), {pdf.T(a)}, {pdf.T(fmt.Sprint(x.PageOf("f" + k.ID)))}})
		}
		x.H3("Supported by evidence")
		x.Table(9, []pdf.Col{{Head: "No.", W: 7}, {Head: "Finding", W: 49}, {Head: sevHead(r), W: 18}, {Head: r.Config.Currency, W: 17, Right: true}, {Head: "Page", W: 9, Right: true}}, rows)
	}
	var must, should []Gap
	for _, g := range Gaps(in) {
		if g.Must {
			must = append(must, g)
		} else {
			should = append(should, g)
		}
	}
	if len(must) > 0 {
		x.Need(60)
		x.H3("Open points when this report was saved")
		for _, g := range must {
			x.Bullet(pdf.T(g.Text))
		}
	}

	h("Mandate, scope and background", "s-man")
	x.section("Mandate", f.Mandate, "Not stated.")
	x.section("Scope", f.Scope, "Not stated.")
	x.section("Background", f.Background, "")

	h("How the work was done", "s-how")
	x.method()
	if strings.TrimSpace(f.Work) != "" {
		x.H3("Interviews, visits and other steps")
		x.Prose(f.Work)
	}

	if l := by["confirmed"]; len(l) > 0 {
		h("Findings supported by evidence", "s-con")
		for _, k := range l {
			x.finding(k, true)
		}
	}
	if l := by["followup"]; len(l) > 0 {
		h("Findings to follow up", "s-fol")
		x.S("These need more papers or answers. No conclusion has been drawn.")
		for _, k := range l {
			x.finding(k, true)
		}
	}
	x.theories(h)
	if f.Beasts {
		if err := x.beasts(h); err != nil {
			return err
		}
	}
	if l := by["explained"]; len(l) > 0 && f.Explained {
		h("Findings that were explained", "s-exp")
		x.S("The examiner accepted an explanation for these.")
		var rows [][][]pdf.Run
		for _, k := range l {
			nt := in.Triage[k.ID].Note
			if nt == "" {
				nt = "No explanation was written down."
			}
			rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(x.no[k.ID]))}, {pdf.T(k.Title)}, x.sev(k), {pdf.T(nt)}})
		}
		x.Table(9, []pdf.Col{{Head: "No.", W: 7}, {Head: "Finding", W: 37}, {Head: sevHead(r), W: 17}, {Head: "Explanation", W: 39}}, rows)
	}
	if f.OpenHigh {
		var hi []fraud.Finding
		rest := 0
		for _, k := range by["open"] {
			if r.Serious(k) {
				hi = append(hi, k)
			} else {
				rest++
			}
		}
		if len(hi)+rest > 0 {
			h("Not assessed", "s-open")
			if len(hi) > 0 {
				x.S("The program raised these indicators, but the examiner has not assessed them. They are questions, not results.")
				if len(hi) <= 25 {
					x.short3(hi)
				} else {
					var rows [][][]pdf.Run
					for _, k := range hi {
						a := ""
						if k.Amount > 0 {
							a = k.Amount.String()
						}
						rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(x.no[k.ID]))}, {pdf.T(k.Title)}, x.sev(k), {pdf.T(a)}})
					}
					x.Table(9, []pdf.Col{{Head: "No.", W: 7}, {Head: "Finding", W: 58}, {Head: sevHead(r), W: 17}, {Head: r.Config.Currency, W: 18, Right: true}}, rows)
				}
			}
			if rest > 0 {
				x.S(n(rest, "less serious indicator is", "less serious indicators are") + " listed in the Excel workpapers.")
			}
		}
	}
	if in.verified() {
		h("Donor reports, vouchers, bank and payroll", "s-ver")
		x.checks()
	}
	if c := in.Claim(); len(c.ByDonor) > 0 {
		h("Costs not accepted", "s-cla")
		x.S(fmt.Sprintf("Costs of %s are not accepted. They come from findings that are supported by evidence, from vouchers that failed, from salary beyond the time records and from entries that the examiner added. Each entry counts once for each project, and a payment counts as the bill that it settles.", x.money(c.Total)))
		x.claimTables(c)
	}
	if strings.TrimSpace(f.Reply) != "" {
		h("The partner's comments", "s-rep")
		x.Prose(f.Reply)
	}
	if strings.TrimSpace(f.Advice) != "" {
		h("Recommendations", "s-adv")
		x.advice()
	}
	h("Limits of the examination", "s-lim")
	if strings.TrimSpace(f.Limits) != "" {
		x.Prose(f.Limits)
	}
	x.limits()
	for _, g := range should {
		x.Bullet(pdf.T(g.Text))
	}
	x.sign()

	if f.Txns {
		x.New()
		h("Appendix A. Transactions behind the findings", "s-a")
		x.S("Numbers in the first column are the same as in the Excel workpapers.")
		for _, k := range append(append([]fraud.Finding{}, by["confirmed"]...), by["followup"]...) {
			x.txns(k)
		}
		if len(by["confirmed"])+len(by["followup"]) == 0 {
			x.S("No finding is supported or being followed up, so none are listed.")
		}
	}
	x.New()
	h("Appendix B. Exhibits", "s-b")
	if err := x.exhibitPages(); err != nil {
		return err
	}
	x.New()
	h("Appendix C. Evidence", "s-c")
	x.evidence(false)
	if f.Map {
		x.New()
		h("Appendix D. Types of fraud covered", "s-d")
		x.fraudMap()
	}

	// Fill in the contents page.
	end := x.Page()
	x.SetPage(contents)
	x.Text(x.L, x.Top+20, pdf.Head, 21, cInk, "Contents")
	y := x.Top + 48
	for _, p := range toc {
		pg := fmt.Sprint(x.PageOf(p.key))
		x.Text(x.L, y+10, pdf.Body, 10.5, cInk, p.title)
		x.Text(pdf.W-x.R-x.Width(pdf.Body, 10.5, pg), y+10, pdf.Body, 10.5, cInk, pg)
		x.Line(x.L, y+17, pdf.W-x.R, y+17, .4, cRule)
		x.Link(x.L, y, x.In(), 17, p.key)
		y += 21
	}
	x.SetPage(end)
	return nil
}

func (x *doc) section(title, text, none string) {
	if strings.TrimSpace(text) == "" {
		if none == "" {
			return
		}
		text = none
	}
	x.H3(title)
	x.Prose(text)
}

func (x *doc) short3(fs []fraud.Finding) {
	var rows [][][]pdf.Run
	for _, k := range fs {
		a := ""
		if k.Amount > 0 {
			a = k.Amount.String()
		}
		rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(x.no[k.ID]))}, {pdf.T(k.Title)}, {pdf.T(x.in.test(k.Test).Name)}, {pdf.T(a)}})
	}
	x.Table(8.8, []pdf.Col{{Head: "No.", W: 7}, {Head: "Indicator", W: 48}, {Head: "Test", W: 28}, {Head: x.in.Result.Config.Currency, W: 17, Right: true}}, rows)
}

func (x *doc) method() {
	in, r := x.in, x.in.Result
	if m := in.Manifest; m != nil {
		x.S(fmt.Sprintf("The files were copied from the partner's computer %s on %s, with the agreement of %s. Each copy was hashed, and the package was sealed with a code that is printed on the receipt. See appendix C.", m.Host.Hostname, date(m.SealedUTC), join(m.Auth.RepName, m.Auth.RepRole)))
	} else {
		x.S("The files were added by the examiner. They do not come from a sealed evidence package.")
	}
	if b := in.Books.Book; b != nil {
		x.S("The entries were read directly from the QuickBooks company file, without QuickBooks and without changing the file.")
	} else {
		x.S("The entries come from reports that were exported from QuickBooks.")
	}
	if len(in.Books.Bank) > 0 {
		x.S(fmt.Sprintf("%s lines from the bank statement were compared with the books.", thousands(len(in.Books.Bank))))
	}
	run := 0
	for _, t := range r.Tests {
		if t.Status == "run" {
			run++
		}
	}
	x.S(fmt.Sprintf("Crookbook %s ran %d tests. Each looks for a known sign of fraud and lists what it finds. The examiner then assessed the findings against papers, replies and other evidence, and gave each a status.", core.Version, run))
	x.Bullet(pdf.B("Supported by evidence: "), pdf.T("papers or other evidence confirm the finding."))
	x.Bullet(pdf.B("Follow up: "), pdf.T("more evidence is needed."))
	x.Bullet(pdf.B("Explained: "), pdf.T("there is a harmless reason that the examiner accepts."))
	x.Bullet(pdf.B("Not assessed: "), pdf.T("the examiner has not looked at it yet."))
	x.severity()
	x.Space(4)
}

func (x *doc) theories(h func(string, string)) {
	in := x.in
	title := map[string]string{}
	for _, f := range in.Result.Findings {
		title[f.ID] = f.Title
	}
	var cs []fraud.Case
	left := 0
	for _, c := range in.Result.Cases {
		if in.status(c.ID) == "open" {
			left++
			continue
		}
		cs = append(cs, c)
	}
	if len(cs) == 0 {
		return
	}
	h("Theories that were tested", "s-the")
	x.S("A theory joins findings of different kinds into one possible explanation. It was tested, and kept or dropped, on the evidence.")
	for _, c := range cs {
		tr := in.Triage[c.ID]
		x.H2(c.Title, "c"+c.ID)
		x.Para(9, 0, 4, cSoft, pdf.B(statusName[tr.Status]+". "), pdf.T(strengthName[c.Strength]+" support in the books."))
		x.S(c.Story)
		if tr.Note != "" {
			x.H3("What the examiner found")
			x.Prose(tr.Note)
		}
		if tr.Reply != "" {
			x.H3("The partner's reply")
			x.Prose(tr.Reply)
		}
		x.H3("What supports it")
		for _, k := range c.Kinds {
			for i, id := range k.Findings {
				if i == 3 {
					x.Bullet(pdf.T(fmt.Sprintf("%s: %d more", k.Name, len(k.Findings)-3)))
					break
				}
				x.Bullet(pdf.T(k.Name+": "+title[id]+" "), pdf.T(fmt.Sprintf("(finding %d)", x.no[id])))
			}
		}
		x.H3("What speaks against it")
		for _, a := range c.Against {
			x.Bullet(pdf.T(a))
		}
		x.Bullet(pdf.T("Harmless explanation: " + c.Innocent))
		if ex := in.exhibits(c.ID); len(ex) > 0 {
			x.H3("Exhibits")
			for _, e := range ex {
				x.Bullet(pdf.Run{Text: fmt.Sprintf("Exhibit %d", e.No), To: fmt.Sprintf("x%d", e.No)}, pdf.T(". "+e.title()))
			}
		}
	}
	if left > 0 {
		x.S(n(left, "other theory has", "other theories have") + " no status and " + map[bool]string{true: "is", false: "are"}[left == 1] + " listed in the Excel workpapers.")
	}
}

func (x *doc) advice() {
	var rows [][][]pdf.Run
	for _, l := range strings.Split(x.in.Form.Advice, "\n") {
		l = strings.TrimLeft(strings.TrimSpace(l), "-•* ")
		if l == "" {
			continue
		}
		p := strings.SplitN(l, ";", 3)
		c := [][]pdf.Run{{pdf.T(fmt.Sprint(len(rows) + 1))}, nil, nil, nil}
		for i, v := range p {
			c[i+1] = []pdf.Run{pdf.T(strings.TrimSpace(v))}
		}
		rows = append(rows, c)
	}
	x.Table(9.2, []pdf.Col{{Head: "No.", W: 7}, {Head: "Recommendation", W: 57}, {Head: "Responsible", W: 20}, {Head: "By", W: 16}}, rows)
}

func (x *doc) limits() {
	r := x.in.Result
	var sk []fraud.TestResult
	for _, t := range r.Tests {
		if t.Status == "skipped" {
			sk = append(sk, t)
		}
	}
	x.Bullet(pdf.T("Books show only what was recorded. Forged papers, cash paid outside the books and goods that never arrived need checks on site."))
	x.Bullet(pdf.T("The seal shows that the files are unchanged since collection. It cannot show that the books were right before."))
	if b := x.in.Books.Book; b != nil {
		x.Bullet(pdf.T("The company file was read by an open-source reader. QuickBooks does not publish the format, so important entries should be confirmed against QuickBooks or the original papers."))
		if !b.Sound() {
			x.Bullet(pdf.B("The company file is damaged or could not be read in full, so entries may be missing."))
		}
	}
	if len(sk) > 0 {
		x.Bullet(pdf.T(n(len(sk), "test could not be run. Nothing can be said about it.", "tests could not be run. Nothing can be said about these.")))
		var rows [][][]pdf.Run
		for _, t := range sk {
			rows = append(rows, [][]pdf.Run{{pdf.T(t.Name)}, {pdf.T(t.Reason)}})
		}
		x.Space(4)
		x.Table(8.8, []pdf.Col{{Head: "Test", W: 40}, {Head: "What is missing", W: 60}}, rows)
	}
}

func (x *doc) sign() {
	f := x.in.Form
	x.Need(96)
	x.Y += 58
	w := (x.In() - 40) / 2
	for i, v := range [][]string{{x.in.Examiner, "Examiner", join(f.Role, f.Org)}, {f.Reviewer, "Reviewer", ""}} {
		a := x.L + float64(i)*(w+40)
		x.Line(a, x.Y, a+w, x.Y, .7, cInk)
		x.Text(a, x.Y+13, pdf.Bold, 9.2, cInk, x.short(x.clean(v[0]), w))
		x.Text(a, x.Y+25, pdf.Body, 8.5, cSoft, x.short(join(v[1], v[2]), w))
	}
	x.Y += 40
}

func (x *doc) txns(f fraud.Finding) {
	if len(f.Txns) == 0 {
		return
	}
	x.H2(fmt.Sprintf("Finding %d. %s", x.no[f.ID], f.Title), "a"+f.ID)
	key := fmt.Sprint(f.Txns)
	if n := x.same[key]; n > 0 {
		x.S(fmt.Sprintf("The same transactions as finding %d.", n))
		return
	}
	x.same[key] = x.no[f.ID]
	var rows [][][]pdf.Run
	for i, id := range f.Txns {
		if i == 60 {
			break
		}
		t := x.in.Books.Txns[id-1]
		var ac []string
		for _, l := range t.Lines {
			if len(ac) < 3 && l.Kind != "ap" && l.Kind != "bank" {
				a := l.Account
				if l.Class != "" {
					a += " (" + l.Class + ")"
				}
				ac = append(ac, a)
			}
		}
		who := ""
		if t.User != "" {
			who = "Entered by " + t.User
			if !t.Entered.IsZero() {
				who += " on " + t.Entered.Format("2 Jan 2006")
			}
			who += ". "
		}
		rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(t.ID))}, {pdf.T(t.Date.Format("2 Jan 2006"))}, {pdf.T(strings.TrimSpace(t.Type + " " + t.Num))}, {pdf.B(t.Name), pdf.T("\n" + join(t.Memo, strings.Join(ac, ", "))), {Text: "\n" + who + t.Source + ", row " + fmt.Sprint(t.Row), C: cSoft}}, {pdf.T(t.Amount.String())}})
	}
	x.Table(8.3, []pdf.Col{{Head: "ID", W: 7}, {Head: "Date", W: 13}, {Head: "Entry", W: 15}, {Head: "Name, text and source", W: 49}, {Head: x.in.Result.Config.Currency, W: 16, Right: true}}, rows)
	if len(f.Txns) > 60 {
		x.S(fmt.Sprintf("%d more are in the Excel workpapers.", len(f.Txns)-60))
	}
}

func (x *doc) exhibitPages() error {
	in, f := x.in, x.in.Form
	if len(in.Exhibits) == 0 {
		x.S("No exhibits were added to the case.")
		return nil
	}
	title := map[string]string{}
	for _, k := range in.Result.Findings {
		title[k.ID] = fmt.Sprintf("Finding %d. %s", x.no[k.ID], k.Title)
	}
	for _, c := range in.Result.Cases {
		title[c.ID] = c.Title
	}
	for _, e := range in.Exhibits {
		if v := in.VoucherTitle(e.Finding); v != "" {
			title[e.Finding] = v
		}
	}
	var rows [][][]pdf.Run
	for _, e := range in.Exhibits {
		to := title[e.Finding]
		if to == "" {
			to = "The finding is no longer raised"
		}
		rows = append(rows, [][]pdf.Run{{{Text: fmt.Sprint(e.No), To: fmt.Sprintf("x%d", e.No)}}, {pdf.B(e.title()), {Text: "\nSHA-256 " + e.SHA256, C: cSoft}}, {pdf.T(to)}, {pdf.T(date(e.Added))}})
	}
	x.Table(8.6, []pdf.Col{{Head: "No.", W: 7}, {Head: "Exhibit", W: 48}, {Head: "Belongs to", W: 30}, {Head: "Added", W: 15}}, rows)
	if f.HideNames {
		x.S("Pictures and attached files are left out, because names in them cannot be hidden.")
	}
	for _, e := range in.Exhibits {
		key := fmt.Sprintf("x%d", e.No)
		if x.PageOf(key) == 0 {
			x.Dest(key, x.Y)
		}
		if f.HideNames {
			x.Dest(key, 60)
			continue
		}
		ext := strings.ToLower(filepath.Ext(e.File))
		isPic := ext == ".jpg" || ext == ".jpeg" || ext == ".png"
		if !f.Attach && !(isPic && f.Pictures) {
			x.Dest(key, 60)
			continue
		}
		b, err := in.Open(e.File)
		if err != nil {
			return fmt.Errorf("exhibit %d could not be read: %w", e.No, err)
		}
		if core.Sum(b) != e.SHA256 {
			return fmt.Errorf("exhibit %d has changed since it was added. Remove it and add the original again", e.No)
		}
		if f.Attach {
			x.Attach(fmt.Sprintf("Exhibit %d %s", e.No, e.Name), e.title(), b)
		}
		if isPic && f.Pictures {
			x.New()
			x.H2(fmt.Sprintf("Exhibit %d. %s", e.No, e.title()), key)
			if err := x.Picture(b, pdf.H-x.Top-x.Bot-60); err != nil {
				x.S("The picture could not be shown. The file is listed above.")
			}
		} else {
			x.Dest(key, 60)
		}
	}
	return nil
}

func (x *doc) evidence(long bool) {
	in := x.in
	if m := in.Manifest; m != nil {
		var bad []string
		for _, c := range in.Checks {
			if !c.OK {
				bad = append(bad, c.Item+": "+c.Detail)
			}
		}
		if len(bad) > 0 {
			x.Note(cHigh, cHiFill, pdf.B("The evidence check failed. "), pdf.T(strings.Join(bad, ". ")))
		} else {
			x.Note(cOK, cGrFill, pdf.B("The evidence check passed. "), pdf.T("Every collected file matches the hash recorded at collection, and the custody log is unbroken."))
		}
		enc := "No"
		if m.Encrypted {
			enc = "Yes"
		}
		x.KV(.28, [2]string{"Case reference", m.Auth.CaseRef}, [2]string{"Collected from", m.Host.Hostname + " (" + m.Host.OS + ")"}, [2]string{"Collected by", join(m.Auth.Examiner, m.Auth.ExaminerOrg)}, [2]string{"Agreed by", join(m.Auth.RepName, m.Auth.RepRole)}, [2]string{"Basis", m.Auth.Basis}, [2]string{"Agreed scope", m.Auth.Scope}, [2]string{"Sealed", dateTime(m.SealedUTC)}, [2]string{"Encrypted on the drive", enc}, [2]string{"Custody log", fmt.Sprintf("%d entries", m.LogSeq)}, [2]string{"Seal code", core.SealGroups(in.Seal)})
		x.H3("Collected files")
		var rows [][][]pdf.Run
		for _, i := range m.Items {
			t := i.Source
			if i.Renamed {
				t += " (a company file under another name)"
			}
			md := ""
			if long && i.MD5 != "" {
				md = "\nMD5 " + i.MD5
			}
			rows = append(rows, [][]pdf.Run{{pdf.T(i.ID)}, {pdf.T(t), {Text: "\nSHA-256 " + i.SHA256 + md, C: cSoft}}, {pdf.T(dateTime(i.Modified))}, {pdf.T(thousands(int(i.Size)))}})
		}
		x.Table(8.4, []pdf.Col{{Head: "No.", W: 9}, {Head: "Original location and hash", W: 56}, {Head: "Last changed", W: 19}, {Head: "Bytes", W: 16, Right: true}}, rows)
		if len(m.Failures) > 0 {
			x.H3("Files that could not be collected")
			for _, f := range m.Failures {
				x.Bullet(pdf.T(f.Source + ": " + f.Reason))
			}
		}
	} else {
		x.Note(cEmber, cYeFill, pdf.B("There is no sealed evidence package. "), pdf.T("The files below were added by the examiner. This report cannot show that they are unchanged since they left the partner."))
	}
	x.H3("Files that were analysed")
	var rows [][][]pdf.Run
	for _, i := range in.Books.Imports {
		w := ""
		if len(i.Warnings) > 0 {
			w = "\n" + strings.Join(i.Warnings, " ")
		}
		rows = append(rows, [][]pdf.Run{{pdf.B(i.File), {Text: "\nSHA-256 " + i.SHA256, C: cSoft}, pdf.T(w)}, {pdf.T(i.Kind)}, {pdf.T(in.origin(i.File))}, {pdf.T(thousands(i.Rows))}})
	}
	x.Table(8.4, []pdf.Col{{Head: "File and hash", W: 50}, {Head: "Read as", W: 17}, {Head: "Origin", W: 20}, {Head: "Rows", W: 13, Right: true}}, rows)
}

func (x *doc) fraudMap() {
	x.S("The groups follow the fraud classification of the Association of Certified Fraud Examiners, with two added for grants and for hiding a fraud. Nothing found does not mean that nothing happened.")
	var rows [][][]pdf.Run
	last := ""
	for _, m := range x.in.Result.Map {
		b := ""
		if m.Branch != last {
			b, last = m.Branch, m.Branch
		}
		run := ""
		if len(m.Tests) > 0 {
			run = fmt.Sprintf("%d of %d", m.Run, len(m.Tests))
		}
		rows = append(rows, [][]pdf.Run{{pdf.B(b)}, {pdf.T(m.Name)}, {pdf.T(mapName[m.Status])}, {pdf.T(run)}, {pdf.T(m.Blind)}})
	}
	x.Table(8.3, []pdf.Col{{Head: "Group", W: 16}, {Head: "Type of fraud", W: 21}, {Head: "Result", W: 14}, {Head: "Tests run", W: 10}, {Head: "What books cannot show", W: 39}}, rows)
}

func (x *doc) head(title, sub string) {
	x.AddPage()
	x.Y = 46
	mark(x.Doc, x.L-6, 41, .74, cDeep, cEmber, cBone)
	x.Text(x.L+48, 66, pdf.Head, 23, cInk, title)
	x.Text(x.L+48, 82, pdf.Body, 9.6, cSoft, x.short(x.clean(sub), 380))
	x.Y = 108
}

func (x *doc) summary(by map[string][]fraud.Finding) {
	in, f := x.in, x.in.Form
	x.head("Summary of the fraud examination", join(in.Partner, f.Number, f.Marking))
	if in.Demo {
		x.Note(cEmber, cYeFill, pdf.B("Invented demo data. "), pdf.T("No real organisation or person is described here."))
	}
	if strings.TrimSpace(f.Conclusion) != "" {
		x.H3("Conclusion")
		x.Prose(f.Conclusion)
	} else {
		x.Note(cEmber, cYeFill, pdf.T("The examiner has not written a conclusion yet."))
	}
	x.opening(by)
	x.figures(by)
	if len(by["confirmed"]) > 0 {
		x.H3("Supported by evidence")
		for _, k := range by["confirmed"] {
			tr := in.Triage[k.ID]
			rs := []pdf.Run{pdf.B(k.Title + ". ")}
			if tr.Note != "" {
				rs = append(rs, pdf.T(strings.ReplaceAll(strings.TrimSpace(tr.Note), "\n", " ")+" "))
			}
			if tr.Amount > 0 {
				rs = append(rs, pdf.T("Amount supported: "+x.money(tr.Amount)+"."))
			}
			x.Bullet(rs...)
		}
		x.Space(4)
	}
	if len(by["followup"]) > 0 {
		x.H3("Being followed up")
		for _, k := range by["followup"] {
			x.Bullet(pdf.T(k.Title))
		}
		x.Space(4)
	}
	if strings.TrimSpace(f.Reply) != "" {
		x.H3("The partner's comments")
		x.Prose(f.Reply)
	}
	if strings.TrimSpace(f.Advice) != "" {
		x.H3("Recommendations")
		x.advice()
	}
	x.P(pdf.Run{Text: "An indicator marks something that needs an explanation. Whether anyone is guilty of an offence is for the authorities and courts to decide. The full examination report holds the evidence and the limits of the work.", C: cSoft})
	x.sign()
}

// request is a neutral letter. It names papers and entries, never a reason.
func (x *doc) request() {
	in, f := x.in, x.in.Form
	x.AddPage()
	x.Y = x.Top
	x.Text(x.L, 70, pdf.Bold, 10.5, cInk, join(f.Org))
	x.Text(x.L, 84, pdf.Body, 9.6, cSoft, time.Now().Format("2 January 2006"))
	x.Y = 112
	x.S(in.Partner)
	x.Space(8)
	x.heading("Request for documents")
	t := f.RequestText
	if strings.TrimSpace(t) == "" {
		t = "As part of our regular financial follow-up, we ask you to send us the documents listed below. The entries were selected from your accounts for the period " + date(in.Result.From) + " to " + date(in.Result.To) + ".\nPlease send copies of the originals, one file per entry, named with the number in the first column."
	}
	x.Prose(t)
	if f.Due != "" {
		x.P(pdf.B("Please send them by " + date(f.Due) + "."))
	}
	ids := Requested(in)
	if len(ids) == 0 {
		x.Note(cEmber, cYeFill, pdf.T("No entries are selected. Give findings the status Follow up, or choose to include findings that you have not assessed."))
	}
	var rows [][][]pdf.Run
	for i, id := range ids {
		t := in.Books.Txns[id-1]
		rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(i + 1))}, {pdf.T(t.Date.Format("2 Jan 2006"))}, {pdf.T(strings.TrimSpace(t.Type + " " + t.Num))}, {pdf.T(t.Name)}, {pdf.T(t.Amount.String())}, {pdf.T(papers(t))}})
	}
	x.Table(8.2, []pdf.Col{{Head: "No.", W: 7}, {Head: "Date", W: 13}, {Head: "Entry", W: 16}, {Head: "Name", W: 20}, {Head: in.Result.Config.Currency, W: 15, Right: true}, {Head: "Documents", W: 29}}, rows)
	x.S("Thank you for your help.")
	x.Need(60)
	x.Y += 34
	x.S(join(in.Examiner, f.Role, f.Org))
}

func (x *doc) heading(s string) {
	x.Text(x.L, x.Y+16, pdf.Head, 20, cInk, s)
	x.Y += 32
}

func (x *doc) evidenceRecord() {
	in := x.in
	x.head("Evidence record", join(in.Partner, in.Case, in.Form.Number))
	x.H1("Evidence", "e1")
	x.evidence(true)
	x.H1("Exhibits", "e2")
	if len(in.Exhibits) == 0 {
		x.S("No exhibits were added to the case.")
	} else {
		var rows [][][]pdf.Run
		for _, e := range in.Exhibits {
			rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(e.No))}, {pdf.B(e.title()), {Text: "\nSHA-256 " + e.SHA256, C: cSoft}}, {pdf.T(thousands(int(e.Size)))}, {pdf.T(dateTime(e.Added))}})
		}
		x.Table(8.4, []pdf.Col{{Head: "No.", W: 7}, {Head: "Exhibit and hash", W: 58}, {Head: "Bytes", W: 14, Right: true}, {Head: "Added", W: 21}}, rows)
	}
	x.H1("Reports that were saved", "e3")
	if len(in.Issued) == 0 {
		x.S("No report had been saved before this record.")
	} else {
		var rows [][][]pdf.Run
		for _, e := range in.Issued {
			st := "Draft"
			if e.Final {
				st = "Final"
			}
			rows = append(rows, [][]pdf.Run{{pdf.T(e.Number)}, {pdf.B(e.File), {Text: "\nSHA-256 " + e.SHA256, C: cSoft}}, {pdf.T(st)}, {pdf.T(dateTime(e.At))}})
		}
		x.Table(8.4, []pdf.Col{{Head: "Number", W: 18}, {Head: "File and hash", W: 50}, {Head: "Status", W: 11}, {Head: "Saved", W: 21}}, rows)
	}
	x.H1("Settings used", "e4")
	c := in.Result.Config
	x.KV(.36, [2]string{"Limits", fmt.Sprint(c.Limits)}, [2]string{"Cash limit", ledger.Money(c.CashLimit * 100).String()}, [2]string{"Project period", c.ProjectStart + " to " + c.ProjectEnd}, [2]string{"Split window, days", fmt.Sprint(c.SplitDays)}, [2]string{"Repeated amount window, days", fmt.Sprint(c.DupDays)}, [2]string{"Late entry, days", fmt.Sprint(c.BackdateDays)}, [2]string{"Advance overdue, days", fmt.Sprint(c.AdvanceDays)}, [2]string{"Office hours", fmt.Sprintf("%d to %d", c.OfficeFrom, c.OfficeTo)}, [2]string{"Visit announced", c.Announced}, [2]string{"Donor payments entered", c.Disbursements}, [2]string{"Related parties entered", c.Watch})
	x.H1("Tests", "e5")
	var rows [][][]pdf.Run
	for _, t := range in.Result.Tests {
		s := "Run"
		if t.Status == "skipped" {
			s = "Not run. " + t.Reason
		}
		rows = append(rows, [][]pdf.Run{{pdf.T(in.scheme(t.Scheme))}, {pdf.T(t.Name)}, {pdf.T(s)}, {pdf.T(fmt.Sprint(t.Count))}})
	}
	x.Table(8.2, []pdf.Col{{Head: "Area", W: 25}, {Head: "Test", W: 35}, {Head: "Status", W: 29}, {Head: "Findings", W: 11, Right: true}}, rows)
	x.H1("Examination log", "e6")
	if in.LogErr != nil {
		x.Note(cHigh, cHiFill, pdf.B("The examination log has been changed. "), pdf.T(in.LogErr.Error()))
	} else {
		x.S("Every step in the program is written to a log. Each entry carries the hash of the one before it, so a later change shows.")
	}
	rows = nil
	for _, e := range in.Log {
		rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(e.Seq))}, {pdf.T(dateTime(e.Time))}, {pdf.T(e.Action)}, {pdf.T(e.Detail)}})
	}
	x.Table(8.2, []pdf.Col{{Head: "No.", W: 7}, {Head: "Time", W: 22}, {Head: "Step", W: 23}, {Head: "Detail", W: 48}}, rows)
	if l := len(in.Log); l > 0 {
		x.P(pdf.Run{Text: "Hash of the last entry: " + in.Log[l-1].Hash, C: cSoft})
	}
}
