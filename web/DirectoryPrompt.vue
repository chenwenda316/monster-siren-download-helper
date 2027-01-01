<script setup>
import AppModal from './AppModal.vue'
import Icon from './Icon.vue'

defineProps({ name:String, legacy:Boolean, busy:Boolean, denied:Boolean })
const emit = defineEmits(['closed','authorize','choose','browser'])
</script>

<template>
  <AppModal :title="legacy ? '继续使用以前的目录？' : '重新授权下载目录'" @closed="emit('closed')">
    <p class="mb-2">{{ legacy ? '你曾在这个浏览器中选过以下目录。' : '已记住上次选择的目录，需要你允许写入。' }}</p>
    <div class="directory"><Icon name="folder2-open"/><strong>{{name}}</strong></div>
    <p v-if="denied" role="alert" class="text-danger">未获得写入权限。请在浏览器中允许访问，或更改目录、改用浏览器保存。</p>
    <p v-else-if="legacy">确认后会记住此目录。你也可以选择其他保存方式。</p>
    <p v-else>点击「重新授权」，按浏览器提示允许访问。也可以先关闭，稍后在页面底部重新授权。</p>
    <template #footer>
      <button class="btn subtle me-auto" :disabled="busy" @click="emit('browser')">浏览器保存</button>
      <button class="btn bordered" :disabled="busy" @click="emit('choose')">更改目录</button>
      <button class="btn primary" :disabled="busy" @click="emit('authorize')">{{legacy ? '使用此目录' : '重新授权'}}</button>
    </template>
  </AppModal>
</template>

<style scoped>
.directory{display:flex;align-items:center;gap:10px;padding:12px 15px;background:#eff8f7;color:var(--accent);border-radius:10px;margin-bottom:14px;overflow-wrap:anywhere}
.directory .icon{flex:none;font-size:20px}
</style>
