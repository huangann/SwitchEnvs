// @author CodeBuddy (claude-opus-6)
package main

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// GetHiddenVarsFilePath returns the path to the hidden vars JSON file
func GetHiddenVarsFilePath() (string, error) {
	configDir, err := getConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(configDir, "hidden_vars.json"), nil
}

// GetAllHiddenVars returns the masked variable keys of every scheme
func (a *App) GetAllHiddenVars() (map[string][]string, error) {
	return loadHiddenVars()
}

// SetVarHidden masks or reveals a single variable without resyncing the env
func (a *App) SetVarHidden(scheme, key string, hidden bool) error {
	hiddenVars, err := loadHiddenVars()
	if err != nil {
		return err
	}

	list := hiddenVars[scheme]
	if hidden {
		if !containsVar(list, key) {
			hiddenVars[scheme] = append(list, key)
		}
	} else if containsVar(list, key) {
		hiddenVars[scheme] = removeVar(list, key)
	}

	return saveHiddenVars(hiddenVars)
}

// loadHiddenVars reads the per-scheme masked variable keys; a missing file means none
func loadHiddenVars() (map[string][]string, error) {
	filePath, err := GetHiddenVarsFilePath()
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

	var hidden map[string][]string
	if err := json.Unmarshal(data, &hidden); err != nil {
		return nil, err
	}
	if hidden == nil {
		hidden = map[string][]string{}
	}

	return hidden, nil
}

// saveHiddenVars persists the per-scheme masked variable keys
func saveHiddenVars(hidden map[string][]string) error {
	filePath, err := GetHiddenVarsFilePath()
	if err != nil {
		return err
	}

	data, err := json.Marshal(hidden)
	if err != nil {
		return err
	}

	return os.WriteFile(filePath, data, 0644)
}

// migrateHiddenVarKey carries the masked flag over to a renamed key
func migrateHiddenVarKey(scheme, oldKey, newKey string) error {
	hidden, err := loadHiddenVars()
	if err != nil {
		return err
	}

	list := hidden[scheme]
	wasHidden := containsVar(list, oldKey)
	list = removeVar(list, oldKey)
	list = removeVar(list, newKey)
	if wasHidden {
		list = append(list, newKey)
	}
	hidden[scheme] = list

	return saveHiddenVars(hidden)
}

// removeHiddenScheme drops the masked keys of a deleted scheme
func removeHiddenScheme(name string) error {
	hidden, err := loadHiddenVars()
	if err != nil {
		return err
	}
	if _, exists := hidden[name]; !exists {
		return nil
	}

	delete(hidden, name)
	return saveHiddenVars(hidden)
}
