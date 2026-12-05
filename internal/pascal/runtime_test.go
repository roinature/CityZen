package pascal

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestVerifiedDownloadAndExtraction(t *testing.T) {
	path := filepath.Join(t.TempDir(), "archive")
	data := "pascal fixture"
	digest := sha256.Sum256([]byte(data))
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		io.WriteString(w, data)
	}))
	defer server.Close()

	source := artifact{url: server.URL, digest: hex.EncodeToString(digest[:]), maxBytes: 1024}
	if err := downloadArtifact(context.Background(), source, path); err != nil {
		t.Fatal(err)
	}
	source.digest = strings.Repeat("0", 64)
	if err := downloadArtifact(context.Background(), source, path+"-bad"); err == nil {
		t.Fatal("accepted data with an invalid checksum")
	}
}

func TestExtractionRejectsEscapingPaths(t *testing.T) {
	root := t.TempDir()
	archive := filepath.Join(root, "runtime.tar.gz")
	file, err := os.Create(archive)
	if err != nil {
		t.Fatal(err)
	}
	gzipWriter := gzip.NewWriter(file)
	writer := tar.NewWriter(gzipWriter)
	if err := writer.WriteHeader(&tar.Header{Name: "../escape.js", Typeflag: tar.TypeReg, Size: 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := writer.Write([]byte{'x'}); err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(writer.Close(), gzipWriter.Close(), file.Close()); err != nil {
		t.Fatal(err)
	}
	if err := extractArtifact(context.Background(), archive, filepath.Join(root, "payload"), ""); err == nil {
		t.Fatal("accepted an unsafe archive path")
	}
	if _, err := os.Stat(filepath.Join(root, "escape.js")); !os.IsNotExist(err) {
		t.Fatalf("unexpected extraction outside the payload: %v", err)
	}
}

func TestManagedEditor(t *testing.T) {
	if os.Getenv("CITYZEN_TEST_PASCAL") != "1" {
		t.Skip("set CITYZEN_TEST_PASCAL=1 to download and run the release runtime")
	}
	root := t.TempDir()
	first := New(root)
	defer first.Close()
	origin, err := first.Start()
	if err != nil {
		if log, readErr := os.ReadFile(filepath.Join(root, "editor.log")); readErr == nil {
			t.Log(string(log))
		}
		t.Fatal(err)
	}
	if again, err := first.Start(); err != nil || again != origin {
		t.Fatalf("second start = %q, %v, want %q", again, err, origin)
	}

	graph, err := os.ReadFile("../../client/src/world/explore/plans/juniper-court.json")
	if err != nil {
		t.Fatal(err)
	}
	const id = "juniper-court-managed-test"
	body := `{"id":"` + id + `","name":"Juniper Court","graph":` + string(graph) + `}`
	created, err := first.Scene("", body)
	if err != nil || created.Status != http.StatusCreated {
		t.Fatalf("create: %+v, %v", created, err)
	}
	frame, err := http.Get(origin + "/project/" + id)
	if err != nil {
		t.Fatal(err)
	}
	html, err := io.ReadAll(frame.Body)
	frame.Body.Close()
	if err != nil || frame.StatusCode != http.StatusOK || !strings.Contains(string(html), "Juniper Court") {
		t.Fatalf("editor frame HTTP %d: %v", frame.StatusCode, err)
	}

	first.Close()
	if res, err := loopbackClient.Get(origin + "/api/health"); err == nil {
		res.Body.Close()
		t.Fatal("editor is still running after CityZen closed it")
	}

	second := New(root)
	defer second.Close()
	if _, err := second.Start(); err != nil {
		t.Fatal(err)
	}
	saved, err := second.Scene(id, "")
	if err != nil || saved.Status != http.StatusOK {
		t.Fatalf("restore: HTTP %d, %v", saved.Status, err)
	}
	var revision struct {
		Name      string `json:"name"`
		NodeCount int    `json:"nodeCount"`
	}
	if err := json.Unmarshal([]byte(saved.Body), &revision); err != nil || revision.Name != "Juniper Court" || revision.NodeCount < 100 {
		t.Fatalf("invalid restored revision: %+v, %v", revision, err)
	}
}
