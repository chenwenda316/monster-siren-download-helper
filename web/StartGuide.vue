<script setup>
import { computed, ref } from 'vue'
import AppModal from './AppModal.vue'
import Icon from './Icon.vue'
import { browserTip, downloadLocation } from './guide.js'

const props = defineProps({
  profile:Object, returningTo:String, folderName:String, choose:Function, busy:Boolean
})
const emit = defineEmits(['skip','finish'])
const directory = ref(props.profile.canPick && (!props.returningTo || !!props.folderName))
const choosing = ref(false), cancelled = ref(false)
const device = computed(() => props.profile.ios ? 'iPhone / iPad' : props.profile.mobile ? '移动端' : '桌面端')
const steps = computed(() => [
  {
    title:'查找曲目或专辑',
    text:'搜索歌名、艺人或专辑。点击曲目封面查看详情，切换到“专辑”可整张下载。'
  },
  directory.value ? {
    title:'直接写入所选目录',
    text:'文件会逐首写入所选目录。下次打开会记住此目录，写入权限失效时会提醒你重新授权。'
  } : {
    title:'在页面底部确认保存',
    text:'单个文件点击“保存文件”。多个文件按约 96\u00a0MiB 分批打包，每批都要点击“保存 ZIP”。'
  },
  directory.value ? {
    title:'查看进度和失败记录',
    text:'底部显示当前进度。点击“失败”可重试，在“运行日志”中可查看转换格式与保存结果。'
  } : {
    title:'找到下载的文件',
    text:downloadLocation(props.profile)
  }
])

async function start() {
  if (choosing.value || props.busy) return
  if (directory.value) {
    choosing.value = true
    try { cancelled.value = !await props.choose() }
    finally { choosing.value = false }
    if (cancelled.value) return
  }
  emit('finish',directory.value)
}
</script>

<template>
  <AppModal title="使用引导" class="start-guide" @closed="emit('skip')">
    <div class="guide-heading">
      <h3>{{profile.canPick ? '选择保存方式' : '使用浏览器保存'}}</h3>
      <span>{{profile.name}} · {{device}}</span>
    </div>
    <p>{{browserTip(profile)}}</p>
    <div class="guide-modes" v-if="profile.canPick" role="group" aria-label="保存方式">
      <button v-for="direct in [true,false]" :key="String(direct)" type="button"
              :aria-pressed="directory===direct" :disabled="choosing" @click="directory=direct;cancelled=false">
        <Icon :name="direct?'folder2-open':'file-earmark-zip'"/>
        <span>{{direct ? '指定目录' : '浏览器保存'}}</span>
        <Icon v-if="directory===direct" name="check2-circle"/>
      </button>
    </div>
    <ol class="guide-steps">
      <li v-for="step in steps" :key="step.title">
        <strong>{{step.title}}</strong>
        <p>{{step.text}}</p>
      </li>
    </ol>
    <p v-if="cancelled" role="status" class="guide-message">未选择新目录。可重试或切换到“浏览器保存”。</p>
    <p v-else-if="busy" class="guide-note">当前任务结束后可以更改保存方式。</p>
    <p v-else-if="folderName && directory" class="guide-note">当前目录为「{{folderName}}」。</p>
    <p v-else class="guide-note">以后可在“下载设置”中更改保存方式或重看引导。</p>
    <template #footer>
      <button class="btn subtle me-auto" :disabled="choosing" @click="emit('skip')">
        {{returningTo ? '返回' + returningTo : '跳过'}}
      </button>
      <button v-if="!busy" class="btn primary" :disabled="choosing" @click="start">
        <Icon v-if="directory" name="folder2-open"/>
        {{directory ? (folderName ? '更改目录' : '选择目录') : (folderName ? '切换到浏览器保存' : '开始使用')}}
      </button>
    </template>
  </AppModal>
</template>

<style scoped>
.guide-heading{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:9px}
.guide-heading h3{margin:0;font-size:17px}
.guide-heading span{font-size:12px;font-weight:500;color:var(--accent);background:#e8f5f3;border-radius:20px;padding:3px 10px}
.guide-modes{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:0 0 20px}
.guide-modes button{display:flex;align-items:center;gap:8px;min-height:51px;padding:0 14px;font-weight:600;border:1px solid #d9e3e9;border-radius:10px}
.guide-modes button[aria-pressed=true]{color:var(--accent);border-color:var(--accent);background:#f0faf8}
.guide-modes button:focus-visible{outline:3px solid #5bafac;outline-offset:2px}
.guide-modes .icon:first-child{font-size:18px}
.guide-modes .icon:last-child{margin-left:auto}
.guide-steps{list-style:none;counter-reset:step;padding:0;margin:0}
.guide-steps li{position:relative;padding-left:35px;counter-increment:step}
.guide-steps li::before{content:counter(step);position:absolute;inset:0 auto auto 0;font-size:13px;font-weight:600;text-align:center;line-height:24px;width:24px;background:#eaf1f6;color:#405873;border-radius:50%}
.guide-steps p{margin:4px 0 16px}
.guide-note,.guide-message{font-size:13px;overflow-wrap:anywhere}
.guide-message{color:#905407}
@media(max-width:420px){
  .guide-modes button{padding:0 9px;font-size:13px;gap:6px}
  .guide-steps li{padding-left:31px}
}
</style>
