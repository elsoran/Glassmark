//go:build !linux

package tunnel

import "os/exec"

func configure(cmd *exec.Cmd) {}
