import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { archive, duplicateTracks, fileNames, safeName, saveToFolder } from '../web/save.js'

const track = {cid:'007',album:'春日',name:'晴天'}
const signal = new AbortController().signal
const files = ['flac','wav','lrc'].map(ext => ({ext,blob:new Blob([ext])}))

test('keep the original punctuation substitutions and ordinary track names', () => {
  assert.equal(safeName('\\/:*?"<>|'),'＼／：＊？＂＜＞｜')
  assert.equal(safeName('  晴天🌞. .  '),'晴天🌞')
  assert.equal(safeName('..'),'未命名')
  assert.doesNotMatch(safeName('a\0\x1f\ud800b\udfff'),/[\x00-\x1f\ud800-\udfff]/u)
  const [single] = fileNames(track,files,true,false)
  assert.equal(single.folder,'春日')
  assert.equal(single.name,'[春日] 晴天.flac')
  const [duplicate] = fileNames(track,files,false,true)
  assert.equal(duplicate.folder,'')
  assert.equal(duplicate.name,'[春日] 晴天 (007).flac')
})

test('protect Windows devices even with spaces, extensions and superscript digits', () => {
  for (const name of ['con','PrN .mp3','AUX','nul.wav','com1','LPT9','COM¹','lpt².txt','COM³','CONIN$','CONOUT$']) {
    assert.equal(safeName(name),'_'+name)
  }
  for (const name of ['COM10','LPT10','Con Air','auxiliary']) assert.equal(safeName(name),name)
})

test('detect aliases before downloading a single song or splitting into ZIP volumes', () => {
  const tracks = [
    {...track,album:'É:',name:'A?',cid:'001'},
    {...track,album:'e\u0301：',name:'a？.',cid:'002'},
    {...track,album:'其他',name:'a？',cid:'003'}
  ]
  assert.deepEqual(duplicateTracks(tracks),new Set(['001','002']))
})

test('empty and path-like names stay in the selected directory', () => {
  for (const value of [null,'','..','   .. ', '..\\..\\folder/dir', 'c:\\file.txt:stream','a\u202eexe.txt']) {
    const [file] = fileNames({...track,album:value,name:value},files,true)
    assert.ok(file.folder && file.name.endsWith('.flac'))
    assert.doesNotMatch(file.folder+file.name,/[\\/:*?"<>|\u202e]/)
    assert.doesNotMatch(file.folder,/[ .]$/)
  }
})

test('long names leave room for both the title and ID without cutting Unicode characters', () => {
  const long = {...track,album:'春🌸'.repeat(90),name:'晴🌞'.repeat(100)}
  const [file] = fileNames(long,files,true,false)
  const stem = file.name.slice(0,-'.flac'.length)
  assert.ok(Buffer.byteLength(file.folder) <= 90)
  assert.ok(Buffer.byteLength(stem) <= 160)
  assert.match(stem,/^\[春.+\] 晴.+ \(007\)$/u)
  assert.doesNotMatch(file.folder+stem,/[\ud800-\udfff\ufffd]/u)
  const [ascii] = fileNames({...track,albumCid:'001',album:'x'.repeat(300)},files,true,true)
  assert.match(ascii.folder,/ \(001\)$/)
  assert.match(ascii.name,/\] 晴天 \(007\)\.flac$/)
  assert.ok(ascii.folder.length+ascii.name.length<=184+'.flac'.length)
})

test('ZIP collisions after character replacement, case folding and NFC rename the whole track', async () => {
  const groups = ['É?','e\u0301？'].map((name,i) =>
    fileNames({...track,name,cid:String(i)},i ? files : files.slice(0,1),true,false))
  const zip = await archive(groups,signal)
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()))
  const paths = Object.keys(entries).map(path => path.normalize('NFC'))
  assert.deepEqual(paths,['春日/[春日] É？.flac',...files.map(f => '春日/[春日] é？ (2).'+f.ext)])
})

function directory(initial=[], {checkName,write}={}) {
  const names = new Set(initial)
  return {
    names,
    async getFileHandle(name,{create=false}={}) {
      checkName?.(name,create)
      if (!create && !names.has(name)) throw new DOMException('missing','NotFoundError')
      if (create) {
        assert.ok(!names.has(name),'must not overwrite '+name)
        names.add(name)
      }
      return {async createWritable() { return new WritableStream({write() { write?.(name) }}) }}
    },
    async removeEntry(name) { names.delete(name) }
  }
}

test('an existing lyric alone reserves the same suffix for every output of a track', async () => {
  const old = '[春日] 晴天.lrc'
  const root = directory([old])
  await saveToFolder(root,fileNames(track,files,false),signal,track.cid)
  assert.deepEqual([...root.names],[old,...files.map(f => '[春日] 晴天 (2).'+f.ext)])
})

test('a rejected album or file name falls back to a unique short name in the selected root', async () => {
  for (const group of [true,false]) {
    const root = directory(['track-007.flac'],{
      checkName(name,create) { if (create && name.startsWith('[')) throw new TypeError('bad name') }
    })
    root.getDirectoryHandle = async () => { throw new TypeError('bad folder') }
    const result = await saveToFolder(root,fileNames(track,files,group),signal,track.cid)
    assert.deepEqual(result,{name:'track-007 (2).flac',fallback:true})
    assert.deepEqual([...root.names],['track-007.flac',...files.map(f => 'track-007 (2).'+f.ext)])
  }
})

test('an aborted save never creates a directory or retries', async () => {
  const root = {getDirectoryHandle() { assert.fail('cancelled before directory creation') }}
  await assert.rejects(saveToFolder(root,fileNames(track,files,true),AbortSignal.abort(),track.cid),
    {name:'AbortError'})
})

test('permission and stream failures propagate without retrying under a short name', async () => {
  const old = '[春日] 晴天.flac'
  const denied = directory([old],{
    checkName(name) { if (name.startsWith('[')) throw new DOMException('denied','NotAllowedError') }
  })
  const broken = directory([old],{
    write(name) { if (name.startsWith('[') && name.endsWith('.lrc')) throw new TypeError('write failed') }
  })
  const output = fileNames(track,files,false)
  await assert.rejects(saveToFolder(denied,output,signal,track.cid),{name:'NotAllowedError'})
  await assert.rejects(saveToFolder(broken,output,signal,track.cid),/write failed/)
  assert.deepEqual([...denied.names],[old])
  assert.deepEqual([...broken.names],[old])
})
