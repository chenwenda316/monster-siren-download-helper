export const MiB = 1024 * 1024
const limits = {json:4*MiB, cover:14*MiB, lyric:2*MiB, audio:256*MiB}

// IDs are opaque digit strings. Some album and song IDs have leading zeroes.
export function id(value) {
  if (!/^\d{1,12}$/.test(String(value))) throw Error('曲目或专辑编号无效')
  return String(value)
}

export function mediaUrl(url) {
  if (!url) return ''
  const u = new URL(url, location.href)
  if (u.origin !== location.origin && !(u.protocol === 'https:' && u.hostname.endsWith('.hycdn.cn') && !u.port))
    throw Error('无法识别资源地址')
  if (u.username || u.password || !['http:', 'https:'].includes(u.protocol)) throw Error('资源地址无效')
  return u.href
}

export function albumArt(album, fallback = '') {
  const image = url => {
    try { return mediaUrl(url) } catch { return '' }
  }
  const cover = image(album?.coverUrl) || image(fallback)
  const banner = image(album?.coverDeUrl)
  return {cover, banner:banner !== cover ? banner : ''}
}

async function read(url, kind, signal, update) {
  const request = new AbortController()
  const abort = () => request.abort()
  signal.throwIfAborted()
  signal.addEventListener('abort', abort, {once:true})
  let timer
  function resetTimer() {
    clearTimeout(timer)
    timer = setTimeout(abort, kind === 'audio' ? 30000 : 20000)
  }
  resetTimer()
  try {
    const r = await fetch(url, {
      referrerPolicy:'no-referrer', credentials:'omit', signal:request.signal,
      redirect:'error', cache:kind === 'json' ? 'no-store' : 'default'
    })
    if (r.status !== 200) throw Error('请求失败（HTTP ' + r.status + '）')
    const size = r.headers.get('Content-Encoding') ? 0 : Number(r.headers.get('Content-Length')) || 0
    const max = limits[kind]
    if (size > max) throw Error('资源超过浏览器处理上限 ' + max/MiB + ' MiB')
    const stream = r.body.getReader()
    const parts = []
    let received = 0, last = 0
    const start = performance.now()
    for (;;) {
      const {value, done} = await stream.read()
      if (done) break
      resetTimer()
      received += value.length
      if (received > max) throw Error('资源超过浏览器处理上限 ' + max/MiB + ' MiB')
      parts.push(value)
      const now = performance.now()
      if (update && (now - last > 150 || received === size)) {
        last = now
        update({
          stage:'下载中', percent:size ? Math.min(100,Math.floor(received/size*100)) : 0,
          detail:(received/MiB).toFixed(1) + (size ? ' / ' + (size/MiB).toFixed(1) : '') +
            ' MiB   ·   ' + (received/MiB/Math.max(0.1,(now-start)/1000)).toFixed(1) + ' MiB/s'
        })
      }
    }
    // Content-Encoding is not always exposed by cross-origin CDNs. Verify uncompressed audio only.
    if (!received || (kind === 'audio' && size && received !== size)) throw Error('文件不完整')
    const buffer = new Uint8Array(received)
    let offset = 0
    for (const part of parts) { buffer.set(part,offset); offset += part.length }
    return {buffer, stale:r.headers.get('X-Cache') === 'STALE'}
  } catch (e) {
    if (signal.aborted) throw signal.reason
    if (request.signal.aborted) throw Error('请求超时')
    if (e instanceof TypeError) throw Error('请求失败，请检查网络或跨域配置')
    throw e
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort',abort)
    request.abort()
  }
}

export async function api(action, cid, signal = new AbortController().signal) {
  const params = new URLSearchParams({action})
  if (cid != null) params.set('id',id(cid))
  const {buffer,stale} = await read('./api.php?' + params,'json',signal)
  let json
  try { json = JSON.parse(new TextDecoder().decode(buffer)) }
  catch { throw Error('接口未返回 JSON，请检查站点的 PHP 配置') }
  if (json.code !== 0 || !json.data) throw Error(json.error || '目录数据不可用')
  if (cid != null && id(json.data.cid) !== id(cid)) throw Error('详情编号不匹配')
  return {data:json.data,stale}
}

export async function catalog(signal) {
  const [a,s] = await Promise.all([api('albums',null,signal),api('songs',null,signal)])
  const albums = new Map(a.data.map(album => [id(album.cid),{...album,cover:albumArt(album).cover}]))
  const songs = s.data.list.map((t,i) => ({
    ...t, cid:id(t.cid), albumCid:id(t.albumCid), order:i+1,
    album:albums.get(id(t.albumCid))?.name || String(t.albumCid),
    cover:albums.get(id(t.albumCid))?.cover,
    artist:(t.artists || []).join(' / ')
  }))
  return {albums,songs,stale:a.stale || s.stale}
}

export async function assets(track,signal,update) {
  update({stage:'获取曲目信息',percent:0,detail:''})
  const {data:song} = await api('song',track.cid,signal)
  if (id(song.albumCid) !== track.albumCid) throw Error('专辑信息不匹配')
  const {data:album} = await api('album',song.albumCid,signal)
  if (!song.sourceUrl) throw Error('暂无音频资源')
  const warnings = []
  async function optional(url,kind,label) {
    if (!url) return null
    try { return (await read(mediaUrl(url),kind,signal)).buffer }
    catch {
      signal.throwIfAborted()
      warnings.push(label+'获取失败，已跳过')
      return null
    }
  }
  // coverDeUrl is the wide promotional image. Only use the album cover for tagging.
  const cover = await optional(albumArt(album,track.cover).cover,'cover','封面')
  const lyric = await optional(song.lyricUrl,'lyric','歌词')
  const audio = await read(mediaUrl(song.sourceUrl),'audio',signal,update)
  const artists = list => Array.isArray(list) ? list.filter(v=>typeof v==='string' && v.trim()).join(' / ') : ''
  return {
    bytes:audio.buffer,
    warning:warnings.join('；'),
    tags:{ title:song.name, artist:artists(song.artists), album:album.name, albumArtist:artists(album.artistes),
      lyrics:lyric ? new TextDecoder().decode(lyric) : '', cover }
  }
}

export function processAudio(data, {keep}, signal, update) {
  signal.throwIfAborted()
  update({stage:'处理音频',percent:0,detail:''})
  return new Promise((resolve,reject) => {
    const worker = new Worker(new URL('./audio.worker.js',import.meta.url))
    const finish = (error,result) => {
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      worker.terminate()
      if (error) reject(error)
      else resolve(result)
    }
    const timer = setTimeout(() => finish(Error('音频处理超时')),300000)
    const cancel = () => finish(signal.reason)
    signal.addEventListener('abort',cancel,{once:true})
    worker.onerror = e => finish(Error(e.message || '无法启动编码组件'))
    worker.onmessage = e => {
      if (e.data.error) finish(Error(e.data.error))
      else if (e.data.files) finish(null,e.data)
      else update(e.data)
    }
    const codec = new URL('./codec/',document.baseURI).href
    worker.postMessage({...data,keep,codec},[data.bytes.buffer])
  })
}
