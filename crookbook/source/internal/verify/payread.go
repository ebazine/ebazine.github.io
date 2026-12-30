package verify

import (
	"errors"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"crookbook/internal/ledger"
)

// Columns says where things stand in a payroll or time file.
type Columns struct {
	Sheet int              `json:"sheet"` // -1 for all sheets
	Head  int              `json:"head"`  // rows above the first line
	Month string           `json:"month"` // column, sheet, or a month such as 2026-01, or empty
	Cols  map[string][]int `json:"cols"`
}

var payWords = []struct {
	k string
	w []string
}{
	{"month", []string{"month", "period", "date", "mois"}},
	{"employer", []string{"employer", "company contribution"}},
	{"net", []string{"net pay", "net salary", "net", "take home"}},
	{"gross", []string{"gross pay", "gross salary", "gross", "brut"}},
	{"basic", []string{"basic", "base salary"}},
	{"tax", []string{"paye", "income tax", "tax", "tpr"}},
	{"contrib", []string{"pension", "social security", "rssb", "rama", "maternity", "cbhi", "contribution", "csr"}},
	{"other", []string{"other deduction", "advance", "loan", "deduction"}},
	{"name", []string{"name", "employee", "staff"}}, // last, for "Employee pension"
}

// idRe tells a staff number from a name.
var idRe = regexp.MustCompile(`\b(no|nr|number|id|code|#)\b\.?$`)

func find(h string, ws []string) bool {
	for _, w := range ws {
		if strings.Contains(h, w) {
			return true
		}
	}
	return false
}

// GuessPay finds the columns of a payroll register.
func GuessPay(names []string, sheets [][][]string) (Columns, error) {
	best, score := Columns{Cols: map[string][]int{}}, 0
	for s, rows := range sheets {
		for h := range min(len(rows), 40) {
			c := map[string][]int{}
			for i, x := range rows[h] {
				t := norm(x)
				if t == "" || len(t) > 60 || find(t, []string{"total", "taxable", "bank", "account"}) || idRe.MatchString(t) {
					continue
				}
				for _, p := range payWords {
					if find(t, p.w) {
						if single := p.k != "contrib" && p.k != "other" && p.k != "employer"; !single || len(c[p.k]) == 0 {
							c[p.k] = append(c[p.k], i)
						}
						break
					}
				}
			}
			if len(c["name"]) == 0 || len(c["gross"])+len(c["net"]) == 0 {
				continue
			}
			if len(c) > score {
				best, score = Columns{Sheet: s, Head: h + 1, Cols: c}, len(c)
			}
		}
	}
	if score == 0 {
		return best, errors.New("no table with names and pay was found")
	}
	guessMonth(&best, names, sheets)
	return best, nil
}

func guessMonth(c *Columns, names []string, sheets [][][]string) {
	if len(c.Cols["month"]) > 0 {
		c.Month = "column"
		return
	}
	n := 0
	for _, s := range names {
		if m, _ := month(s); m != "" {
			n++
		}
	}
	if n > 0 {
		c.Month = "sheet"
		if n > 1 {
			c.Sheet = -1
		}
		return
	}
	// A title such as "Payroll for January 2026".
	for _, r := range sheets[max(c.Sheet, 0)][:min(c.Head, len(sheets[max(c.Sheet, 0)]))] {
		for _, x := range r {
			if m := named(x, 0); m != "" {
				c.Month = m
				return
			}
		}
	}
}

// each walks over the rows below the head of the chosen sheets.
func (c Columns) each(names []string, sheets [][][]string, f func(sheet, month string, row int, get func(string) []string, r []string)) {
	for s, rows := range sheets {
		if c.Sheet >= 0 && s != c.Sheet {
			continue
		}
		nm := strconv.Itoa(s + 1)
		if s < len(names) && names[s] != "" {
			nm = names[s]
		}
		mo := ""
		switch {
		case c.Month == "sheet":
			mo, _ = month(nm)
		case monthRe.MatchString(c.Month):
			mo = c.Month
		}
		for i, r := range rows {
			if i < c.Head {
				continue
			}
			f(nm, mo, i+1, func(k string) (out []string) {
				for _, x := range c.Cols[k] {
					if x >= 0 && x < len(r) {
						out = append(out, strings.TrimSpace(r[x]))
					}
				}
				return
			}, r)
		}
	}
}

func one(l []string) string {
	if len(l) == 0 {
		return ""
	}
	return strings.Join(strings.Fields(strings.Join(l, " ")), " ")
}

// notName tells totals, signatures and numbers from people.
func notName(n string) bool {
	if n == "" || len(n) > 80 || sumRe.MatchString(n) {
		return true
	}
	return !regexp.MustCompile(`\pL{2}`).MatchString(n)
}

// PickPay reads the lines of a register. Skipped counts lines with a name and
// an amount but no month.
func PickPay(names []string, sheets [][][]string, c Columns) (out []PayLine, skipped int) {
	c.each(names, sheets, func(sheet, mo string, row int, get func(string) []string, _ []string) {
		n := one(get("name"))
		if notName(n) {
			return
		}
		any := false
		sum := func(k string) (m Money) {
			for _, x := range get(k) {
				if v, ok := ledger.ParseMoney(x); ok {
					m += v
					any = any || v != 0
				}
			}
			return
		}
		l := PayLine{Name: n, Month: mo, Gross: sum("gross"), Basic: sum("basic"), Tax: sum("tax").Abs(), Contrib: sum("contrib").Abs(), Other: sum("other").Abs(), Net: sum("net"), Employer: sum("employer").Abs(), Sheet: sheet, Row: row}
		if !any || l.Gross == 0 && l.Net == 0 {
			return
		}
		if c.Month == "column" {
			l.Month, _ = month(one(get("month")))
		}
		if l.Month == "" {
			skipped++
			return
		}
		out = append(out, l)
	})
	return
}

var timeWords = map[string][]string{
	"name":    {"employee name", "staff name", "full name", "names", "name", "employee", "staff"},
	"month":   {"month", "period", "date", "day", "mois"},
	"project": {"project", "donor", "grant", "fund code", "funder", "budget"},
	"value":   {"hours", "hrs", "percent", "%", "share", "level of effort", "loe", "time", "days"},
}

// GuessTime finds the columns of a time file. In a wide table each project
// has a column of its own.
func GuessTime(names []string, sheets [][][]string) (Columns, string, error) {
	best, score, unit := Columns{Cols: map[string][]int{}}, 0, "hours"
	for s, rows := range sheets {
		for h := range min(len(rows), 40) {
			c := map[string][]int{}
			taken := map[int]bool{}
			for _, k := range []string{"name", "month", "project"} {
				for i, x := range rows[h] {
					if t := norm(x); !taken[i] && t != "" && len(t) < 60 && !idRe.MatchString(t) && find(t, timeWords[k]) && len(c[k]) == 0 {
						c[k], taken[i] = []int{i}, true
					}
				}
			}
			if len(c["name"]) == 0 {
				continue
			}
			numeric := func(i int) bool {
				n := 0
				for _, r := range rows[h+1:] {
					if i < len(r) {
						if _, ok := number(r[i]); ok {
							n++
						} else if strings.TrimSpace(r[i]) != "" {
							return false
						}
					}
				}
				return n > 0
			}
			if len(c["project"]) > 0 {
				for i, x := range rows[h] {
					if !taken[i] && len(c["value"]) == 0 && find(norm(x), timeWords["value"]) && numeric(i) {
						c["value"] = []int{i}
					}
				}
			}
			if len(c["value"]) == 0 {
				delete(c, "project")
				for i, x := range rows[h] {
					t := norm(x)
					if !taken[i] && t != "" && !strings.Contains(t, "total") && !strings.Contains(t, "no.") && t != "no" && t != "#" && numeric(i) {
						c["wide"] = append(c["wide"], i)
					}
				}
				if len(c["wide"]) == 0 {
					continue
				}
			}
			v := len(c) * 10
			if v > score {
				best, score = Columns{Sheet: s, Head: h + 1, Cols: c}, v
			}
		}
	}
	if score == 0 {
		return best, unit, errors.New("no table with names and time was found")
	}
	guessMonth(&best, names, sheets)
	// Percent if the head says so, or if the shares of a person fill 100.
	txt := ""
	rows := sheets[max(best.Sheet, 0)]
	for _, r := range rows[:min(best.Head, len(rows))] {
		txt += " " + norm(strings.Join(r, " "))
	}
	if strings.Contains(txt, "%") || strings.Contains(txt, "percent") || strings.Contains(txt, "level of effort") || strings.Contains(txt, "loe") || strings.Contains(txt, "share") {
		unit = "percent"
	} else if !strings.Contains(txt, "hour") && !strings.Contains(txt, "hrs") {
		top := 0.0
		ls, _ := PickTime(names, sheets, best, "hours")
		for _, l := range ls {
			top = max(top, l.Value)
		}
		if top <= 1 {
			unit = "percent"
		}
	}
	return best, unit, nil
}

func number(s string) (float64, bool) {
	s = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(s), "%"))
	if s == "" {
		return 0, false
	}
	if v, err := strconv.ParseFloat(s, 64); err == nil {
		return v, v >= 0
	}
	if m, ok := ledger.ParseMoney(s); ok && m >= 0 {
		return m.Float(), true
	}
	return 0, false
}

// PickTime reads the lines of a time file.
func PickTime(names []string, sheets [][][]string, c Columns, unit string) (out []TimeLine, skipped int) {
	last, sheet0 := "", ""
	c.each(names, sheets, func(sheet, mo string, row int, get func(string) []string, r []string) {
		if sheet != sheet0 {
			last, sheet0 = "", sheet
		}
		n := one(get("name"))
		if n == "" {
			n = last // one name above several projects
		}
		if notName(n) {
			last = ""
			return
		}
		last = n
		day := ""
		if c.Month == "column" {
			mo, day = month(one(get("month")))
		}
		add := func(p, val string) {
			p = one([]string{p})
			v, ok := number(val)
			if !ok || v == 0 || p == "" || sumRe.MatchString(p) {
				return
			}
			if mo == "" && c.Month != "" {
				skipped++
				return
			}
			out = append(out, TimeLine{Name: n, Month: mo, Day: day, Project: p, Value: v, Sheet: sheet, Row: row})
		}
		if len(c.Cols["project"]) > 0 {
			add(one(get("project")), one(get("value")))
			return
		}
		s := slices.Index(names, sheet)
		if c.Sheet >= 0 || s < 0 {
			s = max(c.Sheet, 0)
		}
		for _, i := range c.Cols["wide"] {
			if i < len(r) && c.Head > 0 && c.Head <= len(sheets[s]) && i < len(sheets[s][c.Head-1]) {
				add(sheets[s][c.Head-1][i], r[i])
			}
		}
	})
	// A date can stand for a whole month. Then each person has one a month.
	on, daily := map[string]string{}, false
	for _, l := range out {
		k := l.Name + "|" + l.Month + "|" + l.Sheet
		if d, ok := on[k]; ok && d != l.Day {
			daily = true
		}
		on[k] = l.Day
	}
	for i := range out {
		if !daily {
			out[i].Day = ""
		}
	}
	// Excel keeps 60 percent as 0.6.
	top := 0.0
	for _, l := range out {
		top = max(top, l.Value)
	}
	if unit == "percent" && top <= 2 {
		for i := range out {
			out[i].Value *= 100
		}
	}
	return
}

func (f *PayFile) Check() error {
	if strings.TrimSpace(f.Name) == "" {
		return errors.New("give the file a name")
	}
	if len(f.Rows) == 0 {
		return errors.New("no lines with a name, a month and pay were found")
	}
	return nil
}

func (f *TimeFile) Check() error {
	if strings.TrimSpace(f.Name) == "" {
		return errors.New("give the file a name")
	}
	if f.Kind != "time" && f.Kind != "plan" || f.Unit != "hours" && f.Unit != "percent" {
		return errors.New("choose what the file holds")
	}
	if len(f.Rows) == 0 {
		return errors.New("no lines with a name, a project and time were found")
	}
	for _, l := range f.Rows {
		if l.Month == "" && len(span(f.From, f.To)) == 0 {
			return errors.New("enter the first and the last month that the file covers")
		}
	}
	return nil
}
