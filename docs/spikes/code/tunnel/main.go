// Spike: start a loopback HTTP server, publish it with a cloudflared quick tunnel,
// fetch it through the public URL, stop the tunnel and confirm the URL dies.
// Usage: go run ./tunnel <path-to-cloudflared>
package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

var urlRe = regexp.MustCompile(`https://[a-z0-9-]+\.trycloudflare\.com`)

func main() {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	must(err)
	port := ln.Addr().(*net.TCPAddr).Port
	go http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/slow" {
			time.Sleep(45 * time.Second)
		}
		w.Header().Set("Content-Type", "text/markdown")
		fmt.Fprintf(w, "# ok %s origin=%q\n", r.URL.Path, r.Header.Get("Origin"))
	}))

	t0 := time.Now()
	cmd := exec.Command(os.Args[1], "tunnel", "--no-autoupdate", "--url", fmt.Sprintf("http://127.0.0.1:%d", port))
	stderr, _ := cmd.StderrPipe()
	must(cmd.Start())
	found := make(chan string, 1)
	go func() {
		sc := bufio.NewScanner(stderr)
		for sc.Scan() {
			if u := urlRe.FindString(sc.Text()); u != "" {
				select {
				case found <- u:
				default:
				}
			}
		}
	}()
	var pub string
	select {
	case pub = <-found:
	case <-time.After(60 * time.Second):
		fmt.Println("no URL within 60s")
		os.Exit(1)
	}
	fmt.Printf("url printed after %s\n", time.Since(t0).Round(time.Millisecond))

	// DNS for the new hostname can take a moment. Probing through the system
	// resolver too early caches NXDOMAIN on macOS, so probe via a direct
	// resolver first and only then use the system resolver.
	host := strings.TrimPrefix(pub, "https://")
	direct := &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "udp", "1.1.1.1:53")
	}}
	var ips []string
	for i := 0; i < 60; i++ {
		// Prefer IPv4: some networks have no IPv6 route.
		var addrs []net.IP
		if addrs, err = direct.LookupIP(context.Background(), "ip4", host); err == nil && len(addrs) > 0 {
			ips = []string{addrs[0].String()}
			break
		}
		time.Sleep(time.Second)
	}
	fmt.Printf("direct DNS after %s: %v %v\n", time.Since(t0).Round(time.Millisecond), ips, err)
	pinned := &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, net.JoinHostPort(ips[0], "443"))
	}}}
	for i := 0; i < 30; i++ {
		resp, err := pinned.Get(pub + "/s/test/")
		if err == nil {
			resp.Body.Close()
			if resp.StatusCode == 200 {
				break
			}
		}
		time.Sleep(time.Second)
	}
	fmt.Printf("pinned probe ok after %s\n", time.Since(t0).Round(time.Millisecond))
	var body string
	for i := 0; i < 60; i++ {
		resp, err := http.Get(pub + "/s/test/")
		if err == nil {
			b, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if resp.StatusCode == 200 {
				body = string(b)
				break
			}
		}
		time.Sleep(time.Second)
	}
	fmt.Printf("reachable after %s: %q\n", time.Since(t0).Round(time.Millisecond), body)

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", pub+"/slow", nil)
	ts := time.Now()
	resp, err := http.DefaultClient.Do(req)
	if err == nil {
		resp.Body.Close()
		fmt.Printf("45s long-poll: status %d after %s\n", resp.StatusCode, time.Since(ts).Round(time.Second))
	} else {
		fmt.Printf("45s long-poll failed: %v\n", err)
	}

	_ = cmd.Process.Kill()
	_ = cmd.Wait()
	time.Sleep(3 * time.Second)
	resp, err = http.Get(pub + "/s/test/")
	if err != nil {
		fmt.Printf("after stop: error %v\n", err)
	} else {
		fmt.Printf("after stop: status %d\n", resp.StatusCode)
		resp.Body.Close()
	}
	fmt.Println("PUBLIC_URL_WAS", pub)
}

func must(err error) {
	if err != nil {
		panic(err)
	}
}
