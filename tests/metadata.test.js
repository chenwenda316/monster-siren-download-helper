import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { encode } from 'wav2flac/min'
import { TagLib } from 'taglib-wasm'
import { encodeFlac, tagConvertedFlac, coverInfo, wavInfo, prepareFlacInput } from '../web/audio.js'
import { albumArt } from '../web/client.js'

function chunk(id, bytes) {
  const header = Buffer.alloc(8)
  header.write(id)
  header.writeUInt32LE(bytes.length, 4)
  return Buffer.concat([header, bytes, Buffer.alloc(bytes.length & 1)])
}

function syntheticWav(pcm, {bits=32,kind=1,validBits=bits,extensible=false,channels=1}={}) {
  const fmt = Buffer.alloc(extensible ? 40 : 16)
  fmt.writeUInt16LE(extensible ? 0xfffe : kind)
  fmt.writeUInt16LE(channels,2)
  fmt.writeUInt32LE(44100,4)
  fmt.writeUInt32LE(44100*channels*bits/8,8)
  fmt.writeUInt16LE(channels*bits/8,12)
  fmt.writeUInt16LE(bits,14)
  if (extensible) {
    fmt.writeUInt16LE(22,16)
    fmt.writeUInt16LE(validBits,18)
    fmt.writeUInt32LE(kind,24)
    fmt.write('00001000800000aa00389b71',28,'hex')
  }
  const info = Buffer.concat([Buffer.from('INFO'), chunk('INAM', Buffer.from('old-title\0')),
    chunk('ICMT', Buffer.from('private-note\0'))])
  return chunk('RIFF', Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt),
    chunk('LIST', info), chunk('data', pcm)]))
}

test('WAV conversion writes only nonempty API tags and preserves encoded FLAC frames', async () => {
  const pcm = Buffer.alloc(8200 * 2)
  pcm.writeInt16LE(32767, pcm.length - 2)
  const encoded = await encodeFlac(encode, wavInfo(syntheticWav(pcm,{bits:16})))
  const raw = Buffer.from(await encoded.arrayBuffer())
  assert.equal(raw[4], 0x80) // STREAMINFO is the only metadata block
  assert.ok(raw.length > 42)
  const taglib = await TagLib.initialize({
    wasmBinary: readFileSync(new URL(import.meta.resolve('taglib-wasm/taglib-web.wasm')))
  })
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const tags = {title:'测试 / 01', artist:'艺人', album:'专辑', albumArtist:'专辑艺人',
    lyrics:'[00:00.00]TEST', cover:coverInfo(png), year:2025, composer:'unknown', trackNumber:5}
  const result = await tagConvertedFlac(taglib, encoded, tags)
  const tagged = Buffer.from(await result.arrayBuffer())
  assert.ok(!tagged.includes('old-title') && !tagged.includes('private-note'))
  assert.deepEqual(tagged.subarray(5,42), raw.subarray(5,42)) // unchanged STREAMINFO
  const frames = raw.subarray(42)
  assert.deepEqual(tagged.subarray(-frames.length), frames)
  const file = await taglib.open(tagged, {partial:false})
  try {
    assert.deepEqual({...file.properties()}, {
      title:[tags.title], artist:[tags.artist], album:[tags.album], albumArtist:[tags.albumArtist]
    })
    assert.deepEqual(file.getLyrics(), [{text:tags.lyrics}])
    const [picture] = file.getPictures()
    assert.equal(picture.type, 'FrontCover')
    assert.equal(picture.mimeType, 'image/png')
    assert.deepEqual(Buffer.from(picture.data), png)
  } finally { file.dispose() }
  const blank = await tagConvertedFlac(taglib, encoded, {title:'  ', artist:null, comment:'private-note'})
  assert.deepEqual(Buffer.from(await blank.arrayBuffer()), raw)
})

function signedPcm(samples,bits) {
  const width = bits/8
  const pcm = Buffer.alloc(samples.length*width)
  samples.forEach((n,i)=>pcm.writeIntLE(n,i*width,width))
  return pcm
}

async function verifyConversion(bytes,expected,bits=24) {
  const original = Buffer.from(bytes)
  const input = wavInfo(bytes)
  const result = prepareFlacInput(input)
  const progress = []
  const flac = await encodeFlac(encode,result.wav,p => progress.push(p))
  const header = Buffer.from(await flac.slice(0,42).arrayBuffer())
  assert.equal(progress.at(-1),100)
  assert.equal(header.readUInt32BE(18) >>> 12,input.rate)
  assert.equal(((header.readUInt16BE(20) >> 9) & 7)+1,input.channels)
  assert.equal(((header.readUInt16BE(20) >> 4) & 31)+1,bits)
  // FLAC stores the MD5 of the uncompressed, signed, little-endian samples.
  assert.deepEqual(header.subarray(26),createHash('md5').update(signedPcm(expected,bits)).digest())
  assert.deepEqual(bytes,original)
  return result
}

test('8-, 16- and 24-bit PCM retain their original depth and samples', async () => {
  for (const bits of [8,16,24]) {
    const scale = 2**(bits-1)
    const values = [-scale,-1,0,1,scale-1]
    const pcm = bits===8 ? Buffer.from(values.map(n=>n+128)) : signedPcm(values,bits)
    const result = await verifyConversion(syntheticWav(pcm,{bits}),values,bits)
    assert.equal(result.exact,true)
    assert.equal(result.warning,'')
    assert.equal(result.notice,'')
  }
})

test('32-bit integer PCM is rounded to 24 bits even when mislabeled as padded 24-bit', async () => {
  const pcm = signedPcm([-2147483648,2147483647,-16777217,16777217,-128,127,128],32)
  for (const options of [{},{extensible:true},{extensible:true,validBits:24}]) {
    const result = await verifyConversion(syntheticWav(pcm,options),[-8388608,8388607,-65536,65536,-1,0,1])
    assert.equal(result.exact,false)
    assert.equal(result.notice,'')
    assert.match(result.warning,/32 位整数 WAV.*24 位 FLAC.*保留原 WAV/)
  }
})

test('32-bit containers with only 24 significant bits are exactly representable', async () => {
  const values = [-8388608,-1,0,1,8388607]
  const pcm = signedPcm(values.map(n=>n*256),32)
  for (const options of [{},{extensible:true,validBits:24}]) {
    const result = await verifyConversion(syntheticWav(pcm,options),values)
    assert.equal(result.exact,true)
    assert.equal(result.warning,'')
    if (options.validBits===24) assert.equal(result.notice,'')
    else assert.match(result.notice,/32 位整数 WAV.*24 位 FLAC.*精确还原/)
  }
})

function verifyFloat(values,expected,options={}) {
  const bits = options.bits ?? 32
  const samples = Buffer.alloc(values.length * bits/8)
  values.forEach((v,i) => bits===32 ? samples.writeFloatLE(v,i*4) : samples.writeDoubleLE(v,i*8))
  return verifyConversion(syntheticWav(samples,{kind:3,...options}),expected)
}

test('32- and 64-bit IEEE float convert to signed 24-bit FLAC without changing gain', async () => {
  for (const bits of [32,64]) {
    const result = await verifyFloat([0,-1,0.5,-0.375,1-2**-23,2**-23,-(2**-23)],
      [0,-8388608,4194304,-3145728,8388607,1,-1],{bits,extensible:bits===32})
    assert.equal(result.exact,true)
    assert.equal(result.warning,'')
    assert.match(result.notice,new RegExp(bits+' 位浮点 WAV.*24 位 FLAC.*精确还原'))
  }
})

test('floating-point samples are rounded directly to 24 bits without double rounding', async () => {
  const result = await verifyFloat([2**-24 - 2**-33,2**-24,-(2**-24)],[0,1,-1],{bits:64})
  assert.equal(result.exact,false)
  assert.equal(result.notice,'')
  assert.match(result.warning,/64 位浮点 WAV.*24 位 FLAC.*保留原 WAV/)
})

test('overload in the last stereo frame attenuates the entire stream equally', async () => {
  const input = Array(8193*2).fill(0), output = Array(input.length).fill(0)
  input[0] = 0.5
  input[1] = -1
  input[input.length-1] = 2
  output[0] = 2097152
  output[1] = -4194304
  output[output.length-1] = 8388607
  const result = await verifyFloat(input,output,{channels:2})
  assert.equal(result.exact,false)
  assert.match(result.warning,/避免削波.*保留原 WAV/)
})

test('rounding, positive full scale, signed zero and non-finite values trigger warnings', async () => {
  for (const [input,output] of [[2**-31,0],[-0,0],[1,8388607],[-(2**-24),-1]]) {
    const result = await verifyFloat([input],[output])
    assert.equal(result.exact,false)
    assert.equal(result.notice,'')
    assert.match(result.warning,/32 位浮点 WAV.*24 位 FLAC.*保留原 WAV/)
  }
  const invalid = await verifyFloat([Infinity,-Infinity,NaN,0.5],[0,0,0,4194304],{bits:64,extensible:true})
  assert.match(invalid.warning,/3 个非有限采样.*保留原 WAV/)
})

test('albumArt keeps square covers separate from banners and falls back only to a cover', t => {
  const previous = globalThis.location
  globalThis.location = new URL('https://example.test/')
  t.after(() => {
    if (previous === undefined) delete globalThis.location
    else globalThis.location = previous
  })
  const cover = 'https://web.hycdn.cn/cover.png', banner = 'https://web.hycdn.cn/banner.png'
  assert.deepEqual(albumArt({coverUrl:cover, coverDeUrl:banner}), {cover, banner})
  assert.deepEqual(albumArt({coverDeUrl:banner}), {cover:'', banner})
  assert.deepEqual(albumArt({coverDeUrl:cover}, cover), {cover, banner:''})
  assert.deepEqual(albumArt({coverUrl:'https://other.test/pic.png'}, cover), {cover, banner:''})
  assert.deepEqual(albumArt(null), {cover:'', banner:''})
})
