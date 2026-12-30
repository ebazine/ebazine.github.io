package core

import (
	"os"
	"strings"
	"syscall"
	"time"
)

func fileTimes(fi os.FileInfo) (created, accessed time.Time) {
	if s, ok := fi.Sys().(*syscall.Stat_t); ok {
		accessed = time.Unix(int64(s.Atim.Sec), int64(s.Atim.Nsec))
	}
	return
}

var pseudoFS = map[string]bool{"proc": true, "sysfs": true, "devtmpfs": true, "devpts": true, "tmpfs": true, "cgroup": true, "cgroup2": true, "overlay": false, "squashfs": true, "securityfs": true, "debugfs": true, "tracefs": true, "mqueue": true, "hugetlbfs": true, "pstore": true, "bpf": true, "autofs": true, "configfs": true, "fusectl": true, "ramfs": true, "efivarfs": true, "binfmt_misc": true, "nsfs": true, "rpc_pipefs": true}
var netFS = map[string]bool{"cifs": true, "smb3": true, "smbfs": true, "nfs": true, "nfs4": true, "fuse.sshfs": true, "fuse.gvfsd-fuse": true}

func Drives() []Drive {
	out := []Drive{}
	if h, err := os.UserHomeDir(); err == nil {
		out = append(out, Drive{Path: h, Label: "Home folder", Kind: "home"})
	}
	b, _ := os.ReadFile("/proc/mounts")
	for _, l := range strings.Split(string(b), "\n") {
		f := strings.Fields(l)
		if len(f) < 3 || pseudoFS[f[2]] {
			continue
		}
		p := strings.ReplaceAll(f[1], `\040`, " ")
		if st, err := os.Stat(p); err != nil || !st.IsDir() {
			continue
		}
		if strings.HasPrefix(p, "/boot") || strings.HasPrefix(p, "/snap") {
			continue
		}
		k, label := "disk", "Drive"
		if netFS[f[2]] {
			k, label = "network", "Network share "+f[0]
		} else if p == "/" {
			label = "System drive"
		} else if strings.HasPrefix(p, "/media") || strings.HasPrefix(p, "/run/media") {
			k, label = "removable", "Removable drive"
		}
		out = append(out, Drive{Path: p, Label: label, Kind: k})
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

func skipDirs() []string { return []string{"/proc", "/sys", "/dev", "/run/user", "/snap"} }

func isLocked(error) bool { return false }
