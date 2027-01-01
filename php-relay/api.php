<?php
// 仅为同源客户端提供目录元数据。站点只需部署此文件，不要上传诊断页面。
declare(strict_types=1);

const ORIGIN = 'https://monster-siren.hypergryph.com';
const TTL = 600;
const STALE_LIMIT = 86400;
const MAX_BODY = 4194304;

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function fail(int $status, string $error): void {
    http_response_code($status);
    echo json_encode(['error' => $error], JSON_UNESCAPED_UNICODE);
    exit;
}

function respond(string $data, string $cache, int $seconds = 0): void {
    header('X-Cache: ' . $cache);
    if ($seconds > 0) {
        header('Cache-Control: public, max-age=' . $seconds);
    }
    echo $data;
    exit;
}

function valid(string $body, string $action, string $id): bool {
    $json = json_decode($body, true);
    if (!isset($json['data']) || ($json['code'] ?? null) !== 0 || !is_array($json['data'])) return false;
    $data = $json['data'];
    if ($action === 'songs') return isset($data['list'][0]['cid']);
    if ($action === 'albums') return isset($data[0]['cid']);
    if (($data['cid'] ?? null) !== $id || !isset($data['name'])) return false;
    if ($action === 'detail') return isset($data['songs']) && is_array($data['songs']);
    if ($action === 'song') return !empty($data['sourceUrl']);
    return true;
}

function upstream(string $path): ?string {
    $url = ORIGIN . $path;
    $headers = ['Accept: application/json', 'User-Agent: MSMD/4.0'];
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $body = '';
        curl_setopt_array($ch, [
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 15,
            CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_WRITEFUNCTION => static function ($ch, $chunk) use (&$body) {
                if (strlen($body) + strlen($chunk) > MAX_BODY) return 0;
                $body .= $chunk;
                return strlen($chunk);
            },
        ]);
        $ok = curl_exec($ch);
        return $ok && curl_getinfo($ch, CURLINFO_HTTP_CODE) === 200 ? $body : null;
    }
    if (!ini_get('allow_url_fopen') || !extension_loaded('openssl')) return null;
    $ctx = stream_context_create(['http' => [
        'timeout' => 15, 'follow_location' => 0, 'header' => implode("\r\n", $headers)
    ], 'ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
    $body = @file_get_contents($url, false, $ctx, 0, MAX_BODY + 1);
    $response = function_exists('http_get_last_response_headers') ? http_get_last_response_headers() : ($http_response_header ?? []);
    if ($body === false || strlen($body) > MAX_BODY || !preg_match('/^HTTP\/\S+ 200\b/', $response[0] ?? '')) return null;
    return $body;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    header('Allow: GET');
    fail(405, '仅支持 GET');
}
$action = $_GET['action'] ?? '';
$id = $_GET['id'] ?? '';
if (!is_string($action) || !is_string($id) || array_diff_key($_GET, ['action'=>1, 'id'=>1])) {
    fail(400, '参数无效');
}
if (($action === 'songs' || $action === 'albums') && $id === '') {
    $path = '/api/' . $action;
} elseif (preg_match('/\A[0-9]{1,12}\z/', $id) && in_array($action, ['song', 'album', 'detail'], true)) {
    $path = $action === 'song' ? "/api/song/$id" : "/api/album/$id/" . ($action === 'detail' ? 'detail' : 'data');
} else {
    fail(400, '接口或编号无效');
}

// 签名 URL 只在任务开始时获取，禁止写入磁盘、浏览器或共享缓存。
if ($action === 'song') {
    $body = upstream($path);
    if ($body === null || !valid($body, $action, $id)) fail(502, '歌曲详情暂不可用');
    respond($body, 'BYPASS');
}

// 缓存放在站点以外，可通过环境变量指定专用目录。使用固定数量的锁，避免无效请求产生无数锁文件。
$dir = getenv('MSMD_CACHE_DIR') ?: sys_get_temp_dir() . '/msmd-' . substr(hash('sha256', __DIR__), 0, 16);
$key = hash('sha256', $path);
$file = $dir . '/' . $key . '.json';
$ready = (@is_dir($dir) || @mkdir($dir, 0700, true) || @is_dir($dir)) && @is_writable($dir);
$lock = $ready ? @fopen($dir . '/' . substr($key, 0, 2) . '.lock', 'c') : false;
$locked = $lock && @flock($lock, LOCK_EX);
$old = $locked ? @file_get_contents($file, false, null, 0, MAX_BODY + 1) : false;
$age = $old !== false ? max(0, time() - (int)@filemtime($file)) : PHP_INT_MAX;
$usable = $age < STALE_LIMIT && valid($old, $action, $id);
if ($usable && $age < TTL) respond($old, 'HIT', TTL - $age);

$body = upstream($path);
if ($body === null || !valid($body, $action, $id)) {
    if ($usable) respond($old, 'STALE');
    fail(502, '目录服务暂不可用，请稍后重试');
}
if ($locked) {
    $tmp = @tempnam($dir, 'new-');
    if ($tmp !== false) {
        if (@file_put_contents($tmp, $body) === strlen($body) && @rename($tmp, $file)) respond($body, 'MISS', TTL);
        @unlink($tmp);
    }
}
respond($body, 'BYPASS');
