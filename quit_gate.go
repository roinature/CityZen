package main

import (
	"sync"
	"time"
)

// A frozen page must not make the app impossible to quit.
const quitSaveTimeout = 3 * time.Second

// quitGate delays quitting until the page has saved. Quitting a native app does
// not fire the browser's pagehide event, which the web build saves on.
type quitGate struct {
	askToSave func()
	quit      func()
	timeout   time.Duration

	mu     sync.Mutex
	armed  bool
	saved  bool
	waiter chan struct{} // non-nil while a save is in progress
}

func newQuitGate(askToSave, quit func()) *quitGate {
	return &quitGate{askToSave: askToSave, quit: quit, timeout: quitSaveTimeout}
}

// arm records that a page is running which can be asked to save.
func (g *quitGate) arm() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.armed = true
}

// allow reports whether the app may quit now. If it may not, it starts a save
// and calls quit once that finishes or times out.
func (g *quitGate) allow() bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.armed || g.saved {
		return true
	}
	if g.waiter == nil {
		g.waiter = make(chan struct{})
		// Off this goroutine: the caller is blocking the UI thread the page needs.
		go g.save(g.waiter)
	}
	return false
}

func (g *quitGate) save(done <-chan struct{}) {
	g.askToSave()
	select {
	case <-done:
	case <-time.After(g.timeout):
	}
	g.mu.Lock()
	g.saved = true
	g.waiter = nil
	g.mu.Unlock()
	g.quit()
}

// confirm ends the wait for the save in progress, if there is one.
func (g *quitGate) confirm() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.waiter != nil {
		select {
		case <-g.waiter:
		default:
			close(g.waiter)
		}
	}
}
