package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sync"
	"time"
)

const (
	upstream  = "https://monster-siren.hypergryph.com"
	fresh     = 10 * time.Minute
	stale     = 24 * time.Hour
	maxBody   = 4 << 20
	cacheSize = 16 << 20
)

var numericID = regexp.MustCompile("^[0-9]{1,12}$")

// Keep the same five actions and opaque numeric IDs as php-relay/api.php.
func route(query url.Values) (string, string, string) {
	for k, v := range query {
		if (k != "action" && k != "id") || len(v) != 1 {
			return "", "", ""
		}
	}
	action, id := query.Get("action"), query.Get("id")
	if id == "" && (action == "songs" || action == "albums") {
		return "/api/" + action, action, id
	}
	if numericID.MatchString(id) {
		switch action {
		case "song":
			return "/api/song/" + id, action, id
		case "album":
			return "/api/album/" + id + "/data", action, id
		case "detail":
			return "/api/album/" + id + "/detail", action, id
		}
	}
	return "", "", ""
}

func valid(body []byte, action, id string) bool {
	var envelope struct {
		Code *int
		Data json.RawMessage
	}
	if json.Unmarshal(body, &envelope) != nil || envelope.Code == nil || *envelope.Code != 0 {
		return false
	}
	type entry struct{ CID string }
	if action == "albums" {
		var items []entry
		return json.Unmarshal(envelope.Data, &items) == nil && len(items) > 0 && items[0].CID != ""
	}
	var data struct {
		CID, Name, SourceURL string
		List, Songs          []entry
	}
	if json.Unmarshal(envelope.Data, &data) != nil {
		return false
	}
	if action == "songs" {
		return len(data.List) > 0 && data.List[0].CID != ""
	}
	return data.CID == id && data.Name != "" && (action != "detail" || data.Songs != nil) && (action != "song" || data.SourceURL != "")
}

type cached struct {
	body []byte
	at   time.Time
}

type relay struct {
	client *http.Client
	mu     sync.Mutex
	cache  map[string]cached
	size   int
	// Limit parallel upstream fetches and coalesce requests for the same key.
	locks [16]sync.Mutex
}

func newRelay() *relay {
	return &relay{
		client: &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		cache:  make(map[string]cached),
	}
}

func (a *relay) load(ctx context.Context, path, action, id string) []byte {
	req, err := http.NewRequestWithContext(ctx, "GET", upstream+path, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "MSMD/4.0")
	resp, err := a.client.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.ContentLength > maxBody {
		return nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
	if err != nil || len(body) > maxBody || !valid(body, action, id) {
		return nil
	}
	return body
}

func (a *relay) store(path string, body []byte) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.size -= len(a.cache[path].body)
	delete(a.cache, path)
	for len(a.cache) >= 512 || a.size+len(body) > cacheSize {
		var oldest string
		for k, v := range a.cache {
			if oldest == "" || v.at.Before(a.cache[oldest].at) {
				oldest = k
			}
		}
		a.size -= len(a.cache[oldest].body)
		delete(a.cache, oldest)
	}
	a.cache[path] = cached{body, time.Now()}
	a.size += len(body)
}

func (a *relay) get(ctx context.Context, path, action, id string) ([]byte, string) {
	// Signed media addresses must never enter this cache.
	if action == "song" {
		return a.load(ctx, path, action, id), "BYPASS"
	}
	var key uint32
	for i := range path {
		key = key*31 + uint32(path[i])
	}
	lock := &a.locks[key%uint32(len(a.locks))]
	lock.Lock()
	defer lock.Unlock()
	if ctx.Err() != nil {
		return nil, ""
	}
	a.mu.Lock()
	old, exists := a.cache[path]
	a.mu.Unlock()
	if exists && time.Since(old.at) < fresh {
		return old.body, "HIT"
	}
	body := a.load(ctx, path, action, id)
	if body != nil {
		a.store(path, body)
		return body, "MISS"
	}
	if exists && time.Since(old.at) < stale {
		return old.body, "STALE"
	}
	return nil, ""
}

func (a *relay) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	fail := func(status int, reason string) {
		w.WriteHeader(status)
		json.NewEncoder(w).Encode(map[string]string{"error": reason})
	}
	if r.Method != "GET" {
		w.Header().Set("Allow", "GET")
		fail(405, "仅支持 GET")
		return
	}
	query, err := url.ParseQuery(r.URL.RawQuery)
	path, action, id := route(query)
	if err != nil || path == "" {
		fail(400, "接口或编号无效")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 16*time.Second)
	defer cancel()
	body, status := a.get(ctx, path, action, id)
	if body == nil {
		if !errors.Is(ctx.Err(), context.Canceled) {
			fail(502, "无法获取曲目信息，请稍后重试")
		}
		return
	}
	w.Header().Set("X-Cache", status)
	w.Write(body)
}
