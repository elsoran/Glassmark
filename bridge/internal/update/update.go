// Package update finds newer Glassmark releases on GitHub and installs them
// by running the release's own signed install script.
package update

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// Signer is the principal the release workflow signs SHA256SUMS as.
const Signer = "glassmark-release"

// AllowedSigners is the file, next to the binary, where the install script
// records the release public key. Updates are only run when it verifies.
const AllowedSigners = "allowed_signers"

// CheckEvery limits background checks to one a day.
const CheckEvery = 24 * time.Hour

// Release is a published version newer than the running one.
type Release struct {
	Version string `json:"version"`
	URL     string `json:"url"`
}

func repo() string {
	if r := os.Getenv("GLASSMARK_REPO"); r != "" {
		return r
	}
	return "elsoran/glassmark"
}

// APIURL is GitHub's latest-release endpoint (GLASSMARK_UPDATE_URL overrides it).
func APIURL() string {
	if u := os.Getenv("GLASSMARK_UPDATE_URL"); u != "" {
		return u
	}
	return "https://api.github.com/repos/" + repo() + "/releases/latest"
}

// DownloadBase is where a release's assets live (GLASSMARK_RELEASE_BASE overrides it).
func DownloadBase(version string) string {
	if b := os.Getenv("GLASSMARK_RELEASE_BASE"); b != "" {
		return strings.TrimRight(b, "/")
	}
	return "https://github.com/" + repo() + "/releases/download/v" + version
}

// Disabled reports whether update checks are off: development builds, or
// GLASSMARK_NO_UPDATE_CHECK=1.
func Disabled(current string) bool {
	return os.Getenv("GLASSMARK_NO_UPDATE_CHECK") == "1" || parse(current) == nil
}

// parse reads "1.2.3" or "v1.2.3"; anything else (like "dev") is nil.
func parse(v string) []int {
	parts := strings.Split(strings.TrimPrefix(strings.TrimSpace(v), "v"), ".")
	if len(parts) != 3 {
		return nil
	}
	out := make([]int, 3)
	for i, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return nil
		}
		out[i] = n
	}
	return out
}

// Newer reports whether candidate is a later version than current.
func Newer(current, candidate string) bool {
	a, b := parse(current), parse(candidate)
	if a == nil || b == nil {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return b[i] > a[i]
		}
	}
	return false
}

// Latest asks GitHub for the latest release.
func Latest(ctx context.Context, c *http.Client) (*Release, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", APIURL(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "glassmark")
	resp, err := c.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("release check: %s", resp.Status)
	}
	var body struct {
		TagName string `json:"tag_name"`
		HTMLURL string `json:"html_url"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&body); err != nil {
		return nil, err
	}
	v := strings.TrimPrefix(body.TagName, "v")
	if parse(v) == nil {
		return nil, fmt.Errorf("release check: unexpected tag %q", body.TagName)
	}
	return &Release{Version: v, URL: body.HTMLURL}, nil
}

type cache struct {
	CheckedAt time.Time `json:"checkedAt"`
	Latest    *Release  `json:"latest,omitempty"`
}

// Check returns the newest release if it is newer than current, asking
// GitHub at most once a day and remembering the answer in home.
func Check(ctx context.Context, c *http.Client, home, current string, now time.Time) *Release {
	if Disabled(current) {
		return nil
	}
	path := filepath.Join(home, "update.json")
	var cc cache
	if raw, err := os.ReadFile(path); err == nil && json.Unmarshal(raw, &cc) == nil && now.Sub(cc.CheckedAt) < CheckEvery && now.After(cc.CheckedAt) {
		// fresh enough
	} else {
		rel, err := Latest(ctx, c)
		if err != nil {
			return nil
		}
		cc = cache{CheckedAt: now, Latest: rel}
		if raw, err := json.Marshal(cc); err == nil {
			os.MkdirAll(home, 0o700)
			os.WriteFile(path, raw, 0o600)
		}
	}
	if cc.Latest != nil && Newer(current, cc.Latest.Version) {
		return cc.Latest
	}
	return nil
}

// ScriptName is the install script for this OS.
func ScriptName() string {
	if runtime.GOOS == "windows" {
		return "install.ps1"
	}
	return "install.sh"
}

func fetch(ctx context.Context, c *http.Client, base, name, dir string) (string, error) {
	out := filepath.Join(dir, name)
	src := base + "/" + name
	var r io.ReadCloser
	if strings.HasPrefix(base, "http://") || strings.HasPrefix(base, "https://") {
		req, err := http.NewRequestWithContext(ctx, "GET", src, nil)
		if err != nil {
			return "", err
		}
		req.Header.Set("User-Agent", "glassmark")
		resp, err := c.Do(req)
		if err != nil {
			return "", fmt.Errorf("download %s: %w", name, err)
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			return "", fmt.Errorf("download %s: %s", name, resp.Status)
		}
		r = resp.Body
	} else {
		// A local folder, e.g. a release downloaded with gh.
		f, err := os.Open(filepath.Join(strings.TrimPrefix(base, "file://"), name))
		if err != nil {
			return "", fmt.Errorf("download %s: %w", name, err)
		}
		r = f
	}
	defer r.Close()
	f, err := os.Create(out)
	if err != nil {
		return "", err
	}
	defer f.Close()
	if _, err := io.Copy(f, io.LimitReader(r, 10<<20)); err != nil {
		return "", err
	}
	return out, nil
}

// Verify checks SHA256SUMS against its signature with ssh-keygen and the
// allowed signers file, then checks file's hash against its SHA256SUMS line.
func Verify(ctx context.Context, allowed, sums, sig, name, file string) error {
	if _, err := os.Stat(allowed); err != nil {
		return fmt.Errorf("no release key at %s: run the install script once to update", allowed)
	}
	kg, err := exec.LookPath("ssh-keygen")
	if err != nil {
		return errors.New("ssh-keygen (OpenSSH) is required to verify the release signature")
	}
	in, err := os.Open(sums)
	if err != nil {
		return err
	}
	defer in.Close()
	cmd := exec.CommandContext(ctx, kg, "-Y", "verify", "-f", allowed, "-I", Signer, "-n", "file", "-s", sig)
	cmd.Stdin = in
	var out bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &out
	if err := cmd.Run(); err != nil {
		return errors.New("release signature check failed")
	}
	want, err := sumFor(sums, name)
	if err != nil {
		return err
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	got := sha256.Sum256(raw)
	if hex.EncodeToString(got[:]) != want {
		return fmt.Errorf("checksum mismatch for %s", name)
	}
	return nil
}

func sumFor(sums, name string) (string, error) {
	f, err := os.Open(sums)
	if err != nil {
		return "", err
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) == 2 && strings.TrimPrefix(fields[1], "*") == name {
			return strings.ToLower(fields[0]), nil
		}
	}
	return "", fmt.Errorf("no checksum for %s", name)
}

// Prepare downloads a release's install script into dir and verifies it.
// It returns the script's path.
func Prepare(ctx context.Context, c *http.Client, base, allowed, dir string) (string, error) {
	sums, err := fetch(ctx, c, base, "SHA256SUMS", dir)
	if err != nil {
		return "", err
	}
	sig, err := fetch(ctx, c, base, "SHA256SUMS.sig", dir)
	if err != nil {
		return "", err
	}
	script, err := fetch(ctx, c, base, ScriptName(), dir)
	if err != nil {
		return "", err
	}
	if err := Verify(ctx, allowed, sums, sig, ScriptName(), script); err != nil {
		return "", err
	}
	return script, nil
}

// Command runs a verified install script against the release at base.
func Command(ctx context.Context, script, base string) *exec.Cmd {
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.CommandContext(ctx, "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script)
	} else {
		cmd = exec.CommandContext(ctx, "sh", script)
	}
	cmd.Env = append(os.Environ(), "GLASSMARK_RELEASE_BASE="+base, "GLASSMARK_NO_OPEN=1")
	return cmd
}
