package report

import (
	"fmt"
	"io"
	"strings"
	"time"

	"crookbook/internal/finance"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
	"crookbook/internal/pdf"
	"crookbook/internal/verify"
)

// VoucherID ties an exhibit to a voucher.
func VoucherID(sample, key string) string { return "v:" + sample + ":" + key }

// VoucherTitle names the voucher that an exhibit belongs to.
func (in Input) VoucherTitle(id string) string {
	p := strings.SplitN(id, ":", 3)
	if len(p) != 3 || p[0] != "v" || in.Verify == nil {
		return ""
	}
	for _, s := range in.Verify.Samples {
		if s.ID != p[1] {
			continue
		}
		for _, i := range s.Items {
			if i.Key == p[2] {
				return "Voucher: " + join(strings.TrimSpace(i.Type+" "+i.Num), i.Name, i.Date.Format("2 Jan 2006"))
			}
		}
	}
	return ""
}

// losses are the supported findings with an amount.
func (in Input) losses(fs []fraud.Finding) (out []verify.Loss) {
	for _, f := range fs {
		if in.status(f.ID) == "confirmed" && in.Triage[f.ID].Amount > 0 {
			out = append(out, verify.Loss{ID: f.ID, Title: f.Title, Amount: in.Triage[f.ID].Amount, Txns: f.Txns})
		}
	}
	return
}

// Claim gives the costs that are not accepted.
func (in Input) Claim() verify.ClaimR {
	d := in.Verify
	if d == nil {
		d = verify.New()
	}
	s := in.Setup
	return d.ClaimOf(in.Books, in.losses(in.Result.Findings), &s, in.Result.Config.Currency)
}

func (in Input) Bank() []verify.BankR {
	if in.Verify == nil || len(in.Books.Bank) == 0 {
		return nil
	}
	return in.Verify.Bank(in.Books, verify.Opening(in.Books, in.Setup.Opening))
}

var methodText = map[string]string{"amount": "drawn by amount, so that every franc has the same chance", "random": "drawn at random", "none": "chosen by size only"}

func howDrawn(s verify.Sample) string {
	t := strings.ReplaceAll(methodText[s.Method], "franc", "unit of money")
	if s.Above > 0 && s.Method != "none" {
		t += ". Every entry from " + ledger.Money(s.Above*100).String() + " was also taken"
	}
	return t
}

func when(from, to string) string {
	switch {
	case from != "" && to != "":
		return date(from) + " to " + date(to)
	case from != "":
		return "from " + date(from)
	case to != "":
		return "until " + date(to)
	}
	return "all dates"
}

func p1(v *float64) string {
	if v == nil {
		return ""
	}
	return fmt.Sprintf("%.1f%%", *v)
}

func amt(m *ledger.Money) string {
	if m == nil {
		return ""
	}
	return m.String()
}

func (in Input) verified() bool {
	return in.Verify != nil && (len(in.Verify.Reports) > 0 || len(in.Verify.Samples) > 0 || len(in.Books.Bank) > 0 || in.payroll())
}

// checks writes about the donor reports, the vouchers and the bank.
func (x *doc) checks() {
	in, cur := x.in, x.in.Result.Config.Currency
	d := in.Verify
	for i, r := range d.CompareAll(in.Books) {
		s := d.Reports[i]
		x.H2("Donor report: "+s.Name, "")
		t := fmt.Sprintf("Project %s, %s. The report shows %s and the books %s. ", s.Project, when(s.From, s.To), x.money(r.Reported), x.money(r.Books))
		if s.Currency != "" {
			t = strings.TrimSuffix(t, ". ") + fmt.Sprintf(". Amounts were converted at %s %s for 1 %s, the rate of the report. ", cur, finance.Num(s.Rate), s.Currency)
		}
		x.S(t + "Costs count by the date of the entry.")
		if len(r.Overlaps) > 0 {
			x.S("These reports cover some of the same days: " + strings.Join(r.Overlaps, ", ") + ".")
		}
		var rows [][][]pdf.Run
		add := func(c verify.Compared, rep string) {
			nm := []pdf.Run{pdf.T(c.Name)}
			if c.Note != "" {
				nm = append(nm, pdf.Run{Text: "\n" + c.Note, C: cSoft})
			}
			rows = append(rows, [][]pdf.Run{nm, {pdf.T(rep)}, {pdf.T(c.Books.String())}, {pdf.T(c.Diff.String())}, {pdf.T(p1(c.Pct))}})
		}
		for _, c := range r.Lines {
			add(c, c.Reported.String())
		}
		for _, c := range r.Missing {
			c.Name += " (not in the report)"
			add(c, "")
		}
		rows = append(rows, [][]pdf.Run{{pdf.B("Total")}, {pdf.B(r.Reported.String())}, {pdf.B(r.Books.String())}, {pdf.B(r.Diff.String())}, {}})
		x.Table(8.6, []pdf.Col{{Head: "Line", W: 36}, {Head: "Reported", W: 18, Right: true}, {Head: "In the books", W: 18, Right: true}, {Head: "Difference", W: 18, Right: true}, {Head: "Percent", W: 10, Right: true}}, rows)
		if s.Note != "" {
			x.Prose(s.Note)
		}
	}
	for i := range d.Samples {
		x.sample(&d.Samples[i])
	}
	for _, b := range in.Bank() {
		x.bank(b)
	}
	if in.payroll() {
		x.payroll()
	}
}

func (x *doc) sample(s *verify.Sample) {
	r := s.Result(x.in.Books)
	x.H2("Voucher test: "+s.Name, "")
	pr := s.Project
	if pr == "" {
		pr = "All projects"
	}
	x.S(fmt.Sprintf("%s, %s. The books hold %s entries with costs of %s. %s, %s. The papers of %d were tested, with a value of %s.", pr, when(s.From, s.To), thousands(s.Entries), x.money(s.Total), n(len(s.Items), "voucher was chosen", "vouchers were chosen"), howDrawn(*s), r.Tested, x.money(r.Checked)))
	if r.Gone > 0 {
		x.S(n(r.Gone, "voucher is", "vouchers are") + " no longer in the books that were loaded.")
	}
	if r.Tested == 0 {
		return
	}
	var rows [][][]pdf.Run
	for _, c := range r.Checks {
		rows = append(rows, [][]pdf.Run{{pdf.T(c.Name)}, {pdf.T(fmt.Sprint(c.Yes))}, {pdf.T(fmt.Sprint(c.No))}, {pdf.T(fmt.Sprint(c.NA))}, {pdf.T(p1(c.Share))}, {pdf.T(p1(c.Upper))}})
	}
	x.Table(8.6, []pdf.Col{{Head: "Check", W: 44}, {Head: "Yes", W: 8, Right: true}, {Head: "No", W: 8, Right: true}, {Head: "Not relevant", W: 13, Right: true}, {Head: "Failed", W: 11, Right: true}, {Head: "At most (95%)", W: 16, Right: true}}, rows)
	t := fmt.Sprintf("%s had a fault. %s was not accepted in the vouchers that were tested.", n(r.Wrong, "voucher", "vouchers"), x.money(r.Error))
	if r.Likely != nil && r.Error > 0 && s.Method != "none" {
		t += " The most likely error in all entries is " + x.money(*r.Likely) + "."
	}
	if r.Upper != nil && s.Method == "amount" {
		t += " With 95 percent confidence it is not above " + x.money(*r.Upper) + "."
	}
	x.S(t)
	x.P(pdf.Run{Text: r.Explain, C: cSoft})
	rows = nil
	for _, i := range s.Items {
		var no []string
		for _, c := range s.Checks {
			if i.Done && i.Is[c] == "no" {
				no = append(no, c)
			}
		}
		if len(no) == 0 && i.Error == 0 {
			continue
		}
		tx := []pdf.Run{pdf.T("No: " + strings.Join(no, "; "))}
		if len(no) == 0 {
			tx = nil
		}
		if i.Note != "" {
			tx = append(tx, pdf.Run{Text: "\n" + i.Note, C: cSoft})
		}
		for _, e := range x.in.exhibits(VoucherID(s.ID, i.Key)) {
			tx = append(tx, pdf.Run{Text: fmt.Sprintf(" Exhibit %d.", e.No), To: fmt.Sprintf("x%d", e.No)})
		}
		rows = append(rows, [][]pdf.Run{{pdf.T(i.Date.Format("2 Jan 2006"))}, {pdf.T(strings.TrimSpace(i.Type + " " + i.Num))}, {pdf.T(i.Name)}, {pdf.T(i.Amount.String())}, {pdf.T(i.Error.String())}, tx})
	}
	if len(rows) > 0 {
		x.Table(8.2, []pdf.Col{{Head: "Date", W: 11}, {Head: "Entry", W: 13}, {Head: "Name", W: 18}, {Head: "Cost", W: 14, Right: true}, {Head: "Not accepted", W: 14, Right: true}, {Head: "What was seen", W: 30}}, rows)
	}
}

func (x *doc) bank(b verify.BankR) {
	x.H2("Bank reconciliation: "+b.Account, "")
	x.S(fmt.Sprintf("Statements from %s to %s. %s of the statement match an entry in the books.", b.From.Format("2 January 2006"), b.To.Format("2 January 2006"), n(b.Matched, "line", "lines")))
	for _, f := range b.Files {
		switch {
		case len(f.Breaks) > 0:
			for i, k := range f.Breaks {
				if i == 5 {
					x.Bullet(pdf.T(fmt.Sprintf("%s: %d more places do not add up.", f.File, len(f.Breaks)-5)))
					break
				}
				x.Bullet(pdf.B("The statement does not add up. "), pdf.T(fmt.Sprintf("%s, row %d, %s: the balance should be %s and is %s.", f.File, k.Row, k.Date.Format("2 January 2006"), k.Want, k.Shown)))
			}
		case f.Printed:
			x.Bullet(pdf.T(f.File + ": every printed balance follows from the one before it."))
		default:
			x.Bullet(pdf.T(f.File + " prints no balance after each line, so this could not be checked."))
		}
	}
	for _, g := range b.Gaps {
		x.Bullet(pdf.T(g))
	}
	x.Space(4)
	var rows [][][]pdf.Run
	for _, m := range b.Months {
		rows = append(rows, [][]pdf.Run{{pdf.T(m.Day.Format("2 Jan 2006"))}, {pdf.T(amt(m.Bank))}, {pdf.T(m.Out.String())}, {pdf.T((-m.In).String())}, {pdf.T(m.Books.String())}, {{Text: amt(m.Diff), Bold: m.Diff != nil && *m.Diff != 0}}})
	}
	x.Table(8.4, []pdf.Col{{Head: "End of", W: 13}, {Head: "Bank", W: 18, Right: true}, {Head: "Not yet at the bank", W: 17, Right: true}, {Head: "Not in the books", W: 17, Right: true}, {Head: "Books", W: 18, Right: true}, {Head: "Unexplained", W: 17, Right: true}}, rows)
	for _, l := range []struct {
		t  string
		it []verify.Open
	}{{"On the statement, not in the books", b.OnlyBank}, {"In the books, not on the statement", b.OnlyBooks}} {
		if len(l.it) == 0 {
			continue
		}
		x.Need(80)
		x.H3(l.t)
		rows = nil
		for i, o := range l.it {
			if i == 60 {
				x.S(fmt.Sprintf("The first 60 of %d are shown. The Excel workpapers hold all.", len(l.it)))
				break
			}
			rows = append(rows, [][]pdf.Run{{pdf.T(o.Date.Format("2 Jan 2006"))}, {pdf.T(o.Text)}, {pdf.T(o.Amount.String())}, {pdf.T(o.Note)}})
		}
		x.Table(8.2, []pdf.Col{{Head: "Date", W: 13}, {Head: "Text", W: 40}, {Head: "Amount", W: 17, Right: true}, {Head: "Explanation", W: 30}}, rows)
	}
}

// claimTables writes the totals and the rows. Everything in them is neutral.
func (x *doc) claimTables(c verify.ClaimR) {
	cur := x.in.Result.Config.Currency
	foreign := false
	for _, s := range c.ByDonor {
		foreign = foreign || s.Foreign != nil
	}
	tab := func(head string, l []verify.Sum, name func(verify.Sum) string) {
		x.Need(92)
		x.H3(head)
		cols := []pdf.Col{{Head: "Project", W: 24}, {Head: "", W: 34}, {Head: cur, W: 21, Right: true}}
		if foreign {
			cols = append(cols, pdf.Col{Head: "Donor's currency", W: 21, Right: true})
		} else {
			cols[1].W = 55
		}
		var rows [][][]pdf.Run
		last := ""
		for _, s := range l {
			p := s.Project
			if p == last {
				p = ""
			}
			last = s.Project
			row := [][]pdf.Run{{pdf.T(p)}, {pdf.T(name(s))}, {pdf.T(s.Amount.String())}}
			if foreign {
				f := ""
				if s.Foreign != nil {
					f = s.Currency + " " + s.Foreign.String()
				}
				row = append(row, []pdf.Run{pdf.T(f)})
			}
			rows = append(rows, row)
		}
		row := [][]pdf.Run{{pdf.B("Total")}, {}, {pdf.B(c.Total.String())}}
		if foreign {
			row = append(row, nil)
		}
		x.Table(8.8, cols, append(rows, row))
	}
	tab("By project", c.ByDonor, func(s verify.Sum) string { return n(s.Rows, "cost", "costs") })
	tab("By budget line or account", c.ByLine, func(s verify.Sum) string { return s.Line })
	if len(c.ByYear) > len(c.ByDonor) {
		tab("By year", c.ByYear, func(s verify.Sum) string {
			if s.Year == 0 {
				return "No date"
			}
			return fmt.Sprint(s.Year)
		})
	}
	x.Need(92)
	x.H3("Each cost")
	var rows [][][]pdf.Run
	for _, r := range c.Rows {
		if r.Out {
			continue
		}
		d, e := "", strings.TrimSpace(r.Type+" "+r.Num)
		if !r.Date.IsZero() {
			d = r.Date.Format("2 Jan 2006")
		}
		nm := []pdf.Run{pdf.T(join(e, r.Name))}
		if r.ID == 0 {
			nm = []pdf.Run{pdf.T("Not linked to one entry")}
		}
		ln := r.Line
		if ln == "" {
			ln = r.Account
		}
		why := []pdf.Run{pdf.T(r.Reason)}
		if r.Reason == "" {
			why = []pdf.Run{{Text: "Reason not stated", C: cSoft}}
		}
		if r.Text != "" {
			why = append(why, pdf.T(". "+r.Text))
		}
		rows = append(rows, [][]pdf.Run{{pdf.T(fmt.Sprint(len(rows) + 1))}, {pdf.T(d)}, nm, {pdf.T(join(r.Project, ln))}, {pdf.T(r.Full.String())}, {pdf.T(r.Amount.String())}, why})
	}
	x.Table(8, []pdf.Col{{Head: "No.", W: 5}, {Head: "Date", W: 10}, {Head: "Entry", W: 20}, {Head: "Project and line", W: 19}, {Head: "Cost", W: 13, Right: true}, {Head: "Not accepted", W: 13, Right: true}, {Head: "Reason", W: 20}}, rows)
}

// claim goes to the partner. It gives reasons in neutral words, and says
// nothing about tests or findings.
func (x *doc) claim() error {
	in, f := x.in, x.in.Form
	c := in.Claim()
	x.AddPage()
	x.Y = x.Top
	x.Text(x.L, 70, pdf.Bold, 10.5, cInk, join(f.Org))
	x.Text(x.L, 84, pdf.Body, 9.6, cSoft, time.Now().Format("2 January 2006"))
	x.Y = 112
	x.S(in.Partner)
	x.Space(8)
	x.heading("Costs not accepted")
	if len(c.ByDonor) == 0 {
		x.Note(cEmber, cYeFill, pdf.T("The list is empty."))
		return nil
	}
	x.S(fmt.Sprintf("We have reviewed your accounts for the period %s to %s. The costs listed below, together %s, are not accepted. Each cost is listed once for each project that it was charged to.", date(in.Result.From), date(in.Result.To), x.money(c.Total)))
	x.claimTables(c)
	x.S("If you have papers that change this, please send them with the number in the first column.")
	x.Need(60)
	x.Y += 34
	x.S(join(in.Examiner, f.Role, f.Org))
	return nil
}

// ClaimBook is the same list as a workbook.
func ClaimBook(w io.Writer, in Input) error {
	return WriteXLSX(w, in.Examiner, claimSheets(in, false))
}

func claimSheets(in Input, internal bool) []Sheet {
	c, cur := in.Claim(), in.Result.Config.Currency
	hd := []any{"No.", "Date", "Entry", "Number", "Name", "Description", "Project", "Budget line", "Account", "Cost", "Not accepted", "Reason", "Text"}
	wd := []float64{7, 12, 16, 12, 30, 40, 24, 28, 34, 18, 18, 36, 50}
	if internal {
		hd, wd = append(hd, "Where it comes from", "Left out"), append(wd, 60, 10)
	}
	li := Sheet{Name: "Costs not accepted", Head: 1, Filter: true, Widths: wd, Rows: [][]any{hd}}
	for _, r := range c.Rows {
		if r.Out && !internal {
			continue
		}
		var d any = ""
		if !r.Date.IsZero() {
			d = r.Date
		}
		row := []any{len(li.Rows), d, r.Type, r.Num, r.Name, r.Memo, r.Project, r.Line, r.Account, r.Full, r.Amount, r.Reason, r.Text}
		if internal {
			o := ""
			if r.Out {
				o = "Yes"
			}
			row = append(row, strings.Join(r.From, "\n"), o)
		}
		li.Rows = append(li.Rows, row)
	}
	su := Sheet{Name: "Claim totals", Head: 1, Widths: []float64{26, 36, 10, 20, 12, 20}, Rows: [][]any{{"Project", "Budget line or account", "Year", cur, "Currency", "In that currency"}}}
	for _, l := range [][]verify.Sum{c.ByDonor, c.ByLine, c.ByYear} {
		for _, s := range l {
			var y, f any = "", ""
			fc := ""
			if s.Year > 0 {
				y = s.Year
			}
			if s.Foreign != nil {
				f, fc = *s.Foreign, s.Currency
			}
			su.Rows = append(su.Rows, []any{s.Project, s.Line, y, s.Amount, fc, f})
		}
		su.Rows = append(su.Rows, []any{"Total", "", "", c.Total}, []any{})
	}
	return []Sheet{su, li}
}

// verifySheets are the workpapers behind the checks.
func verifySheets(in Input) (out []Sheet) {
	if in.verified() {
		d := in.Verify
		if len(d.Reports) > 0 {
			s := Sheet{Name: "Donor reports", Head: 1, Filter: true, Widths: []float64{34, 24, 40, 18, 18, 18, 18, 12, 50, 40}, Rows: [][]any{{"Report", "Project", "Line", "As reported", "Reported", "In the books", "Difference", "Percent", "Accounts", "Note"}}}
			for i, r := range d.CompareAll(in.Books) {
				for _, c := range append(append([]verify.Compared{}, r.Lines...), r.Missing...) {
					var p any = ""
					if c.Pct != nil {
						p = *c.Pct
					}
					s.Rows = append(s.Rows, []any{d.Reports[i].Name, d.Reports[i].Project, c.Name, c.Original, c.Reported, c.Books, c.Diff, p, strings.Join(c.Accounts, "\n"), c.Note})
				}
			}
			out = append(out, s)
		}
		if len(d.Samples) > 0 {
			s := Sheet{Name: "Vouchers", Head: 1, Filter: true, Widths: []float64{26, 8, 12, 16, 12, 30, 18, 12, 10, 60, 18, 50}, Rows: [][]any{{"Sample", "ID", "Date", "Type", "Number", "Name", "Cost", "Chosen", "Tested", "Answers", "Not accepted", "Note"}}}
			sh := Sheet{Name: "Sample results", Head: 1, Widths: []float64{26, 24, 14, 12, 12, 20, 20, 22, 20, 20, 20, 60}, Rows: [][]any{{"Sample", "Project", "Method", "Entries", "Vouchers", "Value of entries", "Interval", "Seed", "Not accepted", "Likely in all", "Upper limit, 95%", "Explanation"}}}
			for i := range d.Samples {
				p := &d.Samples[i]
				r := p.Result(in.Books)
				var a, u any = "", ""
				if r.Likely != nil {
					a = *r.Likely
				}
				if r.Upper != nil {
					u = *r.Upper
				}
				sh.Rows = append(sh.Rows, []any{p.Name, p.Project, p.Method, p.Entries, len(p.Items), p.Total, p.Interval, fmt.Sprint(p.Seed), r.Error, a, u, r.Explain})
				for _, v := range p.Items {
					var q []string
					for _, c := range p.Checks {
						if k := map[string]string{"yes": "Yes", "no": "No", "na": "Not relevant"}[v.Is[c]]; k != "" {
							q = append(q, c+": "+k)
						}
					}
					how, done := "Drawn", "No"
					if v.All {
						how = "By size"
					}
					if v.Done {
						done = "Yes"
					}
					s.Rows = append(s.Rows, []any{p.Name, v.ID, v.Date, v.Type, v.Num, v.Name, v.Amount, how, done, strings.Join(q, "\n"), v.Error, v.Note})
				}
			}
			out = append(out, sh, s)
		}
		if bs := in.Bank(); len(bs) > 0 {
			m := Sheet{Name: "Bank reconciliation", Head: 1, Widths: []float64{34, 14, 20, 20, 20, 20, 20}, Rows: [][]any{{"Account", "End of", "Bank", "In the books, not yet at the bank", "At the bank, not in the books", "Books", "Unexplained"}}}
			o := Sheet{Name: "Bank differences", Head: 1, Filter: true, Widths: []float64{34, 34, 12, 50, 14, 18, 10, 8, 50}, Rows: [][]any{{"Account", "Where", "Date", "Text", "Reference", "Amount", "Days open", "Entry", "Explanation"}}}
			val := func(m *ledger.Money) any {
				if m == nil {
					return ""
				}
				return *m
			}
			for _, b := range bs {
				for _, v := range b.Months {
					m.Rows = append(m.Rows, []any{b.Account, v.Day, val(v.Bank), v.Out, v.In, v.Books, val(v.Diff)})
				}
				for _, f := range b.Files {
					for _, k := range f.Breaks {
						o.Rows = append(o.Rows, []any{b.Account, "Balance does not add up in " + f.File, k.Date, k.Text, fmt.Sprintf("Row %d", k.Row), k.Shown - k.Want, "", "", ""})
					}
				}
				for i, l := range [][]verify.Open{b.OnlyBank, b.OnlyBooks} {
					for _, v := range l {
						o.Rows = append(o.Rows, []any{b.Account, []string{"Only on the statement", "Only in the books"}[i], v.Date, v.Text, v.Ref, v.Amount, v.Days, v.Txn, v.Note})
					}
				}
			}
			out = append(out, m, o)
		}
		if in.payroll() {
			out = append(out, paySheets(in)...)
		}
	}
	if len(in.Claim().Rows) > 0 {
		out = append(out, claimSheets(in, true)...)
	}
	return
}
