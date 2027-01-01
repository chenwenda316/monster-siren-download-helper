import { reactive, shallowRef, ref } from 'vue'
import { get, setMany } from 'idb-keyval'
import { library } from './storage.js'
import PQueue from 'p-queue'
import pRetry from 'p-retry'
import { api, id, assets, processAudio, MiB } from './client.js'
import { safeName, saveToFolder, fileNames, archive, browserSave } from './save.js'

const blank = () => ({ busy:false, active:'', title:'等待下载', stage:'', percent:0, detail:'',
  total:0, done:0, failed:0, skipped:0, index:0, warning:'', notice:'', part:0 })

const db = {
  read:key => get(key,library),
  write:entries => setMany(entries,library)
}
const access = {mode:'readwrite'}
const validFolder = handle => handle?.kind === 'directory' && typeof handle.queryPermission === 'function'

async function writable(handle, request=false) {
  try {
    const result = request ? await handle.requestPermission(access) : await handle.queryPermission(access)
    return result === 'granted'
  } catch { return false }
}

export function useDownloads(log, canPick, storage=db) {
  const state = reactive(blank())
  const folder = shallowRef(null), pending = shallowRef(null)
  const records = ref(new Set()), failed = reactive(new Map())
  const options = reactive({keep:false,group:true,parallel:true})
  const storageError = ref(false), changing = ref(false), needsPermission = ref(false)
  const previous = shallowRef(null), denied = ref(false)
  let ctl, historyKey = 'browser', accept
  async function restore() {
    try {
      const saved = await storage.read('options')
      for (const key of Object.keys(options)) {
        if (typeof saved?.[key] === 'boolean') options[key] = saved[key]
      }
      if (canPick) {
        const index = await storage.read('active-directory')
        if (index !== null) {
          const dirs = await storage.read('directories') || []
          if (index === undefined) {
            // Older builds kept per-folder histories but never recorded the active mode.
            // Offer a known folder without silently changing the destination.
            previous.value = [...dirs].reverse().find(validFolder) || null
          } else if (Number.isSafeInteger(index) && validFolder(dirs[index])) {
            folder.value = dirs[index]
            historyKey = 'folder-'+index
            needsPermission.value = !await writable(folder.value)
          } else {
            state.warning = '上次的目录不可用，请重新选择目录或使用浏览器保存。'
          }
        }
      }
      records.value = new Set(await storage.read(historyKey))
    } catch { storageError.value = true; historyKey = null }
  }
  const ready = restore()
  async function persist() {
    await ready
    try {
      const entries = [['options',{...options}]]
      if (historyKey) entries.push([historyKey,[...records.value]])
      await storage.write(entries)
    } catch { storageError.value = true }
  }
  async function select(handle) {
    await ready
    let key = 'browser', history = [], index = null
    const entries = []
    try {
      if (handle) {
        const dirs = [...(await storage.read('directories') || [])]
        let n = 0
        for (; n<dirs.length; n++) {
          try { if (await handle.isSameEntry(dirs[n])) break } catch { /* stale handle */ }
        }
        index = n
        dirs[n] = handle
        key = 'folder-'+n
        entries.push(['directories',dirs])
      }
      history = await storage.read(key) || []
      // Update the history mapping and selection in the same IndexedDB transaction.
      await storage.write([...entries,['active-directory',index]])
    } catch { storageError.value = true; key = null }
    historyKey = key
    folder.value = handle
    previous.value = null
    denied.value = false
    needsPermission.value = !!handle && !await writable(handle)
    records.value = new Set(history)
    failed.clear()
    Object.assign(state,blank())
    return true
  }
  async function change(action) {
    if (state.busy || changing.value) return false
    changing.value = true
    try { return await action() }
    finally { changing.value = false }
  }
  const destination = handle => change(() => select(handle))
  const authorize = () => change(async () => {
    const handle = folder.value || previous.value
    if (!handle) return false
    denied.value = !await writable(handle,true)
    if (denied.value) {
      log('warning','未获得目录写入权限')
      return false
    }
    if (previous.value) await select(handle)
    needsPermission.value = false
    return true
  })
  const choose = () => change(async () => {
    try {
      const handle = await window.showDirectoryPicker({mode:'readwrite',id:'msmd'})
      return await select(handle)
    }
    catch (e) {
      if (e.name === 'AbortError') return false
      state.warning = '目录授权失败，请重选或使用浏览器保存'
      log('warning',state.warning)
      return false
    }
  })
  async function clearHistory() {
    await ready
    records.value.clear()
    await persist()
    log('info','已清除当前保存方式的下载记录')
  }
  function cancel() { ctl?.abort() }
  function savePart() { accept?.() }
  async function start(input, {albumId, force=false, duplicates=new Set()}={}) {
    if (state.busy || changing.value) return
    Object.assign(state,blank(),{busy:true,title:albumId ? '获取专辑曲目' : '准备下载'})
    ctl = new AbortController()
    const {signal} = ctl
    const network = new PQueue({concurrency:options.parallel ? 2 : 1})
    let batch = [], volume = 0
    async function mark(items) {
      for (const item of items) {
        records.value.add(item.cid)
        failed.delete(item.cid)
      }
      state.done += items.length
      await persist()
    }
    async function flush() {
      if (!batch.length) return
      const files = batch[0].files
      const single = batch.length === 1 && files.length === 1 && state.total === 1
      state.stage = single ? '准备文件' : '打包 ZIP'
      state.detail = ''
      const multipleAlbums = new Set(batch.map(x => x.track.albumCid)).size > 1
      const name = single ? files[0].name :
        (multipleAlbums ? '塞壬唱片' : safeName(batch[0].track.album)) + '-' + String(++state.part).padStart(2,'0') + '.zip'
      const blob = single ? files[0].blob : await archive(batch.map(x => x.files),signal)
      signal.throwIfAborted()
      state.stage = '等待保存'
      state.detail = batch.length + ' 首 · ' + (blob.size/MiB).toFixed(1) + ' MiB'
      log('info',(single ? '文件' : 'ZIP') + ' 等待保存 · ' + state.detail)
      await new Promise((resolve,reject) => {
        pending.value = {name, count:batch.length, zip:!single}
        const abort = () => reject(signal.reason)
        signal.addEventListener('abort',abort,{once:true})
        accept = () => {
          signal.removeEventListener('abort',abort)
          try { browserSave(blob,name); resolve() }
          catch (e) { reject(e) }
          accept = null
          pending.value = null
        }
      })
      await mark(batch.map(x => x.track))
      log('success',batch.length + ' 首已交给浏览器保存')
      batch = []
      volume = 0
    }
    try {
      await ready
      if (folder.value) {
        needsPermission.value = !await writable(folder.value)
        if (needsPermission.value) {
          state.title = blank().title
          return 'permission'
        }
      }
      signal.throwIfAborted()
      let tracks = input
      if (albumId) {
        const {data} = await api('detail',albumId,signal)
        if (!data.songs?.length) throw Error('此专辑暂无曲目')
        tracks = data.songs.map(t => ({...t,cid:id(t.cid),albumCid:id(albumId),album:data.name}))
      }
      const unique = [...new Map(tracks.map(t => [t.cid,t])).values()]
      tracks = unique.filter(t => force || !records.value.has(t.cid))
      state.skipped = unique.length - tracks.length
      state.total = tracks.length
      log('info','开始任务 · ' + (folder.value ? '写入目录' : '浏览器保存') +
        ' · 待处理 ' + state.total + ' 首 · 跳过 ' + state.skipped + ' 首')
      // At most one prefetched song, and one active worker, including during ZIP export.
      const prepare = track => network.add(async () => {
        let progress = {stage:'准备下载',detail:'',percent:0}
        const update = patch => {
          progress = {...progress,...patch}
          trackProgress.set(track.cid,progress)
          if (track.cid === state.active) Object.assign(state,progress)
        }
        return pRetry(() => assets(track,signal,update), {
          signal,retries:2,minTimeout:600,maxTimeout:2500,
          onFailedAttempt:({retriesLeft,error}) => {
            if (!retriesLeft || signal.aborted) return
            update({stage:'请求失败，正在重试'})
            log('warning','请求失败，正在重试 · ' + error.message,track)
          }
        })
      },{signal}).then(data => ({data}),error => ({error}))
      const trackProgress = new Map()
      let next
      for (let i=0;i<tracks.length;i++) {
        signal.throwIfAborted()
        const t = tracks[i]
        Object.assign(state,{active:t.cid,index:i+1,title:t.name,stage:'准备下载',detail:'',percent:0},trackProgress.get(t.cid))
        failed.delete(t.cid)
        const current = next || prepare(t)
        next = options.parallel && tracks[i+1] ? prepare(tracks[i+1]) : null
        try {
          const result = await current
          if (result.error) throw result.error
          signal.throwIfAborted()
          const output = await processAudio(result.data,options,signal,patch => Object.assign(state,patch))
          if (output.warning) {
            state.notice = ''
            state.warning = t.name + ' · ' + [output.notice,output.warning].filter(Boolean).join('。')
          } else if (output.notice && !state.warning) {
            state.notice = t.name + ' · ' + output.notice
          }
          const formats = output.files.map(f => f.ext==='flac' && output.flacBits
            ? output.flacBits + ' 位 FLAC' : f.ext.toUpperCase()).join(' + ')
          log(output.warning ? 'warning' : 'info','处理完成 · ' + formats +
            (output.warning ? ' · ' + output.warning : ''),t,output)
          const files = fileNames(t,output.files,options.group,duplicates.has(t.cid))
          signal.throwIfAborted()
          state.stage = '保存文件'
          if (folder.value) {
            const saved = await saveToFolder(folder.value,files,signal,t.cid)
            await mark([t])
            if (saved.fallback) {
              const message = '原路径无法使用，已直接保存到所选目录，文件名为 ' + saved.name
              if (output.warning) state.warning += '。' + message
              else state.notice = t.name + ' · ' + message
              log('warning',message,t)
            } else log('success','文件已写入目录 · ' + saved.name,t)
          } else {
            const size = files.reduce((sum,f) => sum+f.blob.size,0)
            if (volume + size > 96*MiB) await flush()
            batch.push({files,track:t})
            volume += size
            if (volume >= 96*MiB) await flush()
          }
        } catch (e) {
          signal.throwIfAborted()
          failed.set(t.cid,{track:t,message:e.message})
          log('error','处理失败 · ' + e.message,t)
          state.failed++
        } finally { trackProgress.delete(t.cid) }
      }
      await flush()
      state.title = state.total ? (folder.value ? '保存结束' : '导出结束') : '曲目均已处理'
      state.stage = state.done ? state.done + (folder.value ? ' 首已保存' : ' 首已交给浏览器') : ''
      state.percent = state.done ? 100 : 0
      state.detail = '跳过 ' + state.skipped + ' 首 · 失败 ' + state.failed + ' 首'
      log(state.failed ? 'warning' : 'success',[state.title,state.stage,state.detail].filter(Boolean).join(' · '))
    } catch (e) {
      state.title = signal.aborted ? '已取消' : '任务失败'
      state.stage = ''
      state.detail = signal.aborted ? '已处理 ' + state.done + ' 首，未导出的文件已释放' : e.message
      log(signal.aborted ? 'info' : 'error',state.title + ' · ' + state.detail)
      state.percent = 0
    } finally {
      ctl.abort()
      pending.value = accept = ctl = null
      state.active = ''
      state.busy = false
    }
  }
  window.addEventListener('beforeunload',e => {
    if (state.busy) { e.preventDefault(); e.returnValue = '' }
  })
  return { state, options, folder, pending, failed, records, storageError, persist, choose, destination,
    ready, changing, previous, denied, needsPermission, authorize,
    clearHistory, cancel, start, savePart }
}
