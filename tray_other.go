//go:build !windows

// @author CodeBuddy (claude-opus-6)
package main

// initTray is a no-op on non-Windows platforms; closing the window hides it
// to the background via OnBeforeClose and can be restored from the Dock.
func initTray(a *App) {}

func quitTray() {}
