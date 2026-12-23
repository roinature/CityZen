package main

import (
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/roinature/cityzen/internal/pascal"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Events the page listens for; see client/src/desktop/nativeBridge.ts.
const (
	eventOpenURL      = "cityzen:open-url"
	eventBeforeQuit   = "cityzen:before-quit"
	eventPascalClosed = "cityzen:pascal-closed"
)

const (
	urlScheme        = "cityzen:"
	pascalWindowName = "building-design"
	maxBackupBytes   = 256 << 20
)

// DesktopService is what the page can ask of the operating system. Its exported
// methods are callable from JavaScript as main.DesktopService.<Method>.
type DesktopService struct {
	app       *application.App
	quit      *quitGate
	pascal    *pascal.Runtime
	pascalURL string // accessed on the GUI thread

	mu        sync.Mutex
	launchURL string
}

func addBackupFilter(add func(displayName, pattern string)) {
	add("CityZen Backup (*.json)", "*.json")
}

// SaveBackup asks where to save a backup and writes it. It returns false if the
// player cancelled.
func (s *DesktopService) SaveBackup(defaultFilename string, content string) (bool, error) {
	dialog := s.app.Dialog.SaveFile().SetFilename(filepath.Base(defaultFilename))
	addBackupFilter(func(name, pattern string) { dialog.AddFilter(name, pattern) })
	path, err := dialog.PromptForSingleSelection()
	if err != nil || path == "" {
		return false, err
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return false, fmt.Errorf("save backup: %w", err)
	}
	return true, nil
}

// OpenBackup asks for a backup file and returns its contents, or "" if the
// player cancelled.
func (s *DesktopService) OpenBackup() (string, error) {
	dialog := s.app.Dialog.OpenFile()
	addBackupFilter(func(name, pattern string) { dialog.AddFilter(name, pattern) })
	path, err := dialog.PromptForSingleSelection()
	if err != nil || path == "" {
		return "", err
	}
	return readBackup(path, maxBackupBytes)
}

func addCartFilter(add func(displayName, pattern string)) {
	add("CityZen Cart (*.png)", "*.png")
}

// SaveCart asks where to save a cart, a PNG picture with towns in it, and writes
// it. It returns false if the player cancelled.
func (s *DesktopService) SaveCart(defaultFilename string, content []byte) (bool, error) {
	dialog := s.app.Dialog.SaveFile().SetFilename(filepath.Base(defaultFilename))
	addCartFilter(func(name, pattern string) { dialog.AddFilter(name, pattern) })
	path, err := dialog.PromptForSingleSelection()
	if err != nil || path == "" {
		return false, err
	}
	if err := os.WriteFile(path, content, 0o644); err != nil {
		return false, fmt.Errorf("save cart: %w", err)
	}
	return true, nil
}

// OpenCart asks for a cart and returns its contents, or nothing if the player
// cancelled.
func (s *DesktopService) OpenCart() ([]byte, error) {
	dialog := s.app.Dialog.OpenFile()
	addCartFilter(func(name, pattern string) { dialog.AddFilter(name, pattern) })
	path, err := dialog.PromptForSingleSelection()
	if err != nil || path == "" {
		return nil, err
	}
	content, err := readBackup(path, maxBackupBytes)
	return []byte(content), err
}

func readBackup(path string, limit int64) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", fmt.Errorf("open backup: %w", err)
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	switch {
	case err != nil:
		return "", fmt.Errorf("read backup: %w", err)
	case len(data) == 0:
		// "" means cancelled, so an empty file has to be an error.
		return "", errors.New("backup file is empty")
	case int64(len(data)) > limit:
		return "", errors.New("backup file is too large")
	}
	return string(data), nil
}

// OpenExternalURL opens a web page in the player's browser.
func (s *DesktopService) OpenExternalURL(rawURL string) error {
	if !isWebURL(rawURL) {
		return fmt.Errorf("refusing to open %q: only http and https links are allowed", rawURL)
	}
	return s.app.Browser.OpenURL(rawURL)
}

func isWebURL(rawURL string) bool {
	parsed, err := url.Parse(rawURL)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != ""
}

// openURL holds a cityzen:// link until the page takes it, because the link
// that launches the app arrives before the page exists.
func (s *DesktopService) openURL(rawURL string) {
	if !strings.HasPrefix(strings.ToLower(rawURL), urlScheme) {
		return
	}
	s.mu.Lock()
	s.launchURL = rawURL
	s.mu.Unlock()
	if s.app != nil {
		s.app.Event.Emit(eventOpenURL)
	}
}

// ConsumeLaunchURL returns the pending cityzen:// link, if any, exactly once.
func (s *DesktopService) ConsumeLaunchURL() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	pending := s.launchURL
	s.launchURL = ""
	return pending
}

// FrontendReady tells the app that the page will answer the before-quit event.
func (s *DesktopService) FrontendReady() {
	s.quit.arm()
}

// ConfirmQuit tells the app that the page has finished saving.
func (s *DesktopService) ConfirmQuit() {
	s.quit.confirm()
}

// StartPascalEditor prepares and starts CityZen's private editor, returning its frame origin.
func (s *DesktopService) StartPascalEditor() (string, error) {
	if s.pascal == nil {
		return "", errors.New("the building editor is unavailable on this system")
	}
	return s.pascal.Start()
}

// PascalScene requests a scene or creates one in the managed editor.
func (s *DesktopService) PascalScene(id, content string) (pascal.SceneResponse, error) {
	if s.pascal == nil {
		return pascal.SceneResponse{}, errors.New("the building editor is unavailable on this system")
	}
	return s.pascal.Scene(id, content)
}

// OpenPascalProject opens a CityZen window. The editor must load as a top-level
// page because WKWebView can block HTTP iframes inside the game's wails:// page.
func (s *DesktopService) OpenPascalProject(id string) error {
	if s.pascal == nil {
		return errors.New("the building editor is unavailable on this system")
	}
	url, err := s.pascal.ProjectURL(id)
	if err != nil {
		return err
	}
	application.InvokeSync(func() {
		if window, exists := s.app.Window.GetByName(pascalWindowName); exists {
			if url != s.pascalURL {
				window.SetURL(url)
				s.pascalURL = url
			}
			window.Show()
			window.Focus()
			return
		}
		s.pascalURL = url
		window := s.app.Window.NewWithOptions(application.WebviewWindowOptions{
			Name: pascalWindowName, Title: "Building Design — CityZen", URL: url,
			Width: 1280, Height: 850, MinWidth: 780, MinHeight: 550,
		})
		window.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) {
			s.app.Event.Emit(eventPascalClosed)
		})
		window.Focus()
	})
	return nil
}

func (s *DesktopService) ServiceShutdown() error {
	if s.pascal != nil {
		s.pascal.Close()
	}
	return nil
}
