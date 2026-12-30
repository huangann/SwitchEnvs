//go:build darwin

// macOS user-level environment sync via launchctl.
//
// launchctl setenv updates the current login session so newly launched GUI apps
// and terminals inherit the values. It does not persist across reboots;
// ~/.switch_env (sourced by ~/.zshrc) covers terminal restore.
//
// @author CodeBuddy (claude-opus-6)
package main

import (
	"fmt"
	"os/exec"
)

// setUserEnvRegistry exports a variable into the current launchd session
func setUserEnvRegistry(key, value string) error {
	if key == "" {
		return fmt.Errorf("env key cannot be empty")
	}

	return exec.Command("launchctl", "setenv", key, value).Run()
}

// deleteUserEnvRegistry removes a variable from the current launchd session
func deleteUserEnvRegistry(key string) error {
	if key == "" {
		return fmt.Errorf("env key cannot be empty")
	}

	return exec.Command("launchctl", "unsetenv", key).Run()
}

// broadcastEnvChange no-op: launchctl setenv takes effect for new processes immediately
func broadcastEnvChange() {}
