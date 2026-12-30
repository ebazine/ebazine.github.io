package core

import (
	"os"
	"path/filepath"
	"syscall"
	"time"
)

func fileTimes(fi os.FileInfo) (created, accessed time.Time) {
	if s, ok := fi.Sys().(*syscall.Stat_t); ok {
		created = time.Unix(s.Birthtimespec.Sec, s.Birthtimespec.Nsec)
		accessed = time.Unix(s.Atimespec.Sec, s.Atimespec.Nsec)
	}
	return
}

func Drives() []Drive {
	out := []Drive{}
	if h, err := os.UserHomeDir(); err == nil {
		out = append(out, Drive{Path: h, Label: "Home folder", Kind: "home"})
	}
	out = append(out, Drive{Path: "/", Label: "System drive", Kind: "disk"})
	ds, _ := os.ReadDir("/Volumes")
	for _, d := range ds {
		p := filepath.Join("/Volumes", d.Name())
		var s syscall.Statfs_t
		if syscall.Statfs(p, &s) != nil {
			continue
		}
		var on, fs string
		for _, c := range s.Mntonname {
			if c == 0 {
				break
			}
			on += string(rune(byte(c)))
		}
		for _, c := range s.Fstypename {
			if c == 0 {
				break
			}
			fs += string(rune(byte(c)))
		}
		if on == "/" {
			continue
		}
		k, l := "disk", "Drive "+d.Name()
		if fs == "smbfs" || fs == "nfs" || fs == "afpfs" {
			k, l = "network", "Network share "+d.Name()
		}
		out = append(out, Drive{Path: p, Label: l, Kind: k})
	}
	return out
}

func FreeSpace(p string) int64 {
	var s syscall.Statfs_t
	if syscall.Statfs(p, &s) != nil {
		return -1
	}
	return int64(s.Bavail) * int64(s.Bsize)
}

func skipDirs() []string {
	return []string{"/dev", "/System", "/private/var/vm", "/private/var/folders", "/Volumes"}
}

func isLocked(error) bool { return false }
