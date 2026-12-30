// Karvstock Collector runs from a USB drive and collects QuickBooks files as
// evidence. It never starts without recorded consent, never writes to the
// examined computer's drives, and only reads what the signed-in user can read.
// Author: Elies Bazine.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"karvstock/internal/core"
	"karvstock/internal/webui"
)

//go:embed web
var web embed.FS

type state struct {
	mu       sync.Mutex
	base     string
	dir      string
	auth     *core.Authorisation
	key      []byte
	keyInfo  *core.KeyInfo
	log      *core.Log
	host     core.HostInfo
	found    []core.Found
	leads    []core.Lead
	searched []string
	unread   int
	items    []core.Item
	failures []core.Failure
	seal     string
	sealed   string

	job    string // "", scan, collect, export
	cancel context.CancelFunc
	stats  *core.ScanStats
	msg    string
	jobErr string
	done   int64
	total  int64
	nDone  int
	nTotal int
	start  time.Time
}

func baseDir() string {
	exe, err := os.Executable()
	if err != nil {
		return "."
	}
	if p, err := filepath.EvalSymlinks(exe); err == nil {
		exe = p
	}
	d := filepath.Dir(exe)
	if strings.EqualFold(filepath.Base(d), "Programs") {
		d = filepath.Dir(d)
	}
	if e := os.Getenv("KARVSTOCK_BASE"); e != "" {
		d = e
	}
	return d
}

func main() {
	s := &state{base: baseDir()}
	hn, _ := os.Hostname()
	un := ""
	if u, err := user.Current(); err == nil {
		un = u.Username
	}
	zone, off := time.Now().Zone()
	s.host = core.HostInfo{Hostname: hn, OS: runtime.GOOS, Arch: runtime.GOARCH, User: un, TimeZone: fmt.Sprintf("%s (UTC%+.1f)", zone, float64(off)/3600), Clock: time.Now().Format(time.RFC3339)}

	sub, _ := fs.Sub(web, "web")
	prof := filepath.Join(s.base, ".session")
	app := webui.New("Karvstock Collector", sub, prof)
	app.Busy = func() bool { s.mu.Lock(); defer s.mu.Unlock(); return s.job != "" }
	app.OnExit = func() {
		for range 5 {
			if os.RemoveAll(prof) == nil {
				return
			}
			time.Sleep(700 * time.Millisecond)
		}
	}
	app.API("state", s.apiState)
	app.API("start", s.apiStart)
	app.API("scan", s.apiScan)
	app.API("stop", s.apiStop)
	app.API("collect", s.apiCollect)
	app.API("seal", s.apiSeal)
	app.API("export", s.apiExport)
	app.API("shares", s.apiShares)
	app.API("checkpath", func(r *http.Request) (any, error) {
		var in struct{ Path string }
		if err := webui.Body(r, &in); err != nil {
			return nil, err
		}
		st, err := os.Stat(strings.TrimSpace(in.Path))
		if err != nil {
			return nil, errors.New("this computer cannot open that location. Check the spelling, or open the share in the file manager first so it can ask for a sign-in")
		}
		if !st.IsDir() {
			return nil, errors.New("that is a file. Enter a folder or a network share")
		}
		return map[string]string{"path": strings.TrimSpace(in.Path)}, nil
	})
	app.Raw("receipt", s.receipt)
	if err := app.Run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func (s *state) apiState(r *http.Request) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cur, files, dirs := "", int64(0), int64(0)
	if s.stats != nil {
		cur, _ = s.stats.Current.Load().(string)
		files, dirs = s.stats.Files.Load(), s.stats.Dirs.Load()
	}
	out := map[string]any{
		"job": s.job, "message": s.msg, "error": s.jobErr, "current": cur, "files": files, "dirs": dirs,
		"found": s.found, "leads": s.leads, "items": s.items, "failures": s.failures,
		"done": s.done, "total": s.total, "ndone": s.nDone, "ntotal": s.nTotal, "unread": s.unread,
		"seal": core.SealGroups(s.seal), "sealed": s.sealed, "host": s.host, "auth": s.auth, "encrypted": s.key != nil,
		"case_dir": filepath.Base(s.dir), "version": core.Version, "searched": s.searched,
	}
	if s.job == "" {
		out["free"] = core.FreeSpace(s.base)
		if r.URL.Query().Get("drives") != "" {
			var ds []core.Drive
			for _, d := range core.Drives() {
				if filepath.Clean(d.Path) != filepath.Clean(s.base) {
					ds = append(ds, d)
				}
			}
			out["drives"] = ds
			var st map[string]string
			if b, err := os.ReadFile(filepath.Join(s.base, "examiner.json")); err == nil {
				json.Unmarshal(b, &st)
			}
			out["examiner"] = st
		}
	}
	return out, nil
}

func (s *state) add(action, detail string) error { return s.log.Add(s.auth.Examiner, action, detail) }

func (s *state) apiStart(r *http.Request) (any, error) {
	var in struct {
		core.Authorisation
		Passphrase string `json:"passphrase"`
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	a := in.Authorisation
	if err := a.Validate(); err != nil {
		return nil, err
	}
	if in.Passphrase != "" && len([]rune(in.Passphrase)) < 12 {
		return nil, errors.New("use a passphrase of at least 12 characters")
	}
	if !strings.HasPrefix(a.SignaturePNG, "data:image/png;base64,") {
		a.SignaturePNG = ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.auth != nil {
		return nil, errors.New("this collection has already started")
	}
	a.RecordedUTC = time.Now().UTC().Format(time.RFC3339)
	dir := filepath.Join(s.base, "Cases", core.SafeName(a.CaseRef)+"_"+core.SafeName(s.host.Hostname)+"_"+time.Now().Format("20060102-150405"))
	if err := os.MkdirAll(filepath.Join(dir, core.EvidenceDir), 0o700); err != nil {
		return nil, errors.New("cannot write to the USB drive. Check that it is not write-protected: " + err.Error())
	}
	l, err := core.OpenLog(filepath.Join(dir, core.LogName))
	if err != nil {
		return nil, err
	}
	if in.Passphrase != "" {
		k, ki, err := core.NewKey(in.Passphrase)
		if err != nil {
			return nil, err
		}
		s.key, s.keyInfo = k, &ki
	}
	s.dir, s.log, s.auth = dir, l, &a
	b, _ := json.Marshal(map[string]string{"examiner": a.Examiner, "examiner_org": a.ExaminerOrg})
	os.WriteFile(filepath.Join(s.base, "examiner.json"), b, 0o600)
	if err := s.add("Collection opened", fmt.Sprintf("Case %s, partner %s, computer %s (%s/%s), user %s, clock %s", a.CaseRef, a.Partner, s.host.Hostname, s.host.OS, s.host.Arch, s.host.User, s.host.Clock)); err != nil {
		return nil, err
	}
	return nil, s.add("Consent recorded", fmt.Sprintf("%s (%s) agreed. Basis: %s. Scope: %s", a.RepName, a.RepRole, a.Basis, a.Scope))
}

func (s *state) begin(job string) (context.Context, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.auth == nil {
		return nil, errors.New("record the authorisation first")
	}
	if s.seal != "" && job != "export" {
		return nil, errors.New("the package is sealed and cannot change")
	}
	if s.job != "" {
		return nil, errors.New("wait for the current step to finish, or stop it")
	}
	ctx, c := context.WithCancel(context.Background())
	s.job, s.cancel, s.jobErr, s.msg, s.start = job, c, "", "", time.Now()
	s.done, s.total, s.nDone, s.nTotal = 0, 0, 0, 0
	return ctx, nil
}

func (s *state) end(msg string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cancel()
	s.job, s.msg = "", msg
	if err != nil {
		s.jobErr = err.Error()
	}
}

func (s *state) apiStop(r *http.Request) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.job == "scan" || s.job == "collect" {
		s.cancel()
	}
	return nil, nil
}

func (s *state) apiScan(r *http.Request) (any, error) {
	var in struct {
		Roots    []string `json:"roots"`
		Reports  bool     `json:"reports"`
		Contents bool     `json:"contents"`
	}
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if len(in.Roots) == 0 {
		return nil, errors.New("choose at least one place to search")
	}
	ctx, err := s.begin("scan")
	if err != nil {
		return nil, err
	}
	st := &core.ScanStats{}
	s.mu.Lock()
	s.stats, s.found, s.leads = st, nil, nil
	for _, x := range in.Roots {
		if !slices.Contains(s.searched, x) {
			s.searched = append(s.searched, x)
		}
	}
	s.mu.Unlock()
	s.add("Search started", strings.Join(in.Roots, "; "))
	go func() {
		seen := map[string]bool{}
		err := core.Scan(ctx, core.ScanOptions{Roots: in.Roots, Exclude: s.base, Reports: in.Reports, Contents: in.Contents}, st, func(f core.Found) {
			s.mu.Lock()
			defer s.mu.Unlock()
			if !seen[f.Path] {
				seen[f.Path] = true
				s.found = append(s.found, f)
			}
		})
		s.mu.Lock()
		s.unread = int(st.Unread.Load())
		found := slices.Clone(s.found)
		s.mu.Unlock()
		leads := resolveLeads(found)
		s.mu.Lock()
		s.leads = leads
		s.mu.Unlock()
		msg := fmt.Sprintf("Search finished: %d QuickBooks files among %d files in %d folders", len(found), st.Files.Load(), st.Dirs.Load())
		if errors.Is(err, context.Canceled) {
			msg, err = fmt.Sprintf("Search stopped early: %d QuickBooks files among the %d files checked", len(found), st.Files.Load()), nil
		}
		miss := 0
		for _, l := range leads {
			if l.Status == "missing" {
				miss++
			}
		}
		s.add("Search ended", fmt.Sprintf("%s. %d folders could not be read. %d company files named in logs were not found", msg, st.Unread.Load(), miss))
		s.end(msg, err)
	}()
	return nil, nil
}

// resolveLeads compares company files named in QuickBooks logs with what the
// search found. A named file that is absent can mean a second set of books.
func resolveLeads(found []core.Found) []core.Lead {
	have := map[string]bool{}
	names := map[string]bool{}
	for _, f := range found {
		have[strings.ToLower(f.Path)] = true
		p := strings.ReplaceAll(f.Path, `\`, "/")
		names[strings.ToLower(p[strings.LastIndex(p, "/")+1:])] = true
	}
	var out []core.Lead
	seen := map[string]bool{}
	for _, f := range found {
		if f.Category != core.CatTrace {
			continue
		}
		for _, l := range core.ExtractLeads(f.Path) {
			k := l.Kind + strings.ToLower(l.Value)
			if seen[k] {
				continue
			}
			seen[k] = true
			if l.Kind == "file" {
				p := strings.ReplaceAll(l.Value, `\`, "/")
				switch {
				case have[strings.ToLower(l.Value)]:
					l.Status = "found"
				case names[strings.ToLower(p[strings.LastIndex(p, "/")+1:])]:
					l.Status = "elsewhere"
				default:
					l.Status = "missing"
				}
			}
			out = append(out, l)
		}
	}
	return out
}

func (s *state) apiCollect(r *http.Request) (any, error) {
	var in struct{ Paths []string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	s.mu.Lock()
	by := map[string]core.Found{}
	for _, f := range s.found {
		by[f.Path] = f
	}
	have := map[string]bool{}
	for _, it := range s.items {
		have[it.Source] = true
	}
	s.mu.Unlock()
	var todo []core.Found
	var size int64
	for _, p := range in.Paths {
		// Only files the search found can be collected.
		if f, ok := by[p]; ok && !have[p] {
			todo = append(todo, f)
			size += f.Size
		}
	}
	if len(todo) == 0 {
		return nil, errors.New("select at least one file that has not been collected yet")
	}
	if free := core.FreeSpace(s.base); free >= 0 && size+50<<20 > free {
		return nil, fmt.Errorf("the selected files need %d MB but the USB drive has %d MB free. Clear the selection of some files or use a larger drive", size>>20, free>>20)
	}
	ctx, err := s.begin("collect")
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.total, s.nTotal = size, len(todo)
	s.mu.Unlock()
	go func() {
		ok, bad, stopped := 0, 0, false
		for _, f := range todo {
			if ctx.Err() != nil {
				stopped = true
				break
			}
			s.mu.Lock()
			s.msg = f.Path
			id := fmt.Sprintf("E%04d", len(s.items)+1)
			s.mu.Unlock()
			var seen int64
			it, err := core.Acquire(f.Path, s.dir, id, core.FileType{Label: f.Type, Category: f.Category}, s.key, func(n int64) {
				s.mu.Lock()
				s.done += n
				s.mu.Unlock()
				seen += n
			})
			s.mu.Lock()
			s.failures = slices.DeleteFunc(s.failures, func(x core.Failure) bool { return x.Source == f.Path })
			if err != nil {
				bad++
				s.failures = append(s.failures, core.Failure{Source: f.Path, Reason: core.Explain(err)})
				s.done += f.Size - seen
			} else {
				ok++
				it.Renamed = f.Renamed
				s.items = append(s.items, it)
			}
			s.nDone++
			s.mu.Unlock()
			if err != nil {
				s.add("File not collected", f.Path+": "+core.Explain(err))
			} else {
				s.add("File collected", fmt.Sprintf("%s %s, %d bytes, SHA-256 %s, MD5 %s", it.ID, f.Path, it.Size, it.SHA256, it.MD5))
			}
		}
		msg := fmt.Sprintf("%d files collected and verified", ok)
		if bad > 0 {
			msg += fmt.Sprintf(", %d could not be collected", bad)
		}
		if stopped {
			msg += ". You stopped the rest"
			s.add("Collection stopped", "Stopped by the examiner")
		}
		s.end(msg, nil)
	}()
	return nil, nil
}

func (s *state) apiSeal(r *http.Request) (any, error) {
	var in struct{ Note string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if _, err := s.begin("seal"); err != nil {
		return nil, err
	}
	err := func() error {
		if len(s.items) == 0 {
			return errors.New("collect at least one file before sealing")
		}
		if strings.TrimSpace(in.Note) != "" {
			if err := s.add("Examiner note", in.Note); err != nil {
				return err
			}
		}
		if err := s.add("Package sealed", fmt.Sprintf("%d files", len(s.items))); err != nil {
			return err
		}
		n, head := s.log.Head()
		now := time.Now().UTC().Format(time.RFC3339)
		seal, err := core.Seal(s.dir, core.Manifest{Auth: *s.auth, Host: s.host, Encrypted: s.key != nil, Key: s.keyInfo, Items: s.items, Failures: s.failures, Leads: s.leads, Searched: s.searched, Unread: s.unread, LogSeq: n, LogHead: head, SealedUTC: now})
		if err != nil {
			return err
		}
		s.mu.Lock()
		s.seal, s.sealed = seal, now
		s.mu.Unlock()
		return os.WriteFile(filepath.Join(s.dir, "receipt.html"), []byte(s.receiptHTML()), 0o600)
	}()
	if err != nil {
		s.end("", nil)
		return nil, err
	}
	s.end("Package sealed", nil)
	return nil, nil
}

func (s *state) apiExport(r *http.Request) (any, error) {
	var in struct{ Dest string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if s.seal == "" {
		return nil, errors.New("seal the package before exporting it")
	}
	dst := strings.TrimSpace(in.Dest)
	if dst == "" {
		dst = filepath.Join(s.base, "Exports")
		if err := os.MkdirAll(dst, 0o700); err != nil {
			return nil, err
		}
	} else if st, err := os.Stat(dst); err != nil || !st.IsDir() {
		return nil, errors.New("that folder does not exist. Enter a folder on another drive or share")
	}
	if _, err := s.begin("export"); err != nil {
		return nil, err
	}
	out := filepath.Join(dst, filepath.Base(s.dir)+".zip")
	go func() {
		h, err := core.ZipDir(s.dir, out)
		if err == nil {
			err = os.WriteFile(out+".sha256.txt", []byte(h+"  "+filepath.Base(out)+"\r\n"), 0o600)
		}
		s.end("Exported to "+out, err)
	}()
	return nil, nil
}

var hostRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$`)

// apiShares lists the shares one named server offers to the signed-in user.
// It does not sweep the network and does not try passwords.
func (s *state) apiShares(r *http.Request) (any, error) {
	var in struct{ Host string }
	if err := webui.Body(r, &in); err != nil {
		return nil, err
	}
	if s.auth == nil {
		return nil, errors.New("record the authorisation first")
	}
	h := strings.Trim(strings.TrimSpace(in.Host), `\/`)
	if !hostRe.MatchString(h) {
		return nil, errors.New("enter a computer name or address, for example ACCOUNTS-PC or 192.168.1.20")
	}
	if runtime.GOOS != "windows" {
		return nil, errors.New("on Mac and Linux, open the share in the file manager first. It then appears in the list of places")
	}
	ctx, c := context.WithTimeout(r.Context(), 25*time.Second)
	defer c()
	s.add("Shares listed", h)
	b, err := exec.CommandContext(ctx, "net", "view", `\\`+h).CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("%s did not list its shares. It may be off, or this user may not have access", h)
	}
	out := []string{}
	on := false
	for _, l := range strings.Split(string(b), "\n") {
		l = strings.TrimRight(l, "\r ")
		if strings.HasPrefix(l, "-----") {
			on = true
			continue
		}
		f := regexp.MustCompile(`\s{2,}`).Split(l, 2)
		if on && len(f) == 2 && f[0] != "" {
			out = append(out, `\\`+h+`\`+strings.TrimSpace(f[0]))
		}
	}
	return map[string]any{"shares": out}, nil
}
