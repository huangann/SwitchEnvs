//go:build windows

// SwitchEnvs user-level environment variable sync for Windows.
// Writes scheme vars into HKCU\Environment and broadcasts WM_SETTINGCHANGE
// so newly started processes pick up the new values immediately.
//
// @author CodeBuddy (GLM-5.3)
package main

import (
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows/registry"
)

const (
	HWND_BROADCAST   = 0xFFFF
	WM_SETTINGCHANGE = 0x001A
	SMTO_ABORTIFHUNG = 0x0002
)

// setUserEnvRegistry writes a variable into user-level env (HKCU\Environment, REG_SZ)
func setUserEnvRegistry(key, value string) error {
	k, err := registry.OpenKey(registry.CURRENT_USER, `Environment`, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()

	return k.SetStringValue(key, value)
}

// deleteUserEnvRegistry removes a variable from user-level env; missing key counts as removed
func deleteUserEnvRegistry(key string) error {
	k, err := registry.OpenKey(registry.CURRENT_USER, `Environment`, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()

	err = k.DeleteValue(key)
	if err != nil && err != registry.ErrNotExist {
		return err
	}

	return nil
}

// broadcastEnvChange notifies Explorer and other listeners to refresh env cache
func broadcastEnvChange() {
	user32 := syscall.NewLazyDLL("user32.dll")
	sendMessageTimeout := user32.NewProc("SendMessageTimeoutW")

	lParam, _ := syscall.UTF16PtrFromString("Environment")
	sendMessageTimeout.Call(
		uintptr(HWND_BROADCAST),
		uintptr(WM_SETTINGCHANGE),
		0,
		uintptr(unsafe.Pointer(lParam)),
		uintptr(SMTO_ABORTIFHUNG),
		1000,
		0,
	)
}
