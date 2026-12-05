// Package pascal runs the desktop building editor on demand. It owns the child
// process and keeps its files apart from separately installed copies of Pascal.
package pascal

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const maxSceneBytes = 16 << 20

var sceneID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
var loopbackClient = &http.Client{
	Transport: &http.Transport{},
	Timeout:   8 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

type Runtime struct {
	root   string
	ctx    context.Context
	cancel context.CancelFunc
	mu     sync.Mutex
	child  *editorProcess
}

type editorProcess struct {
	origin string
	done   chan struct{}
}

type SceneResponse struct {
	Status int    `json:"status"`
	Body   string `json:"body"`
}

func New(root string) *Runtime {
	ctx, cancel := context.WithCancel(context.Background())
	return &Runtime{root: root, ctx: ctx, cancel: cancel}
}

func Available() bool { return supportedPlatform() }

func (r *Runtime) Start() (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if err := r.ctx.Err(); err != nil {
		return "", err
	}
	if r.child != nil {
		select {
		case <-r.child.done:
			r.child = nil
		default:
			return r.child.origin, nil
		}
	}
	node, err := nodeArtifact()
	if err != nil {
		return "", err
	}
	cache := filepath.Join(r.root, "runtime")
	executable, err := prepare(r.ctx, cache, "node-"+nodeVersion, node, false)
	if err != nil {
		return "", fmt.Errorf("prepare the editor engine: %w", err)
	}
	server, err := prepare(r.ctx, cache, "pascal-"+pascalVersion, pascalArtifact, true)
	if err != nil {
		return "", fmt.Errorf("prepare Pascal: %w", err)
	}
	data := filepath.Join(r.root, "projects")
	if err := os.MkdirAll(data, 0o700); err != nil {
		return "", err
	}
	return r.launch(executable, server, data)
}

func (r *Runtime) launch(executable, server, data string) (string, error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	origin := "http://127.0.0.1:" + strconv.Itoa(port)
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		return "", err
	}
	instance := hex.EncodeToString(random)
	logPath := filepath.Join(r.root, "editor.log")
	output, err := os.OpenFile(logPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return "", err
	}
	defer output.Close()

	cmd := exec.CommandContext(r.ctx, executable, server)
	cmd.Dir = filepath.Dir(server)
	cmd.Stdout, cmd.Stderr = output, output
	env := make([]string, 0, len(os.Environ()))
	for _, setting := range os.Environ() {
		key, _, _ := strings.Cut(setting, "=")
		key = strings.ToUpper(key)
		if !strings.HasPrefix(key, "PASCAL_") && !strings.HasPrefix(key, "NEXT_") &&
			!strings.HasPrefix(key, "NODE_") && key != "HOSTNAME" && key != "PORT" {
			env = append(env, setting)
		}
	}
	cmd.Env = append(env, "NODE_ENV=production", "NEXT_TELEMETRY_DISABLED=1",
		"HOSTNAME=127.0.0.1", "PORT="+strconv.Itoa(port), "PASCAL_DATA_DIR="+data,
		"PASCAL_INSTANCE_ID="+instance, "PASCAL_RUNTIME_VERSION="+pascalVersion, "PASCAL_PUBLIC_URL="+origin)
	configureProcess(cmd)
	if err := cmd.Start(); err != nil {
		return "", err
	}
	child := &editorProcess{origin: origin, done: make(chan struct{})}
	go func() {
		_ = cmd.Wait()
		close(child.done)
	}()
	if err := r.waitForEditor(child, instance); err != nil {
		_ = cmd.Process.Kill()
		<-child.done
		return "", fmt.Errorf("%w (details in %s)", err, logPath)
	}
	r.child = child
	return origin, nil
}

func (r *Runtime) waitForEditor(child *editorProcess, instance string) error {
	ctx, cancel := context.WithTimeout(r.ctx, 30*time.Second)
	defer cancel()
	tick := time.NewTicker(150 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-child.done:
			return errors.New("Pascal stopped during startup")
		case <-ctx.Done():
			return fmt.Errorf("Pascal did not become ready: %w", ctx.Err())
		case <-tick.C:
			request, err := http.NewRequestWithContext(ctx, http.MethodGet, child.origin+"/api/health", nil)
			if err != nil {
				return err
			}
			response, err := loopbackClient.Do(request)
			if err != nil {
				continue
			}
			var health struct {
				App        string `json:"app"`
				Version    string `json:"version"`
				InstanceID string `json:"instanceId"`
			}
			err = json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&health)
			response.Body.Close()
			if err == nil && response.StatusCode == http.StatusOK && health.App == "editor" &&
				health.Version == pascalVersion && health.InstanceID == instance {
				return nil
			}
		}
	}
}

func (r *Runtime) ProjectURL(id string) (string, error) {
	if !sceneID.MatchString(id) {
		return "", errors.New("invalid editor project")
	}
	origin, err := r.runningOrigin()
	if err != nil {
		return "", err
	}
	return origin + "/project/" + id, nil
}

func (r *Runtime) runningOrigin() (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.child != nil {
		select {
		case <-r.child.done:
		default:
			return r.child.origin, nil
		}
	}
	return "", errors.New("the building editor is stopped")
}

// Scene makes only the two operations used by the game available to the Wails
// frontend. Pascal's editor frame makes its own same-origin autosave requests.
func (r *Runtime) Scene(id, body string) (SceneResponse, error) {
	method := http.MethodGet
	path := "/api/scenes"
	if id == "" && body != "" && len(body) <= maxSceneBytes {
		method = http.MethodPost
	} else if sceneID.MatchString(id) && body == "" {
		path += "/" + id
	} else {
		return SceneResponse{}, errors.New("invalid editor scene request")
	}
	origin, err := r.runningOrigin()
	if err != nil {
		return SceneResponse{}, err
	}
	req, err := http.NewRequestWithContext(r.ctx, method, origin+path, strings.NewReader(body))
	if err != nil {
		return SceneResponse{}, err
	}
	if method == http.MethodPost {
		req.Header.Set("Content-Type", "application/json")
	}
	response, err := loopbackClient.Do(req)
	if err != nil {
		return SceneResponse{}, err
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, maxSceneBytes+1))
	if err != nil {
		return SceneResponse{}, err
	}
	if len(data) > maxSceneBytes {
		return SceneResponse{}, errors.New("the editor scene is too large")
	}
	return SceneResponse{Status: response.StatusCode, Body: string(data)}, nil
}

func (r *Runtime) Close() {
	r.cancel()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.child != nil {
		<-r.child.done
		r.child = nil
	}
}
