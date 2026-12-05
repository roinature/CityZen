//go:build !windows

package pascal

import "os/exec"

func configureProcess(_ *exec.Cmd) {}
