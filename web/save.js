import { Zip, ZipPassThrough } from 'fflate'
import { id, MiB } from './client.js'

const forbidden = '\\/:*?"<>|'
const device = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i
const encoder = new TextEncoder()
const bytes = text => encoder.encode(text).length
const pathKey = path => path.normalize('NFC').toUpperCase()
const folderLimit = 90, stemLimit = 160, relativeLimit = 184

function trimEnd(text) {
  let end = text.length
  while (end && (text[end-1]==='.' || text[end-1]===' ')) end--
  return text.slice(0,end)
}

function clean(value) {
  // Keep the existing full-width replacements. The u flag preserves valid surrogate pairs.
  return trimEnd(String(value ?? '').trim()
    .replace(/[\\/:*?"<>|]/g,c => '＼／：＊？＂＜＞｜'[forbidden.indexOf(c)])
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff\ufffe\uffff]/gu,'_'))
}

function shorten(text,limit) {
  const {read} = encoder.encodeInto(text,new Uint8Array(limit))
  return trimEnd(text.slice(0,read))
}

export function safeName(value, limit=stemLimit) {
  const name = shorten(clean(value),limit) || '未命名'
  return device.test(name) ? '_' + shorten(name,limit-1) : name
}

function trackName({album,name}) {
  // Preserve punctuation inside the brackets even if the folder has to drop a final dot.
  return clean('[' + (clean(album) ? album : '未命名专辑') + '] ' + (clean(name) ? name : '未命名'))
}

export function duplicateTracks(tracks) {
  const seen = new Map(), result = new Set()
  for (const track of tracks) {
    const key = pathKey(trackName(track))
    if (seen.has(key)) { result.add(track.cid); result.add(seen.get(key)) }
    seen.set(key,track.cid)
  }
  return result
}

export function fileNames(track,files,group,duplicate) {
  const album = clean(track.album) || '未命名专辑'
  let folder = group ? safeName(album,folderLimit) : ''
  if (group && bytes(album)>folderLimit && track.albumCid != null) {
    const suffix = ' (' + id(track.albumCid) + ')'
    folder = safeName(album,folderLimit-suffix.length) + suffix
  }
  let name = trackName(track)
  if (duplicate) name += ' (' + id(track.cid) + ')'
  // Leave room for the parent directory, extension and collision number on legacy Windows.
  if (bytes(name)>stemLimit || folder.length+name.length>relativeLimit) {
    const suffix = ' (' + id(track.cid) + ')'
    const budget = Math.min(stemLimit,relativeLimit-folder.length) - suffix.length - 3
    const label = shorten(album,Math.floor(budget/2)) || '未命名专辑'
    const title = shorten(clean(track.name),budget-bytes(label)) || '未命名'
    name = '[' + label + '] ' + title + suffix
  }
  return files.map(({ext,blob}) => ({folder,name:name+'.'+ext,blob}))
}

// Reserve one common stem so a player can find the lyrics even on a repeat download.
async function unusedSet(files,occupied,signal) {
  for (let n=1; n<=9999; n++) {
    signal.throwIfAborted()
    const candidates = n===1 ? files : files.map(f => ({
      ...f,name:f.name.replace(/(\.[^.]+)$/, ' ('+n+')$1')
    }))
    let taken = false
    for (const f of candidates) {
      if (await occupied(f)) { taken = true; break }
    }
    if (!taken) return candidates
  }
  throw Error('同名文件过多')
}

async function exists(dir,name) {
  try { await dir.getFileHandle(name); return true }
  catch (e) {
    if (e.name === 'NotFoundError') return false
    if (e.name === 'TypeMismatchError') return true
    throw e
  }
}

export async function saveToFolder(handle,files,signal,cid) {
  signal.throwIfAborted()
  const made = []
  let dir, resolving = true
  try {
    const folder = files[0].folder
    dir = folder ? await handle.getDirectoryHandle(folder,{create:true}) : handle
    const available = await unusedSet(files,f => exists(dir,f.name),signal)
    for (const {name,blob} of available) {
      signal.throwIfAborted()
      resolving = true
      const file = await dir.getFileHandle(name,{create:true})
      resolving = false
      made.push(name)
      const writer = await file.createWritable()
      await blob.stream().pipeTo(writer,{signal})
    }
    return {name:made[0],fallback:false}
  } catch (e) {
    const cleanup = await Promise.allSettled(made.map(f => dir.removeEntry(f)))
    signal.throwIfAborted()
    // Retry a rejected path once. Never redirect permission, cancellation or stream failures.
    if (cid != null && resolving && cleanup.every(r => r.status==='fulfilled') &&
        ['TypeError','TypeMismatchError','InvalidModificationError','NotFoundError'].includes(e.name)) {
      const short = files.map(({name,blob}) => ({
        folder:'',name:'track-' + id(cid) + name.slice(name.lastIndexOf('.')),blob
      }))
      const saved = await saveToFolder(handle,short,signal)
      return {...saved,fallback:true}
    }
    throw e
  }
}

export async function archive(groups,signal) {
  const parts = []
  const paths = new Set()
  const zip = new Zip((error,chunk) => {
    if (error) throw error
    parts.push(chunk)
  })
  const pathOf = f => (f.folder ? f.folder + '/' : '') + f.name
  for (const group of groups) {
    const files = await unusedSet(Array.isArray(group) ? group : [group],f => paths.has(pathKey(pathOf(f))),signal)
    for (const file of files) {
      const path = pathOf(file)
      paths.add(pathKey(path))
      const entry = new ZipPassThrough(path)
      zip.add(entry)
      for (let p=0; p<file.blob.size; p+=MiB) {
        signal.throwIfAborted()
        entry.push(new Uint8Array(await file.blob.slice(p,p+MiB).arrayBuffer()),false)
      }
      entry.push(new Uint8Array(),true)
    }
  }
  zip.end()
  return new Blob(parts,{type:'application/zip'})
}

export function browserSave(blob,name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.download = name
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url),60000)
}
