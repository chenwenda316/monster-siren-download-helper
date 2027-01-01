import { ref, shallowRef } from 'vue'
import { createStore, values, set, delMany, clear } from 'idb-keyval'

export const logLimit = 1000
export const levels = {info:'信息', success:'成功', warning:'警告', error:'错误'}
const session = Math.random().toString(36).slice(2)
let sequence = 0

// Only retain display fields. Never serialise request, track or worker objects.
function clean(value) {
  return String(value ?? '')
    .replace(/(?:blob:|https?:|file:)[^\s]+/gi,'[地址已隐藏]')
    .replace(/(?:[a-z]:\\|\\\\)[^\r\n]*/gi,'[路径已隐藏]')
    .replace(/[\0-\x1f\x7f]/g,' ').trim().slice(0,512)
}

export function logEntry(level, message, track, result) {
  const time = Date.now()
  return {
    id:[time,session,String(++sequence).padStart(8,'0')].join('-'), time, level,
    message:clean(message), name:clean(track?.name), cid:clean(track?.cid),
    format:clean(result?.inputFormat), float32:result?.float32 === true
  }
}

export function wavStats(entries) {
  // Newest observation wins when a track was processed more than once.
  const seen = new Set()
  let total = 0, floats = 0
  for (const entry of entries) {
    if (!entry.format || !entry.cid || seen.has(entry.cid)) continue
    seen.add(entry.cid)
    if (!entry.format.startsWith('WAV ')) continue
    total++
    if (entry.float32) floats++
  }
  return {total, floats}
}

export function logTime(ms) {
  const d = new Date(ms)
  const two = n => String(n).padStart(2,'0')
  return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())+' '+
    [d.getHours(),d.getMinutes(),d.getSeconds()].map(two).join(':')
}

export function logText(entries) {
  return entries.map(e => [logTime(e.time),levels[e.level],e.name,e.cid && '#'+e.cid,e.format,e.message]
    .filter(Boolean).join('  ')).join('\r\n')
}

export function useLog() {
  // A dedicated store keeps clearing the log independent of download history.
  const store = createStore('msmd-web-log','events')
  const entries = shallowRef([])
  const unavailable = ref(false)
  function retain(rows) {
    entries.value = rows.slice(0,logLimit)
    return rows.slice(logLimit).map(e=>e.id)
  }
  const ready = (async () => {
    try {
      const expired = retain((await values(store)).reverse())
      if (expired.length) await delMany(expired,store)
    }
    catch { unavailable.value = true }
  })()
  async function log(level, message, track, result) {
    const entry = logEntry(level,message,track,result)
    await ready
    const expired = retain([entry,...entries.value])
    if (unavailable.value) return
    try {
      await Promise.all([set(entry.id,entry,store),expired.length && delMany(expired,store)])
    } catch { unavailable.value = true }
  }
  async function clearLog() {
    await ready
    entries.value = []
    try { await clear(store) }
    catch { unavailable.value = true }
  }
  return { entries, log, clearLog, unavailable }
}
