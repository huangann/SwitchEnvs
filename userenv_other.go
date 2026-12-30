//go:build !windows && !darwin

// Non-Windows stubs: user-level registry env sync is Windows-only.
//
// @author CodeBuddy (GLM-5.3)
package main

// setUserEnvRegistry no-op on non-Windows platforms
func setUserEnvRegistry(key, value string) error {
	return nil
}

// deleteUserEnvRegistry no-op on non-Windows platforms
func deleteUserEnvRegistry(key string) error {
	return nil
}

// broadcastEnvChange no-op on non-Windows platforms
func broadcastEnvChange() {}
