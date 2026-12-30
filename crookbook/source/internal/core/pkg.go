package core

import (
	"archive/zip"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const Version = "4.1"

type Authorisation struct {
	CaseRef      string `json:"case_ref"`
	Partner      string `json:"partner"`
	Agreement    string `json:"agreement"`
	Basis        string `json:"legal_basis"`
	Scope        string `json:"scope"`
	Examiner     string `json:"examiner"`
	ExaminerOrg  string `json:"examiner_org"`
	RepName      string `json:"representative"`
	RepRole      string `json:"representative_role"`
	Consent      bool   `json:"consent_confirmed"`
	SignaturePNG string `json:"signature_png,omitempty"`
	RecordedUTC  string `json:"recorded_utc"`
}

func (a Authorisation) Validate() error {
	for _, f := range []struct{ v, n string }{
		{a.CaseRef, "case reference"}, {a.Partner, "partner organisation"}, {a.Basis, "audit clause or written permission"},
		{a.Examiner, "examiner name"}, {a.RepName, "partner representative"},
	} {
		if strings.TrimSpace(f.v) == "" {
			return fmt.Errorf("fill in the %s", f.n)
		}
	}
	if !a.Consent {
		return errors.New("confirm that the partner representative has agreed to the collection")
	}
	return nil
}

type HostInfo struct {
	Hostname string `json:"hostname"`
	OS       string `json:"os"`
	Arch     string `json:"arch"`
	User     string `json:"user"`
	TimeZone string `json:"time_zone"`
	Clock    string `json:"clock_at_start"`
}

type Item struct {
	ID        string   `json:"id"`
	Source    string   `json:"source_path"`
	Stored    string   `json:"stored_as"`
	Type      string   `json:"type"`
	Category  Category `json:"category"`
	Size      int64    `json:"size"`
	SHA256    string   `json:"sha256"`
	MD5       string   `json:"md5"`
	Created   string   `json:"created_utc,omitempty"`
	Modified  string   `json:"modified_utc"`
	Accessed  string   `json:"accessed_utc,omitempty"`
	Collected string   `json:"collected_utc"`
	Verified  bool     `json:"copy_verified"`
	Changed   bool     `json:"changed_during_copy"`
	Renamed   bool     `json:"found_by_content"`
}

type Failure struct {
	Source string `json:"source_path"`
	Reason string `json:"reason"`
}

type Manifest struct {
	Format    string        `json:"format"`
	Version   string        `json:"tool_version"`
	Auth      Authorisation `json:"authorisation"`
	Host      HostInfo      `json:"host"`
	Encrypted bool          `json:"encrypted"`
	Key       *KeyInfo      `json:"key,omitempty"`
	Items     []Item        `json:"items"`
	Failures  []Failure     `json:"not_collected"`
	Leads     []Lead        `json:"leads"`
	Searched  []string      `json:"locations_searched"`
	Unread    int           `json:"folders_not_readable"`
	LogSeq    int           `json:"custody_log_entries"`
	LogHead   string        `json:"custody_log_head"`
	SealedUTC string        `json:"sealed_utc"`
}

const (
	ManifestName = "manifest.json"
	SealName     = "seal.txt"
	LogName      = "custody-log.jsonl"
	EvidenceDir  = "evidence"
)

var unsafeName = regexp.MustCompile(`[^\p{L}\p{N}._ -]+`)

func SafeName(s string) string {
	s = strings.Trim(unsafeName.ReplaceAllString(s, "_"), " .")
	if r := []rune(s); len(r) > 90 {
		s = string(r[:40]) + "_" + string(r[len(r)-45:])
	}
	if s == "" {
		s = "unnamed"
	}
	return s
}

// Acquire copies one file into the package, hashing it as it is read, then
// reads the copy back and checks that the hash matches.
func Acquire(src, dir, id string, t FileType, key []byte, progress func(int64)) (Item, error) {
	it := Item{ID: id, Source: src, Type: t.Label, Category: t.Category}
	st, err := os.Stat(src)
	if err != nil {
		return it, err
	}
	if !st.Mode().IsRegular() {
		return it, errors.New("this is not a regular file")
	}
	c, a := fileTimes(st)
	it.Created, it.Accessed = utc(c), utc(a)
	it.Modified, it.Size = utc(st.ModTime()), st.Size()

	in, err := os.Open(src)
	if err != nil {
		return it, err
	}
	defer in.Close()
	name := id + "_" + SafeName(baseName(src))
	if key != nil {
		name += ".lte"
	}
	it.Stored = EvidenceDir + "/" + name
	dst := filepath.Join(dir, EvidenceDir, name)
	fail := func(err error) (Item, error) { os.Remove(dst); return it, err }
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return it, err
	}
	var w io.Writer = out
	var enc *encWriter
	if key != nil {
		if enc, err = newEncWriter(out, key); err != nil {
			out.Close()
			return fail(err)
		}
		w = enc
	}
	s, m := sha256.New(), md5.New()
	n, err := io.CopyBuffer(io.MultiWriter(w, s, m, counter(progress)), struct{ io.Reader }{in}, make([]byte, 1<<20))
	if err == nil && enc != nil {
		err = enc.Close()
	}
	if err == nil {
		err = out.Sync()
	}
	if e := out.Close(); err == nil {
		err = e
	}
	if err != nil {
		return fail(err)
	}
	it.SHA256, it.MD5 = hex.EncodeToString(s.Sum(nil)), hex.EncodeToString(m.Sum(nil))
	if st2, e := os.Stat(src); e == nil && (st2.Size() != st.Size() || !st2.ModTime().Equal(st.ModTime()) || n != st.Size()) {
		it.Changed = true
	}
	it.Size = n
	h, err := HashStored(dir, it, key)
	if err != nil {
		return fail(err)
	}
	if h != it.SHA256 {
		return fail(errors.New("the copy on the USB drive does not match the original. The drive may be failing"))
	}
	it.Verified = true
	it.Collected = utc(time.Now())
	return it, nil
}

type counter func(int64)

func (c counter) Write(p []byte) (int, error) {
	if c != nil {
		c(int64(len(p)))
	}
	return len(p), nil
}

func utc(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.UTC().Format(time.RFC3339)
}

func baseName(p string) string {
	p = strings.TrimRight(strings.ReplaceAll(p, `\`, "/"), "/")
	return p[strings.LastIndex(p, "/")+1:]
}

// OpenStored returns the original bytes of an evidence item.
func OpenStored(dir string, it Item, key []byte) (io.ReadCloser, error) {
	rel := filepath.FromSlash(it.Stored)
	if !filepath.IsLocal(rel) {
		return nil, errors.New("the manifest points outside the package")
	}
	f, err := os.Open(filepath.Join(dir, rel))
	if err != nil {
		return nil, err
	}
	if key == nil {
		return f, nil
	}
	d, err := newDecReader(f, key)
	if err != nil {
		f.Close()
		return nil, err
	}
	return struct {
		io.Reader
		io.Closer
	}{d, f}, nil
}

func HashStored(dir string, it Item, key []byte) (string, error) {
	r, err := OpenStored(dir, it, key)
	if err != nil {
		return "", err
	}
	defer r.Close()
	s := sha256.New()
	if _, err := io.CopyBuffer(s, struct{ io.Reader }{r}, make([]byte, 1<<20)); err != nil {
		return "", err
	}
	return hex.EncodeToString(s.Sum(nil)), nil
}

// Seal writes the manifest and returns its SHA-256, which is the seal code.
func Seal(dir string, m Manifest) (string, error) {
	m.Format, m.Version = "ledgertrace-evidence-1", Version
	b, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(dir, ManifestName), b, 0o600); err != nil {
		return "", err
	}
	h := sha256.Sum256(b)
	seal := hex.EncodeToString(h[:])
	return seal, os.WriteFile(filepath.Join(dir, SealName), []byte(seal+"\n"), 0o600)
}

func ReadManifest(dir string) (Manifest, string, error) {
	var m Manifest
	b, err := os.ReadFile(filepath.Join(dir, ManifestName))
	if err != nil {
		return m, "", err
	}
	if err := json.Unmarshal(b, &m); err != nil {
		return m, "", errors.New("the manifest is not readable")
	}
	if m.Format != "ledgertrace-evidence-1" {
		return m, "", errors.New("this is not an evidence package from the Collector")
	}
	h := sha256.Sum256(b)
	return m, hex.EncodeToString(h[:]), nil
}

type Check struct {
	OK     bool   `json:"ok"`
	Item   string `json:"item"`
	Detail string `json:"detail"`
}

// Verify re-hashes everything in a package.
func Verify(dir string, key []byte, progress func(done, total int)) (Manifest, string, []Check, error) {
	m, seal, err := ReadManifest(dir)
	if err != nil {
		return m, "", nil, err
	}
	var cs []Check
	add := func(ok bool, item, d string) { cs = append(cs, Check{ok, item, d}) }
	sb, err := os.ReadFile(filepath.Join(dir, SealName))
	if err != nil {
		add(false, "Seal", "the seal file is missing")
	} else if strings.TrimSpace(string(sb)) != seal {
		add(false, "Seal", "the manifest was changed after sealing")
	} else {
		add(true, "Seal", "manifest matches its seal")
	}
	es, err := ReadLog(filepath.Join(dir, LogName))
	if err == nil {
		err = CheckLog(es)
	}
	switch {
	case err != nil:
		add(false, "Custody log", err.Error())
	case len(es) != m.LogSeq || (len(es) > 0 && es[len(es)-1].Hash != m.LogHead):
		add(false, "Custody log", "the log does not end where the seal says it should")
	default:
		add(true, "Custody log", fmt.Sprintf("%d entries, chain intact", len(es)))
	}
	known := map[string]bool{}
	for i, it := range m.Items {
		known[filepath.Base(filepath.FromSlash(it.Stored))] = true
		h, err := HashStored(dir, it, key)
		name := it.ID + " " + baseName(it.Source)
		switch {
		case err != nil:
			add(false, name, err.Error())
		case h != it.SHA256:
			add(false, name, "content was changed after collection")
		default:
			add(true, name, "SHA-256 matches")
		}
		if progress != nil {
			progress(i+1, len(m.Items))
		}
	}
	if ds, err := os.ReadDir(filepath.Join(dir, EvidenceDir)); err == nil {
		for _, d := range ds {
			if !known[d.Name()] && !strings.HasPrefix(d.Name(), "._") {
				add(false, d.Name(), "this file is in the evidence folder but not in the manifest")
			}
		}
	}
	return m, seal, cs, nil
}

// SealGroups formats a seal for reading aloud and writing on paper.
func SealGroups(s string) string {
	var g []string
	for i := 0; i+8 <= len(s); i += 8 {
		g = append(g, s[i:i+8])
	}
	return strings.Join(g, " ")
}

// ZipDir writes a package to one zip file and returns its SHA-256.
func ZipDir(dir, dst string) (string, error) {
	tmp := dst + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return "", err
	}
	h := sha256.New()
	z := zip.NewWriter(io.MultiWriter(f, h))
	base := filepath.Base(dir)
	err = filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		w, err := z.CreateHeader(&zip.FileHeader{Name: base + "/" + filepath.ToSlash(rel), Method: zip.Deflate, Modified: time.Now()})
		if err != nil {
			return err
		}
		r, err := os.Open(p)
		if err != nil {
			return err
		}
		defer r.Close()
		_, err = io.Copy(w, r)
		return err
	})
	if e := z.Close(); err == nil {
		err = e
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(tmp)
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), os.Rename(tmp, dst)
}

// UnzipPackage extracts an exported package into dst and returns the folder.
func UnzipPackage(src, dst string) (string, error) {
	z, err := zip.OpenReader(src)
	if err != nil {
		return "", err
	}
	defer z.Close()
	root := ""
	for _, f := range z.File {
		rel := filepath.FromSlash(f.Name)
		if !filepath.IsLocal(rel) {
			return "", errors.New("the zip file contains an unsafe path")
		}
		if strings.HasSuffix(f.Name, "/") {
			continue
		}
		p := filepath.Join(dst, rel)
		if filepath.Base(p) == ManifestName {
			root = filepath.Dir(p)
		}
		if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
			return "", err
		}
		r, err := f.Open()
		if err != nil {
			return "", err
		}
		w, err := os.OpenFile(p, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err != nil {
			r.Close()
			return "", err
		}
		_, err = io.Copy(w, r)
		r.Close()
		if e := w.Close(); err == nil {
			err = e
		}
		if err != nil {
			return "", err
		}
	}
	if root == "" {
		return "", errors.New("the zip file does not contain an evidence package")
	}
	return root, nil
}
