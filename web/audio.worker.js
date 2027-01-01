import { format, encodeFlac, coverInfo, tagConvertedFlac, tagMp3, wavInfo, prepareFlacInput } from './audio.js'

function describeWav({floating,bits,validBits,rate,channels}) {
  const kind = floating ? '浮点' : '整数'
  const container = validBits === bits ? '' : '（'+bits+' 位容器）'
  return 'WAV · '+validBits+' 位'+kind+container+' · '+rate+' Hz · '+channels+' 声道'
}

self.onmessage = async ({data}) => {
  try {
    const {bytes, tags, keep, codec} = data
    const type = format(bytes)
    let wav = type === 'wav' ? wavInfo(bytes) : null
    const inputFormat = wav ? describeWav(wav) : type.toUpperCase()
    const float32 = wav?.floating === true && wav.bits === 32
    const files = []
    const warnings = []
    let notice = ''
    if (data.warning) warnings.push(data.warning)
    if (type !== 'flac' && tags.cover) {
      try { tags.cover = coverInfo(tags.cover) }
      catch { tags.cover = null; warnings.push('封面格式无效，已跳过封面') }
    }
    if (wav) {
      self.postMessage({stage:'检查采样精度和峰值',percent:0})
      const converted = prepareFlacInput(wav)
      wav = converted.wav
      notice = converted.notice
      const keepOriginal = keep || !converted.exact
      if (converted.warning) warnings.push(converted.warning)
      self.postMessage({stage:'加载 FLAC 组件',percent:0})
      const { init, encode } = await import(/* @vite-ignore */ codec + 'wav2flac.min.js')
      await init(codec + 'wav2flac.wasm',{signal:AbortSignal.timeout?.(30000)})
      let blob = await encodeFlac(encode,wav,percent => self.postMessage({stage:'转换 FLAC',percent}))
      self.postMessage({stage:'写入 FLAC 标签',percent:100})
      try {
        // Keep the browser build and its WASM sibling lazy, like wav2flac.
        const { TagLib } = await import(/* @vite-ignore */ codec + 'taglib.browser.js')
        const taglib = await TagLib.initialize({wasmUrl:codec + 'taglib-web.wasm'})
        blob = await tagConvertedFlac(taglib,blob,tags)
      } catch (e) {
        warnings.push('标签写入失败，已保留无标签的 FLAC（' + e.message + '）')
      }
      files.push({ext:'flac',blob})
      if (keepOriginal) files.push({ext:'wav',blob:new Blob([bytes],{type:'audio/wav'})})
    } else if (type === 'mp3') {
      try { files.push({ext:'mp3',blob:tagMp3(bytes,tags)}) }
      catch (e) {
        warnings.push(e.message + '，已保留原始文件')
        files.push({ext:'mp3',blob:new Blob([bytes],{type:'audio/mpeg'})})
      }
    } else {
      files.push({ext:'flac',blob:new Blob([bytes],{type:'audio/flac'})})
    }
    if (tags.lyrics) files.push({ext:'lrc',blob:new Blob([tags.lyrics],{type:'text/plain;charset=utf-8'})})
    self.postMessage({files,warning:warnings.join('。'),notice,inputFormat,float32,flacBits:wav?.validBits})
  } catch (e) { self.postMessage({error:e.message || '音频处理失败'}) }
}
