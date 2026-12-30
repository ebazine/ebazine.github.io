package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"crookbook/internal/core"
	"crookbook/internal/finance"
	"crookbook/internal/fraud"
	"crookbook/internal/webui"
)

// Rating systems that the user keeps for other cases. Each is a file of its
// own, so that it can be copied to a colleague.

const useNew = "Used in new cases.txt"

func (s *state) shelf() string { return filepath.Join(s.root, "Rating systems") }

type kept struct {
	Name string `json:"name"`
	New  bool   `json:"new"` // used in new cases
}

func (s *state) saved() []kept {
	out := []kept{}
	l, _ := os.ReadDir(s.shelf())
	def, _ := os.ReadFile(filepath.Join(s.shelf(), useNew))
	for _, f := range l {
		if n, ok := strings.CutSuffix(f.Name(), ".json"); ok && !f.IsDir() {
			out = append(out, kept{n, n == strings.TrimSpace(string(def))})
		}
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out
}

func readScheme(r io.Reader) (*finance.Scheme, error) {
	b, err := io.ReadAll(io.LimitReader(r, 1<<20))
	if err != nil {
		return nil, err
	}
	v := &finance.Scheme{}
	if json.Unmarshal(b, v) != nil || len(v.Levels) == 0 && !v.Findings.Ready() {
		return nil, errors.New("this file does not hold a rating system")
	}
	return v, v.Clean()
}

func (s *state) scheme(name string) (*finance.Scheme, error) {
	f, err := os.Open(filepath.Join(s.shelf(), core.SafeName(name)+".json"))
	if err != nil {
		return nil, fmt.Errorf("the rating system %s could not be opened", name)
	}
	defer f.Close()
	return readScheme(f)
}

// problems names the measures whose limits cannot be used.
func (s *state) problems() map[string]string {
	out := map[string]string{}
	v := s.c.Finance.Scheme
	if g := findingsOf(v); g.Ready() {
		c := s.c.Config.Currency
		put := func(k string, r fraud.GradeRule) {
			if p := g.Problem(r, c); p != "" {
				out[k] = p
			}
		}
		put("f:all", g.All)
		for k, r := range g.Areas {
			put("f:area:"+k, r)
		}
		for k, r := range g.Tests {
			put("f:test:"+k, r)
		}
	}
	if !v.Ready() {
		return out
	}
	for _, m := range finance.Measures {
		if p := v.Problem(m.ID); p != "" {
			out[m.ID] = p
		}
	}
	if p := v.SumProblem(); p != "" {
		out["sum"] = p
	}
	return out
}

func (s *state) rateWith(v *finance.Scheme, why, name string, r *http.Request) (any, error) {
	if s.fin == nil {
		return nil, errors.New("load the books first")
	}
	f := *s.c.Finance
	was := f.Scheme
	// A system that says nothing about one part leaves that part as it is.
	if was != nil {
		if v.Findings == nil {
			v.Findings = was.Findings
		}
		if len(v.Levels) == 0 {
			n := *was
			n.Name, n.Findings = v.Name, v.Findings
			v = &n
		}
	}
	f.Scheme = v
	s.keepOwn(&f, was)
	s.c.Finance = &f
	s.fin.Apply(f.Scheme, f.Judged)
	s.grade()
	s.log(why, name)
	if err := s.save(); err != nil {
		return nil, err
	}
	return s.apiFinance(r)
}

// apiRatings keeps, fetches and removes rating systems.
func (s *state) apiRatings(r *http.Request) (any, error) {
	var q struct {
		Do   string `json:"do"`
		Name string `json:"name"`
		New  bool   `json:"new"`
	}
	if err := webui.Body(r, &q); err != nil {
		return nil, err
	}
	d := s.shelf()
	setNew := func(n string) error { return writeFile(filepath.Join(d, useNew), []byte(n+"\n")) }
	switch q.Do {
	case "keep":
		v := s.c.Finance.Scheme
		if v == nil || len(v.Levels) == 0 && !v.Findings.Ready() {
			return nil, errors.New("add at least one level first")
		}
		if v.Name == "" {
			return nil, errors.New("give the rating system a name first")
		}
		if err := os.MkdirAll(d, 0o700); err != nil {
			return nil, err
		}
		n := core.SafeName(v.Name)
		b, err := json.MarshalIndent(v, "", " ")
		if err != nil {
			return nil, err
		}
		if err := writeFile(filepath.Join(d, n+".json"), b); err != nil {
			return nil, err
		}
		was := false
		for _, k := range s.saved() {
			was = was || k.Name == n && k.New
		}
		if q.New {
			err = setNew(n)
		} else if was {
			err = os.Remove(filepath.Join(d, useNew))
		}
		if err != nil {
			return nil, err
		}
	case "use":
		v, err := s.scheme(q.Name)
		if err != nil {
			return nil, err
		}
		return s.rateWith(v, "Rating system chosen", q.Name, r)
	case "drop":
		n := core.SafeName(q.Name)
		for _, k := range s.saved() {
			if k.Name == n && k.New {
				os.Remove(filepath.Join(d, useNew))
			}
		}
		if err := os.Remove(filepath.Join(d, n+".json")); err != nil {
			return nil, fmt.Errorf("%s could not be deleted", q.Name)
		}
	case "folder":
		if err := os.MkdirAll(d, 0o700); err != nil {
			return nil, err
		}
		reveal(d)
	default:
		return nil, errors.New("unknown action")
	}
	return s.apiFinance(r)
}

// apiRatingsLoad reads a rating system from a file that a colleague made.
func (s *state) apiRatingsLoad(r *http.Request) (any, error) {
	if r.Method != http.MethodPost {
		return nil, errors.New("this action needs a POST request")
	}
	v, err := readScheme(r.Body)
	if err != nil {
		return nil, err
	}
	return s.rateWith(v, "Rating system loaded", v.Name, r)
}

func writeFile(p string, b []byte) error {
	if err := os.WriteFile(p+".tmp", b, 0o600); err != nil {
		return err
	}
	return os.Rename(p+".tmp", p)
}

func findingsOf(v *finance.Scheme) *fraud.Grading {
	if v == nil {
		return nil
	}
	return v.Findings
}

func (s *state) grading() *fraud.Grading {
	if s.c.Finance == nil {
		return nil
	}
	return findingsOf(s.c.Finance.Scheme)
}

// grade puts the user's severity on the findings.
func (s *state) grade() {
	if s.res != nil {
		s.res.Grade(s.grading(), func(id string) fraud.Own {
			t := s.c.Triage[id]
			return fraud.Own{Level: t.Level, Why: t.LevelWhy}
		})
	}
}

// keepOwn carries the user's own judgements over to another rating system.
// Levels are matched by name. A judgement whose level is gone loses its level
// and keeps its reason, so that it never turns into a different one.
func (s *state) keepOwn(f *finance.Setup, was *finance.Scheme) {
	j := map[string]finance.Verdict{}
	for k, v := range f.Judged {
		old, ok := was.LevelOf(v.Level)
		v.Level = ""
		for _, l := range f.Scheme.Levels {
			if n, _ := f.Scheme.LevelOf(l.ID); ok && strings.EqualFold(n.Name, old.Name) {
				v.Level = l.ID
			}
		}
		if v.Level != "" || v.Why != "" {
			j[k] = v
		}
	}
	f.Judged = j
	a, b := findingsOf(was), f.Scheme.Findings
	for id, t := range s.c.Triage {
		if t.Level == "" {
			continue
		}
		old, ok := a.LevelOf(t.Level)
		t.Level = ""
		if ok && b != nil {
			for _, l := range b.Levels {
				if n, _ := b.LevelOf(l.ID); strings.EqualFold(n.Name, old.Name) {
					t.Level = l.ID
				}
			}
		}
		s.c.Triage[id] = t
	}
}
