<script setup>
import { computed, ref, watch } from 'vue'
import AppModal from './AppModal.vue'
import Icon from './Icon.vue'
import { levels, logLimit, logText, logTime, wavStats } from './log.js'
import { browserSave } from './save.js'

const props = defineProps({ entries:Array, unavailable:Boolean })
const emit = defineEmits(['closed','clear'])
const query = ref(''), filter = ref('all'), visible = ref(50), confirm = ref(false)
const stats = computed(() => wavStats(props.entries))
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.entries.filter(e => {
    if (filter.value === 'float' ? !e.float32 : filter.value !== 'all' && filter.value !== e.level) return false
    return !q || [e.name,e.cid,e.message,e.format].join(' ').toLowerCase().includes(q)
  })
})
watch([query,filter], () => { visible.value = 50 })
function download() {
  const name = 'MSMD-' + logTime(Date.now()).replace(/[ :]/g,'-') + '.txt'
  browserSave(new Blob(['\uFEFF',logText(filtered.value)],{type:'text/plain;charset=utf-8'}),name)
}
function clear() {
  emit('clear')
  query.value = ''
  filter.value = 'all'
  confirm.value = false
}
</script>

<template>
  <AppModal class="log-modal" :data-compact="confirm || entries.length<=3 || null" :title="confirm ? '清空运行日志' : '运行日志'" :back="confirm"
            @closed="emit('closed')" @back="confirm=false">
    <p v-if="confirm">清空当前浏览器的全部运行日志？下载记录、设置和已保存的文件都会保留。</p>
    <template v-else>
      <p v-if="unavailable" class="alert alert-warning text-dark">无法访问日志存储，当前更改可能无法保留。</p>
      <p class="log-summary">本机保留最近 {{logLimit}} 条日志，按时间倒序显示。<br v-if="stats.total">
        <span v-if="stats.total">日志中识别到 {{stats.total}} 首 WAV，其中 {{stats.floats}} 首为 32 位浮点，已按曲目去重。</span>
      </p>
      <div class="log-tools d-flex gap-2">
        <input class="form-control" v-model="query" type="search" aria-label="搜索日志" placeholder="搜索曲目、编号或日志">
        <select v-model="filter" aria-label="筛选日志" class="form-select">
          <option value="all">全部日志</option>
          <option v-for="(name,key) in levels" :value="key" :key="key">{{name}}</option>
          <option value="float">32 位浮点</option>
        </select>
      </div>
      <ol class="log-list list-unstyled mb-0">
        <li v-for="event in filtered.slice(0,visible)" :key="event.id">
          <div class="d-flex gap-2 align-items-center">
            <span class="badge" :class="'log-'+event.level">{{levels[event.level]}}</span>
            <time :datetime="new Date(event.time).toISOString()">{{logTime(event.time)}}</time>
          </div>
          <strong v-if="event.name">{{event.name}} <small>#{{event.cid}}</small></strong>
          <div v-if="event.format" class="log-format">{{event.format}}</div>
          <div>{{event.message}}</div>
        </li>
      </ol>
      <p class="text-center py-4" v-if="!filtered.length">{{entries.length ? '没有匹配的日志' : '暂无运行日志'}}</p>
      <button class="btn bordered w-100" v-if="filtered.length>visible" @click="visible+=50">显示更多</button>
    </template>
    <template #footer>
      <template v-if="confirm">
        <button class="btn bordered" @click="confirm=false">取消</button>
        <button class="btn btn-danger" @click="clear">确认清空</button>
      </template>
      <template v-else>
        <button class="btn subtle text-danger me-auto" :disabled="!entries.length" @click="confirm=true">清空日志</button>
        <button class="btn primary" :disabled="!filtered.length" @click="download"><Icon name="download"/>导出 TXT（{{filtered.length}}）</button>
      </template>
    </template>
  </AppModal>
</template>
