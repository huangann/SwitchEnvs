//go:build windows

// @author CodeBuddy (claude-opus-6)
package main

import _ "embed"

//go:embed build/windows/icon.ico
var trayIconBytes []byte
