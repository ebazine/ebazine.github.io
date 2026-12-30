package main

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"crookbook/internal/core"
	"crookbook/internal/finance"
	"crookbook/internal/ledger"
	"crookbook/internal/verify"
	"crookbook/internal/webui"
)

// receive reads an uploaded table. It is kept until the user saves it.
func (s *state) receive(r *http.Request, kind string) (map[string]any, error) {
	if r.Method != http.MethodPost {
		return nil, errors.New("this action needs a POST request")
	}
	if s.res == nil {
		return nil, errors.New("load the books first")
	}
	name := core.SafeName(r.URL.Query().Get("name"))
	b, err := io.ReadAll(io.LimitReader(r.Body, 64<<20))
	if err != nil {
		return nil, err
	}
	ext := strings.ToLower(filepath.Ext(name))
	t, err := os.CreateTemp(s.dir, "incoming-*"+ext)
	if err != nil {
		return nil, err
	}
	defer os.Remove(t.Name())
	_, err = t.Write(b)
	if e := t.Close(); err == nil {
		err = e
	}
	if err != nil {
		return nil, err
	}
	names, sheets, err := ledger.Sheets(t.Name())
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	if ext != ".xlsx" && ext != ".xlsm" {
		names = []string{strings.TrimSuffix(name, filepath.Ext(name))}
	}
	s.up = &incoming{kind: kind, name: name, sha: core.Sum(b), raw: b, names: names, sheets: sheets}
	// The page shows the top of each sheet.
	top := [][][]string{}
	for _, sh := range sheets {
		rows := [][]string{}
		for _, row := range sh[:min(len(sh), 60)] {
			rows = append(rows, slices.Clone(row[:min(len(row), 30)]))
		}
		top = append(top, rows)
	}
	return map[string]any{"file": name, "names": names, "sheets": top}, nil
}

// keep writes the uploaded file into the case.
func (s *state) keep(folder, id string) (file, sha string, err error) {
	dir := filepath.Join(s.dir, folder)
	if err = os.MkdirAll(dir, 0o700); err != nil {
		return
	}
	file = id + "_" + s.up.name
	if err = os.WriteFile(filepath.Join(dir, file), s.up.raw, 0o600); err != nil {
		return
	}
	sha, s.up = s.up.sha, nil
	return
}

const payFolder = "payroll-files"

func (s *state) apiPayroll(*http.Request) (any, error) {
	if s.res == nil {
		return nil, errors.New("load the books first")
	}
	p := s.c.Verify.Payroll
	files := []map[string]any{}
	add := func(id, name, kind, file, sha string, lines int, note string) {
		files = append(files, map[string]any{"id": id, "name": name, "kind": kind, "file": file, "sha256": sha, "lines": lines, "note": note})
	}
	for _, f := range p.Files {
		add(f.ID, f.Name, "pay", f.File, f.SHA256, len(f.Rows), "")
	}
	for _, f := range p.Times {
		add(f.ID, f.Name, f.Kind, f.File, f.SHA256, len(f.Rows), f.Unit)
	}
	ps := verify.Classes(s.books)
	if len(ps) == 0 {
		ps = []string{finance.WholeName}
	}
	rules := p.Rules
	if rules == nil {
		rules = []verify.RuleSet{}
	}
	return map[string]any{"files": files, "result": p.Of(s.books), "projects": ps, "rules": rules, "limit": p.Limit, "hours": p.Hours, "day_hours": p.DayHours, "tol": p.Tol, "names": p.Names, "labels": p.Projects, "own_accounts": p.Accounts != nil, "currency": s.c.Config.Currency}, nil
}

func (s *state) apiPayRead(r *http.Request) (any, error) {
	kind := r.URL.Query().Get("kind")
	if kind != "pay" && kind != "time" {
		return nil, errors.New("choose what the file holds")
	}
	out, err := s.receive(r, "payroll")
	if err != nil {
		return nil, err
	}
	var l verify.Columns
	var gerr error
	unit := ""
	if kind == "pay" {
		l, gerr = verify.GuessPay(s.up.names, s.up.sheets)
	} else {
		l, unit, gerr = verify.GuessTime(s.up.names, s.up.sheets)
	}
	out["layout"], out["unit"], out["guessed"] = l, unit, gerr == nil
	return out, nil
}

type payIn struct {
	Kind, Name, Unit, From, To string
	Layout                     verify.Columns
}

func (s *state) pending() error {
	if s.up == nil || s.up.kind != "payroll" {
		return errors.New("choose the file again")
	}
	return nil
}

func (s *state) apiPayRows(r *http.Request) (any, error) {
	var in payIn
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if err := s.pending(); err != nil {
		return nil, err
	}
	people, months := map[string]bool{}, map[string]bool{}
	var rows any
	n, skipped := 0, 0
	if in.Kind == "pay" {
		ls, k := verify.PickPay(s.up.names, s.up.sheets, in.Layout)
		for _, l := range ls {
			people[ledger.Norm(l.Name)], months[l.Month] = true, true
		}
		n, skipped, rows = len(ls), k, append([]verify.PayLine{}, ls[:min(len(ls), 8)]...)
	} else {
		ls, k := verify.PickTime(s.up.names, s.up.sheets, in.Layout, in.Unit)
		for _, l := range ls {
			people[ledger.Norm(l.Name)] = true
			if l.Month != "" {
				months[l.Month] = true
			}
		}
		n, skipped, rows = len(ls), k, append([]verify.TimeLine{}, ls[:min(len(ls), 8)]...)
	}
	return map[string]any{"lines": n, "skipped": skipped, "people": len(people), "months": len(months), "rows": rows}, nil
}

func (s *state) apiPaySave(r *http.Request) (any, error) {
	var in payIn
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if err := s.pending(); err != nil {
		return nil, err
	}
	p := s.c.Verify.Payroll
	twice := func(kind, sha string, sheet int) bool {
		return kind == in.Kind && sha == s.up.sha && (sheet == in.Layout.Sheet || sheet < 0 || in.Layout.Sheet < 0)
	}
	for _, f := range p.Files {
		if twice("pay", f.SHA256, f.Layout.Sheet) {
			return nil, errors.New("this file is already loaded as " + f.Name)
		}
	}
	for _, f := range p.Times {
		if twice(f.Kind, f.SHA256, f.Layout.Sheet) {
			return nil, errors.New("this file is already loaded as " + f.Name)
		}
	}
	id, name := newID(), strings.TrimSpace(in.Name)
	n := 0
	if in.Kind == "pay" {
		f := verify.PayFile{ID: id, Name: name, Layout: in.Layout}
		f.Rows, _ = verify.PickPay(s.up.names, s.up.sheets, in.Layout)
		if err := f.Check(); err != nil {
			return nil, err
		}
		var err error
		if f.File, f.SHA256, err = s.keep(payFolder, id); err != nil {
			return nil, err
		}
		p.Files, n = append(p.Files, f), len(f.Rows)
	} else {
		f := verify.TimeFile{ID: id, Name: name, Kind: in.Kind, Unit: in.Unit, From: in.From, To: in.To, Layout: in.Layout}
		f.Rows, _ = verify.PickTime(s.up.names, s.up.sheets, in.Layout, in.Unit)
		if err := f.Check(); err != nil {
			return nil, err
		}
		var err error
		if f.File, f.SHA256, err = s.keep(payFolder, id); err != nil {
			return nil, err
		}
		p.Times, n = append(p.Times, f), len(f.Rows)
	}
	s.log("Payroll file added", fmt.Sprintf("%s, %s, %d lines", name, in.Kind, n))
	return map[string]string{"id": id}, s.save()
}

func (s *state) apiPayRemove(r *http.Request) (any, error) {
	var in struct{ ID string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	p := s.c.Verify.Payroll
	name, file := "", ""
	p.Files = slices.DeleteFunc(p.Files, func(f verify.PayFile) bool {
		if f.ID == in.ID {
			name, file = f.Name, f.File
		}
		return f.ID == in.ID
	})
	p.Times = slices.DeleteFunc(p.Times, func(f verify.TimeFile) bool {
		if f.ID == in.ID {
			name, file = f.Name, f.File
		}
		return f.ID == in.ID
	})
	if name == "" {
		return nil, errors.New("that file does not exist")
	}
	if file != "" {
		os.Remove(filepath.Join(s.dir, payFolder, filepath.Base(file)))
	}
	s.log("Payroll file removed", name)
	return nil, s.save()
}

func (s *state) apiPaySettings(r *http.Request) (any, error) {
	var in struct {
		Rules     *[]verify.RuleSet
		Names     map[string]string
		Labels    map[string]string
		Accounts  *[]string
		Suggested bool // back to the suggested accounts
		Limit     *float64
		Hours     *float64
		DayHours  *float64 `json:"day_hours"`
		Tol       *float64
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	p := s.c.Verify.Payroll
	if in.Rules != nil {
		if err := verify.CheckRules(*in.Rules); err != nil {
			return nil, err
		}
	}
	for _, x := range []struct {
		v        *float64
		low, top float64
		what     string
	}{{in.Limit, 1, 1000, "the limit"}, {in.Hours, 0, 744, "the hours of a month"}, {in.DayHours, 0, 24, "the hours of a day"}, {in.Tol, .01, 1e12, "the smallest difference"}} {
		if x.v != nil && !(*x.v >= x.low && *x.v <= x.top) {
			return nil, fmt.Errorf("%s must lie between %s and %s", x.what, finance.Num(x.low), finance.Num(x.top))
		}
	}
	cl := verify.Classes(s.books)
	for _, v := range in.Labels {
		if v != "" && v != verify.NotHere && !slices.Contains(cl, v) && v != finance.WholeName {
			return nil, errors.New("choose a project from the list")
		}
	}
	if in.Accounts != nil {
		_, all := p.StaffAccounts(s.books)
		for _, a := range *in.Accounts {
			if !slices.Contains(all, a) {
				return nil, errors.New("choose accounts from the list")
			}
		}
		p.Accounts = append([]string{}, *in.Accounts...)
		s.log("Staff cost accounts chosen", strings.Join(p.Accounts, "; "))
	}
	if in.Suggested {
		p.Accounts = nil
	}
	if in.Rules != nil {
		p.Rules = *in.Rules
		s.log("Payroll rules edited", fmt.Sprintf("%d sets", len(p.Rules)))
	}
	put := func(m, from map[string]string, key func(string) string) {
		for k, v := range from {
			if v == "" {
				delete(m, key(k))
			} else {
				m[key(k)] = v
			}
		}
	}
	put(p.Names, in.Names, ledger.Norm)
	put(p.Projects, in.Labels, verify.Label)
	for _, x := range [][2]*float64{{&p.Limit, in.Limit}, {&p.Hours, in.Hours}, {&p.DayHours, in.DayHours}, {&p.Tol, in.Tol}} {
		if x[1] != nil {
			*x[0] = *x[1]
		}
	}
	return nil, s.save()
}

func (s *state) apiPayMark(r *http.Request) (any, error) {
	var in struct {
		Reject map[string]bool
		Notes  map[string]string
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	p := s.c.Verify.Payroll
	for k, v := range in.Reject {
		if v {
			p.Reject[k] = true
		} else {
			delete(p.Reject, k)
		}
	}
	for k, v := range in.Notes {
		if v = strings.TrimSpace(v); v == "" {
			delete(p.Notes, k)
		} else {
			p.Notes[k] = v
		}
	}
	if len(in.Reject) > 0 {
		s.log("Salary not accepted", s.c.Config.Currency+" "+p.Of(s.books).Reject.String())
	}
	return nil, s.save()
}

func (s *state) apiPayRwanda(*http.Request) (any, error) { return verify.Rwanda(), nil }
