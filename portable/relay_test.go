package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

const testHost = "127.0.0.1:18789"

func request(h http.Handler, path string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("GET", path, nil)
	r.Host = testHost
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestLocalOnly(t *testing.T) {
	files, err := assets()
	if err != nil {
		t.Fatal(err)
	}
	a := newRelay()
	a.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		t.Fatal("unexpected upstream request")
		return nil, nil
	})
	h := handler(testHost, files, a)
	for _, test := range []struct {
		path string
		code int
	}{
		{"/", 200}, {"/codec/wav2flac.wasm", 200}, {"/ride.html", 200}, {"/go.mod", 404},
		{"/api.php", 400}, {"/api.php?action=album&id=123/456", 400},
		{"/api.php?action=albums&url=x", 400}, {"/api.php?action=song&id=1&id=2", 400},
		{"/api.php?action=other", 400}, {"/api.php?action=album&id=1234567890123", 400},
	} {
		if w := request(h, test.path); w.Code != test.code {
			t.Errorf("%s returned %d", test.path, w.Code)
		}
	}
	for _, header := range []string{"Origin", "Host", "Sec-Fetch-Site"} {
		req := httptest.NewRequest("GET", "/api.php?action=songs", nil)
		req.Host = testHost
		switch header {
		case "Host":
			req.Host = "unrelated.invalid"
		case "Origin":
			req.Header.Set(header, "http://127.0.0.1:9999")
		case "Sec-Fetch-Site":
			req.Header.Set(header, "cross-site")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != 403 {
			t.Errorf("foreign %s returned %d", header, w.Code)
		}
	}
}

func TestRelayCache(t *testing.T) {
	a := newRelay()
	h := handler(testHost, nil, a)
	calls := 0
	body := `{"code":0,"data":{"cid":"001","name":"Example"}}`
	a.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		calls++
		if url := r.URL.String(); url != upstream+"/api/album/001/data" && url != upstream+"/api/song/001" {
			t.Errorf("wrong URL %s", url)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	check := func(action string, code int, cache string) {
		t.Helper()
		w := request(h, "/api.php?action="+action+"&id=001")
		if w.Code != code || w.Header().Get("X-Cache") != cache || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s returned %d, %v", action, w.Code, w.Header())
		}
	}
	check("album", 200, "MISS")
	check("album", 200, "HIT")
	if calls != 1 {
		t.Fatal("unnecessary request on cache hit")
	}
	age := func(d time.Duration) {
		key := "/api/album/001/data"
		record := a.cache[key]
		record.at = time.Now().Add(-d)
		a.cache[key] = record
	}
	age(time.Hour)
	body = `{"code":0,"data":{"cid":"002","name":"Wrong album"}}`
	check("album", 200, "STALE")
	age(25 * time.Hour)
	check("album", 502, "")
	body = `{"code":0,"data":{"cid":"001","name":"Example","sourceUrl":"unused"}}`
	check("song", 200, "BYPASS")
	check("song", 200, "BYPASS")
	if len(a.cache) != 1 || calls != 5 {
		t.Fatal("unexpected reuse of a song URL")
	}
}
