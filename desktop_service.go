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

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Events the page listens for; see client/src/desktop/nativeBridge.ts.
const (
	eventOpenURL    = "cityzen:open-url"
	eventBeforeQuit = "cityzen:before-quit"
)

const (
	urlScheme      = "cityzen:"
	maxBackupBytes = 256 << 20
)

// DesktopService is what the page can ask of the operating system. Its exported
// methods are callable from JavaScript as main.DesktopService.<Method>.
type DesktopService struct {
	app  *application.App
	quit *quitGate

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
