// CityZen's desktop app: the peer-to-peer web client in a native webview.
// There is no game server here; the simulation and storage run in the page.
package main

import (
	"embed"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"

	"github.com/roinature/cityzen/internal/pascal"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Built by `wails3 task build` with VITE_DESKTOP=1.
//
//go:embed all:client/dist
var assets embed.FS

func main() {
	dist, err := fs.Sub(assets, "client/dist")
	if err != nil {
		log.Fatal(err)
	}

	desktop := &DesktopService{}
	if config, err := os.UserConfigDir(); err == nil && pascal.Available() {
		desktop.pascal = pascal.New(filepath.Join(config, "CityZen", "Pascal"))
		defer desktop.pascal.Close()
	}
	app := application.New(application.Options{
		Name:        "CityZen",
		Description: "A peer-to-peer city-building game",
		Services: []application.Service{
			application.NewService(desktop),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(dist),
			Middleware: func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					// Pascal uses its own origin. Keep game assets and native bindings in the game window.
					if r.Header.Get("X-Wails-Window-Name") == pascalWindowName {
						http.NotFound(w, r)
						return
					}
					next.ServeHTTP(w, r)
				})
			},
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		ShouldQuit: func() bool { return desktop.quit.allow() },
	})
	desktop.app = app
	desktop.quit = newQuitGate(
		func() { app.Event.Emit(eventBeforeQuit) },
		app.Quit,
	)

	// On macOS the Edit menu is what makes Cmd+C/V/A work in the game's text fields.
	menu := app.NewMenu()
	menu.AddRole(application.AppMenu)
	menu.AddRole(application.EditMenu)
	menu.AddRole(application.ViewMenu)
	menu.AddRole(application.WindowMenu)
	app.Menu.SetApplicationMenu(menu)

	window := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "CityZen",
		Width:            1280,
		Height:           800,
		MinWidth:         900,
		MinHeight:        600,
		BackgroundColour: application.NewRGB(26, 26, 46), // #1a1a2e, so startup does not flash white
		URL:              "/",
	})

	// Closing the window destroys the page, so save through the quit path first.
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if !desktop.quit.allow() {
			event.Cancel()
		}
	})

	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(event *application.ApplicationEvent) {
		desktop.openURL(event.Context().URL())
		window.Focus()
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
