package core

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync/atomic"
)

type Drive struct {
	Path  string `json:"path"`
	Label string `json:"label"`
	Kind  string `json:"kind"` // home, disk, removable, network
}

type Found struct {
	Path     string   `json:"path"`
	Type     string   `json:"type"`
	Category Category `json:"category"`
	Size     int64    `json:"size"`
	Modified string   `json:"modified"`
	Renamed  bool     `json:"renamed"`
}

type ScanStats struct {
	Files, Dirs, Unread atomic.Int64
	Current             atomic.Value
}

type ScanOptions struct {
	Roots    []string
	Exclude  string // the USB drive's own folder
	Reports  bool
	Contents bool // open files over 1 MB to find renamed company files
}

func foldPath(p string) string {
	p = filepath.Clean(p)
	if runtime.GOOS != "linux" {
		p = strings.ToLower(p)
	}
	return p
}

func within(p, dir string) bool {
	if dir == "" {
		return false
	}
	p, dir = foldPath(p), foldPath(dir)
	return p == dir || strings.HasPrefix(p, strings.TrimSuffix(dir, string(filepath.Separator))+string(filepath.Separator))
}

// Scan walks the chosen locations read-only. It never follows links.
func Scan(ctx context.Context, o ScanOptions, st *ScanStats, emit func(Found)) error {
	roots := append([]string(nil), o.Roots...)
	sort.Slice(roots, func(i, j int) bool { return len(roots[i]) < len(roots[j]) })
	var kept []string
next:
	for _, r := range roots {
		for _, k := range kept {
			// On a Mac the system drive walk skips /Volumes, so those stay separate.
			if within(r, k) && !(runtime.GOOS == "darwin" && within(r, "/Volumes")) {
				continue next
			}
		}
		kept = append(kept, r)
	}
	skip := skipDirs()
	for _, root := range kept {
		err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if err != nil {
				st.Unread.Add(1)
				if d != nil && d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			if d.IsDir() {
				st.Dirs.Add(1)
				st.Current.Store(p)
				if within(p, o.Exclude) {
					return fs.SkipDir
				}
				if foldPath(p) != foldPath(root) {
					for _, s := range skip {
						if foldPath(p) == foldPath(s) {
							return fs.SkipDir
						}
					}
				}
				return nil
			}
			if !d.Type().IsRegular() {
				return nil
			}
			st.Files.Add(1)
			t, ok := Identify(d.Name(), o.Reports)
			if !ok {
				// Mac company files can be folders. Collect what is inside them.
				if e := strings.ToLower(filepath.Ext(filepath.Dir(p))); macCompany.MatchString(e) {
					t, ok = FileType{"Part of a Mac company file", CatCompany}, true
				}
			}
			fi, err := d.Info()
			if err != nil {
				return nil
			}
			renamed := false
			if !ok && o.Contents && fi.Size() >= 1<<20 && LooksLikeCompanyFile(p) {
				t, ok, renamed = FileType{"Company file under another name", CatCompany}, true, true
			}
			if ok {
				emit(Found{Path: p, Type: t.Label, Category: t.Category, Size: fi.Size(), Modified: utc(fi.ModTime()), Renamed: renamed})
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// Explain turns a file error into something the examiner can act on.
func Explain(err error) string {
	switch {
	case isLocked(err):
		return "QuickBooks has this file open. Close QuickBooks on every computer that uses it, then try again."
	case errors.Is(err, os.ErrPermission):
		return "This user account may not read the file. Ask the partner to sign in with an account that can."
	case errors.Is(err, os.ErrNotExist):
		return "The file is no longer there."
	}
	return err.Error()
}
