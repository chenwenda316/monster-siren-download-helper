import { Zip, ZipPassThrough } from 'fflate'
import { MiB } from './client.js'

const forbidden = '\\/:*?"<>|'
export function safeName(value, limit=160) {
  // Keep the previous full-width filename convention. Also obey byte limits on disk.
  const chars = [...String(value || '').trim().replace(/[\\/:*?"<>|]/g,c =>
    '＼／：＊？＂＜＞｜'[forbidden.indexOf(c)]).replace(/[\x00-\x1f]/g,'_')]
  const enc = new TextEncoder()
  let name = '', length = 0
  for (const char of chars) {
    length += enc.encode(char).length
    if (length > limit) break
    name += char
  }
  name = name.replace(/[ .]+$/,'') || '未命名'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name) ? '_' + name : name
}

export function fileNames(track,files,group,duplicate) {
  const name = safeName('[' + track.album + '] ' + track.name) + (duplicate ? ' (' + track.cid + ')' : '')
  const folder = group ? safeName(track.album,90) : ''
  return files.map(({ext,blob}) => ({folder,name:name+'.'+ext,blob}))
}

async function unusedName(dir,name) {
  const i = name.lastIndexOf('.')
  for (let n=1; n<=9999; n++) {
    const candidate = n===1 ? name : name.slice(0,i)+' ('+n+')'+name.slice(i)
    try { await dir.getFileHandle(candidate) }
    catch (e) {
      if (e.name === 'NotFoundError') return candidate
      if (e.name !== 'TypeMismatchError') throw e
    }
  }
  throw Error('同名文件过多')
}

export async function saveToFolder(handle,files,signal) {
  const folder = files[0].folder
  const dir = folder ? await handle.getDirectoryHandle(folder,{create:true}) : handle
  // Only remove files created by this operation if a sidecar or the primary write fails.
  const made = []
  try {
    for (const {name,blob} of files) {
      const unique = await unusedName(dir,name)
      signal.throwIfAborted()
      const file = await dir.getFileHandle(unique,{create:true})
      made.push(unique)
      const writer = await file.createWritable()
      await blob.stream().pipeTo(writer,{signal})
    }
  } catch (e) {
    await Promise.allSettled(made.map(f => dir.removeEntry(f)))
    throw e
  }
}

export async function archive(files,signal) {
  const parts = []
  const paths = new Set()
  const zip = new Zip((error,chunk) => {
    if (error) throw error
    parts.push(chunk)
  })
  for (const {folder,name,blob} of files) {
    const path = (folder ? folder + '/' : '') + name
    let unique = path
    for (let n=2; paths.has(unique.toLowerCase()); ++n) unique = path.replace(/(\.[^.]+)$/, ' ('+n+')$1')
    paths.add(unique.toLowerCase())
    const entry = new ZipPassThrough(unique)
    zip.add(entry)
    for (let p=0; p<blob.size; p+=MiB) {
      signal.throwIfAborted()
      entry.push(new Uint8Array(await blob.slice(p,p+MiB).arrayBuffer()),false)
    }
    entry.push(new Uint8Array(),true)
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
