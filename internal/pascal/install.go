package pascal

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const (
	pascalVersion = "1.1.6"
	nodeVersion   = "24.22.2"
	serverEntry   = "apps/editor/server.js"
)

type artifact struct {
	url      string
	digest   string
	maxBytes int64
	entry    string
	tarGzip  bool
}

// The Pascal checksum is published in @pascal-app/cli's runtime-source.json.
// Node checksums come from the release's SHASUMS256.txt.
var pascalArtifact = artifact{
	url:      "https://github.com/pascalorg/editor/releases/download/@pascal-app/cli@1.1.6/pascal-web-runtime-1.1.6.tar.gz",
	digest:   "8e6b348a40fc7d7366fb61a3899679f0811fbecc3881c96e50aa9114f3e9438f",
	maxBytes: 180 << 20,
	entry:    serverEntry,
	tarGzip:  true,
}

func nodeArtifact() (artifact, error) {
	const base = "https://nodejs.org/dist/v" + nodeVersion + "/"
	digests := map[string]string{
		"darwin-arm64":  "aa9549349e47dffaa42dcf95d6e06ade8c4bdafc980979883b88767670df385a",
		"darwin-x64":    "d5e336d588c45be0c37dbd52cc29895593009ca4997a77a1fd02815131ed0e52",
		"linux-arm64":   "95c264150aceb7f3437a29fd6984924f5f8d1511ea3cbd6c508b83f6c555dae2",
		"linux-x64":     "361718c444e49af2ca5a110c83ba6a8901143f23ab285ebbef0341f391f482a9",
		"windows-arm64": "e2d6e75a0bfe4c176316d7c732eb8def9d94570c759eaeab335473a015abb7ea",
		"windows-x64":   "1c331340fa6cac5e4294725959070a143fa0507195a78ad77eed7943f719aac9",
	}
	arch := runtime.GOARCH
	if arch == "amd64" {
		arch = "x64"
	}
	target := runtime.GOOS + "-" + arch
	digest, supported := digests[target]
	if !supported {
		return artifact{}, errors.New("the building editor is unavailable on this platform")
	}
	if runtime.GOOS == "windows" {
		return artifact{url: base + "win-" + arch + "/node.exe", digest: digest, maxBytes: 110 << 20, entry: "node.exe"}, nil
	}
	name := "node-v" + nodeVersion + "-" + target
	return artifact{url: base + name + ".tar.gz", digest: digest, maxBytes: 90 << 20, entry: name + "/bin/node", tarGzip: true}, nil
}

func supportedPlatform() bool {
	_, err := nodeArtifact()
	return err == nil
}

// prepare installs verified files in a staging directory. A cancelled or failed
// download never replaces a working installation or leaves a partially usable one.
func prepare(ctx context.Context, cache, name string, source artifact, runtimeFiles bool) (string, error) {
	destination := filepath.Join(cache, name)
	entry := source.entry
	if !runtimeFiles {
		entry = filepath.Base(entry)
	}
	installed := filepath.Join(destination, entry)
	if info, err := os.Stat(installed); err == nil && info.Mode().IsRegular() {
		return installed, nil
	}
	if err := os.MkdirAll(cache, 0o700); err != nil {
		return "", err
	}
	staging, err := os.MkdirTemp(cache, ".install-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(staging)
	download := filepath.Join(staging, "download")
	if err := downloadArtifact(ctx, source, download); err != nil {
		return "", err
	}
	payload := filepath.Join(staging, "payload")
	if err := os.Mkdir(payload, 0o700); err != nil {
		return "", err
	}
	if source.tarGzip {
		useOnly := source.entry
		if runtimeFiles {
			useOnly = ""
		}
		if err := extractArtifact(ctx, download, payload, useOnly); err != nil {
			return "", err
		}
	} else if err := os.Rename(download, filepath.Join(payload, entry)); err != nil {
		return "", err
	}
	executable := filepath.Join(payload, entry)
	if info, err := os.Stat(executable); err != nil || !info.Mode().IsRegular() {
		return "", errors.New("the verified download is missing its entry point")
	}
	if !runtimeFiles {
		if err := os.Chmod(executable, 0o700); err != nil {
			return "", err
		}
	}
	if err := os.Rename(payload, destination); err != nil {
		// Another CityZen instance may have completed the same installation.
		if info, statErr := os.Stat(installed); statErr != nil || !info.Mode().IsRegular() {
			return "", err
		}
	}
	return installed, nil
}

func downloadArtifact(ctx context.Context, source artifact, destination string) error {
	client := &http.Client{Timeout: 5 * time.Minute}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, source.url, nil)
	if err != nil {
		return err
	}
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK || response.ContentLength > source.maxBytes {
		return fmt.Errorf("editor download failed (HTTP %d)", response.StatusCode)
	}
	file, err := os.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	hash := sha256.New()
	size, copyErr := io.Copy(io.MultiWriter(file, hash), io.LimitReader(response.Body, source.maxBytes+1))
	if err := errors.Join(copyErr, file.Close()); err != nil {
		return err
	}
	if size > source.maxBytes || hex.EncodeToString(hash.Sum(nil)) != source.digest {
		return errors.New("the editor download did not match its release checksum")
	}
	return nil
}

func extractArtifact(ctx context.Context, archive, destination, useOnly string) error {
	file, err := os.Open(archive)
	if err != nil {
		return err
	}
	defer file.Close()
	uncompressed, err := gzip.NewReader(file)
	if err != nil {
		return err
	}
	defer uncompressed.Close()
	tarball := tar.NewReader(io.LimitReader(uncompressed, 768<<20))
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		header, err := tarball.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		name := strings.TrimSuffix(strings.TrimPrefix(header.Name, "./"), "/")
		if name == "" || (useOnly != "" && name != useOnly) {
			continue
		}
		local, err := filepath.Localize(name)
		if err != nil || local == "." {
			return fmt.Errorf("invalid editor archive path %q", name)
		}
		if useOnly != "" {
			local = filepath.Base(local)
		}
		target := filepath.Join(destination, local)
		switch header.Typeflag {
		case tar.TypeDir:
			err = os.MkdirAll(target, 0o700)
		case tar.TypeReg:
			err = unpackFile(tarball, target)
		default:
			return fmt.Errorf("unsupported editor archive entry %q", name)
		}
		if err != nil {
			return err
		}
		if useOnly != "" {
			return nil
		}
	}
}

func unpackFile(reader io.Reader, path string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(file, reader)
	return errors.Join(err, file.Close())
}
