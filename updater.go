// @author CodeBuddy (claude-opus-6)
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const (
	updateRepo   = "huangann/SwitchEnvs"
	updateAsset  = "SwitchEnvs.exe"
	apiLatestURL = "https://api.github.com/repos/" + updateRepo + "/releases/latest"
	proxyPrefix  = "https://gh-proxy.com/"
)

type updateInfo struct {
	Version     string `json:"version"`
	DownloadURL string `json:"downloadUrl"`
	HTMLURL     string `json:"htmlUrl"`
	Size        int64  `json:"size"`
	Available   bool   `json:"available"`
}

type githubRelease struct {
	TagName string `json:"tag_name"`
	HTMLURL string `json:"html_url"`
	Assets  []struct {
		Name               string `json:"name"`
		BrowserDownloadURL string `json:"browser_download_url"`
		Size               int64  `json:"size"`
	} `json:"assets"`
}

func httpGet(url string, timeout time.Duration) ([]byte, error) {
	client := &http.Client{Timeout: timeout}
	resp, err := client.Get(url)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d for %s", resp.StatusCode, url)
	}

	return io.ReadAll(resp.Body)
}

func isNewerVersion(latest, current string) bool {
	latest = strings.TrimPrefix(latest, "v")
	current = strings.TrimPrefix(current, "v")
	if current == "" || current == "dev" {
		return false
	}

	lv, err1 := strconv.ParseInt(latest, 10, 64)
	cv, err2 := strconv.ParseInt(current, 10, 64)
	if err1 != nil || err2 != nil {
		return latest != current
	}

	return lv > cv
}

// CheckUpdate queries the latest GitHub release and compares it with the running version
func (a *App) CheckUpdate() (*updateInfo, error) {
	body, err := httpGet(apiLatestURL, 8*time.Second)
	if err != nil {
		body, err = httpGet(proxyPrefix+apiLatestURL, 8*time.Second)
	}
	if err != nil {
		return nil, err
	}

	var release githubRelease
	if err := json.Unmarshal(body, &release); err != nil {
		return nil, err
	}

	info := &updateInfo{
		Version: strings.TrimPrefix(release.TagName, "v"),
		HTMLURL: release.HTMLURL,
	}
	for _, asset := range release.Assets {
		if asset.Name == updateAsset {
			info.DownloadURL = asset.BrowserDownloadURL
			info.Size = asset.Size
			break
		}
	}
	if info.DownloadURL == "" {
		return nil, fmt.Errorf("release %s has no %s asset", release.TagName, updateAsset)
	}

	info.Available = isNewerVersion(info.Version, a.Version)
	return info, nil
}

// DownloadUpdate fetches the latest release executable into the portable data dir
func (a *App) DownloadUpdate(downloadURL string) error {
	body, err := httpGet(downloadURL, 60*time.Second)
	if err != nil {
		body, err = httpGet(proxyPrefix+downloadURL, 60*time.Second)
	}
	if err != nil {
		return err
	}
	if len(body) < 1024*1024 {
		return fmt.Errorf("downloaded file too small: %d bytes", len(body))
	}

	configDir, err := getConfigDir()
	if err != nil {
		return err
	}

	return os.WriteFile(filepath.Join(configDir, "SwitchEnvs.exe.update"), body, 0755)
}

// ApplyUpdate spawns a helper that replaces the running exe after exit and restarts it
func (a *App) ApplyUpdate() error {
	if runtime.GOOS != "windows" {
		return fmt.Errorf("auto-update is Windows-only")
	}

	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	configDir, err := getConfigDir()
	if err != nil {
		return err
	}
	updatePath := filepath.Join(configDir, "SwitchEnvs.exe.update")
	if _, err := os.Stat(updatePath); err != nil {
		return err
	}

	scriptPath := filepath.Join(configDir, "apply_update.bat")
	script := fmt.Sprintf(`@echo off
setlocal
set "PID=%d"
set "EXE=%s"
set "NEW=%s"
:wait
tasklist /FI "PID eq %%PID%%" /NH | findstr /I "%%PID%%" >nul
if errorlevel 1 goto replace
timeout /T 1 /NUL >nul
goto wait
:replace
move /Y "%%EXE%%" "%%EXE%%.bak" >nul
move /Y "%%NEW%%" "%%EXE%%" >nul
start "" "%%EXE%%"
`, os.Getpid(), exePath, updatePath)
	if err := os.WriteFile(scriptPath, []byte(script), 0644); err != nil {
		return err
	}

	return exec.Command("cmd.exe", "/C", scriptPath).Start()
}
