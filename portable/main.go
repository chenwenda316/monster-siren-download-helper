package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os/exec"
	"path"
	"runtime"
	"time"
)

//go:embed web.zip
var bundle []byte

// A fixed origin keeps the browser's local settings, directory and download history.
const defaultPort = 18789

var types = map[string]string{
	".html": "text/html; charset=utf-8", ".txt": "text/plain; charset=utf-8",
	".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
	".wasm": "application/wasm", ".svg": "image/svg+xml",
}

func assets() (map[string][]byte, error) {
	z, err := zip.NewReader(bytes.NewReader(bundle), int64(len(bundle)))
	if err != nil {
		return nil, err
	}
	files := make(map[string][]byte)
	for _, entry := range z.File {
		if entry.FileInfo().IsDir() || types[path.Ext(entry.Name)] == "" {
			continue
		}
		r, err := entry.Open()
		if err != nil {
			return nil, err
		}
		data, err := io.ReadAll(r)
		r.Close()
		if err != nil {
			return nil, err
		}
		files["/"+entry.Name] = data
	}
	if len(files["/index.html"]) == 0 {
		return nil, fmt.Errorf("缺少首页，请重新构建")
	}
	return files, nil
}

func handler(host string, files map[string][]byte, api *relay) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		if r.Host != host || r.URL.IsAbs() {
			http.Error(w, "地址无效", http.StatusForbidden)
			return
		}
		p := r.URL.Path
		if p == "/api.php" {
			origin, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
			if (origin != "" && origin != "http://"+host) || (site != "" && site != "same-origin" && site != "none") {
				http.Error(w, "仅供本地页面使用", http.StatusForbidden)
				return
			}
			api.ServeHTTP(w, r)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "仅支持读取", http.StatusMethodNotAllowed)
			return
		}
		if p == "/" {
			p = "/index.html"
		}
		data, exists := files[p]
		if !exists {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", types[path.Ext(p)])
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeContent(w, r, p, time.Time{}, bytes.NewReader(data))
	})
}

func launch(url string) error {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		command = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url)
	case "darwin":
		command = exec.Command("open", url)
	default:
		command = exec.Command("xdg-open", url)
	}
	return command.Run()
}

func main() {
	port := flag.Int("port", defaultPort, "本机端口")
	noBrowser := flag.Bool("no-browser", false, "只启动服务，不打开浏览器")
	flag.Parse()
	if *port < 1 || *port > 65535 {
		log.Fatal("端口范围为 1 到 65535")
	}
	files, err := assets()
	if err != nil {
		log.Fatal(err)
	}
	host := fmt.Sprintf("127.0.0.1:%d", *port)
	listener, err := net.Listen("tcp4", host)
	if err != nil {
		log.Fatalf("无法监听 %s，请检查程序是否已启动，或用 -port 指定其他端口。%v", host, err)
	}
	server := &http.Server{Handler: handler(host, files, newRelay()), ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 10 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	url := "http://" + host + "/"
	fmt.Printf("塞壬唱片下载器 · 便携版\n%s\n使用期间请保持本窗口打开。下载结束后按 Ctrl+C 或关闭窗口退出。\n", url)
	if !*noBrowser {
		go func() {
			if launch(url) != nil {
				log.Print("请在浏览器中打开 ", url)
			}
		}()
	}
	log.Fatal(server.Serve(listener))
}
