<script setup>
import { onBeforeUnmount, useTemplateRef } from 'vue'
import Collapse from 'bootstrap/js/dist/collapse'
import githubIcon from 'bootstrap-icons/icons/github.svg'
import { version } from '../package.json'

const faq = useTemplateRef('faq')
const questions = [
  {
    id:'location',
    question:'下载的歌存到哪里了？',
    answer:'指定目录后，歌曲默认按专辑分文件夹保存。用「浏览器保存」时，先点页面底部的「保存文件」或「保存 ZIP」，再到浏览器的下载列表里找。'
  },
  {
    id:'zip',
    question:'为什么只下载一首歌，也会有 ZIP 压缩包？',
    answer:'一首歌可能还带有歌词或原始音频。用浏览器保存时，这些文件会打包成 ZIP，解压后就能播放。分批下载时，每批都要点一次「保存 ZIP」。'
  },
  {
    id:'permission',
    question:'上次选过文件夹，还要再选吗？',
    answer:'同一个浏览器会记住你在本站选的文件夹。如果弹窗提示「重新授权」，核对文件夹名后允许写入即可。关掉了弹窗，也可以在页面底部重新授权。'
  },
  {
    id:'retry',
    question:'有几首歌下载失败，要全部重下吗？',
    answer:'不用。点页面底部的「失败」查看原因，解决后点「重试失败曲目」。想再次下载已保存的歌，点歌名右侧的「重下」。'
  },
  {
    id:'formats',
    question:'为什么同一首歌有 FLAC 和 WAV 两个文件？',
    answer:'FLAC 是转换后的歌曲，WAV 是原文件。为了让更多播放器能播放，下载器会把 32 位及以上的 WAV 转成 24 位 FLAC。转换时如果会损失精度，就会自动保留原文件。你也可以在「下载设置」里勾选「转换 FLAC 后保留原始 WAV」。'
  },
  {
    id:'artwork',
    question:'为什么有些歌没有封面或歌词？',
    answer:'下载器只写入能获取的歌曲信息。封面用的是方形专辑图，详情页的横图只用于展示。有歌词时，还会在歌曲旁边保存一个同名的 LRC 歌词文件。'
  },
  {
    id:'history',
    question:'清除下载记录会删掉歌曲吗？',
    answer:'不会。清除记录后，批量下载时可能会再次下载这些歌。清空「运行日志」只会删掉日志，已保存的歌曲和下载记录都会保留。'
  }
]

onBeforeUnmount(() => {
  for (const panel of faq.value.querySelectorAll('.accordion-collapse')) {
    // Finish any pending Bootstrap callback before disposing a closing dialog.
    if (panel.classList.contains('collapsing')) panel.dispatchEvent(new Event('transitionend'))
    Collapse.getInstance(panel)?.dispose()
  }
})
</script>

<template>
  <section class="about">
    <h3>塞壬唱片下载器 <span>Web {{version}}</span></h3>
    <p>支持搜索曲目、整张专辑下载和批量导出。请仅保存你有权使用的内容。</p>
    <h3>常见问题</h3>
    <div id="about-faq" ref="faq" class="accordion mb-3">
      <div v-for="{id,question,answer} in questions" :key="id" class="accordion-item">
        <h4 class="accordion-header">
          <button type="button" class="accordion-button collapsed" data-bs-toggle="collapse"
                  :data-bs-target="'#answer-'+id" :aria-controls="'answer-'+id" aria-expanded="false">
            {{question}}
          </button>
        </h4>
        <div :id="'answer-'+id" class="accordion-collapse collapse" data-bs-parent="#about-faq">
          <div class="accordion-body">{{answer}}</div>
        </div>
      </div>
    </div>
    <div class="about-credits">
      <a class="about-repo" href="https://github.com/chenwenda316/monster-siren-download-helper" target="_blank" rel="noopener">
        <strong><img :src="githubIcon" alt="" width="18" height="18">GitHub 仓库</strong>
        <span>chenwenda316/<wbr>monster-siren-download-helper</span>
      </a>
      <a href="./LICENSES.txt" target="_blank" rel="noopener">第三方许可</a>
    </div>
    <p class="mb-0">本工具为非官方项目，免费提供，不以营利为目的。音乐、歌词和封面等内容的权利归各自权利人所有。</p>
  </section>
</template>
