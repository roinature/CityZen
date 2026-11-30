package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestIsWebURL(t *testing.T) {
	for url, want := range map[string]bool{
		"https://registry.opendata.aws/terrain-tiles/": true,
		"http://example.test":                          true,
		"file:///etc/passwd":                           false,
		"cityzen://?world=abcd1234":                    false,
		"javascript:alert(1)":                          false,
		"https:///no-host":                             false,
		"":                                             false,
	} {
		if got := isWebURL(url); got != want {
			t.Errorf("isWebURL(%q) = %v, want %v", url, got, want)
		}
	}
}

func TestLaunchURLIsConsumedOnce(t *testing.T) {
	s := &DesktopService{}
	s.openURL("https://example.test/?world=abcd1234")
	if got := s.ConsumeLaunchURL(); got != "" {
		t.Fatalf("non-cityzen link was kept: %q", got)
	}
	s.openURL("cityzen://?world=abcd1234")
	if got := s.ConsumeLaunchURL(); got != "cityzen://?world=abcd1234" {
		t.Fatalf("ConsumeLaunchURL() = %q", got)
	}
	if got := s.ConsumeLaunchURL(); got != "" {
		t.Fatalf("link delivered twice: %q", got)
	}
}

func TestReadBackup(t *testing.T) {
	dir := t.TempDir()
	write := func(name, content string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}

	if got, err := readBackup(write("ok.json", "{}"), 2); err != nil || got != "{}" {
		t.Errorf("readBackup = %q, %v", got, err)
	}
	for _, path := range []string{write("empty.json", ""), write("big.json", "{ }"), filepath.Join(dir, "missing.json")} {
		if _, err := readBackup(path, 2); err == nil {
			t.Errorf("readBackup(%s) succeeded", filepath.Base(path))
		}
	}
}

func TestQuitGate(t *testing.T) {
	newGate := func() (*quitGate, chan struct{}, chan struct{}) {
		asked, quit := make(chan struct{}, 2), make(chan struct{}, 2)
		g := newQuitGate(func() { asked <- struct{}{} }, func() { quit <- struct{}{} })
		g.timeout = time.Minute
		return g, asked, quit
	}
	wait := func(t *testing.T, c <-chan struct{}) {
		t.Helper()
		select {
		case <-c:
		case <-time.After(time.Second):
			t.Fatal("timed out")
		}
	}

	t.Run("quits at once before the page is ready", func(t *testing.T) {
		g, _, _ := newGate()
		if !g.allow() {
			t.Fatal("quit blocked")
		}
	})

	t.Run("waits for the page to save, asking once", func(t *testing.T) {
		g, asked, quit := newGate()
		g.arm()
		if g.allow() || g.allow() {
			t.Fatal("quit before saving")
		}
		wait(t, asked)
		if len(asked) != 0 || len(quit) != 0 {
			t.Fatal("asked twice or quit early")
		}
		g.confirm()
		g.confirm()
		wait(t, quit)
		if !g.allow() {
			t.Fatal("quit still blocked after saving")
		}
	})

	t.Run("quits anyway if the page never answers", func(t *testing.T) {
		g, _, quit := newGate()
		g.timeout = time.Millisecond
		g.arm()
		g.allow()
		wait(t, quit)
	})
}
