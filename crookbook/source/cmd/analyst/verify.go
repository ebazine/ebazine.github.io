package main

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"crookbook/internal/core"
	"crookbook/internal/finance"
	"crookbook/internal/ledger"
	"crookbook/internal/report"
	"crookbook/internal/verify"
	"crookbook/internal/webui"
)

// incoming is a donor report that was read but not saved yet.
type incoming struct {
	name, sha string
	raw       []byte
	sheets    [][][]string
}

func newID() string {
	b := make([]byte, 5)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *state) apiVerify(*http.Request) (any, error) {
	if s.res == nil {
		return nil, errors.New("load the books first")
	}
	in, d := s.input(), s.c.Verify
	rs := []verify.SampleR{}
	for i := range d.Samples {
		rs = append(rs, d.Samples[i].Result(s.books))
	}
	ps := verify.Classes(s.books)
	if len(ps) == 0 {
		ps = []string{finance.WholeName}
	}
	acc := map[string][]string{}
	for _, p := range ps {
		acc[p] = verify.Accounts(s.books, p)
	}
	bank := in.Bank()
	if bank == nil {
		bank = []verify.BankR{}
	}
	return map[string]any{"data": d, "reports": d.CompareAll(s.books), "samples": rs, "bank": bank, "claim": in.Claim(), "projects": ps, "accounts": acc, "bank_accounts": verify.BankAccounts(s.books), "reasons": verify.Reasons, "opening": s.c.Finance.Opening, "currency": s.c.Config.Currency}, nil
}

// apiReportRead takes a file and guesses where its lines stand.
func (s *state) apiReportRead(r *http.Request) (any, error) {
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
	t, err := os.CreateTemp(s.dir, "donor-*"+strings.ToLower(filepath.Ext(name)))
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
	sheets, err := ledger.Rows(t.Name())
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	s.up = &incoming{name, core.Sum(b), b, sheets}
	l, gerr := verify.Guess(sheets)
	out := map[string]any{"file": name, "layout": l, "guessed": gerr == nil}
	// The page shows the top of each sheet.
	var top [][][]string
	for _, sh := range sheets {
		rows := [][]string{}
		for _, row := range sh[:min(len(sh), 60)] {
			rows = append(rows, slices.Clone(row[:min(len(row), 20)]))
		}
		top = append(top, rows)
	}
	out["sheets"] = top
	return out, nil
}

// apiReportLines picks the lines from the place that the user confirmed.
func (s *state) apiReportLines(r *http.Request) (any, error) {
	var in struct {
		verify.Layout
		Project string
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if s.up == nil {
		return nil, errors.New("choose the file again")
	}
	ls := verify.Pick(s.up.sheets, in.Layout)
	if len(ls) == 0 {
		return nil, errors.New("no row there has both a name and an amount")
	}
	verify.Link(ls, in.Project, s.c.Finance, s.books)
	return ls, nil
}

func (s *state) apiReportSave(r *http.Request) (any, error) {
	var in verify.Report
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if err := in.Check(); err != nil {
		return nil, err
	}
	d := s.c.Verify
	i := slices.IndexFunc(d.Reports, func(v verify.Report) bool { return v.ID == in.ID })
	if i >= 0 {
		in.File, in.SHA256 = d.Reports[i].File, d.Reports[i].SHA256
		d.Reports[i] = in
		s.log("Donor report edited", in.Name)
	} else {
		in.ID, in.File, in.SHA256 = newID(), "", ""
		if s.up != nil {
			dir := filepath.Join(s.dir, "donor-reports")
			if err := os.MkdirAll(dir, 0o700); err != nil {
				return nil, err
			}
			f := in.ID + "_" + s.up.name
			if err := os.WriteFile(filepath.Join(dir, f), s.up.raw, 0o600); err != nil {
				return nil, err
			}
			in.File, in.SHA256, s.up = f, s.up.sha, nil
		}
		d.Reports = append(d.Reports, in)
		s.log("Donor report added", strings.TrimSpace(in.Name+" "+in.SHA256))
	}
	return map[string]string{"id": in.ID}, s.save()
}

func (s *state) apiReportRemove(r *http.Request) (any, error) {
	var in struct{ ID string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	d := s.c.Verify
	i := slices.IndexFunc(d.Reports, func(v verify.Report) bool { return v.ID == in.ID })
	if i < 0 {
		return nil, errors.New("that report does not exist")
	}
	s.log("Donor report removed", d.Reports[i].Name)
	if f := d.Reports[i].File; f != "" {
		os.Remove(filepath.Join(s.dir, "donor-reports", filepath.Base(f)))
	}
	d.Reports = slices.Delete(d.Reports, i, i+1)
	return nil, s.save()
}

func (s *state) apiSampleDraw(r *http.Request) (any, error) {
	var in verify.Sample
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if s.res == nil {
		return nil, errors.New("load the books first")
	}
	d := s.c.Verify
	if in.Seed == 0 {
		b := make([]byte, 8)
		if _, err := rand.Read(b); err != nil {
			return nil, err
		}
		in.Seed = binary.LittleEndian.Uint64(b)%999_999_999 + 1 // short enough to write down
	}
	in.ID, in.Checks, in.Drawn = newID(), slices.Clone(d.Checks), time.Now().Format(time.RFC3339)
	if len(in.Checks) == 0 {
		return nil, errors.New("write at least one thing to check")
	}
	if err := in.Draw(s.books); err != nil {
		return nil, err
	}
	d.Samples = append(d.Samples, in)
	s.log("Vouchers drawn", fmt.Sprintf("%s: %d of %d entries, method %s, seed %d", in.Name, len(in.Items), in.Entries, in.Method, in.Seed))
	return map[string]string{"id": in.ID}, s.save()
}

func (s *state) sampleAt(id string) (*verify.Sample, int, error) {
	i := slices.IndexFunc(s.c.Verify.Samples, func(v verify.Sample) bool { return v.ID == id })
	if i < 0 {
		return nil, 0, errors.New("that sample does not exist")
	}
	return &s.c.Verify.Samples[i], i, nil
}

func (s *state) apiSampleTest(r *http.Request) (any, error) {
	var in struct {
		ID, Key, Note string
		Is            map[string]string
		Error         float64
		Done          bool
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	v, _, err := s.sampleAt(in.ID)
	if err != nil {
		return nil, err
	}
	if in.Is == nil {
		in.Is = map[string]string{}
	}
	if err := v.Test(in.Key, in.Is, in.Error, in.Note, in.Done); err != nil {
		return nil, err
	}
	if in.Done {
		s.log("Voucher tested", s.input().VoucherTitle(report.VoucherID(in.ID, in.Key)))
	}
	return nil, s.save()
}

func (s *state) apiSampleRemove(r *http.Request) (any, error) {
	var in struct{ ID string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	v, i, err := s.sampleAt(in.ID)
	if err != nil {
		return nil, err
	}
	if slices.ContainsFunc(s.c.Exhibits, func(e report.Exhibit) bool { return strings.HasPrefix(e.Finding, "v:"+in.ID+":") }) {
		return nil, errors.New("this sample has exhibits. Remove them first")
	}
	s.log("Sample removed", v.Name)
	s.c.Verify.Samples = slices.Delete(s.c.Verify.Samples, i, i+1)
	return nil, s.save()
}

func (s *state) apiSampleChecks(r *http.Request) (any, error) {
	var in struct{ Checks []string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	var out []string
	for _, c := range in.Checks {
		if c = strings.TrimSpace(c); c != "" && !slices.Contains(out, c) {
			out = append(out, c)
		}
	}
	if len(out) == 0 || len(out) > 20 {
		return nil, errors.New("write between 1 and 20 things to check")
	}
	s.c.Verify.Checks = out
	s.log("Voucher checks edited", strings.Join(out, "; "))
	return nil, s.save()
}

func (s *state) apiBankSave(r *http.Request) (any, error) {
	var in struct {
		Statements map[string]verify.Statement
		Notes      map[string]string
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	d := s.c.Verify
	for f, v := range in.Statements {
		if v.Account != "" && !slices.Contains(verify.BankAccounts(s.books), v.Account) {
			return nil, errors.New("choose an account from the list")
		}
		d.Statements[f] = v
		s.log("Bank statement set up", f+": "+v.Account)
	}
	for k, v := range in.Notes {
		if v = strings.TrimSpace(v); v == "" {
			delete(d.BankNotes, k)
		} else {
			d.BankNotes[k] = v
		}
	}
	if len(in.Statements) > 0 {
		// Another account changes what the bank tests find.
		s.books.BankAccount = s.accounts()
		s.run()
	}
	return nil, s.save()
}

func (s *state) accounts() map[string]string {
	m := map[string]string{}
	for f, v := range s.c.Verify.Statements {
		if v.Account != "" {
			m[f] = v.Account
		}
	}
	return m
}

func (s *state) apiClaimSave(r *http.Request) (any, error) {
	var in struct {
		Edits map[string]*verify.Edit // nil takes the change back
		Rates map[string]verify.Rate
		Add   []int
		Drop  string
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	d := s.c.Verify
	for k, e := range in.Edits {
		if e == nil {
			delete(d.Claim, k)
			continue
		}
		if err := e.Check(); err != nil {
			return nil, err
		}
		d.Claim[k] = *e
	}
	for k, v := range in.Rates {
		if v.Rate < 0 {
			return nil, errors.New("the exchange rate cannot be below zero")
		}
		if v.Currency = strings.ToUpper(strings.TrimSpace(v.Currency)); v.Currency == "" || v.Rate == 0 {
			delete(d.Rates, k)
		} else {
			d.Rates[k] = v
		}
	}
	for _, id := range in.Add {
		if id < 1 || id > len(s.books.Txns) {
			return nil, errors.New("that entry does not exist")
		}
		if k := s.books.Txns[id-1].Key; !slices.Contains(d.Added, k) {
			d.Added = append(d.Added, k)
		}
	}
	if in.Drop != "" {
		d.Added = slices.DeleteFunc(d.Added, func(k string) bool { return k == in.Drop })
	}
	c := s.input().Claim()
	s.log("Costs not accepted edited", s.c.Config.Currency+" "+c.Total.String())
	return nil, s.save()
}
