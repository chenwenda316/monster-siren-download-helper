import MP3Tag from 'mp3tag.js'

const ascii = data => String.fromCharCode(...data)

export function format(bytes) {
  if (bytes.length < 12) throw Error('音频数据不完整')
  const header = ascii(bytes.subarray(0, 4))
  if (header === 'RIFF' && ascii(bytes.subarray(8, 12)) === 'WAVE') return 'wav'
  if (header === 'fLaC') return 'flac'
  if (header.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return 'mp3'
  throw Error('音频格式不受支持')
}

export function coverInfo(bytes) {
  if (!bytes) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  if (bytes.length > 25 && view.getUint32(0) === 0x89504e47) {
    return { bytes, mime:'image/png', width:view.getUint32(16), height:view.getUint32(20),
      depth:bytes[24] * ([1,0,3,1,2,0,4][bytes[25]] || 1) }
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    for (let i=2; i+10<bytes.length && bytes[i] === 255;) {
      const marker = bytes[i+1]
      if (marker === 255) { i++; continue }
      if (marker >= 192 && marker <= 207 && ![196,200,204].includes(marker)) {
        return { bytes, mime:'image/jpeg', width:view.getUint16(i+7), height:view.getUint16(i+5), depth:bytes[i+4] * bytes[i+9] }
      }
      i += view.getUint16(i+2) + 2
    }
  }
  throw Error('封面不是有效的 JPEG 或 PNG')
}

// mp3tag.js reads the old tag before filling gaps. Retain the ID3 version, existing
// pictures, unsupported frames and ID3v1. Refuse a rewrite that drops a frame type.
export function tagMp3(bytes, tags) {
  const buffer = bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
  const mp3 = new MP3Tag(buffer)
  mp3.read({unsupported:true})
  if (mp3.error) throw Error('无法安全读取 ID3')
  const version = mp3.tags.v2Details?.version?.[0] || 4
  if (![3,4].includes(version)) throw Error('特殊 ID3 版本，无法安全补写')
  const v2 = mp3.tags.v2 ||= {}
  v2.TIT2 ||= mp3.tags.v1?.title || tags.title
  v2.TALB ||= mp3.tags.v1?.album || tags.album
  if (tags.artist) v2.TPE1 ||= mp3.tags.v1?.artist || tags.artist
  if (tags.lyrics && !v2.USLT?.length) v2.USLT = [{language:'zho',descriptor:'',text:tags.lyrics}]
  if (tags.cover && !v2.APIC?.some(p => p.type === 3)) {
    v2.APIC = [...(v2.APIC || []), {format:tags.cover.mime,type:3,description:'',data:Array.from(tags.cover.bytes)}]
  }
  const keys = Object.keys(v2)
  mp3.save({id3v1:{include:!!mp3.tags.v1},id3v2:{version,unsupported:true,encoding:version === 4 ? 'utf-8' : 'utf-16'}})
  if (mp3.error) throw Error('无法安全写入 ID3')
  const verify = MP3Tag.readBuffer(mp3.buffer,{unsupported:true})
  if (keys.some(key => !(key in (verify.v2 || {})))) throw Error('ID3 字段校验失败')
  return new Blob([mp3.buffer],{type:'audio/mpeg'})
}

export function wavInfo(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const u16 = p => view.getUint16(p,true), u32 = p => view.getUint32(p,true)
  let rate, channels, bits, validBits, floating, stride, start, length
  // Only the PCM format and samples are inputs to conversion. Skip LIST, ID3,
  // BEXT and other source metadata, including unrecognised private RIFF chunks.
  for (let offset=12; offset+8<=bytes.length;) {
    const id = ascii(bytes.subarray(offset,offset+4))
    const size = u32(offset+4)
    const p = offset+8, end = p+size
    if (end > bytes.length) throw Error('WAV 数据被截断')
    if (id === 'fmt ') {
      if (size < 16 || bits !== undefined) throw Error('WAV 格式块无效')
      let kind = u16(p)
      channels = u16(p+2); rate = u32(p+4); stride = u16(p+12); bits = u16(p+14)
      validBits = bits
      if (kind === 0xfffe) {
        // WAVEFORMATEXTENSIBLE: the first DWORD of the standard audio GUID is the format tag.
        const suffix = [0,0,16,0,128,0,0,170,0,56,155,113]
        if (size < 40 || u16(p+16) < 22 || !suffix.every((v,i) => bytes[p+28+i] === v))
          throw Error('WAV 扩展格式无效')
        kind = u32(p+24)
        validBits = u16(p+18) || bits
      }
      floating = kind === 3
      if (kind !== 1 && !floating) throw Error('仅支持整数 PCM 和 IEEE 浮点 WAV')
    } else if (id === 'data') {
      if (start) throw Error('暂不支持多段 WAV')
      start = p; length = size
    }
    offset = end+(size&1)
  }
  const validDepth = floating ? [32,64].includes(bits) && validBits === bits
    : [8,16,24,32].includes(bits) && validBits >= 4 && validBits <= bits
  if (!start || !length || !rate || channels < 1 || channels > 8 || !validDepth ||
      stride !== channels*bits/8 || length%stride) throw Error('WAV 采样参数或长度无效')
  // Extensible PCM is left-aligned. Only discard low-order padding if it is all zero.
  // A mislabeled file with non-zero padding retains the whole container precision.
  if (validBits < bits) {
    const mask = (1 << (bits-validBits)) - 1
    for (let i=start; i<start+length; i+=bits/8) {
      const low = bits === 32 ? u32(i) : bits === 24 ? u16(i) | bytes[i+2]<<16 : bits === 16 ? u16(i) : bytes[i]
      if (low & mask) { validBits = bits; break }
    }
  }
  return { channels, rate, bits, validBits, floating, frames:length/stride, pcm:bytes.subarray(start,start+length) }
}

// When reducing precision, quantize directly from the original samples once.
// The source bytes, including WAV metadata and float bits, remain untouched.
export function prepareFlacInput(wav) {
  const { pcm, channels, bits } = wav
  const target = 24
  if (!wav.floating && wav.validBits <= target) return {wav,exact:true,warning:'',notice:''}
  const view = new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength)
  const step = bits / 8
  const read = !wav.floating ? i => view.getInt32(i,true) / 2**31 :
    bits === 32 ? i => view.getFloat32(i,true) : i => view.getFloat64(i,true)
  const scale = 2 ** (target - 1)
  let peak = 0, invalid = 0, exact = true
  for (let i=0;i<pcm.length;i+=step) {
    const x = read(i)
    if (!Number.isFinite(x)) { invalid++; exact = false; continue }
    peak = Math.max(peak,Math.abs(x))
    // Positive full scale is one step outside signed PCM. Preserve signed zero in the original.
    if (exact && (x < -1 || x >= 1 || !Object.is(((x * scale) | 0) / scale,x))) exact = false
  }
  const factor = peak > 1 ? (scale - 1) / peak : scale
  const conversion = wav.validBits + ' 位' + (wav.floating ? '浮点' : '整数') + ' WAV 已转为 ' + target + ' 位 FLAC'
  const notes = []
  if (peak > 1) notes.push('峰值超限，已统一降低各声道音量以避免削波')
  if (invalid) notes.push(invalid + ' 个非有限采样已替换为静音')
  if (!exact) notes.push('部分采样无法精确还原，已保留原 WAV')

  // Stream blocks into the buffered FLAC encoder to avoid another full-size PCM copy.
  let offset = 0
  const stream = new ReadableStream({
    pull(controller) {
      const count = Math.min(8192 * channels,(pcm.length - offset) / step)
      const block = new Uint8Array(count * 4)
      const out = new DataView(block.buffer)
      for (let i=0;i<count;i++,offset+=step) {
        const x = read(offset)
        const y = Number.isFinite(x) ? x * factor : 0
        const rounded = y < 0 ? -Math.round(-y) : Math.round(y)
        // wav2flac expects left-aligned valid bits in an s32 input container.
        const sample = Math.max(-scale,Math.min(scale-1,rounded))
        out.setInt32(i*4,sample << (32 - target),true)
      }
      controller.enqueue(block)
      if (offset === pcm.length) controller.close()
    }
  })
  return {
    wav:{...wav, pcm:stream, bits:32, validBits:target, floating:false},
    exact,
    notice:exact ? conversion + '，采样值可精确还原' : '',
    warning:exact ? '' : [conversion,...notes].join('。')
  }
}

// Only for the STREAMINFO-only FLAC produced below. Let TagLib build the
// metadata without copying the whole recording into a second WASM heap.
export async function tagConvertedFlac(taglib, encoded, tags) {
  const fields = {}
  for (const key of ['title','artist','album','albumArtist','lyrics']) {
    if (typeof tags[key] === 'string' && tags[key].trim()) fields[key] = tags[key]
  }
  if (!Object.keys(fields).length && !tags.cover) return encoded
  const stream = new Uint8Array(await encoded.slice(0,42).arrayBuffer())
  if (stream.length !== 42 || stream[4] !== 0x80) throw Error('FLAC 文件头不符合预期')
  const file = await taglib.open(stream,{partial:false,readAudioProperties:false})
  try {
    file.setProperties(fields,{strict:true})
    if (tags.cover) file.setPictures([{
      type:'FrontCover', mimeType:tags.cover.mime, data:tags.cover.bytes
    }])
    if (!file.save()) throw Error('FLAC 标签保存失败')
    const header = file.getFileBuffer()
    // The last-block flag changes when TagLib appends metadata. The sample
    // format, frame count and PCM checksum must all be identical.
    if (header.length <= 42 || header[4] !== 0 ||
        !stream.every((v,i)=>i===4 || v===header[i])) throw Error('FLAC 文件头校验失败')
    return new Blob([header,encoded.slice(42)],{type:'audio/flac'})
  } finally { file.dispose() }
}

// Feed only integer sample bytes to wav2flac. No Float32 intermediate or source tags.
export async function encodeFlac(encode, wav, onProgress) {
  const {rate,channels,bits,validBits,floating,pcm,frames} = wav
  if (floating) throw Error('FLAC 不支持无损保存浮点采样')
  const output = await encode(pcm,{
    pcm:{sampleRate:rate,channels,format:bits === 8 ? 'u8' : 's'+bits},
    bitsPerSample:validBits,dither:'none',tags:false,seekPointInterval:0,padding:0,
    onProgress:({samplesOut}) => onProgress?.(Math.floor(100*samplesOut/frames))
  })
  // Verify the STREAMINFO-only header, sample format and frame count before tagging.
  const view = new DataView(output.buffer,output.byteOffset,output.byteLength)
  if (output.length <= 42 || ascii(output.subarray(0,4)) !== 'fLaC' || view.getUint32(4) !== 0x80000022 ||
      view.getUint32(18) !== rate*4096 + (channels-1)*512 + (validBits-1)*16 ||
      view.getUint32(22) !== frames) throw Error('FLAC 数据校验失败')
  return new Blob([output],{type:'audio/flac'})
}
