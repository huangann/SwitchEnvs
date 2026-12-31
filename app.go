package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/user"
	"path/filepath"
	"strings"
	"sync/atomic"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// App struct
type App struct {
	ctx     context.Context
	Version string
	exiting atomic.Bool
}

// SchemeData represents a single environment scheme
type SchemeData map[string]string

// AllSchemes represents all saved schemes
type AllSchemes struct {
	Schemes map[string]SchemeData `json:"schemes"`
}

// NewApp creates a new App application struct
func NewApp() *App {
	return &App{}
}

// startup is called when the app starts. The context is saved
// so we can call the runtime methods
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	go a.startTray()
}

// GetVersion returns the build date version injected at compile time
func (a *App) GetVersion() string {
	return a.Version
}

// GetEnvVars returns all environment variables from ~/.switch_env
func (a *App) GetEnvVars() (map[string]string, error) {
	usr, err := user.Current()
	if err != nil {
		return nil, err
	}

	switchEnvPath := filepath.Join(usr.HomeDir, ".switch_env")

	data, err := os.ReadFile(switchEnvPath)
	if err != nil {
		if os.IsNotExist(err) {
			return make(map[string]string), nil
		}
		return nil, err
	}

	envVars := make(map[string]string)
	lines := strings.Split(string(data), "\n")
	for _, line := range lines {
		line = strings.TrimSpace(line)
		// Skip empty lines and comments
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		// Parse "export KEY=value" format
		if strings.HasPrefix(line, "export ") {
			line = strings.TrimPrefix(line, "export ")
			parts := strings.SplitN(line, "=", 2)
			if len(parts) == 2 {
				key := strings.TrimSpace(parts[0])
				value := strings.TrimSpace(parts[1])
				// Remove surrounding quotes if present
				if strings.HasPrefix(value, "\"") && strings.HasSuffix(value, "\"") {
					value = value[1 : len(value)-1]
				}
				if strings.HasPrefix(value, "'") && strings.HasSuffix(value, "'") {
					value = value[1 : len(value)-1]
				}
				envVars[key] = value
			}
		}
	}

	return envVars, nil
}

// SetEnvVar sets a single environment variable (current process only)
func (a *App) SetEnvVar(key, value string) error {
	os.Setenv(key, value)
	return nil
}

// AddEnvVarToSwitchEnv adds or updates an environment variable in ~/.switch_env
func (a *App) AddEnvVarToSwitchEnv(key, value string) error {
	usr, err := user.Current()
	if err != nil {
		return err
	}

	switchEnvPath := filepath.Join(usr.HomeDir, ".switch_env")

	// Read existing content
	var content string
	existingData, err := os.ReadFile(switchEnvPath)
	if err == nil {
		content = string(existingData)
	} else if !os.IsNotExist(err) {
		return err
	}

	// Check if key already exists and update it
	lines := strings.Split(content, "\n")
	var newLines []string

	for _, line := range lines {
		// Skip lines that define this key
		if strings.HasPrefix(line, "export "+key+"=") {
			continue
		}
		newLines = append(newLines, line)
	}

	// Add the new/updated key at the end
	newLines = append(newLines, fmt.Sprintf("export %s=\"%s\"", key, value))

	newContent := strings.Join(newLines, "\n")
	// Ensure file ends with newline
	if !strings.HasSuffix(newContent, "\n") {
		newContent += "\n"
	}

	return os.WriteFile(switchEnvPath, []byte(newContent), 0644)
}

// DeleteEnvVar deletes a single environment variable (current process only)
func (a *App) DeleteEnvVar(key string) error {
	os.Unsetenv(key)
	return nil
}

// DeleteEnvVarFromSwitchEnv removes an environment variable from ~/.switch_env
func (a *App) DeleteEnvVarFromSwitchEnv(key string) error {
	usr, err := user.Current()
	if err != nil {
		return err
	}

	switchEnvPath := filepath.Join(usr.HomeDir, ".switch_env")

	existingData, err := os.ReadFile(switchEnvPath)
	if err != nil {
		return err
	}

	lines := strings.Split(string(existingData), "\n")
	var newLines []string

	for _, line := range lines {
		// Skip lines that define this key
		if strings.HasPrefix(line, "export "+key+"=") {
			continue
		}
		newLines = append(newLines, line)
	}

	newContent := strings.Join(newLines, "\n")
	return os.WriteFile(switchEnvPath, []byte(newContent), 0644)
}

// GetConfigDir returns the config directory path
// Data is stored beside the executable (portable mode): <exe_dir>/.switchenvs
func getConfigDir() (string, error) {
	exePath, err := os.Executable()
	if err != nil {
		return "", err
	}

	configDir := filepath.Join(filepath.Dir(exePath), ".switchenvs")
	if err := os.MkdirAll(configDir, 0755); err != nil {
		return "", err
	}
	return configDir, nil
}

// GetSchemesFilePath returns the path to the schemes JSON file
func GetSchemesFilePath() (string, error) {
	configDir, err := getConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(configDir, "schemes.json"), nil
}

// GetAppliedSchemeFilePath returns the path to the applied scheme file
func GetAppliedSchemeFilePath() (string, error) {
	configDir, err := getConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(configDir, "applied_scheme.json"), nil
}

// GetDisabledVarsFilePath returns the path to the disabled vars JSON file
func GetDisabledVarsFilePath() (string, error) {
	configDir, err := getConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(configDir, "disabled_vars.json"), nil
}

// enabledEntry tracks one enabled scheme and the keys it last synced
type enabledEntry struct {
	Name string   `json:"name"`
	Keys []string `json:"keys"`
}

// appliedState is the on-disk structure of applied_scheme.json;
// SchemeName/Keys keep backward compatibility with the old single-scheme format
type appliedState struct {
	SchemeName string         `json:"schemeName,omitempty"`
	Keys       []string       `json:"keys,omitempty"`
	Enabled    []enabledEntry `json:"enabled"`
}

// loadEnabledState reads the enabled scheme list, migrating the old single-scheme format
func loadEnabledState() (*appliedState, error) {
	filePath, err := GetAppliedSchemeFilePath()
	if err != nil {
		return nil, err
	}

	data, err := os.ReadFile(filePath)
	if err != nil {
		if os.IsNotExist(err) {
			return &appliedState{}, nil
		}
		return nil, err
	}

	var state appliedState
	if err := json.Unmarshal(data, &state); err != nil {
		return nil, err
	}

	// Migrate the old single-scheme format: non-empty schemeName means it is the only enabled scheme
	if state.Enabled == nil && state.SchemeName != "" {
		state.Enabled = []enabledEntry{{Name: state.SchemeName, Keys: state.Keys}}
	}

	return &state, nil
}

// writeEnabledState saves the enabled scheme list
func writeEnabledState(state *appliedState) error {
	filePath, err := GetAppliedSchemeFilePath()
	if err != nil {
		return err
	}

	data, err := json.Marshal(state)
	if err != nil {
		return err
	}

	return os.WriteFile(filePath, data, 0644)
}

// mapKeys extracts the variable keys of a scheme
func mapKeys(scheme SchemeData) []string {
	keys := make([]string, 0, len(scheme))
	for key := range scheme {
		keys = append(keys, key)
	}

	return keys
}

// LoadSchemes loads all saved schemes from file
func LoadSchemes() (*AllSchemes, error) {
	filePath, err := GetSchemesFilePath()
	if err != nil {
		return nil, err
	}

	data, err := os.ReadFile(filePath)
	if err != nil {
		if os.IsNotExist(err) {
			// Return empty schemes if file doesn't exist
			return &AllSchemes{
				Schemes: make(map[string]SchemeData),
			}, nil
		}
		return nil, err
	}

	var schemes AllSchemes
	if err := json.Unmarshal(data, &schemes); err != nil {
		return nil, err
	}

	if schemes.Schemes == nil {
		schemes.Schemes = make(map[string]SchemeData)
	}

	return &schemes, nil
}

// SaveSchemes saves all schemes to file
func SaveSchemes(schemes *AllSchemes) error {
	filePath, err := GetSchemesFilePath()
	if err != nil {
		return err
	}

	data, err := json.MarshalIndent(schemes, "", "  ")
	if err != nil {
		return err
	}

	return os.WriteFile(filePath, data, 0644)
}

// SaveEnvScheme saves an environment scheme
func (a *App) SaveEnvScheme(name string, vars map[string]string) error {
	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	// Clone the vars to avoid mutation issues
	schemeData := make(SchemeData)
	for k, v := range vars {
		schemeData[k] = v
	}

	schemes.Schemes[name] = schemeData
	return SaveSchemes(schemes)
}

// GetEnvSchemes returns all saved schemes
func (a *App) GetEnvSchemes() (map[string]map[string]string, error) {
	schemes, err := LoadSchemes()
	if err != nil {
		return nil, err
	}

	result := make(map[string]map[string]string)
	for name, data := range schemes.Schemes {
		result[name] = data
	}
	return result, nil
}

// DeleteEnvScheme deletes a scheme by name; an enabled scheme is disabled first
// so its keys are cleaned from the registry and shell env
func (a *App) DeleteEnvScheme(name string) error {
	// Disable before delete, cleaning up stale registry and shell keys
	if err := a.SetSchemeEnabled(name, false); err != nil {
		return err
	}

	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	delete(schemes.Schemes, name)
	if err := SaveSchemes(schemes); err != nil {
		return err
	}
	return removeHiddenScheme(name)
}

// DuplicateEnvScheme duplicates a scheme with a new name
func (a *App) DuplicateEnvScheme(name string, newName string) error {
	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	scheme, exists := schemes.Schemes[name]
	if !exists {
		return fmt.Errorf("scheme '%s' not found", name)
	}

	// Clone the scheme data
	newScheme := make(SchemeData)
	for k, v := range scheme {
		newScheme[k] = v
	}

	schemes.Schemes[newName] = newScheme
	return SaveSchemes(schemes)
}

// SetSchemeEnabled enables or disables a scheme; the registry env and ~/.switch_env
// always mirror the union of all enabled schemes, so newly started processes
// pick up changes immediately
func (a *App) SetSchemeEnabled(name string, enabled bool) error {
	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	if _, exists := schemes.Schemes[name]; !exists {
		return fmt.Errorf("scheme '%s' not found", name)
	}

	state, err := loadEnabledState()
	if err != nil {
		return err
	}

	// Collect the keys synced before the change, for stale cleanup in the union sync
	prevKeys := collectEntryKeys(state.Enabled)

	index := indexOfEnabled(state.Enabled, name)
	if index < 0 && enabled {
		state.Enabled = append(state.Enabled, enabledEntry{Name: name})
	}
	if index >= 0 && !enabled {
		state.Enabled = append(state.Enabled[:index], state.Enabled[index+1:]...)
	}

	return syncEnabledState(state, prevKeys)
}

// GetEnabledSchemes returns the names of all enabled schemes
func (a *App) GetEnabledSchemes() ([]string, error) {
	state, err := loadEnabledState()
	if err != nil {
		return nil, err
	}

	names := make([]string, 0, len(state.Enabled))
	for _, entry := range state.Enabled {
		names = append(names, entry.Name)
	}

	return names, nil
}

// SetVarEnabled enables or disables a single variable inside a scheme;
// toggling a variable of an enabled scheme resyncs the env at once
func (a *App) SetVarEnabled(scheme, key string, enabled bool) error {
	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	vars, exists := schemes.Schemes[scheme]
	if !exists {
		return fmt.Errorf("scheme '%s' not found", scheme)
	}
	if _, exists := vars[key]; !exists {
		return fmt.Errorf("variable '%s' not found in scheme '%s'", key, scheme)
	}

	disabled, err := loadDisabledVars()
	if err != nil {
		return err
	}

	list := disabled[scheme]
	if !enabled {
		if !containsVar(list, key) {
			disabled[scheme] = append(list, key)
		}
	} else if containsVar(list, key) {
		disabled[scheme] = removeVar(list, key)
	}

	if err := saveDisabledVars(disabled); err != nil {
		return err
	}

	// A disabled scheme's variable toggle only persists, nothing to sync
	return a.ReloadCurrentScheme(scheme)
}

// SaveVar updates a variable's key and value inside a scheme, preserving its
// disabled state; an enabled scheme's registry and shell env resync at once
func (a *App) SaveVar(scheme, oldKey, newKey, value string) error {
	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	vars, exists := schemes.Schemes[scheme]
	if !exists {
		return fmt.Errorf("scheme '%s' not found", scheme)
	}
	if _, exists := vars[oldKey]; !exists {
		return fmt.Errorf("variable '%s' not found in scheme '%s'", oldKey, scheme)
	}

	newKey = strings.TrimSpace(newKey)
	if newKey == "" {
		return fmt.Errorf("variable key cannot be empty")
	}

	// A rename must not collide with another key in the same scheme
	if newKey != oldKey {
		if _, exists := vars[newKey]; exists {
			return fmt.Errorf("variable '%s' already exists in scheme '%s'", newKey, scheme)
		}
	}

	updated := make(SchemeData)
	for key, val := range vars {
		if key == oldKey {
			continue
		}

		updated[key] = val
	}
	updated[newKey] = value
	schemes.Schemes[scheme] = updated
	if err := SaveSchemes(schemes); err != nil {
		return err
	}

	// Carry the disabled flag over to the renamed key
	if newKey != oldKey {
		disabled, err := loadDisabledVars()
		if err != nil {
			return err
		}

		list := disabled[scheme]
		wasDisabled := containsVar(list, oldKey)
		list = removeVar(list, oldKey)
		list = removeVar(list, newKey)
		if wasDisabled {
			list = append(list, newKey)
		}
		disabled[scheme] = list
		if err := saveDisabledVars(disabled); err != nil {
			return err
		}
		if err := migrateHiddenVarKey(scheme, oldKey, newKey); err != nil {
			return err
		}
	}

	// Resync the enabled schemes' union
	return a.ReloadCurrentScheme(scheme)
}

// GetAllDisabledVars returns the disabled variable keys of every scheme
func (a *App) GetAllDisabledVars() (map[string][]string, error) {
	return loadDisabledVars()
}

// loadDisabledVars reads the per-scheme disabled variable keys; a missing file means none
func loadDisabledVars() (map[string][]string, error) {
	filePath, err := GetDisabledVarsFilePath()
	if err != nil {
		return nil, err
	}

	data, err := os.ReadFile(filePath)
	if err != nil {
		if os.IsNotExist(err) {
			return map[string][]string{}, nil
		}
		return nil, err
	}

	var disabled map[string][]string
	if err := json.Unmarshal(data, &disabled); err != nil {
		return nil, err
	}

	if disabled == nil {
		disabled = map[string][]string{}
	}

	return disabled, nil
}

// saveDisabledVars persists the per-scheme disabled variable keys
func saveDisabledVars(disabled map[string][]string) error {
	filePath, err := GetDisabledVarsFilePath()
	if err != nil {
		return err
	}

	data, err := json.Marshal(disabled)
	if err != nil {
		return err
	}

	return os.WriteFile(filePath, data, 0644)
}

// containsVar reports whether the disabled list contains the key
func containsVar(list []string, key string) bool {
	for _, item := range list {
		if item == key {
			return true
		}
	}

	return false
}

// removeVar drops the key from the disabled list
func removeVar(list []string, key string) []string {
	var result []string
	for _, item := range list {
		if item == key {
			continue
		}

		result = append(result, item)
	}

	return result
}

// indexOfEnabled returns the index of a scheme in the enabled list, -1 if absent
func indexOfEnabled(entries []enabledEntry, name string) int {
	for i, entry := range entries {
		if entry.Name == name {
			return i
		}
	}

	return -1
}

// collectEntryKeys unions the synced key records of all enabled entries
func collectEntryKeys(entries []enabledEntry) map[string]bool {
	keys := make(map[string]bool)
	for _, entry := range entries {
		for _, key := range entry.Keys {
			keys[key] = true
		}
	}

	return keys
}

// syncEnabledState applies an enabled-list change: it removes registry keys no
// longer covered, upserts the union of the enabled schemes, refreshes each
// entry's key record and rewrites ~/.switch_env; schemes stack in enable order
// and the later one wins on key conflicts
func syncEnabledState(state *appliedState, prevKeys map[string]bool) error {
	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	disabled, err := loadDisabledVars()
	if err != nil {
		return err
	}

	union := make(SchemeData)
	for _, entry := range state.Enabled {
		for key, value := range schemes.Schemes[entry.Name] {
			// Disabled variables of an enabled scheme are excluded from the env
			if containsVar(disabled[entry.Name], key) {
				continue
			}

			union[key] = value
		}
	}

	for key := range prevKeys {
		if _, exists := union[key]; exists {
			continue
		}

		if err := deleteUserEnvRegistry(key); err != nil {
			return err
		}
	}

	for key, value := range union {
		if err := setUserEnvRegistry(key, value); err != nil {
			return err
		}
	}

	broadcastEnvChange()

	// Refresh each entry's key record for stale cleanup on the next sync
	for i := range state.Enabled {
		entryKeys := make([]string, 0)
		for key := range schemes.Schemes[state.Enabled[i].Name] {
			if containsVar(disabled[state.Enabled[i].Name], key) {
				continue
			}

			entryKeys = append(entryKeys, key)
		}
		state.Enabled[i].Keys = entryKeys
	}
	if err := writeEnabledState(state); err != nil {
		return err
	}

	return writeShellEnv(union)
}

// writeShellEnv writes the enabled schemes' union to ~/.switch_env and makes
// sure ~/.zshrc keeps the source command
func writeShellEnv(unionVars SchemeData) error {
	usr, err := user.Current()
	if err != nil {
		return err
	}

	var newContent strings.Builder
	newContent.WriteString("# SwitchEnvs (enabled schemes union)\n")
	for key, value := range unionVars {
		newContent.WriteString(fmt.Sprintf("export %s=\"%s\"\n", key, value))
	}
	newContent.WriteString("# End SwitchEnvs\n")

	switchEnvPath := filepath.Join(usr.HomeDir, ".switch_env")
	if err := os.WriteFile(switchEnvPath, []byte(newContent.String()), 0644); err != nil {
		return err
	}

	// Append source command to ~/.zshrc if not present
	zshrcPath := filepath.Join(usr.HomeDir, ".zshrc")
	sourceCmd := "source ~/.switch_env"

	zshrcData, err := os.ReadFile(zshrcPath)
	if err != nil && !os.IsNotExist(err) {
		return err
	}

	zshrcContent := string(zshrcData)
	if strings.Contains(zshrcContent, sourceCmd) {
		return nil
	}

	var newZshrc strings.Builder
	newZshrc.WriteString(zshrcContent)
	if !strings.HasSuffix(zshrcContent, "\n") {
		newZshrc.WriteString("\n")
	}
	newZshrc.WriteString("# SwitchEnvs\n")
	newZshrc.WriteString(sourceCmd + "\n")
	return os.WriteFile(zshrcPath, []byte(newZshrc.String()), 0644)
}

// GetSwitchEnvFilePath returns the path to the switch_env file
func GetSwitchEnvFilePath() (string, error) {
	usr, err := user.Current()
	if err != nil {
		return "", err
	}
	return filepath.Join(usr.HomeDir, ".switch_env"), nil
}

// ExportSchemes exports all schemes to JSON string
func (a *App) ExportSchemes() (string, error) {
	schemes, err := LoadSchemes()
	if err != nil {
		return "", err
	}

	data, err := json.MarshalIndent(schemes, "", "  ")
	if err != nil {
		return "", err
	}

	return string(data), nil
}

// ExportScheme exports a single scheme to JSON string
func (a *App) ExportScheme(name string) (string, error) {
	schemes, err := LoadSchemes()
	if err != nil {
		return "", err
	}

	scheme, exists := schemes.Schemes[name]
	if !exists {
		return "", fmt.Errorf("scheme '%s' not found", name)
	}

	// Export only this scheme
	exportData := struct {
		Name string     `json:"name"`
		Vars SchemeData `json:"vars"`
	}{
		Name: name,
		Vars: scheme,
	}

	data, err := json.MarshalIndent(exportData, "", "  ")
	if err != nil {
		return "", err
	}

	return string(data), nil
}

// ImportSchemes imports all schemes from JSON string
func (a *App) ImportSchemes(jsonData string) error {
	var schemes AllSchemes
	if err := json.Unmarshal([]byte(jsonData), &schemes); err != nil {
		return err
	}

	if schemes.Schemes == nil {
		schemes.Schemes = make(map[string]SchemeData)
	}

	return SaveSchemes(&schemes)
}

// ImportSchemeData imports a single scheme from JSON string
func (a *App) ImportSchemeData(jsonData, newName string) error {
	var importData struct {
		Name string     `json:"name"`
		Vars SchemeData `json:"vars"`
	}
	if err := json.Unmarshal([]byte(jsonData), &importData); err != nil {
		return err
	}

	schemes, err := LoadSchemes()
	if err != nil {
		return err
	}

	// Use the provided name, or keep the original name
	schemeName := newName
	if schemeName == "" {
		schemeName = importData.Name
	}

	if schemes.Schemes == nil {
		schemes.Schemes = make(map[string]SchemeData)
	}

	schemes.Schemes[schemeName] = importData.Vars
	return SaveSchemes(schemes)
}

// SaveFileToPath saves the given content to the specified file path
func (a *App) SaveFileToPath(filePath, content string) error {
	return os.WriteFile(filePath, []byte(content), 0644)
}

// ReloadCurrentScheme re-syncs the enabled schemes' union after a scheme's
// variables change; it only takes effect when the scheme is currently enabled
func (a *App) ReloadCurrentScheme(name string) error {
	state, err := loadEnabledState()
	if err != nil {
		return err
	}

	// A disabled scheme's edit must not touch the registry or shell env
	if indexOfEnabled(state.Enabled, name) < 0 {
		return nil
	}

	return syncEnabledState(state, collectEntryKeys(state.Enabled))
}

// Greet returns a greeting for the given name
func (a *App) Greet(name string) string {
	return fmt.Sprintf("Hello %s, It's show time!", name)
}

// DialogOptions represents options for file dialogs
type DialogOptions struct {
	DefaultFilename string
	Title           string
	Filters         []runtime.FileFilter
}

// SaveFileDialog shows a save file dialog and returns the selected path
func (a *App) SaveFileDialog(options DialogOptions) (string, error) {
	dialogOptions := runtime.SaveDialogOptions{
		Title:   options.Title,
		Filters: options.Filters,
	}
	if options.DefaultFilename != "" {
		dialogOptions.DefaultFilename = options.DefaultFilename
	}
	return runtime.SaveFileDialog(a.ctx, dialogOptions)
}
