// Package webui serves an embedded interface on this computer only and opens
// it as a window. Nothing listens on the network.
package webui

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type App struct {
	Name       string
	Files      fs.FS
	ProfileDir string // browser profile, kept off the host's own browser history
	Busy       func() bool
	OnExit     func()

	mux    *http.ServeMux
	token  string
	addr   string
	beat   atomic.Int64
	once   sync.Once
	closed chan struct{}
}

func New(name string, files fs.FS, profile string) *App {
	b := make([]byte, 24)
	rand.Read(b)
	return &App{Name: name, Files: files, ProfileDir: profile, mux: http.NewServeMux(), token: hex.EncodeToString(b), closed: make(chan struct{})}
}

// API registers a JSON endpoint. All of them need the session token.
func (a *App) API(path string, h func(r *http.Request) (any, error)) {
	a.mux.HandleFunc("/api/"+path, func(w http.ResponseWriter, r *http.Request) {
		v, err := h(r)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}
		if v == nil {
			v = map[string]bool{"ok": true}
		}
		json.NewEncoder(w).Encode(v)
	})
}

func (a *App) Raw(path string, h http.HandlerFunc) { a.mux.HandleFunc("/api/"+path, h) }

func Body(r *http.Request, v any) error {
	if r.Method != http.MethodPost {
		return fmt.Errorf("this action needs a POST request")
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(v); err != nil {
		return fmt.Errorf("the request could not be read")
	}
	return nil
}

func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
	if r.Host != a.addr {
		http.Error(w, "wrong host", http.StatusForbidden)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/") {
		t := r.Header.Get("X-Token")
		if t == "" {
			t = r.URL.Query().Get("t") // file downloads
		}
		if subtle.ConstantTimeCompare([]byte(t), []byte(a.token)) != 1 {
			http.Error(w, "no access", http.StatusForbidden)
			return
		}
		a.beat.Store(time.Now().Unix())
		a.mux.ServeHTTP(w, r)
		return
	}
	http.FileServerFS(a.Files).ServeHTTP(w, r)
}

func (a *App) URL() string { return "http://" + a.addr + "/#" + a.token }

func (a *App) Quit() { a.once.Do(func() { close(a.closed) }) }

func (a *App) Run() error {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	a.addr = ln.Addr().String()
	a.API("quit", func(r *http.Request) (any, error) {
		time.AfterFunc(300*time.Millisecond, a.Quit)
		return nil, nil
	})
	a.API("beat", func(r *http.Request) (any, error) { return nil, nil })
	srv := &http.Server{Handler: a, ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	a.beat.Store(time.Now().Unix())
	if os.Getenv("KARVSTOCK_NO_WINDOW") != "" {
		fmt.Println(a.URL())
	} else if err := a.open(); err != nil {
		notify(a.Name, "Could not open a browser window. Open this address in a browser on this computer:\n\n"+a.URL())
	}
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
loop:
	for {
		select {
		case <-a.closed:
			break loop
		case <-tick.C:
			// The window sends a beat every 20 s. Browsers slow hidden pages to
			// one timer a minute, so wait well past that before stopping.
			if time.Now().Unix()-a.beat.Load() > 240 && (a.Busy == nil || !a.Busy()) {
				break loop
			}
		}
	}
	srv.Close()
	if a.OnExit != nil {
		a.OnExit()
	}
	return nil
}

func (a *App) open() error {
	u := a.URL()
	for _, b := range browsers() {
		p := b
		if !filepath.IsAbs(b) {
			q, err := exec.LookPath(b)
			if err != nil {
				continue
			}
			p = q
		} else if _, err := os.Stat(b); err != nil {
			continue
		}
		args := []string{"--app=" + u, "--window-size=1280,860", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-default-apps", "--metrics-recording-only",
			// The window can reach this program and nothing else.
			"--proxy-server=127.0.0.1:9", "--proxy-bypass-list=127.0.0.1", "--disable-save-password-bubble"}
		if a.ProfileDir != "" {
			if os.MkdirAll(a.ProfileDir, 0o700) == nil {
				args = append(args, "--user-data-dir="+a.ProfileDir)
				// Keep the browser from offering to store the passphrase.
				pref := filepath.Join(a.ProfileDir, "Default", "Preferences")
				if _, err := os.Stat(pref); err != nil && os.MkdirAll(filepath.Dir(pref), 0o700) == nil {
					os.WriteFile(pref, []byte(`{"credentials_enable_service":false,"profile":{"password_manager_enabled":false},"autofill":{"profile_enabled":false,"credit_card_enabled":false}}`), 0o600)
				}
			}
		}
		if runtime.GOOS == "linux" && os.Geteuid() == 0 {
			args = append(args, "--no-sandbox")
		}
		c := exec.Command(p, args...)
		if c.Start() == nil {
			go c.Wait()
			return nil
		}
	}
	return openDefault(u)
}

func browsers() []string {
	switch runtime.GOOS {
	case "windows":
		var out []string
		for _, e := range []string{"ProgramFiles(x86)", "ProgramFiles", "ProgramW6432", "LocalAppData"} {
			if d := os.Getenv(e); d != "" {
				out = append(out, filepath.Join(d, `Microsoft\Edge\Application\msedge.exe`), filepath.Join(d, `Google\Chrome\Application\chrome.exe`))
			}
		}
		return out
	case "darwin":
		return []string{"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"}
	}
	return []string{"google-chrome", "chromium", "chromium-browser", "microsoft-edge"}
}
