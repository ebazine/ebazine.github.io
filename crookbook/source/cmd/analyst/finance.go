package main

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"

	"crookbook/internal/core"
	"crookbook/internal/finance"
	"crookbook/internal/ledger"
	"crookbook/internal/report"
	"crookbook/internal/webui"
)

func (s *state) analyse() {
	c := s.c.Config
	s.fin = finance.Run(s.books, *s.c.Finance, c.Currency, c.AdvanceDays, c.ProjectStart, c.ProjectEnd)
}

func (s *state) apiFinance(*http.Request) (any, error) {
	if s.fin == nil {
		return nil, errors.New("load the books first")
	}
	return map[string]any{"result": s.fin, "setup": s.c.Finance, "groups": finance.Groups, "advice": s.fin.Advice(s.c.Finance.Scheme), "measures": finance.Measures, "problems": s.problems(), "saved": s.saved()}, nil
}

func (s *state) apiFinanceSave(r *http.Request) (any, error) {
	in := *s.c.Finance
	old := in
	in.Groups, in.Projects, in.Answers, in.Scheme, in.Judged = nil, nil, nil, nil, nil // replaced as a whole
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if in.Groups == nil {
		in.Groups = s.c.Finance.Groups
	}
	if in.Projects == nil {
		in.Projects = s.c.Finance.Projects
	}
	if in.Answers == nil {
		in.Answers = s.c.Finance.Answers
	}
	if in.Scheme == nil {
		in.Scheme = old.Scheme
	}
	if in.Judged == nil {
		in.Judged = old.Judged
	}
	for id, a := range in.Answers {
		if !finance.Known(id) {
			delete(in.Answers, id)
			continue
		}
		switch a.Is {
		case "", "yes", "partly", "no", "na":
		default:
			return nil, errors.New("choose one of the answers")
		}
	}
	if err := in.Check(); err != nil {
		return nil, err
	}
	s.c.Finance = &in
	// A change of ratings or texts alone needs no new look at the books.
	a, b := in, old
	for _, v := range []*finance.Setup{&a, &b} {
		v.Scheme, v.Judged, v.Summary, v.Reply, v.Plan, v.Purpose = nil, nil, "", "", "", ""
	}
	if s.fin != nil && reflect.DeepEqual(a, b) {
		s.fin.Apply(in.Scheme, in.Judged)
	} else {
		s.analyse()
	}
	if v := findingsOf(in.Scheme); v != nil && v.Currency == "" {
		v.Currency = s.c.Config.Currency
	}
	if !reflect.DeepEqual(findingsOf(in.Scheme), findingsOf(old.Scheme)) {
		s.grade()
		s.log("Rules for severity edited", "")
	} else {
		s.log("Financial review edited", "")
	}
	if err := s.save(); err != nil {
		return nil, err
	}
	return s.apiFinance(r)
}

// apiTemplate saves a workbook with every project and account, ready for the
// approved budget.
func (s *state) apiTemplate(*http.Request) (any, error) {
	if s.fin == nil {
		return nil, errors.New("load the books first")
	}
	rows := s.fin.Template(s.books, *s.c.Finance)
	if len(rows) == 0 {
		return nil, errors.New("the books hold no costs yet")
	}
	d := filepath.Join(s.dir, "Reports")
	if err := os.MkdirAll(d, 0o700); err != nil {
		return nil, err
	}
	name := "Budget template.xlsx"
	for i := 2; ; i++ {
		if _, err := os.Stat(filepath.Join(d, name)); err != nil {
			break
		}
		name = fmt.Sprintf("Budget template %d.xlsx", i)
	}
	f, err := os.OpenFile(filepath.Join(d, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	err = report.BudgetTemplate(f, s.c.Partner, rows)
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return nil, err
	}
	s.log("Budget template saved", name)
	reveal(d) // the folder is also named in the answer, if this fails
	return map[string]string{"file": name, "dir": d}, nil
}

func (s *state) apiBudget(r *http.Request) (any, error) {
	if r.Method != http.MethodPost {
		return nil, errors.New("this action needs a POST request")
	}
	if s.fin == nil {
		return nil, errors.New("load the books first")
	}
	name := core.SafeName(r.URL.Query().Get("name"))
	t, err := os.CreateTemp(s.dir, "budget-*"+strings.ToLower(filepath.Ext(name)))
	if err != nil {
		return nil, err
	}
	defer os.Remove(t.Name())
	_, err = io.Copy(t, io.LimitReader(r.Body, 64<<20))
	if e := t.Close(); err == nil {
		err = e
	}
	if err != nil {
		return nil, err
	}
	sheets, err := ledger.Rows(t.Name())
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	var ps []string
	for _, p := range s.fin.Projects {
		ps = append(ps, p.Name)
	}
	got, err := finance.ReadBudget(sheets, ps)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	all := map[string]finance.Project{}
	for k, v := range s.c.Finance.Projects {
		all[k] = v
	}
	for k, l := range got {
		p := all[k]
		p.Lines = l
		all[k] = p
	}
	s.c.Finance.Projects = all
	s.analyse()
	s.log("Budget loaded", name)
	if err := s.save(); err != nil {
		return nil, err
	}
	return s.apiFinance(r)
}
