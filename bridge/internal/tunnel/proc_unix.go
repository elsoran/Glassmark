//go:build linux

package tunnel

import (
	"os/exec"
	"syscall"
)

// configure makes cloudflared die with the bridge even if the bridge crashes.
func configure(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
}
