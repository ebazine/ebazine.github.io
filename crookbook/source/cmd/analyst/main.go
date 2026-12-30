// Crookbook Analyst checks an evidence package from the Collector, reads
// QuickBooks exports and runs the fraud and corruption assessment on this
// computer only. Nothing is sent anywhere. Author: Elies Bazine.
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"crookbook/internal/bestiary"
	"crookbook/internal/core"
	"crookbook/internal/demo"
	"crookbook/internal/finance"
	"crookbook/internal/fraud"
	"crookbook/internal/ledger"
	"crookbook/internal/qbwread"
	"crookbook/internal/report"
	"crookbook/internal/verify"
	"crookbook/internal/webui"
)

//go:embed web
var web embed.FS

// BookRef is the company file that the case reads directly.
type BookRef struct {
	File   string `json:"file"`   // copy in the evidence folder
	SHA256 string `json:"sha256"` // of that copy
	Origin string `json:"origin"` // evidence number, or empty when added here
	Dir    string `json:"dir"`    // what the reader wrote
}

type Case struct {
	Name     string                   `json:"name"`
	Partner  string                   `json:"partner"`
	Examiner string                   `json:"examiner"`
	Created  string                   `json:"created"`
	Demo     bool                     `json:"demo"`
	Package  string                   `json:"package"`
	Seal     string                   `json:"seal"`
	Checks   []core.Check             `json:"checks"`
	Manifest *core.Manifest           `json:"manifest"`
	Book     *BookRef                 `json:"book"`
	Config   fraud.Config             `json:"config"`
	Triage   map[string]report.Triage `json:"triage"`
	Form     *report.Form             `json:"form"`
	Exhibits []report.Exhibit         `json:"exhibits"`
	Issued   []report.Issued          `json:"issued"`
	Sample   []int                    `json:"sample"` // ordinary entries in the request list
	Finance  *finance.Setup           `json:"finance"`
	Verify   *verify.Data             `json:"verify"`
}

type state struct {
	mu    sync.Mutex
	root  string
	dir   string
	c     *Case
	books *ledger.Books
	bad   []ledger.Import // files that could not be read
	res   *fraud.Result
	fin   *finance.Result
	key   []byte
	up    *incoming // a donor report that is being added
	stale bool
	job   string
	msg   string
	err   string
	done  int
	total int
}

func root() string {
	if e := os.Getenv("CROOKBOOK_BASE"); e != "" {
		return e
	}
	h, _ := os.UserHomeDir()
	d := filepath.Join(h, "Documents")
	if o := os.Getenv("OneDrive"); o != "" && runtime.GOOS == "windows" {
		// Case data must not sync to a cloud folder by accident.
		if _, err := os.Stat(d); err != nil {
			d = h
		}
	}
	// Cases from the time when the program had another name stay in use.
	n := filepath.Join(d, "Crookbook")
	for _, dir := range []string{n, filepath.Join(d, "Karvstock"), filepath.Join(d, "LedgerTrace")} {
		if l, _ := os.ReadDir(filepath.Join(dir, "Cases")); len(l) > 0 {
			return dir
		}
	}
	return n
}

func main() {
	s := &state{root: root()}
	if err := os.MkdirAll(filepath.Join(s.root, "Cases"), 0o700); err != nil {
		fmt.Fprintln(os.Stderr, err)
	}
	sub, _ := fs.Sub(web, "web")
	app := webui.New("Crookbook", sub, filepath.Join(s.root, ".session"))
	app.Busy = func() bool { s.mu.Lock(); defer s.mu.Unlock(); return s.job != "" }
	lock := func(h func(*http.Request) (any, error)) func(*http.Request) (any, error) {
		return func(r *http.Request) (any, error) {
			s.mu.Lock()
			defer s.mu.Unlock()
			return h(r)
		}
	}
	open := func(h func(*http.Request) (any, error)) func(*http.Request) (any, error) {
		return lock(func(r *http.Request) (any, error) {
			if s.c == nil {
				return nil, errors.New("open a case first")
			}
			if s.job != "" {
				return nil, errors.New("wait for the current step to finish")
			}
			return h(r)
		})
	}
	app.API("state", lock(s.apiState))
	app.API("cases", lock(s.apiCases))
	app.API("case/new", lock(s.apiNew))
	app.API("case/open", lock(s.apiOpen))
	app.API("case/demo", lock(s.apiDemo))
	app.API("packages", s.apiPackages)
	app.API("browse", s.apiBrowse)
	app.API("package/open", open(s.apiPackage))
	app.API("package/copies", open(s.apiCopies))
	app.API("book/read", open(s.apiBookRead))
	app.API("book/upload", open(s.apiBookUpload))
	app.API("book/close", open(s.apiBookClose))
	app.API("book/csv", open(s.apiBookCSV))
	app.API("book/table", s.apiBookTable)
	app.API("book", open(func(*http.Request) (any, error) {
		if s.c.Book == nil {
			return nil, errors.New("no company file has been read in this case")
		}
		b, err := os.ReadFile(filepath.Join(s.dir, "books", s.c.Book.Dir, "book.json"))
		return json.RawMessage(b), err
	}))
	app.API("upload", open(s.apiUpload))
	app.API("remove", open(s.apiRemove))
	app.API("config", open(s.apiConfig))
	app.API("run", open(s.apiRun))
	app.API("txns", open(s.apiTxns))
	app.API("payees", open(s.apiPayees))
	app.API("triage", open(s.apiTriage))
	app.API("export", open(s.apiExport))
	app.API("reveal", open(func(*http.Request) (any, error) { return nil, reveal(s.dir) }))
	app.API("form", open(s.apiForm))
	app.API("payee", open(s.apiPayee))
	app.API("sample", open(s.apiSample))
	app.API("exhibit/add", open(s.apiExhibitAdd))
	app.API("exhibit/edit", open(s.apiExhibitEdit))
	app.API("exhibit/remove", open(s.apiExhibitRemove))
	app.API("beasts", open(s.apiBeasts))
	app.API("finance", open(s.apiFinance))
	app.API("finance/save", open(s.apiFinanceSave))
	app.API("finance/template", open(s.apiTemplate))
	app.API("finance/budget", open(s.apiBudget))
	app.API("ratings", open(s.apiRatings))
	app.API("verify", open(s.apiVerify))
	app.API("verify/report/read", open(s.apiReportRead))
	app.API("verify/report/lines", open(s.apiReportLines))
	app.API("verify/report/save", open(s.apiReportSave))
	app.API("verify/report/remove", open(s.apiReportRemove))
	app.API("verify/sample/draw", open(s.apiSampleDraw))
	app.API("verify/sample/test", open(s.apiSampleTest))
	app.API("verify/sample/remove", open(s.apiSampleRemove))
	app.API("verify/checks", open(s.apiSampleChecks))
	app.API("verify/bank", open(s.apiBankSave))
	app.API("verify/claim", open(s.apiClaimSave))
	app.API("payroll", open(s.apiPayroll))
	app.API("payroll/read", open(s.apiPayRead))
	app.API("payroll/rows", open(s.apiPayRows))
	app.API("payroll/save", open(s.apiPaySave))
	app.API("payroll/remove", open(s.apiPayRemove))
	app.API("payroll/settings", open(s.apiPaySettings))
	app.API("payroll/mark", open(s.apiPayMark))
	app.API("payroll/rwanda", open(s.apiPayRwanda))
	app.API("ratings/load", open(s.apiRatingsLoad))
	app.API("card/online", s.apiCardOnline)
	app.Raw("card", rawCard)
	app.Raw("exhibit", s.rawExhibit)
	app.Raw("report", s.rawReport)
	if err := app.Run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func reveal(p string) error {
	c := map[string]string{"windows": "explorer", "darwin": "open"}[runtime.GOOS]
	if c == "" {
		c = "xdg-open"
	}
	return exec.Command(c, p).Start()
}

func (s *state) save() error {
	b, err := json.MarshalIndent(s.c, "", " ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(s.dir, "case.json.tmp")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(s.dir, "case.json"))
}

func (s *state) apiState(r *http.Request) (any, error) {
	out := map[string]any{"job": s.job, "message": s.msg, "error": s.err, "done": s.done, "total": s.total, "case": s.c, "version": core.Version, "root": s.root, "stale": s.stale}
	if s.c != nil && s.books != nil && s.job == "" {
		out["imports"], out["bad"] = s.books.Imports, s.bad
		out["counts"] = map[string]int{"txns": len(s.books.Txns), "audit": len(s.books.Audit), "vendors": len(s.books.PartiesOf("vendor")), "staff": len(s.books.PartiesOf("employee")), "bank": len(s.books.Bank)}
		out["has_result"] = s.res != nil
		out["gaps"] = append([]report.Gap{}, report.Gaps(s.input())...)
		var loose []string
		ds, _ := os.ReadDir(filepath.Join(s.dir, "evidence"))
		for _, d := range ds {
			if d.Type().IsRegular() && strings.EqualFold(filepath.Ext(d.Name()), ".qbw") {
				loose = append(loose, d.Name())
			}
		}
		out["company_files"] = loose
		if b := s.books.Book; b != nil {
			out["book_sound"] = b.Sound()
		}
		if r.URL.Query().Get("result") != "" {
			out["result"] = s.res
		}
	}
	return out, nil
}

func (s *state) apiCases(*http.Request) (any, error) {
	type row struct {
		Dir     string `json:"dir"`
		Name    string `json:"name"`
		Partner string `json:"partner"`
		Created string `json:"created"`
	}
	out := []row{}
	ds, _ := os.ReadDir(filepath.Join(s.root, "Cases"))
	for _, d := range ds {
		b, err := os.ReadFile(filepath.Join(s.root, "Cases", d.Name(), "case.json"))
		if err != nil {
			continue
		}
		var c Case
		if json.Unmarshal(b, &c) == nil {
			out = append(out, row{d.Name(), c.Name, c.Partner, c.Created})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Created > out[j].Created })
	return out, nil
}

func (s *state) create(name, partner, examiner string) error {
	if strings.TrimSpace(name) == "" {
		return errors.New("give the case a name")
	}
	if s.job != "" {
		return errors.New("wait for the current step to finish")
	}
	d := filepath.Join(s.root, "Cases", core.SafeName(name))
	if _, err := os.Stat(d); err == nil {
		return errors.New("a case with that name already exists")
	}
	for _, x := range []string{"exports", "evidence"} {
		if err := os.MkdirAll(filepath.Join(d, x), 0o700); err != nil {
			return err
		}
	}
	s.dir, s.books, s.res, s.fin, s.bad, s.key, s.err, s.stale = d, ledger.New(), nil, nil, nil, nil, "", false
	s.c = &Case{Name: name, Partner: partner, Examiner: examiner, Created: time.Now().Format(time.RFC3339), Config: fraud.DefaultConfig(), Triage: map[string]report.Triage{}}
	s.c.fill()
	for _, k := range s.saved() {
		if k.New {
			if v, err := s.scheme(k.Name); err == nil {
				s.c.Finance.Scheme = v
			}
		}
	}
	s.log("Case created", join(name, partner))
	return s.save()
}

// fill completes a case that an older version saved.
func (c *Case) fill() {
	if c.Triage == nil {
		c.Triage = map[string]report.Triage{}
	}
	if c.Form == nil {
		f := report.DefaultForm()
		c.Form = &f
	}
	if c.Finance == nil {
		f := finance.DefaultSetup()
		c.Finance = &f
	}
	if c.Verify == nil {
		c.Verify = verify.New()
	}
	c.Verify.Fill()
	if c.Form.Number == "" {
		b := make([]byte, 2)
		rand.Read(b)
		c.Form.Number = "CB-" + time.Now().Format("20060102") + "-" + strings.ToUpper(hex.EncodeToString(b))
	}
}

func join(v ...string) string {
	return strings.Join(slices.DeleteFunc(v, func(s string) bool { return strings.TrimSpace(s) == "" }), ", ")
}

const logName = "examination-log.jsonl"

// log writes down what the examiner did. Each entry is chained to the last.
func (s *state) log(action, detail string) {
	l, err := core.OpenLog(filepath.Join(s.dir, logName))
	if err != nil {
		return
	}
	who := ""
	if s.c != nil {
		who = s.c.Examiner
	}
	l.Add(who, action, detail)
}

func (s *state) apiNew(r *http.Request) (any, error) {
	var in struct{ Name, Partner, Examiner string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	return nil, s.create(in.Name, in.Partner, in.Examiner)
}

func (s *state) apiOpen(r *http.Request) (any, error) {
	var in struct{ Dir string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if s.job != "" {
		return nil, errors.New("wait for the current step to finish")
	}
	if in.Dir == "" || in.Dir != filepath.Base(in.Dir) {
		return nil, errors.New("that case does not exist")
	}
	d := filepath.Join(s.root, "Cases", in.Dir)
	b, err := os.ReadFile(filepath.Join(d, "case.json"))
	if err != nil {
		return nil, errors.New("that case does not exist")
	}
	c := &Case{}
	if err := json.Unmarshal(b, c); err != nil {
		return nil, errors.New("the case file is damaged")
	}
	c.fill()
	s.dir, s.c, s.res, s.fin, s.key, s.err = d, c, nil, nil, nil, ""
	s.reload()
	if len(s.books.Imports) > 0 {
		s.run()
	}
	return nil, nil
}

// reload reads every export in the case folder again.
func (s *state) reload() {
	s.books, s.bad = ledger.New(), nil
	s.up = nil
	if r := s.c.Book; r != nil {
		zone := time.Duration(s.c.Config.UTCOffset * float64(time.Hour))
		if err := s.books.LoadBook(filepath.Join(s.dir, "books", filepath.Base(r.Dir)), zone); err != nil {
			s.books = ledger.New()
			s.bad = append(s.bad, ledger.Import{File: r.File, Warnings: []string{"The company file has to be read again. " + err.Error()}})
		} else {
			s.books.Book.File, s.books.Book.SHA256 = r.File, r.SHA256
			s.books.Imports = append(s.books.Imports, s.books.ImportNote())
		}
	}
	fs, _ := os.ReadDir(filepath.Join(s.dir, "exports"))
	// Account lists first, so account types are known.
	sort.SliceStable(fs, func(i, j int) bool {
		p := func(n string) bool { return strings.HasSuffix(strings.ToLower(n), ".iif") }
		return p(fs[i].Name()) && !p(fs[j].Name())
	})
	for _, f := range fs {
		if im, err := s.books.ReadFile(filepath.Join(s.dir, "exports", f.Name()), s.c.Config.DateOrder); err != nil {
			im.Warnings = []string{err.Error()}
			s.bad = append(s.bad, im)
		}
	}
	s.books.Finish()
	s.books.BankAccount = s.accounts()
}

func (s *state) run() {
	s.res = fraud.Run(s.books, s.c.Config, s.c.Manifest)
	s.stale = false
	s.analyse()
	s.grade()
}

func (s *state) apiDemo(r *http.Request) (any, error) {
	name := "Demo partner"
	for i := 2; ; i++ {
		if _, err := os.Stat(filepath.Join(s.root, "Cases", name)); err != nil {
			break
		}
		name = "Demo partner " + strconv.Itoa(i)
	}
	if err := s.create(name, "Tamarind Development Initiative (invented)", ""); err != nil {
		return nil, err
	}
	if _, err := demo.Generate(filepath.Join(s.dir, "exports"), true); err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(s.dir, "evidence", "Demo company.qbw"), demo.CompanyFile, 0o600); err != nil {
		return nil, err
	}
	s.c.Demo = true
	s.c.Config.Limits, s.c.Config.CashLimit = []float64{5e6}, 500e3
	s.c.Config.ProjectStart, s.c.Config.ProjectEnd = "2025-01-01", "2026-05-31"
	n := demo.Notes(true)
	s.c.Config.Disbursements, s.c.Config.Watch, s.c.Config.Announced = n.Sent, n.Watch, n.Announced
	s.reload()
	s.run()
	if err := s.example(); err != nil {
		return nil, err
	}
	return nil, s.save()
}

type pkgRow struct {
	Path    string `json:"path"`
	Partner string `json:"partner"`
	Ref     string `json:"ref"`
	Sealed  string `json:"sealed"`
	Files   int    `json:"files"`
	Enc     bool   `json:"encrypted"`
}

func describe(p string) (pkgRow, bool) {
	m, _, err := core.ReadManifest(p)
	if err != nil {
		return pkgRow{}, false
	}
	return pkgRow{p, m.Auth.Partner, m.Auth.CaseRef, m.SealedUTC, len(m.Items), m.Encrypted}, true
}

// apiPackages looks for a Collector drive among the connected drives.
func (s *state) apiPackages(*http.Request) (any, error) {
	out := []pkgRow{}
	var roots []string
	for _, d := range core.Drives() {
		if d.Kind != "network" {
			roots = append(roots, d.Path)
		}
	}
	for _, r := range roots {
		ds, _ := os.ReadDir(filepath.Join(r, "Cases"))
		for _, d := range ds {
			if p, ok := describe(filepath.Join(r, "Cases", d.Name())); ok {
				out = append(out, p)
			}
		}
	}
	return out, nil
}

func (s *state) apiBrowse(r *http.Request) (any, error) {
	p := r.URL.Query().Get("p")
	type ent struct {
		Name string `json:"name"`
		Path string `json:"path"`
		Kind string `json:"kind"` // dir, package, zip
	}
	out := []ent{}
	if p == "" {
		for _, d := range core.Drives() {
			out = append(out, ent{d.Label + " " + d.Path, d.Path, "dir"})
		}
		return map[string]any{"path": "", "up": "", "entries": out}, nil
	}
	ds, err := os.ReadDir(p)
	if err != nil {
		return nil, errors.New("that folder cannot be opened")
	}
	for _, d := range ds {
		f := filepath.Join(p, d.Name())
		switch {
		case strings.HasPrefix(d.Name(), ".") || strings.HasPrefix(d.Name(), "$"):
		case d.IsDir():
			k := "dir"
			if _, err := os.Stat(filepath.Join(f, core.ManifestName)); err == nil {
				k = "package"
			}
			out = append(out, ent{d.Name(), f, k})
		case strings.EqualFold(filepath.Ext(d.Name()), ".zip"):
			out = append(out, ent{d.Name(), f, "zip"})
		}
	}
	up := filepath.Dir(p)
	if up == p {
		up = ""
	}
	return map[string]any{"path": p, "up": up, "entries": out}, nil
}

func (s *state) finish(msg string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.job, s.msg = "", msg
	if err != nil {
		s.err = err.Error()
	}
}

func (s *state) apiPackage(r *http.Request) (any, error) {
	var in struct{ Path, Passphrase string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	p := strings.TrimSpace(in.Path)
	s.job, s.err, s.msg, s.done, s.total = "verify", "", "Opening the package", 0, 0
	go func() {
		err := func() (err error) {
			if strings.EqualFold(filepath.Ext(p), ".zip") {
				dst := filepath.Join(s.dir, "package")
				if _, err := os.Stat(dst); err == nil {
					return errors.New("this case already has a package. Create a new case for another one")
				}
				defer func() {
					if err != nil { // leave nothing behind, so another try can work
						os.RemoveAll(dst)
					}
				}()
				if p, err = core.UnzipPackage(p, dst); err != nil {
					return err
				}
			}
			m, _, err := core.ReadManifest(p)
			if err != nil {
				return errors.New("no sealed evidence package was found there")
			}
			var key []byte
			if m.Encrypted {
				if m.Key == nil {
					return errors.New("the package has no key information")
				}
				if key, err = m.Key.Open(in.Passphrase); err != nil {
					return err
				}
			}
			m, seal, cs, err := core.Verify(p, key, func(d, t int) {
				s.mu.Lock()
				s.done, s.total, s.msg = d, t, "Checking every file against its hash"
				s.mu.Unlock()
			})
			if err != nil {
				return err
			}
			good := map[string]bool{}
			for _, c := range cs {
				if c.OK {
					good[strings.SplitN(c.Item, " ", 2)[0]] = true
				}
			}
			// Exports inside the package go straight to the analysis.
			for _, it := range m.Items {
				ext := strings.ToLower(filepath.Ext(strings.ReplaceAll(it.Source, `\`, "/")))
				if !good[it.ID] || !slices.Contains([]string{".iif", ".qbo", ".csv", ".xlsx"}, ext) {
					continue
				}
				if err := copyOut(p, it, key, filepath.Join(s.dir, "exports")); err != nil {
					return err
				}
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			s.key = key
			s.c.Package, s.c.Seal, s.c.Checks, s.c.Manifest = p, seal, cs, &m
			if z := zoneRe.FindStringSubmatch(m.Host.TimeZone); z != nil {
				if v, err := strconv.ParseFloat(z[1], 64); err == nil {
					s.c.Config.UTCOffset = v // office hours follow the partner's computer
				}
			}
			if s.c.Partner == "" {
				s.c.Partner = m.Auth.Partner
			}
			if s.c.Examiner == "" {
				s.c.Examiner = m.Auth.Examiner
			}
			// What was agreed at the partner is the start of the report.
			for _, x := range []struct {
				to   *string
				from string
			}{{&s.c.Form.Org, m.Auth.ExaminerOrg}, {&s.c.Form.Scope, m.Auth.Scope}, {&s.c.Form.Mandate, strings.Join(slices.DeleteFunc([]string{m.Auth.Basis, m.Auth.Agreement}, func(v string) bool { return v == "" }), ". ")}} {
				if *x.to == "" {
					*x.to = x.from
				}
			}
			bad := 0
			for _, c := range cs {
				if !c.OK {
					bad++
				}
			}
			s.log("Evidence package opened", fmt.Sprintf("%d files, %d checks failed, seal %s", len(m.Items), bad, seal))
			s.reload()
			s.run()
			return s.save()
		}()
		s.finish("Package checked", err)
	}()
	return nil, nil
}

func copyName(it core.Item) string {
	n := strings.ReplaceAll(it.Source, `\`, "/")
	return it.ID + "_" + core.SafeName(n[strings.LastIndex(n, "/")+1:])
}

func copyOut(pkg string, it core.Item, key []byte, dir string) error {
	r, err := core.OpenStored(pkg, it, key)
	if err != nil {
		return err
	}
	defer r.Close()
	dst := filepath.Join(dir, copyName(it))
	w, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(w, r)
	if e := w.Close(); err == nil {
		err = e
	}
	return err
}

// apiCopies writes decrypted working copies so QuickBooks can open them. The
// sealed originals stay as they are.
func (s *state) apiCopies(r *http.Request) (any, error) {
	var in struct {
		IDs        []string `json:"ids"`
		Passphrase string   `json:"passphrase"`
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	m := s.c.Manifest
	if m == nil {
		return nil, errors.New("open an evidence package first")
	}
	if m.Encrypted && s.key == nil {
		k, err := m.Key.Open(in.Passphrase)
		if err != nil {
			return nil, err
		}
		s.key = k
	}
	var todo []core.Item
	for _, it := range m.Items {
		if slices.Contains(in.IDs, it.ID) {
			todo = append(todo, it)
		}
	}
	if len(todo) == 0 {
		return nil, errors.New("select at least one file")
	}
	s.job, s.err, s.msg, s.done, s.total = "copies", "", "Writing working copies", 0, len(todo)
	pkg, key, dir := s.c.Package, s.key, filepath.Join(s.dir, "evidence")
	go func() {
		var err error
		for _, it := range todo {
			if err = copyOut(pkg, it, key, dir); err != nil {
				err = fmt.Errorf("%s: %w. Is the USB drive connected?", it.ID, err)
				break
			}
			s.mu.Lock()
			s.done++
			s.mu.Unlock()
		}
		s.finish("Working copies saved in "+dir, err)
	}()
	return nil, nil
}

var zoneRe = regexp.MustCompile(`\(UTC([+-][0-9.]+)\)`)

func hashFile(p string) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	_, err = io.Copy(h, f)
	return hex.EncodeToString(h.Sum(nil)), err
}

// apiBookRead reads a company file directly: one from the sealed package, or
// one that is already in the evidence folder of the case.
func (s *state) apiBookRead(r *http.Request) (any, error) {
	var in struct {
		ID         string `json:"id"`
		File       string `json:"file"`
		Passphrase string `json:"passphrase"`
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if _, err := qbwread.Path(); err != nil {
		return nil, err
	}
	var it *core.Item
	if in.ID != "" {
		if s.c.Manifest == nil {
			return nil, errors.New("open an evidence package first")
		}
		for i := range s.c.Manifest.Items {
			if s.c.Manifest.Items[i].ID == in.ID {
				it = &s.c.Manifest.Items[i]
			}
		}
		if it == nil {
			return nil, errors.New("that file is not in the package")
		}
		if s.c.Manifest.Encrypted && s.key == nil {
			k, err := s.c.Manifest.Key.Open(in.Passphrase)
			if err != nil {
				return nil, fmt.Errorf("enter the passphrase of the package: %w", err)
			}
			s.key = k
		}
	} else if in.File == "" || in.File != filepath.Base(in.File) {
		return nil, errors.New("choose a company file")
	}
	s.startRead(it, in.File)
	return nil, nil
}

func (s *state) startRead(it *core.Item, file string) {
	s.job, s.err, s.msg, s.done, s.total = "book", "", "Preparing a working copy", 0, 0
	dir, pkg, key := s.dir, s.c.Package, s.key
	go func() {
		ref, err := func() (*BookRef, error) {
			ref := &BookRef{File: file}
			if it != nil {
				if err := copyOut(pkg, *it, key, filepath.Join(dir, "evidence")); err != nil {
					return nil, fmt.Errorf("%s: %w. Is the USB drive connected?", it.ID, err)
				}
				ref.File, ref.Origin = copyName(*it), it.ID
			}
			p := filepath.Join(dir, "evidence", ref.File)
			h, err := hashFile(p)
			if err != nil {
				return nil, err
			}
			if it != nil && h != it.SHA256 {
				return nil, errors.New("the working copy does not match the hash recorded at collection, so it was not read")
			}
			ref.SHA256 = h
			ref.Dir = time.Now().Format("20060102-150405.000")
			out := filepath.Join(dir, "books", ref.Dir)
			if err := os.MkdirAll(filepath.Dir(out), 0o700); err != nil {
				return nil, err
			}
			s.step("Reading the company file", 0, 0)
			if err := qbwread.Export(p, out, func(d, t int) { s.step("Reading transactions", d, t) }); err != nil {
				os.RemoveAll(out)
				return nil, err
			}
			if h2, err := hashFile(p); err != nil || h2 != h {
				os.RemoveAll(out)
				return nil, errors.New("the working copy changed while it was being read. Close QuickBooks and try again")
			}
			return ref, nil
		}()
		if err == nil {
			s.mu.Lock()
			old := s.c.Book
			s.c.Book = ref
			s.reload()
			s.run()
			s.log("Company file read", ref.File+", SHA-256 "+ref.SHA256)
			err = s.save()
			if old != nil && old.Dir != "" {
				os.RemoveAll(filepath.Join(dir, "books", filepath.Base(old.Dir)))
			}
			s.mu.Unlock()
		}
		s.finish("Company file read", err)
	}()
}

func (s *state) step(msg string, d, t int) {
	s.mu.Lock()
	s.msg, s.done, s.total = msg, d, t
	s.mu.Unlock()
}

// apiBookUpload takes a company file from the examiner's own disk.
func (s *state) apiBookUpload(r *http.Request) (any, error) {
	if r.Method != http.MethodPost {
		return nil, errors.New("this action needs a POST request")
	}
	if _, err := qbwread.Path(); err != nil {
		return nil, err
	}
	name := core.SafeName(r.URL.Query().Get("name"))
	dst := filepath.Join(s.dir, "evidence", name)
	w, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		if os.IsExist(err) {
			return nil, fmt.Errorf("%s is already in this case", name)
		}
		return nil, err
	}
	_, err = io.Copy(w, r.Body)
	if e := w.Close(); err == nil {
		err = e
	}
	if err == nil && !core.LooksLikeCompanyFile(dst) {
		err = errors.New("this is not a QuickBooks company file")
	}
	if err != nil {
		os.Remove(dst)
		return nil, err
	}
	s.startRead(nil, name)
	return nil, nil
}

func (s *state) apiBookClose(*http.Request) (any, error) {
	if s.c.Book != nil && s.c.Book.Dir != "" {
		os.RemoveAll(filepath.Join(s.dir, "books", filepath.Base(s.c.Book.Dir)))
	}
	s.c.Book = nil
	s.reload()
	s.run()
	return nil, s.save()
}

func (s *state) bookFile() (string, error) {
	if s.c == nil || s.c.Book == nil {
		return "", errors.New("no company file has been read in this case")
	}
	return filepath.Join(s.dir, "evidence", filepath.Base(s.c.Book.File)), nil
}

var tableRe = regexp.MustCompile(`^[A-Za-z0-9_$ ]{1,128}$`)

func (s *state) apiBookTable(r *http.Request) (any, error) {
	s.mu.Lock()
	p, err := s.bookFile()
	s.mu.Unlock()
	if err != nil {
		return nil, err
	}
	q := r.URL.Query()
	off, _ := strconv.Atoi(q.Get("offset"))
	if !tableRe.MatchString(q.Get("name")) {
		return nil, errors.New("that table does not exist")
	}
	var b bytes.Buffer
	if err := qbwread.Table(r.Context(), p, q.Get("name"), max(0, off), 100, &b); err != nil {
		return nil, err
	}
	return json.RawMessage(b.Bytes()), nil
}

func (s *state) apiBookCSV(r *http.Request) (any, error) {
	var in struct{ Table string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	p, err := s.bookFile()
	if err != nil {
		return nil, err
	}
	if !tableRe.MatchString(in.Table) {
		return nil, errors.New("that table does not exist")
	}
	d := filepath.Join(s.dir, "Reports")
	if err := os.MkdirAll(d, 0o700); err != nil {
		return nil, err
	}
	to := filepath.Join(d, "Table "+core.SafeName(in.Table)+".csv")
	return map[string]string{"file": to}, qbwread.CSV(p, in.Table, to)
}

func (s *state) apiUpload(r *http.Request) (any, error) {
	if r.Method != http.MethodPost {
		return nil, errors.New("this action needs a POST request")
	}
	name := core.SafeName(r.URL.Query().Get("name"))
	dst := filepath.Join(s.dir, "exports", name)
	if _, err := os.Stat(dst); err == nil {
		return nil, fmt.Errorf("%s is already loaded. Remove it first to replace it", name)
	}
	w, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	_, err = io.Copy(w, io.LimitReader(r.Body, 1<<30))
	if e := w.Close(); err == nil {
		err = e
	}
	if err == nil {
		// Try the file alone first, for a clear message if it is unreadable.
		_, err = ledger.New().ReadFile(dst, s.c.Config.DateOrder)
	}
	if err != nil {
		os.Remove(dst)
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	s.reload()
	for _, b := range s.bad {
		if b.File == name {
			os.Remove(dst)
			s.reload()
			return nil, fmt.Errorf("%s: %s", name, b.Warnings[0])
		}
	}
	s.loaded(name)
	s.run()
	return nil, nil
}

func (s *state) loaded(name string) {
	h, _ := hashFile(filepath.Join(s.dir, "exports", name))
	s.log("File loaded", name+", SHA-256 "+h)
}

func (s *state) apiRemove(r *http.Request) (any, error) {
	var in struct{ File string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if in.File == "" || in.File != filepath.Base(in.File) {
		return nil, errors.New("that file is not part of the case")
	}
	if err := os.Remove(filepath.Join(s.dir, "exports", in.File)); err != nil {
		return nil, err
	}
	s.log("File removed", in.File)
	s.reload()
	s.run()
	return nil, nil
}

func (s *state) apiConfig(r *http.Request) (any, error) {
	c := s.c.Config
	if err := webui.Body(r, &c); err != nil {
		return nil, err
	}
	for _, d := range []string{c.ProjectStart, c.ProjectEnd, c.Announced} {
		if _, err := time.Parse("2006-01-02", d); d != "" && err != nil {
			return nil, errors.New("enter the dates as year-month-day")
		}
	}
	if l := fraud.BadDisbursement(c); l != "" {
		return nil, fmt.Errorf("this payment could not be read: %s. Write date; amount; currency; rate, for example 2025-01-10; 500000; SEK; 145.2", l)
	}
	c.Limits = slices.DeleteFunc(c.Limits, func(f float64) bool { return f <= 0 })
	slices.Sort(c.Limits)
	c.SplitDays, c.DupDays, c.BackdateDays, c.AdvanceDays = clamp(c.SplitDays, 1, 60), clamp(c.DupDays, 1, 90), clamp(c.BackdateDays, 1, 365), clamp(c.AdvanceDays, 1, 730)
	c.OfficeFrom, c.OfficeTo = clamp(c.OfficeFrom, 0, 23), clamp(c.OfficeTo, 1, 24)
	c.UTCOffset = max(-12, min(c.UTCOffset, 14))
	re := c.DateOrder != s.c.Config.DateOrder || c.UTCOffset != s.c.Config.UTCOffset
	s.c.Config = c
	s.log("Settings changed", "The assessment was run again")
	if re {
		s.reload()
	}
	s.run()
	return nil, s.save()
}

func clamp(v, lo, hi int) int { return max(lo, min(v, hi)) }

func (s *state) apiRun(*http.Request) (any, error) { s.run(); return nil, nil }

func (s *state) apiTxns(r *http.Request) (any, error) {
	q := r.URL.Query()
	risk := map[int]fraud.TxnRisk{}
	if s.res != nil {
		for _, x := range s.res.Risks {
			risk[x.ID] = x
		}
	}
	type row struct {
		*ledger.Txn
		Risk fraud.TxnRisk `json:"risk"`
	}
	ids := map[int]bool{}
	for _, i := range strings.Split(q.Get("ids"), ",") {
		if n, err := strconv.Atoi(i); err == nil {
			ids[n] = true
		}
	}
	text, name := strings.ToLower(q.Get("q")), ledger.Norm(q.Get("name"))
	var rows []row
	for _, t := range s.books.Txns {
		if len(ids) > 0 && !ids[t.ID] || q.Get("flagged") != "" && risk[t.ID].Score == 0 || name != "" && ledger.Norm(t.Name) != name {
			continue
		}
		if text != "" {
			h := strings.ToLower(strings.Join([]string{t.Type, t.Num, t.Name, t.Memo, t.User, t.Date.Format("2006-01-02"), t.Amount.String()}, " "))
			for _, l := range t.Lines {
				h += " " + strings.ToLower(l.Account+" "+l.Class)
			}
			if !strings.Contains(h, text) {
				continue
			}
		}
		rows = append(rows, row{t, risk[t.ID]})
	}
	switch q.Get("sort") {
	case "amount":
		sort.SliceStable(rows, func(i, j int) bool { return rows[i].Amount > rows[j].Amount })
	case "risk":
		sort.SliceStable(rows, func(i, j int) bool { return rows[i].Risk.Score > rows[j].Risk.Score })
	}
	off, _ := strconv.Atoi(q.Get("offset"))
	n := len(rows)
	off = max(0, min(off, n))
	return map[string]any{"total": n, "rows": append([]row{}, rows[off:min(off+200, n)]...)}, nil
}

func (s *state) apiPayees(*http.Request) (any, error) {
	type p struct {
		Name     string       `json:"name"`
		Kind     string       `json:"kind"`
		Count    int          `json:"count"`
		Total    ledger.Money `json:"total"`
		First    string       `json:"first"`
		Last     string       `json:"last"`
		Findings int          `json:"findings"`
		Serious  int          `json:"serious"`
	}
	kind := map[string]string{}
	for _, x := range s.books.Parties {
		kind[ledger.Norm(x.Name)] = x.Kind
	}
	m := map[string]*p{}
	for _, t := range s.books.Txns {
		if t.Name == "" || t.Voided || !t.IsCost() || t.IsJournal() {
			continue
		}
		k := ledger.Norm(t.Name)
		if m[k] == nil {
			m[k] = &p{Name: t.Name, Kind: kind[k], First: t.Date.Format("2006-01-02")}
		}
		m[k].Count++
		m[k].Total += t.Amount
		m[k].Last = t.Date.Format("2006-01-02")
	}
	if s.res != nil {
		for _, f := range s.res.Findings {
			for _, n := range f.Names {
				if x := m[ledger.Norm(n)]; x != nil {
					x.Findings++
					if s.res.Serious(f) {
						x.Serious++
					}
				}
			}
		}
	}
	out := []*p{}
	for _, x := range m {
		out = append(out, x)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Serious != out[j].Serious {
			return out[i].Serious > out[j].Serious
		}
		return out[i].Total > out[j].Total
	})
	return out, nil
}

func (s *state) title(id string) string {
	if s.res != nil {
		for _, f := range s.res.Findings {
			if f.ID == id {
				return f.Title
			}
		}
		for _, c := range s.res.Cases {
			if c.ID == id {
				return c.Title
			}
		}
		if b, ok := bestiary.Get(strings.TrimPrefix(id, "beast-")); ok && strings.HasPrefix(id, "beast-") && !fraud.Safeguarding(b.ID) {
			return b.Name + ", " + b.Method
		}
		return s.input().VoucherTitle(id)
	}
	return ""
}

var statusName = map[string]string{"open": "Open", "followup": "Follow up", "explained": "Explained", "confirmed": "Supported by evidence"}

func (s *state) apiTriage(r *http.Request) (any, error) {
	var in struct {
		IDs    []string `json:"ids"`
		Status string   `json:"status"`
		Note   *string  `json:"note"`
		Reply  *string  `json:"reply"`
		Papers *string  `json:"papers"`
		Amount *string  `json:"amount"`
		Level  *string  `json:"level"`
		Why    *string  `json:"level_why"`
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if in.Status != "" && statusName[in.Status] == "" {
		return nil, errors.New("choose a status")
	}
	var amt ledger.Money
	if in.Amount != nil && strings.TrimSpace(*in.Amount) != "" {
		m, ok := ledger.ParseMoney(*in.Amount)
		if !ok || m < 0 {
			return nil, errors.New("write the amount as a number, for example 1 250 000")
		}
		amt = m
	}
	if in.Level != nil && *in.Level != "" {
		if _, ok := s.grading().LevelOf(*in.Level); !ok {
			return nil, errors.New("choose one of your own levels")
		}
	}
	out, sev := map[string]report.Triage{}, false
	for _, id := range in.IDs {
		if s.title(id) == "" {
			return nil, errors.New("that finding is no longer raised")
		}
		t := s.c.Triage[id]
		if t.Status == "" {
			t.Status = "open"
		}
		was := t
		if in.Status != "" {
			t.Status = in.Status
		}
		for _, x := range []struct {
			to   *string
			from *string
		}{{&t.Note, in.Note}, {&t.Reply, in.Reply}, {&t.Papers, in.Papers}, {&t.Level, in.Level}, {&t.LevelWhy, in.Why}} {
			if x.from != nil {
				*x.to = strings.TrimSpace(*x.from)
			}
		}
		if in.Amount != nil {
			t.Amount = amt
		}
		if t == was {
			out[id] = t
			continue
		}
		t.At = time.Now().Format(time.RFC3339)
		s.c.Triage[id], out[id] = t, t
		if t.Level != was.Level || t.LevelWhy != was.LevelWhy {
			sev = true
			l, _ := s.grading().LevelOf(t.Level)
			if l.Name == "" {
				l.Name = "by the rules"
			}
			s.log("Severity set by the examiner", strings.TrimSuffix(s.title(id)+": "+l.Name+". "+t.LevelWhy, ". "))
			if t.Status == was.Status && t.Note == was.Note && t.Reply == was.Reply && t.Papers == was.Papers && t.Amount == was.Amount {
				continue
			}
		}
		switch {
		case t.Status != was.Status:
			s.log("Status changed", s.title(id)+": "+statusName[was.Status]+" to "+statusName[t.Status])
		default:
			s.log("Assessment edited", s.title(id))
		}
	}
	if sev {
		s.grade()
	}
	return out, s.save()
}

func (s *state) apiForm(r *http.Request) (any, error) {
	in := struct {
		Partner  string      `json:"partner"`
		Examiner string      `json:"examiner"`
		Form     report.Form `json:"form"`
	}{s.c.Partner, s.c.Examiner, *s.c.Form}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if in.Form.Due != "" {
		if _, err := time.Parse("2006-01-02", in.Form.Due); err != nil {
			return nil, errors.New("enter the date as year-month-day")
		}
	}
	if in.Form.Number == "" {
		in.Form.Number = s.c.Form.Number
	}
	if *s.c.Form != in.Form || s.c.Partner != in.Partner || s.c.Examiner != in.Examiner {
		s.c.Partner, s.c.Examiner, s.c.Form = strings.TrimSpace(in.Partner), strings.TrimSpace(in.Examiner), &in.Form
		if err := s.save(); err != nil {
			return nil, err
		}
	}
	return append([]report.Gap{}, report.Gaps(s.input())...), nil
}

// apiSample mixes ordinary entries into the request list, so that the list does
// not show what is suspected. The choice is kept, so the list stays the same.
func (s *state) apiSample(r *http.Request) (any, error) {
	var in struct{ Count int }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if s.res == nil {
		return nil, errors.New("run the assessment first")
	}
	s.c.Sample = nil
	flagged := map[int]bool{}
	for _, x := range s.res.Risks {
		flagged[x.ID] = true
	}
	var pool []int
	for _, t := range s.books.Txns {
		if !flagged[t.ID] && !t.Voided && t.Amount > 0 && t.Name != "" && (t.IsCost() || t.IsPayment()) {
			pool = append(pool, t.ID)
		}
	}
	for range min(max(in.Count, 0), 200, len(pool)) {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(pool))))
		if err != nil {
			return nil, err
		}
		i := int(n.Int64())
		s.c.Sample = append(s.c.Sample, pool[i])
		pool = slices.Delete(pool, i, i+1)
	}
	return map[string]int{"sample": len(s.c.Sample), "all": len(report.Requested(s.input()))}, s.save()
}

func (s *state) apiPayee(r *http.Request) (any, error) {
	name := r.URL.Query().Get("name")
	k := ledger.Norm(name)
	if k == "" {
		return nil, errors.New("choose a payee")
	}
	var parties []ledger.Party
	for _, p := range s.books.Parties {
		if ledger.Norm(p.Name) == k {
			parties = append(parties, p)
		}
	}
	months, cost, users, acc := map[string]ledger.Money{}, ledger.Money(0), map[string]int{}, map[string]ledger.Money{}
	n := 0
	var first, last time.Time
	for _, t := range s.books.Txns {
		if ledger.Norm(t.Name) != k || t.Voided {
			continue
		}
		n++
		if first.IsZero() {
			first = t.Date
		}
		last = t.Date
		if t.User != "" {
			users[t.User]++
		}
		if t.IsJournal() {
			continue
		}
		for _, l := range t.Lines {
			if l.Amount > 0 && (l.Kind == "expense" || l.Kind == "asset") {
				months[t.Date.Format("2006-01")] += l.Amount
				acc[l.Account] += l.Amount
				cost += l.Amount
			}
		}
	}
	type pair struct {
		Name   string       `json:"name"`
		Amount ledger.Money `json:"amount"`
		Count  int          `json:"count"`
	}
	var as, us []pair
	for a, m := range acc {
		as = append(as, pair{Name: a, Amount: m})
	}
	for u, c := range users {
		us = append(us, pair{Name: u, Count: c})
	}
	sort.Slice(as, func(i, j int) bool { return as[i].Amount > as[j].Amount })
	sort.Slice(us, func(i, j int) bool { return us[i].Count > us[j].Count })
	fs, cs := []string{}, []string{}
	var ms []fraud.Month
	if s.res != nil {
		for _, f := range s.res.Findings {
			if slices.ContainsFunc(f.Names, func(v string) bool { return ledger.Norm(v) == k }) {
				fs = append(fs, f.ID)
			}
		}
		for _, c := range s.res.Cases {
			if ledger.Norm(c.Subject) == k || slices.ContainsFunc(c.Links, func(l fraud.Link) bool { return ledger.Norm(l.Name) == k }) {
				cs = append(cs, c.ID)
			}
		}
		for _, m := range s.res.Months {
			ms = append(ms, fraud.Month{Month: m.Month, Cost: months[m.Month]})
		}
	}
	return map[string]any{"name": name, "parties": append([]ledger.Party{}, parties...), "count": n, "total": cost, "first": first, "last": last, "users": append([]pair{}, us...), "accounts": append([]pair{}, as...), "findings": fs, "cases": cs, "months": ms}, nil
}

const maxExhibit = 60 << 20

func (s *state) apiExhibitAdd(r *http.Request) (any, error) {
	if r.Method != http.MethodPost {
		return nil, errors.New("this action needs a POST request")
	}
	q := r.URL.Query()
	id := q.Get("finding")
	if s.title(id) == "" {
		return nil, errors.New("choose a finding first")
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, maxExhibit+1))
	if err != nil {
		return nil, err
	}
	if len(b) == 0 {
		return nil, errors.New("the file is empty")
	}
	if len(b) > maxExhibit {
		return nil, errors.New("the file is larger than 60 MB")
	}
	return s.addExhibit(id, q.Get("name"), "", b)
}

func (s *state) addExhibit(id, name, caption string, b []byte) (any, error) {
	h := core.Sum(b)
	no := 1
	for _, e := range s.c.Exhibits {
		no = max(no, e.No+1)
		if e.SHA256 == h && e.Finding == id {
			return nil, fmt.Errorf("%s is already exhibit %d", name, e.No)
		}
	}
	d := filepath.Join(s.dir, "exhibits")
	if err := os.MkdirAll(d, 0o700); err != nil {
		return nil, err
	}
	e := report.Exhibit{No: no, Finding: id, Name: core.SafeName(name), Size: int64(len(b)), SHA256: h, Caption: caption, Added: time.Now().Format(time.RFC3339)}
	e.File = fmt.Sprintf("X%03d_%s", no, e.Name)
	w, err := os.OpenFile(filepath.Join(d, e.File), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	_, err = w.Write(b)
	if c := w.Close(); err == nil {
		err = c
	}
	if err != nil {
		return nil, err
	}
	s.c.Exhibits = append(s.c.Exhibits, e)
	s.log("Exhibit added", fmt.Sprintf("Exhibit %d, %s, SHA-256 %s, for: %s", no, e.Name, h, s.title(id)))
	return s.c.Exhibits, s.save()
}

func (s *state) exhibit(no int) int {
	return slices.IndexFunc(s.c.Exhibits, func(e report.Exhibit) bool { return e.No == no })
}

func (s *state) apiExhibitEdit(r *http.Request) (any, error) {
	var in struct {
		No      int
		Caption string
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	i := s.exhibit(in.No)
	if i < 0 {
		return nil, errors.New("that exhibit does not exist")
	}
	s.c.Exhibits[i].Caption = strings.TrimSpace(in.Caption)
	return s.c.Exhibits, s.save()
}

func (s *state) apiExhibitRemove(r *http.Request) (any, error) {
	var in struct{ No int }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	i := s.exhibit(in.No)
	if i < 0 {
		return nil, errors.New("that exhibit does not exist")
	}
	e := s.c.Exhibits[i]
	if err := os.Remove(filepath.Join(s.dir, "exhibits", filepath.Base(e.File))); err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	s.c.Exhibits = slices.Delete(s.c.Exhibits, i, i+1)
	s.log("Exhibit removed", fmt.Sprintf("Exhibit %d, %s, SHA-256 %s", e.No, e.Name, e.SHA256))
	return append([]report.Exhibit{}, s.c.Exhibits...), s.save()
}

func (s *state) openExhibit(file string) ([]byte, error) {
	return os.ReadFile(filepath.Join(s.dir, "exhibits", filepath.Base(file)))
}

func (s *state) rawExhibit(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	no, _ := strconv.Atoi(r.URL.Query().Get("no"))
	if s.c == nil || s.exhibit(no) < 0 {
		http.Error(w, "That exhibit does not exist.", http.StatusNotFound)
		return
	}
	e := s.c.Exhibits[s.exhibit(no)]
	b, err := s.openExhibit(e.File)
	if err != nil {
		http.Error(w, "The file is missing from the case folder.", http.StatusNotFound)
		return
	}
	// Only show what a browser shows safely. Everything else is downloaded.
	t := map[string]string{".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".pdf": "application/pdf"}[strings.ToLower(filepath.Ext(e.File))]
	how := "inline"
	if t == "" {
		t, how = "application/octet-stream", "attachment"
	}
	w.Header().Set("Content-Type", t)
	w.Header().Set("Content-Disposition", how+"; filename*=UTF-8''"+url.PathEscape(e.Name))
	w.Write(b)
}

func (s *state) rawReport(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.c == nil || s.res == nil {
		http.Error(w, "Run the assessment first.", http.StatusBadRequest)
		return
	}
	var b bytes.Buffer
	if err := report.Write(&b, r.URL.Query().Get("kind"), s.input()); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	// The preview sits in a frame on the report page.
	w.Header().Set("X-Frame-Options", "SAMEORIGIN")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'self'")
	w.Header().Set("Content-Type", "application/pdf")
	w.Write(b.Bytes())
}

func origin(b *BookRef) string {
	if b == nil {
		return ""
	}
	return b.Origin
}

func (s *state) input() report.Input {
	in := report.Input{Case: s.c.Name, Partner: s.c.Partner, Examiner: s.c.Examiner, Demo: s.c.Demo, Seal: s.c.Seal, Checks: s.c.Checks, Manifest: s.c.Manifest, BookOrigin: origin(s.c.Book), Books: s.books, Result: s.res, Triage: s.c.Triage, Form: *s.c.Form, Exhibits: s.c.Exhibits, Open: s.openExhibit, Issued: s.c.Issued, Sample: s.c.Sample, Finance: s.fin, Setup: *s.c.Finance, Verify: s.c.Verify}
	in.Log, in.LogErr = core.ReadLog(filepath.Join(s.dir, logName))
	if os.IsNotExist(in.LogErr) {
		in.LogErr = nil
	}
	if in.LogErr == nil {
		in.LogErr = core.CheckLog(in.Log)
	}
	return in
}

// apiExport saves one report, or the Excel workpapers, in the case folder.
func (s *state) apiExport(r *http.Request) (any, error) {
	var in struct{ Kind string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if s.res == nil {
		return nil, errors.New("run the assessment first")
	}
	d := filepath.Join(s.dir, "Reports")
	if err := os.MkdirAll(d, 0o700); err != nil {
		return nil, err
	}
	name, ext := "Workpapers", ".xlsx"
	for _, k := range report.Kinds {
		if k.ID == in.Kind {
			name, ext = k.Name, ".pdf"
		}
	}
	var b bytes.Buffer
	var err error
	switch {
	case ext == ".pdf":
		err = report.Write(&b, in.Kind, s.input())
	case in.Kind == "figures":
		name = "Financial figures"
		err = report.Figures(&b, s.input())
	case in.Kind == "claimbook":
		name = "Costs not accepted"
		err = report.ClaimBook(&b, s.input())
	default:
		err = report.Workpapers(&b, s.input())
	}
	if err != nil {
		return nil, err
	}
	final := s.c.Form.Final && in.Kind != "request" && ext == ".pdf"
	base := name + " " + s.c.Form.Number
	if !final && in.Kind != "request" && ext == ".pdf" {
		base += " draft"
	}
	file := core.SafeName(base) + ext
	for i := 2; ; i++ { // never write over an earlier report
		if _, err := os.Stat(filepath.Join(d, file)); os.IsNotExist(err) {
			break
		}
		file = core.SafeName(base+" "+strconv.Itoa(i)) + ext
	}
	if err := os.WriteFile(filepath.Join(d, file), b.Bytes(), 0o600); err != nil {
		return nil, err
	}
	out := map[string]any{"dir": d, "file": file, "sha256": core.Sum(b.Bytes())}
	if s.c.Form.HideNames && ext == ".pdf" && in.Kind != "request" && in.Kind != "claim" {
		_, key := report.Codes(s.input())
		t := "Key to the codes in " + s.c.Form.Number + ". Keep it apart from the report.\r\n\r\n"
		for _, k := range key {
			t += k[1] + "\t" + k[0] + "\r\n"
		}
		out["key"] = "Key to names " + s.c.Form.Number + ".txt"
		if err := os.WriteFile(filepath.Join(d, out["key"].(string)), []byte(t), 0o600); err != nil {
			return nil, err
		}
	}
	s.c.Issued = append(s.c.Issued, report.Issued{Number: s.c.Form.Number, Kind: in.Kind, File: file, SHA256: core.Sum(b.Bytes()), At: time.Now().Format(time.RFC3339), Final: final})
	s.log("Report saved", file+", SHA-256 "+core.Sum(b.Bytes()))
	return out, s.save()
}
