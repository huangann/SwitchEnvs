// @author CodeBuddy (claude-opus-6)
package main

import (
	"github.com/energye/systray"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// startTray registers the system tray icon and menu; it blocks until systray.Quit
func (a *App) startTray() {
	systray.Run(a.onTrayReady, nil)
}

func (a *App) onTrayReady() {
	systray.SetIcon(trayIconBytes)
	systray.SetTooltip("SwitchEnvs")

	show := systray.AddMenuItem("Show SwitchEnvs", "Restore the main window")
	show.Click(func() { runtime.WindowShow(a.ctx) })

	systray.AddSeparator()

	quit := systray.AddMenuItem("Quit SwitchEnvs", "Exit SwitchEnvs completely")
	quit.Click(func() {
		a.exiting.Store(true)
		systray.Quit()
		runtime.Quit(a.ctx)
	})

	systray.SetOnDClick(func(systray.IMenu) { runtime.WindowShow(a.ctx) })
}
