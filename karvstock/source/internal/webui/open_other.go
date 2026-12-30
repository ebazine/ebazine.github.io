//go:build !windows

package webui

import (
	"fmt"
	"os/exec"
	"runtime"
)

func openDefault(u string) error {
	c := "xdg-open"
	if runtime.GOOS == "darwin" {
		c = "open"
	}
	return exec.Command(c, u).Run()
}

func notify(title, msg string) { fmt.Println(title + ": " + msg) }
