<script setup>
import { ref, shallowRef, computed, watch, onMounted } from 'vue'
import AppModal from './AppModal.vue'
import StartGuide from './StartGuide.vue'
import DirectoryPrompt from './DirectoryPrompt.vue'
import { browserProfile, browserTip } from './guide.js'
import { hasSeenGuide, rememberGuide } from './storage.js'
import LogModal from './LogModal.vue'
import About from './About.vue'
import { api, catalog, mediaUrl, albumArt } from './client.js'
import { useDownloads } from './downloads.js'
import { useLog } from './log.js'
import { createRideTrigger } from './rideEgg.js'
import Icon from './Icon.vue'
import mark from './mark.svg'

const {entries,log,clearLog,unavailable} = useLog()
const profile = browserProfile(window)
const available = profile.canPick
const jobs = useDownloads(log,available)
const {state,options,folder,pending,failed,records,storageError,needsPermission,changing,previous,denied} = jobs
let resume
const guideFrom = ref('')
const songs = shallowRef([]), albums = shallowRef(new Map())
const loading = ref(true), error = ref(''), stale = ref(false)
const mode = ref('songs'), keyword = ref(''), filter = ref('all'), selectedAlbum = ref('')
const page = ref(1), size = 30
const modal = ref(''), track = ref(null), detail = ref(null), detailError = ref('')
const rideTap = createRideTrigger()
function tapLogo() {
  if (!rideTap()) return
  // Opening a blank tab lets us detect blocking and sever the opener before navigation.
  let tab
  try {
    tab = window.open('', '_blank')
    if (!tab) return open('ride')
    tab.opener = null
    tab.location.replace(new URL('./ride.html', document.baseURI).href)
  } catch {
    tab?.close()
    open('ride')
  }
}
let detailRequest
const albumTracks = computed(() => {
  const groups = new Map()
  for (const t of songs.value) {
    if (!groups.has(t.albumCid)) groups.set(t.albumCid,[])
    groups.get(t.albumCid).push(t)
  }
  return groups
})
const duplicates = computed(() => {
  const seen = new Map(), result = new Set()
  for (const t of songs.value) {
    const key = t.albumCid + '\0' + t.name
    if (seen.has(key)) { result.add(t.cid); result.add(seen.get(key)) }
    seen.set(key,t.cid)
  }
  return result
})
const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (mode.value === 'albums') return [...albums.value.values()].filter(a =>
    [a.name, a.cid, ...(a.artistes || [])].join(' ').toLowerCase().includes(q))
  return songs.value.filter(t => (!selectedAlbum.value || selectedAlbum.value === t.albumCid) &&
    (filter.value === 'all' || (filter.value === 'done' && records.value.has(t.cid)) ||
    (filter.value === 'new' && !records.value.has(t.cid)) || (filter.value === 'error' && failed.has(t.cid))) &&
    [t.name,t.album,t.artist,t.cid].join(' ').toLowerCase().includes(q))
})
const pages = computed(() => Math.max(1,Math.ceil(filtered.value.length/size)))
const shown = computed(() => filtered.value.slice((page.value-1)*size,page.value*size))
const historyCount = computed(() => songs.value.filter(t => records.value.has(t.cid)).length)
const overall = computed(() => {
  if (!state.busy || state.total < 2) return state.percent
  return Math.floor((Math.max(0,state.index-1) + state.percent/100) / state.total * 100)
})

watch([keyword,filter,mode,selectedAlbum],() => { page.value = 1 })
watch(pages,n => { if (page.value > n) page.value = n })
function turn(n) {
  page.value = Math.max(1,Math.min(n,pages.value))
  window.scrollTo({top:0})
}
async function refresh() {
  loading.value = true
  error.value = ''
  try {
    const result = await catalog(new AbortController().signal)
    songs.value = result.songs
    albums.value = result.albums
    stale.value = result.stale
    log(result.stale ? 'warning' : 'info',(result.stale ? '源站暂不可用，使用缓存目录' : '曲目库加载完成') +
      ' · ' + songs.value.length + ' 首曲目 · ' + albums.value.size + ' 张专辑')
  } catch (e) {
    error.value = e.message
    log('error','曲目库加载失败 · ' + e.message)
  }
  finally { loading.value = false }
}
onMounted(async () => {
  refresh()
  const [seen] = await Promise.all([hasSeenGuide(),jobs.ready])
  if (modal.value || state.busy || changing.value) return
  if (needsPermission.value || previous.value) open('permission')
  else if (!seen && !folder.value) openGuide()
})
function openGuide() {
  guideFrom.value = modal.value
  if (guideFrom.value === 'settings') jobs.persist()
  open('guide')
}
function leaveGuide(back, directory) {
  rememberGuide()
  if (!back && !directory && (folder.value || previous.value)) jobs.destination(null)
  modal.value = back ? guideFrom.value : ''
  guideFrom.value = ''
}
function switchTo(tab,album='') {
  if (tab !== mode.value || selectedAlbum.value !== album) keyword.value = ''
  mode.value = tab
  selectedAlbum.value = album
  filter.value = 'all'
  turn(1)
}
function open(name) { modal.value = name }
function close() {
  detailRequest?.abort()
  detailRequest = null
  if (modal.value === 'settings') jobs.persist()
  resume = null
  modal.value = ''
}
async function restoreAccess(action) {
  if (!await action() || modal.value !== 'permission' || needsPermission.value) return
  const retry = resume
  close()
  retry?.()
}
async function info(t) {
  track.value = t
  detail.value = null
  detailError.value = ''
  detailRequest?.abort()
  const request = detailRequest = new AbortController()
  open('detail')
  try {
    const [{data:song},{data:album}] = await Promise.all([
      api('song',t.cid,request.signal),api('album',t.albumCid,request.signal)
    ])
    if (!request.signal.aborted) detail.value = {
      audio:mediaUrl(song.sourceUrl), lyric:mediaUrl(song.lyricUrl),
      ...albumArt(album,t.cover), intro:album.intro
    }
  } catch (e) {
    if (request.signal.aborted) return
    detailError.value = e.message
    log('error','详情读取失败 · ' + e.message,t)
  }
}
async function start(list, args={}) {
  if (modal.value) close()
  if (await jobs.start(list,{...args,duplicates:duplicates.value}) === 'permission') {
    resume = () => start(list,args)
    open('permission')
  }
}
function single(t) { start([t],{force:true}) }
function album(id) { start([],{albumId:id}) }
function fallback(e) {
  if (e.target.src !== new URL(mark,document.baseURI).href) e.target.src = mark
}
const titles = {settings:'下载设置',about:'关于',ride:'澄闪 · 海风骑行',detail:'曲目详情',all:'下载全部曲目',failures:'失败记录',clear:'清除记录'}
</script>

<template>
  <header>
    <div class="wrap d-flex align-items-center gap-2">
      <button class="brand" type="button" @click="tapLogo" @keydown.enter="$event.repeat && $event.preventDefault()"
              aria-label="塞壬唱片标志，3 秒内连按 5 次在新标签页打开彩蛋">
        <img :src="mark" alt="" draggable="false">
      </button>
      <h1>塞壬唱片下载器</h1>
      <button class="btn subtle ms-auto" @click="open('logs')" title="运行日志" aria-label="运行日志"><Icon name="journal-text"/><span class="hide-mobile">日志</span></button>
      <button class="btn subtle" @click="open('about')" title="关于" aria-label="关于"><Icon name="info-circle"/><span class="hide-mobile">关于</span></button>
      <button class="btn bordered" @click="open('settings')" aria-label="下载设置" title="下载设置"><Icon name="gear"/><span class="settings-label">下载设置</span></button>
    </div>
  </header>
  <main class="wrap">
    <div class="tabs d-flex align-items-center">
      <button v-for="tab in ['songs','albums']" :key="tab" :class="{active:mode===tab}" class="tab" @click="switchTo(tab)" :aria-pressed="mode===tab">
        {{ tab==='songs' ? '曲目' : '专辑' }} <span>{{ tab==='songs' ? songs.length : albums.size }}</span>
      </button>
      <button class="btn subtle ms-auto refresh" :disabled="loading || state.busy" title="刷新曲目库" aria-label="刷新曲目库" @click="refresh"><Icon name="arrow-clockwise"/></button>
      <button class="btn primary" id="all" :disabled="state.busy || !songs.length" @click="open('all')"><Icon name="cloud-arrow-down"/>下载全部</button>
    </div>
    <div v-if="error" class="alert alert-danger mt-3">{{ error }} <button class="btn btn-sm bordered" @click="refresh">重试</button></div>
    <p v-if="stale" class="alert alert-warning mt-3">源站暂不可用，当前显示最近一天的缓存目录。</p>
    <p v-if="storageError" class="alert alert-warning mt-3">无法访问浏览器存储，记录仅在当前页面有效。</p>
    <div class="tools d-flex align-items-center gap-2">
      <div class="search flex-grow-1">
        <Icon name="search"/>
        <input type="search" class="form-control" aria-label="搜索" v-model="keyword" :placeholder="mode==='songs' ? '搜索曲目、艺人或专辑' : '搜索专辑或艺人'" @keydown.esc="keyword=''">
      </div>
      <select v-if="mode==='songs'" class="form-select" v-model="filter" aria-label="筛选下载状态">
        <option value="all">全部状态</option>
        <option value="new">未处理</option>
        <option value="done">已处理 ({{historyCount}})</option>
        <option value="error">失败 ({{failed.size}})</option>
      </select>
      <span v-else class="result">{{filtered.length}} 张专辑</span>
    </div>
    <div v-if="selectedAlbum" class="album-filter">
      <button class="btn subtle" @click="switchTo('albums')"><Icon name="chevron-left"/>专辑</button>
      <b>{{albums.get(selectedAlbum)?.name}}</b>
      <button class="btn subtle ms-auto" title="显示所有曲目" @click="switchTo('songs')"><Icon name="x-lg"/></button>
    </div>
    <section v-if="loading" class="empty"><span class="spinner-border spinner-border-sm me-2"></span>正在加载曲目库…</section>
    <section v-else-if="!shown.length && !error" class="empty">
      没有符合条件的{{mode==='songs'?'曲目':'专辑'}}
      <button class="btn bordered" @click="keyword='';filter='all';selectedAlbum=''">清除筛选</button>
    </section>
    <div v-else-if="mode==='songs' && shown.length" class="sheet">
      <table class="table align-middle mb-0">
        <thead><tr><th class="num">#</th><th>曲目 / 艺人</th><th class="album-col">专辑</th><th class="actions">操作</th></tr></thead>
        <tbody>
          <tr v-for="t in shown" :key="t.cid" :class="{working:t.cid===state.active}">
            <td class="num">{{String(t.order).padStart(2,'0')}}</td>
            <td>
              <div class="track">
                <button class="art" :title="t.name+' 详情'" @click="info(t)"><img :src="t.cover || mark" alt="" loading="lazy" @error="fallback"></button>
                <div class="clip">
                  <button class="link-title clip" :title="t.name" @click="info(t)">{{t.name}}</button>
                  <div class="artist clip" :title="t.artist">
                    <Icon v-if="state.active===t.cid" name="arrow-down-circle"/>
                    <Icon v-else-if="records.has(t.cid)" name="check2-circle"/>
                    <Icon v-if="failed.has(t.cid)" name="exclamation-circle" class="text-danger"/>
                    {{t.artist}}<span class="only-mobile"> · {{t.album}}</span>
                  </div>
                </div>
              </div>
            </td>
            <td class="album-col"><button class="album-name clip" :title="t.album" @click="switchTo('songs',t.albumCid)">{{t.album}}</button></td>
            <td class="actions"><div class="d-flex justify-content-end align-items-center">
              <button class="btn subtle more" @click="info(t)">详情</button>
              <button class="btn subtle get-album" :disabled="state.busy" @click="album(t.albumCid)" title="下载专辑"><Icon name="disc"/><span class="hide-mobile">下载专辑</span></button>
              <button class="btn bordered download" :disabled="state.busy" @click="single(t)" :title="records.has(t.cid)?'重新下载':'下载单曲'">
                <Icon :name="records.has(t.cid)?'check-lg':'download'"/><span class="hide-mobile">{{records.has(t.cid)?'重下':'下载'}}</span>
              </button>
            </div></td>
          </tr>
        </tbody>
      </table>
    </div>
    <section v-else-if="mode==='albums'" class="album-grid">
      <article v-for="a in shown" :key="a.cid">
        <button class="art" :title="a.name" @click="switchTo('songs',a.cid)"><img :src="a.cover||mark" alt="" loading="lazy" @error="fallback"></button>
        <div class="d-flex align-items-center gap-2">
          <div class="clip flex-grow-1">
            <button class="link-title clip" :title="a.name" @click="switchTo('songs',a.cid)">{{a.name}}</button>
            <div class="artist">{{albumTracks.get(a.cid)?.length || 0}} 首</div>
          </div>
          <button class="btn bordered get-album" title="下载专辑" :disabled="state.busy" @click="album(a.cid)"><Icon name="download"/></button>
        </div>
      </article>
    </section>
    <nav v-if="!loading && pages>1" class="pagination justify-content-center align-items-center gap-3 mt-4">
      <button class="btn bordered" :disabled="page<=1" @click="turn(page-1)" aria-label="上一页"><Icon name="chevron-left"/></button>
      第 {{page}} / {{pages}} 页
      <button class="btn bordered" :disabled="page>=pages" @click="turn(page+1)" aria-label="下一页"><Icon name="chevron-right"/></button>
    </nav>
  </main>

  <footer>
    <div class="wrap">
      <div class="progress" role="progressbar" aria-label="下载进度" :aria-valuenow="overall" aria-valuemin="0" aria-valuemax="100">
        <div class="progress-bar" :style="{width:overall+'%'}"></div>
      </div>
      <div class="dock d-flex align-items-center gap-2">
        <div class="badge-icon"><Icon :name="pending?'file-earmark-zip':'music-note-list'"/></div>
        <div class="clip flex-grow-1" aria-live="polite">
          <div class="clip status"><strong v-if="state.busy && state.total">{{state.index}} / {{state.total}} · </strong>{{needsPermission && !state.busy ? '等待目录授权' : state.title}}</div>
          <div class="artist clip" :title="state.detail">
            {{state.stage || (state.detail?'':folder?(needsPermission?'待授权 · ':'保存至 ')+folder.name:'浏览器保存 · 多文件导出 ZIP')}} {{state.detail}}
          </div>
        </div>
        <button v-if="failed.size" class="btn subtle text-danger" @click="open('failures')">失败 {{failed.size}}</button>
        <button v-if="pending" class="btn primary" id="save" :title="pending.name" @click="jobs.savePart">{{pending.zip?'保存 ZIP':'保存文件'}}</button>
        <button v-if="state.busy" class="btn bordered" id="cancel" @click="jobs.cancel">取消</button>
        <button v-else-if="needsPermission" class="btn primary" :disabled="changing" @click="open('permission')">重新授权</button>
        <button v-else class="btn bordered" @click="open('settings')"><Icon :name="folder?'folder2-open':'file-earmark-zip'"/>{{folder?'更改目录':'保存方式'}}</button>
      </div>
      <div v-if="state.warning || state.notice" class="notice" :role="state.warning ? 'alert' : 'status'">
        {{state.warning || state.notice}}
        <button @click="state.warning = state.notice = ''" aria-label="关闭提示"><Icon name="x-lg"/></button>
      </div>
    </div>
  </footer>

  <StartGuide v-if="modal==='guide'" :profile="profile" :returning-to="titles[guideFrom]" :folder-name="folder?.name"
              :choose="jobs.choose" :busy="state.busy" @skip="leaveGuide(true)" @finish="leaveGuide(false,$event)"/>
  <LogModal v-else-if="modal==='logs'" :entries="entries" :unavailable="unavailable" @closed="close" @clear="clearLog"/>
  <DirectoryPrompt v-else-if="modal==='permission'" :name="folder?.name || previous?.name"
                   :legacy="!!previous" :busy="changing" :denied="denied" @closed="close"
                   @authorize="restoreAccess(jobs.authorize)" @choose="restoreAccess(jobs.choose)"
                   @browser="restoreAccess(() => jobs.destination(null))"/>
  <AppModal v-else-if="modal" :title="titles[modal]" :wide="modal==='detail'" :back="modal==='clear'"
            @back="open('settings')" @closed="close">
    <template #default>
      <template v-if="modal==='settings'">
        <fieldset :disabled="state.busy || changing">
          <h3>保存方式</h3>
          <div class="d-flex flex-wrap gap-2 mb-2">
            <button class="btn" :class="!folder?'primary':'bordered'" @click="jobs.destination(null)"><Icon name="file-earmark-zip"/>浏览器保存</button>
            <button v-if="available" class="btn" :class="folder?'primary':'bordered'" @click="jobs.choose"><Icon name="folder2-open"/>{{folder?'更改目录':'选择目录'}}</button>
            <button v-if="needsPermission" class="btn bordered" @click="jobs.persist();open('permission')">重新授权</button>
          </div>
          <p v-if="needsPermission">请重新授权后再写入「{{folder.name}}」。</p>
          <p v-else-if="folder">逐首写入「{{folder.name}}」。下次打开会记住此目录，写入权限失效时会提醒你重新授权。</p>
          <p v-else>单个文件直接保存，多个文件按约 96 MiB 分批导出 ZIP。每批准备好后点击底部保存按钮。记录表示已交给浏览器，最终保存结果请查看浏览器下载列表。</p>
          <p v-if="!available">{{browserTip(profile)}}</p>
          <h3>音频与文件</h3>
          <p>为兼容 Windows 播放器，32 位及以上的 WAV 自动转为 <strong>24 位 FLAC</strong>。8、16、24 位 WAV 保持原位深，采样率和声道数不变。</p>
          <label class="form-check form-switch"><input class="form-check-input" type="checkbox" v-model="options.keep">转换 FLAC 后保留原始 WAV</label>
          <p>如果转换会损失精度，即使关闭此选项，也会自动附带原 WAV 并提示。</p>
          <label class="form-check form-switch"><input class="form-check-input" type="checkbox" v-model="options.group">按专辑创建子目录</label>
          <label class="form-check form-switch"><input class="form-check-input" type="checkbox" v-model="options.parallel">提前加载下一首曲目</label>
          <p>批量任务跳过已处理的曲目。点击单曲“重下”可再次保存。</p>
          <button class="btn subtle text-danger px-0" :disabled="!records.size" @click="open('clear')">清除下载记录（{{records.size}}）</button>
        </fieldset>
        <p v-if="state.busy">当前任务结束后可以更改设置。</p>
      </template>
      <template v-else-if="modal==='detail'">
        <a v-if="detail?.banner" class="detail-banner" :href="detail.banner" target="_blank" rel="noopener noreferrer"
           aria-label="查看专辑大图（新标签页）" title="查看原图">
          <img :src="detail.banner" :alt="track.album+' 专辑大图'" @error="detail.banner=''">
        </a>
        <div class="detail-content">
          <div class="detail d-flex gap-3 align-items-center">
            <img :src="detail?.cover || track.cover || mark" alt="专辑封面" @error="fallback">
            <div><h3>{{track.name}}</h3><p>{{track.artist}}</p><p>{{track.album}}</p></div>
          </div>
          <p v-if="detailError" class="text-danger">{{detailError}}</p>
          <template v-else-if="detail">
            <p class="intro" v-if="detail.intro">{{detail.intro}}</p>
            <label class="w-100">音频地址<input readonly class="form-control mt-1" :value="detail.audio" @click="$event.target.select()"></label>
            <label class="w-100 mt-3">歌词地址<input readonly class="form-control mt-1" :value="detail.lyric || '无歌词'" @click="$event.target.select()"></label>
          </template>
          <p v-else>正在读取详情…</p>
        </div>
      </template>
      <template v-else-if="modal==='all'">
        <p>将处理整个曲目库中的 {{songs.length-historyCount}} 首未完成曲目，忽略搜索和筛选条件。请确认有足够的流量、磁盘空间和保存权限，并保持页面打开。</p>
        <p v-if="folder">逐首写入「{{folder.name}}」。</p>
        <p v-else>{{available ? '可在下载设置中选择目录，直接写入文件。' : ''}}使用浏览器保存时，每批都要点击“保存 ZIP”。</p>
      </template>
      <template v-else-if="modal==='clear'">
        <p>清除当前保存方式的记录？已保存的文件会保留。</p>
      </template>
      <template v-else-if="modal==='failures'">
        <div v-for="[key,record] of failed" :key="key"><strong>{{record.track.name}}</strong><p>{{record.message}}</p></div>
      </template>
      <template v-else-if="modal==='ride'">
        <p>你发现了骑行彩蛋！新标签页未能自动打开，可以手动打开。</p>
      </template>
      <About v-else-if="modal==='about'"/>
    </template>
    <template #footer>
      <button v-if="modal==='settings'||modal==='about'" class="btn subtle me-auto" @click="openGuide"><Icon name="info-circle"/>使用引导</button>
      <button v-if="modal==='settings'||modal==='about'" class="btn primary" data-bs-dismiss="modal">完成</button>
      <template v-else-if="modal==='detail'">
        <button class="btn bordered" :disabled="state.busy" @click="album(track.albumCid)">下载专辑</button>
        <button class="btn primary" :disabled="state.busy" @click="single(track)"><Icon name="download"/>下载单曲</button>
      </template>
      <template v-else-if="modal==='all'">
        <button class="btn bordered" data-bs-dismiss="modal">取消</button>
        <button class="btn primary" id="confirm-all" @click="start(songs)">开始下载</button>
      </template>
      <template v-else-if="modal==='clear'">
        <button class="btn bordered" @click="open('settings')">返回</button>
        <button class="btn btn-danger" @click="jobs.clearHistory();close()">确认清除</button>
      </template>
      <button v-else-if="modal==='failures'" class="btn primary" :disabled="state.busy" @click="start([...failed.values()].map(x=>x.track),{force:true})">重试失败曲目</button>
      <a v-else-if="modal==='ride'" class="btn primary" href="./ride.html" target="_blank" rel="noopener noreferrer">打开骑行彩蛋</a>
    </template>
  </AppModal>
</template>
