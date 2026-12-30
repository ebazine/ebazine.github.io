//go:build !windows

package qbwread

import "os/exec"

func hide(*exec.Cmd) {}
