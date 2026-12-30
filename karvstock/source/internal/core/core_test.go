package core

import (
	"bytes"
	"context"
	"crypto/rand"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func build(t *testing.T, key []byte, ki *KeyInfo, size int) (string, []byte) {
	src, dir := filepath.Join(t.TempDir(), "Books (old), 2026.qbw"), t.TempDir()
	data := make([]byte, size)
	rand.Read(data)
	os.WriteFile(src, data, 0o600)
	os.MkdirAll(filepath.Join(dir, EvidenceDir), 0o700)
	l, _ := OpenLog(filepath.Join(dir, LogName))
	l.Add("x", "opened", "")
	it, err := Acquire(src, dir, "E0001", FileType{"Company file", CatCompany}, key, nil)
	if err != nil || !it.Verified {
		t.Fatal(err)
	}
	l.Add("x", "collected", it.SHA256)
	n, h := l.Head()
	if _, err := Seal(dir, Manifest{Items: []Item{it}, Encrypted: key != nil, Key: ki, LogSeq: n, LogHead: h}); err != nil {
		t.Fatal(err)
	}
	return dir, data
}

func problems(t *testing.T, dir string, key []byte) int {
	_, _, cs, err := Verify(dir, key, nil)
	if err != nil {
		return 1
	}
	n := 0
	for _, c := range cs {
		if !c.OK {
			n++
		}
	}
	return n
}

func edit(t *testing.T, p string, f func([]byte) []byte) {
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	os.WriteFile(p, f(b), 0o600)
}

func TestTamperingIsDetected(t *testing.T) {
	flip := func(b []byte) []byte { b[len(b)/2] ^= 1; return b }
	ev := EvidenceDir + "/E0001_Books _old_ 2026.qbw"
	for name, f := range map[string]func(string){
		"evidence": func(d string) { edit(t, filepath.Join(d, ev), flip) },
		"manifest": func(d string) {
			edit(t, filepath.Join(d, ManifestName), func(b []byte) []byte { return bytes.Replace(b, []byte("Company file"), []byte("Backup file "), 1) })
		},
		"log edit": func(d string) {
			edit(t, filepath.Join(d, LogName), func(b []byte) []byte { return bytes.Replace(b, []byte("opened"), []byte("closed"), 1) })
		},
		"log cut": func(d string) {
			edit(t, filepath.Join(d, LogName), func(b []byte) []byte { return b[:bytes.IndexByte(b, '\n')+1] })
		},
		"extra file":  func(d string) { os.WriteFile(filepath.Join(d, EvidenceDir, "planted.qbw"), []byte("x"), 0o600) },
		"file gone":   func(d string) { os.Remove(filepath.Join(d, ev)) },
		"seal absent": func(d string) { os.Remove(filepath.Join(d, SealName)) },
	} {
		dir, _ := build(t, nil, nil, 5000)
		if n := problems(t, dir, nil); n != 0 {
			t.Fatal("clean package reported", n)
		}
		f(dir)
		if problems(t, dir, nil) == 0 {
			t.Error("not detected:", name)
		}
	}
}

func TestEncryption(t *testing.T) {
	key, ki, _ := NewKey("korrekt häst batteri")
	for _, size := range []int{0, 1, chunkSize - 1, chunkSize, chunkSize + 1, 3*chunkSize + 77} {
		dir, data := build(t, key, &ki, size)
		if n := problems(t, dir, key); n != 0 {
			t.Fatal("size", size, "problems", n)
		}
		p := filepath.Join(dir, EvidenceDir, "E0001_Books _old_ 2026.qbw.lte")
		b, _ := os.ReadFile(p)
		if size > 100 && bytes.Contains(b, data[:64]) {
			t.Fatal("plain text on the drive")
		}
		if size > chunkSize { // cut at a chunk border
			os.WriteFile(p, b[:len(encMagic)+7+chunkSize+16], 0o600)
			if problems(t, dir, key) == 0 {
				t.Error("truncation not detected")
			}
		}
	}
	if _, err := ki.Open("wrong passphrase"); err != ErrPassphrase {
		t.Error("wrong passphrase accepted")
	}
	if k, err := ki.Open("korrekt häst batteri"); err != nil || !bytes.Equal(k, key) {
		t.Error("right passphrase refused", err)
	}
}

func TestZipRoundTrip(t *testing.T) {
	dir, _ := build(t, nil, nil, 4000)
	z := filepath.Join(t.TempDir(), "p.zip")
	if _, err := ZipDir(dir, z); err != nil {
		t.Fatal(err)
	}
	out, err := UnzipPackage(z, t.TempDir())
	if err != nil || problems(t, out, nil) != 0 {
		t.Fatal(err)
	}
}

func TestSourceIsNotTouched(t *testing.T) {
	p := filepath.Join(t.TempDir(), "a.qbw")
	os.WriteFile(p, []byte("data"), 0o400)
	a, _ := os.Stat(p)
	d := t.TempDir()
	os.MkdirAll(filepath.Join(d, EvidenceDir), 0o700)
	if _, err := Acquire(p, d, "E1", FileType{}, nil, nil); err != nil {
		t.Fatal(err)
	}
	b, _ := os.Stat(p)
	if !a.ModTime().Equal(b.ModTime()) || a.Size() != b.Size() || a.Mode() != b.Mode() {
		t.Error("source changed")
	}
}

func TestScanSkipsOwnFolderAndLinks(t *testing.T) {
	r := t.TempDir()
	os.MkdirAll(filepath.Join(r, "usb"), 0o700)
	os.WriteFile(filepath.Join(r, "usb", "x.qbw"), nil, 0o600)
	os.WriteFile(filepath.Join(r, "y.QBW"), nil, 0o600)
	os.WriteFile(filepath.Join(r, "~$y.qbw"), nil, 0o600)
	os.Symlink(r, filepath.Join(r, "loop"))
	var got []string
	Scan(context.Background(), ScanOptions{Roots: []string{r, filepath.Join(r, "usb")}, Exclude: filepath.Join(r, "usb")}, &ScanStats{}, func(f Found) { got = append(got, f.Path) })
	if len(got) != 1 || !strings.HasSuffix(got[0], "y.QBW") {
		t.Error(got)
	}
}
