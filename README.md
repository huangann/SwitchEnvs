# SwitchEnvs

A desktop environment variable management tool built with Wails (Go + React/TypeScript). SwitchEnvs lets you manage multiple environment variable schemes, enable any combination of them independently, and sync the resulting variables to the Windows user environment and your shell.

This fork is maintained at [huangann/SwitchEnvs](https://github.com/huangann/SwitchEnvs).

## Screenshot

![SwitchEnvs Screenshot](screenshot.png)

## Features

- **Multiple Environment Schemes**: Create, edit, duplicate, and delete schemes
- **Global Cross-Scheme Search**: Press `Ctrl+F` to toggle the top search bar, search variable keys and values across all schemes with grouped hits, match highlighting, and one-click navigation to the owning scheme
- **Independent Scheme Switching**: Enable or pause each scheme independently; active schemes stack in enable order, with later schemes winning on duplicate keys
- **Per-Variable Enable/Disable**: Pause individual variables inside a scheme without deleting them
- **Editable Keys and Values**: Click either KEY or VALUE to edit; rename a key atomically and keep its disabled state
- **Sensitive Value Protection**: Click the eye icon in the Actions column to mask or reveal a single value (also applies to the edit input)
- **Quick Copy**: Copy a KEY or VALUE directly to the clipboard from any row or search result
- **Copy Variable**: Duplicate a row with a non-colliding `<key>_copy` name to quickly create a similar entry
- **Independent Edit Drafts**: Multiple rows can stay in edit mode at once with unsaved changes highlighted in red; nothing is auto-saved
- **Live Windows Environment Sync**: Writes the enabled union to `HKCU\Environment` and broadcasts `WM_SETTINGCHANGE`, so newly launched processes pick up changes immediately
- **Shell Integration**: Mirrors the enabled union to `~/.switch_env` and keeps `source ~/.switch_env` in `~/.zshrc`
- **Portable Data Storage**: Scheme data is stored beside the executable in `.switchenvs/`
- **Version Display & Auto-Update**: The build date version is shown in the title bar; startup checks GitHub Releases for a newer build and offers one-click download + restart replacement
- **Import/Export**: Share schemes as JSON files
- **Custom Window**: macOS-style frameless window with hover glyphs on the traffic-light controls, maximize/restore, and minimize
- **System Tray (Windows)**: Closing the window hides it to the tray instead of exiting; double-click the tray icon or choose **Show SwitchEnvs** to restore, and **Quit SwitchEnvs** to exit completely. On macOS the window hides to the background on close and can be restored from the Dock.

## Tech Stack

- **Backend**: Go with Wails v2
- **Frontend**: React 18 + TypeScript + Tailwind CSS + Vite
- **Runtime**: Native desktop application (WebView2 on Windows)

## Getting Started

### Prerequisites

- Go 1.23+
- Node.js & npm
- Wails CLI v2

### Installation

```bash
# Install Wails CLI if not already installed
go install github.com/wailsapp/wails/v2/cmd/wails@latest

# Clone and setup
git clone https://github.com/huangann/SwitchEnvs.git
cd SwitchEnvs

# Install frontend dependencies
cd frontend && npm install

# Return to project root
cd ..
```

### Development

Run the application in development mode with hot reload:

```bash
wails dev
```

This starts both the Go backend and the React frontend with automatic rebuilding.

### Building

Build the production version:

```bash
wails build
```

Build for specific platforms:

```bash
# macOS ARM64 (Apple Silicon / M-series) — requires a macOS host
wails build -platform darwin/arm64 -ldflags "-X main.appVersion=$(date +%Y%m%d)"

# Windows AMD64
wails build -platform windows/amd64

# Linux
wails build -platform linux/amd64
```

On Windows, optionally compress the executable with UPX. Place `upx.exe` in `tools/` (or have `upx` in `PATH`), then run (inject the build date as the app version, matching the Release tag):

```bash
PATH="$PWD/tools:$PATH" wails build -platform windows/amd64 -upx -upxflags "--best" -ldflags "-X main.appVersion=$(date +%Y%m%d)"
```

## Usage

### Creating a Scheme

1. Type a name in the **New scheme name...** field in the sidebar and click `+`
2. Click **Add Variable**, or click a KEY/VALUE cell to edit an existing row
3. Press `Enter` or click `✓` to save; click `✖` to discard

### Enabling Schemes and Variables

- Click `▶` / `⏸` next to a scheme to enable or pause it independently; multiple schemes can be active at once
- Click `▶` / `⏸` on a variable row to enable or pause that single variable
- Enabled schemes are applied in order; when two enabled schemes define the same key, the last enabled one wins
- Pausing a scheme or variable removes its keys from the synced environment

### Editing Variables

- Clicking KEY focuses the KEY input; clicking VALUE focuses the VALUE input
- Blurring a row with no changes cancels editing; blurring with changes keeps the row open with a red unsaved warning
- Different rows can be edited simultaneously without blocking each other
- Click the copy icon to duplicate a row with a generated `<key>_copy` name

### Window Controls

- Red: close, yellow: minimize, green: maximize/restore
- Double-click the title bar to toggle maximize/restore

### Exporting/Importing

- Use **Export** to save the selected scheme as a JSON file
- Use **Import** to load a scheme from a JSON file

## File Structure

```
SwitchEnvs/
├── app.go              # Main application logic (Go)
├── main.go             # Application entry point
├── userenv_windows.go  # Windows registry sync and WM_SETTINGCHANGE broadcast
├── userenv_darwin.go   # macOS launchctl setenv/unsetenv session sync
├── userenv_other.go    # No-op stubs for other platforms
├── wails.json          # Wails configuration
├── frontend/           # React frontend
│   ├── src/
│   │   ├── App.tsx     # Main React component
│   │   ├── main.tsx    # React entry point
│   │   ├── style.css   # Global styles
│   │   └── types/      # TypeScript type definitions
│   ├── package.json
│   └── vite.config.ts
└── build/              # Build configurations
```

## Data Storage

| Path | Purpose |
|------|---------|
| `<exe_dir>/.switchenvs/schemes.json` | All saved schemes in JSON format |
| `<exe_dir>/.switchenvs/applied_scheme.json` | Enabled schemes and their synced keys |
| `<exe_dir>/.switchenvs/disabled_vars.json` | Disabled variable keys per scheme |
| `<exe_dir>/.switchenvs/hidden_vars.json` | Masked variable keys per scheme |
| `~/.switch_env` | Shell script with `export KEY="value"` entries for the enabled union |

## Architecture

### Backend (Go)

The Go backend handles:
- Scheme CRUD operations (Save, Get, Delete, Duplicate)
- Computing the union of enabled schemes while skipping disabled variables
- Syncing the union to `HKCU\Environment` and broadcasting `WM_SETTINGCHANGE` on Windows
- Writing the union to `~/.switch_env` and maintaining `source ~/.switch_env` in `~/.zshrc`
- Import/Export functionality

### Frontend (React + TypeScript)

The frontend provides:
- Interactive UI for managing schemes and variables
- Per-row edit drafts and unsaved-change highlighting
- Import/Export dialogs
- Custom window controls (minimize, maximize/restore, close)

## Environment Variables in Windows

SwitchEnvs writes the enabled union to the current user's registry environment (`HKCU\Environment`) and broadcasts `WM_SETTINGCHANGE`. Newly launched applications read the updated values immediately. Already running processes keep the environment snapshot they were started with and must be restarted.

## Environment Variables in macOS

SwitchEnvs exports the enabled union into the current login session via `launchctl setenv` / `launchctl unsetenv`, so newly launched GUI apps and terminals inherit the values immediately. `launchctl` is session-scoped and resets on reboot; `~/.switch_env` (sourced by `~/.zshrc`) provides terminal persistence. Already running processes still need a restart.

## Shell Integration

SwitchEnvs writes the enabled union to `~/.switch_env` and ensures `~/.zshrc` contains `source ~/.switch_env`. To load the variables in an existing terminal:

```bash
source ~/.switch_env
```

Or start a new terminal session.

## License

MIT License
