package report

import (
	"fmt"
	"regexp"
	"sort"
	"strings"

	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
)

// Form holds what only the examiner can write. It is saved with the case.
type Form struct {
	Number      string `json:"number"`
	Marking     string `json:"marking"`
	Recipient   string `json:"recipient"`
	Org         string `json:"org"`
	Role        string `json:"role"`
	Reviewer    string `json:"reviewer"`
	Mandate     string `json:"mandate"`
	Scope       string `json:"scope"`
	Background  string `json:"background"`
	Work        string `json:"work"` // interviews, visits and other steps
	Conclusion  string `json:"conclusion"`
	Reply       string `json:"reply"`
	Advice      string `json:"advice"` // recommendations, one per line
	Limits      string `json:"limits"`
	RequestText string `json:"request_text"`
	Due         string `json:"due"`
	RequestAll  bool   `json:"request_all"`      // also for findings without a status
	RequestVou  bool   `json:"request_vouchers"` // vouchers that were not tested yet

	Final     bool `json:"final"`
	HideNames bool `json:"hide_names"`
	OpenHigh  bool `json:"open_high"` // list serious findings that nobody has assessed
	Explained bool `json:"explained"`
	Pictures  bool `json:"pictures"`
	Attach    bool `json:"attach"`
	Txns      bool `json:"txns"`
	Map       bool `json:"map"`
	Beasts    bool `json:"beasts"` // patterns from the Bestiary
}

func DefaultForm() Form {
	return Form{RequestVou: true, Marking: "Confidential", OpenHigh: true, Explained: true, Pictures: true, Txns: true, Map: true, Beasts: true}
}

// Exhibit is a paper that supports or explains a finding.
type Exhibit struct {
	No      int    `json:"no"`
	Finding string `json:"finding"` // finding or theory
	Name    string `json:"name"`
	File    string `json:"file"`
	Size    int64  `json:"size"`
	SHA256  string `json:"sha256"`
	Caption string `json:"caption"`
	Added   string `json:"added"`
}

// Issued is a report that was saved.
type Issued struct {
	Number string `json:"number"`
	Kind   string `json:"kind"`
	File   string `json:"file"`
	SHA256 string `json:"sha256"`
	At     string `json:"at"`
	Final  bool   `json:"final"`
}

// Gap is something that a reader of the report would miss.
type Gap struct {
	Must bool   `json:"must"`
	Text string `json:"text"`
	Page string `json:"page"`
	F    string `json:"f"` // filter for the findings page
}

func (in Input) status(id string) string {
	if s := in.Triage[id].Status; s != "" {
		return s
	}
	return "open"
}

func (in Input) exhibits(id string) (out []Exhibit) {
	for _, e := range in.Exhibits {
		if e.Finding == id {
			out = append(out, e)
		}
	}
	return
}

func n(v int, one, many string) string {
	if v == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", v, many)
}

// Gaps lists what is missing before the report can stand on its own.
func Gaps(in Input) (out []Gap) {
	add := func(must bool, page, f, text string) { out = append(out, Gap{must, text, page, f}) }
	if in.Result == nil {
		return
	}
	var open, bare, unproven, noReply, follow, th, waved, moved int
	for _, f := range in.Result.Findings {
		t := in.Triage[f.ID]
		if f.Own && f.Basis == "" {
			moved++
		}
		switch in.status(f.ID) {
		case "open":
			if in.Result.Serious(f) {
				open++
			}
		case "followup":
			follow++
		case "explained":
			if in.Result.Serious(f) && strings.TrimSpace(t.Note) == "" {
				waved++
			}
		case "confirmed":
			if strings.TrimSpace(t.Note) == "" {
				bare++
			}
			if strings.TrimSpace(t.Papers) == "" && len(in.exhibits(f.ID)) == 0 {
				unproven++
			}
			if strings.TrimSpace(t.Reply) == "" {
				noReply++
			}
		}
	}
	for _, c := range in.Result.Cases {
		if c.Strength != "weak" && in.status(c.ID) == "open" {
			th++
		}
	}
	bad := 0
	for _, c := range in.Checks {
		if !c.OK {
			bad++
		}
	}
	if bad > 0 {
		add(true, "evidence", "", "The evidence check failed. Explain why before you rely on the files.")
	}
	if unproven > 0 {
		add(true, "findings", `{"st":"confirmed"}`, n(unproven, "finding is marked as supported by evidence but names no paper or exhibit.", "findings are marked as supported by evidence but name no paper or exhibit."))
	}
	if bare > 0 {
		add(true, "findings", `{"st":"confirmed"}`, n(bare, "supported finding has no note on what you found.", "supported findings have no note on what you found."))
	}
	if moved > 0 {
		add(false, "findings", `{"sev":"own"}`, n(moved, "finding has a severity of your own without a reason.", "findings have a severity of your own without a reason."))
	}
	if waved > 0 {
		add(true, "findings", `{"st":"explained"}`, n(waved, "finding is marked as explained without saying why.", "findings are marked as explained without saying why."))
	}
	if open > 0 {
		if in.Result.Grading.Ready() {
			add(true, "findings", `{"sev":"serious","st":"open"}`, n(open, "serious finding has not been assessed.", "serious findings have not been assessed."))
		} else {
			add(open == len(in.Result.Findings), "findings", `{"st":"open"}`, n(open, "finding has not been assessed.", "findings have not been assessed."))
		}
	}
	f := in.Form
	for _, x := range []struct{ v, t string }{{in.Examiner, "The examiner's name is missing."}, {f.Mandate, "Say who asked for the examination and on what basis."}, {f.Scope, "Describe what was examined and what was left out."}, {f.Conclusion, "Write a conclusion."}} {
		if strings.TrimSpace(x.v) == "" {
			add(true, "report", "", x.t)
		}
	}
	if th > 0 {
		add(false, "theories", "", n(th, "theory with good support has no status.", "theories with good support have no status."))
	}
	if noReply > 0 {
		add(false, "findings", `{"st":"confirmed"}`, n(noReply, "supported finding does not record the partner's reply.", "supported findings do not record the partner's reply."))
	}
	if follow > 0 {
		add(false, "findings", `{"st":"followup"}`, n(follow, "finding is still being followed up.", "findings are still being followed up."))
	}
	if strings.TrimSpace(f.Advice) == "" {
		add(false, "report", "", "There are no recommendations.")
	}
	if strings.TrimSpace(f.Reviewer) == "" {
		add(false, "report", "", "No reviewer is named.")
	}
	if in.Manifest == nil && !in.Demo {
		add(false, "evidence", "", "There is no sealed evidence package, so the report cannot show that the files are unchanged since they left the partner.")
	}
	if b := in.Books.Book; b != nil && !b.Sound() {
		add(false, "book", "", "The company file could not be read in full.")
	}
	if in.Verify != nil {
		left := 0
		for i := range in.Verify.Samples {
			left += in.Verify.Samples[i].Result(in.Books).Left
		}
		if left > 0 {
			add(false, "vouchers", "", n(left, "voucher has not been tested.", "vouchers have not been tested."))
		}
		if c := in.Claim(); c.Blank > 0 {
			add(false, "claim", "", n(c.Blank, "cost that is not accepted has no reason.", "costs that are not accepted have no reason."))
		}
	}
	if len(in.Books.Bank) == 0 {
		add(false, "data", "", "No bank statement is loaded, so payments have not been compared with the bank.")
	}
	return
}

// Codes replaces the names of staff, users and related people.
func Codes(in Input) (func(string) string, [][2]string) {
	seen := map[string]bool{}
	var key [][2]string
	add := func(name, kind string) {
		name = strings.TrimSpace(name)
		k := ledger.Norm(name)
		if len(k) < 3 || seen[k] {
			return
		}
		seen[k] = true
		c := 1
		for _, x := range key {
			if strings.HasPrefix(x[1], kind) {
				c++
			}
		}
		key = append(key, [2]string{name, fmt.Sprintf("%s %d", kind, c)})
	}
	if in.Books != nil {
		for _, p := range in.Books.PartiesOf("employee") {
			add(p.Name, "Employee")
		}
		for _, t := range in.Books.Txns {
			if strings.Contains(strings.ToLower(t.Type), "paycheck") {
				add(t.Name, "Employee")
			}
		}
		if in.Verify != nil && in.Verify.Payroll != nil {
			for _, f := range in.Verify.Payroll.Files {
				for _, l := range f.Rows {
					add(l.Name, "Employee")
				}
			}
			for _, f := range in.Verify.Payroll.Times {
				for _, l := range f.Rows {
					add(l.Name, "Employee")
				}
			}
		}
		for _, t := range in.Books.Txns {
			add(t.User, "User")
		}
		for _, a := range in.Books.Audit {
			add(a.User, "User")
		}
	}
	if in.Result != nil {
		for _, l := range strings.Split(in.Result.Config.Watch, "\n") {
			a, _, _ := strings.Cut(l, ";")
			add(a, "Related party")
		}
		for _, c := range in.Result.Cases {
			for _, t := range c.Txns {
				x := in.Books.Txns[t-1]
				for _, l := range x.Lines {
					if (l.Kind == "asset" || l.Kind == "liability") && strings.Contains(strings.ToLower(l.Account), "advance") {
						add(x.Name, "Person")
					}
				}
			}
		}
	}
	// Longest first, so that "Ann Lee" goes before "Ann".
	ord := append([][2]string{}, key...)
	sort.SliceStable(ord, func(i, j int) bool { return len(ord[i][0]) > len(ord[j][0]) })
	type rep struct {
		re *regexp.Regexp
		to string
	}
	var rs []rep
	for _, k := range ord {
		w := strings.Fields(k[0])
		for i := range w {
			w[i] = regexp.QuoteMeta(w[i])
		}
		v := strings.Join(w, `\s+`)
		if len(w) == 2 { // also "Surname Firstname"
			v += "|" + w[1] + `,?\s+` + w[0]
		}
		rs = append(rs, rep{regexp.MustCompile(`(?i)(^|[^\pL\pN])(?:` + v + `)($|[^\pL\pN])`), k[1]})
	}
	return func(s string) string {
		for _, r := range rs {
			for range 2 { // neighbours share the character between them
				s = r.re.ReplaceAllString(s, "${1}"+r.to+"${2}")
			}
		}
		return s
	}, key
}

// Requested gives the transactions that need papers, without the reason.
func Requested(in Input) []int {
	seen := map[int]bool{}
	var out []int
	for _, f := range in.Result.Findings {
		st := in.status(f.ID)
		if st == "explained" || len(f.Txns) > 25 || st == "open" && (!in.Form.RequestAll || !in.Result.Serious(f)) {
			continue
		}
		for _, id := range f.Txns {
			if !seen[id] {
				seen[id] = true
				out = append(out, id)
			}
		}
	}
	if in.Form.RequestVou && in.Verify != nil {
		by := in.Books.ByKey()
		for _, s := range in.Verify.Samples {
			for _, i := range s.Items {
				if t := by[i.Key]; t != nil && !i.Done && !seen[t.ID] {
					seen[t.ID] = true
					out = append(out, t.ID)
				}
			}
		}
	}
	for _, id := range in.Sample {
		if id >= 1 && id <= len(in.Books.Txns) && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	sort.Ints(out)
	return out
}

func findingsBy(in Input) map[string][]fraud.Finding {
	m := map[string][]fraud.Finding{}
	for _, f := range in.Result.Findings {
		m[in.status(f.ID)] = append(m[in.status(f.ID)], f)
	}
	return m
}
