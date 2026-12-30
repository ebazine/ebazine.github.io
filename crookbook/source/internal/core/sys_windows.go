package core

import (
	"errors"
	"os"
	"syscall"
	"time"
	"unsafe"
)

func fileTimes(fi os.FileInfo) (created, accessed time.Time) {
	if s, ok := fi.Sys().(*syscall.Win32FileAttributeData); ok {
		created = time.Unix(0, s.CreationTime.Nanoseconds())
		accessed = time.Unix(0, s.LastAccessTime.Nanoseconds())
	}
	return
}

var (
	k32        = syscall.NewLazyDLL("kernel32.dll")
	getDrives  = k32.NewProc("GetLogicalDrives")
	driveType  = k32.NewProc("GetDriveTypeW")
	volInfo    = k32.NewProc("GetVolumeInformationW")
	diskFree   = k32.NewProc("GetDiskFreeSpaceExW")
	mpr        = syscall.NewLazyDLL("mpr.dll")
	getConnect = mpr.NewProc("WNetGetConnectionW")
)

func Drives() []Drive {
	out := []Drive{}
	if h, err := os.UserHomeDir(); err == nil {
		out = append(out, Drive{Path: h, Label: "User folder", Kind: "home"})
	}
	pub := os.Getenv("PUBLIC")
	if st, err := os.Stat(pub); pub != "" && err == nil && st.IsDir() {
		out = append(out, Drive{Path: pub, Label: "Public documents (QuickBooks default folder)", Kind: "home"})
	}
	mask, _, _ := getDrives.Call()
	for i := 0; i < 26; i++ {
		if mask&(1<<i) == 0 {
			continue
		}
		root := string(rune('A'+i)) + `:\`
		rp, _ := syscall.UTF16PtrFromString(root)
		t, _, _ := driveType.Call(uintptr(unsafe.Pointer(rp)))
		d := Drive{Path: root, Kind: "disk", Label: "Drive"}
		switch t {
		case 2:
			d.Kind, d.Label = "removable", "Removable drive"
		case 3:
		case 4:
			d.Kind, d.Label = "network", "Network drive"
			dp, _ := syscall.UTF16PtrFromString(root[:2])
			buf := make([]uint16, 512)
			n := uint32(len(buf))
			if r, _, _ := getConnect.Call(uintptr(unsafe.Pointer(dp)), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&n))); r == 0 {
				d.Label += " " + syscall.UTF16ToString(buf)
			}
		default:
			continue
		}
		if t != 4 {
			buf := make([]uint16, 261)
			if r, _, _ := volInfo.Call(uintptr(unsafe.Pointer(rp)), uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)), 0, 0, 0, 0, 0); r == 0 {
				if d.Kind == "removable" {
					continue // empty card reader
				}
			} else if s := syscall.UTF16ToString(buf); s != "" {
				d.Label += " " + s
			}
		}
		out = append(out, d)
	}
	return out
}

func FreeSpace(p string) int64 {
	pp, err := syscall.UTF16PtrFromString(p)
	if err != nil {
		return -1
	}
	var free uint64
	if r, _, _ := diskFree.Call(uintptr(unsafe.Pointer(pp)), uintptr(unsafe.Pointer(&free)), 0, 0); r == 0 {
		return -1
	}
	return int64(free)
}

func skipDirs() []string {
	w := os.Getenv("SystemRoot")
	if w == "" {
		w = `C:\Windows`
	}
	return []string{w}
}

func isLocked(err error) bool {
	var e syscall.Errno
	return errors.As(err, &e) && (e == 32 || e == 33)
}
