//go:build !windows

// @author CodeBuddy (claude-opus-6)
package main

import _ "embed"

//go:embed build/appicon.png
var trayIconBytes []byte
