import test from 'node:test'
import assert from 'node:assert/strict'
import { logEntry, logText, wavStats, useLog, logLimit } from '../web/log.js'

test('log and export use only displayed fields and mask resource addresses and local paths', () => {
  const event = logEntry('warning','重试 https://media.example/secret?a=key\nD:\\private\\file',
    {name:'测试曲目',cid:'007',sourceUrl:'secret',lyricUrl:'private'},
    {inputFormat:'WAV · 32 位浮点',float32:true,files:[{blob:'secret'}]})
  assert.doesNotMatch(JSON.stringify(event),/secret|private|https|sourceUrl|lyricUrl|files/)
  const text = logText([event])
  assert.match(text,/警告.*测试曲目.*#007.*32 位浮点.*重试/)
  assert.doesNotMatch(text,/[\r\n]/)
})

test('recent WAV statistics use the newest observed format per distinct track', () => {
  const events = [
    logEntry('success','已写入',{cid:'1'}),
    logEntry('info','处理完成',{cid:'1'},{inputFormat:'WAV · 32 位整数'}),
    logEntry('warning','原样保留',{cid:'1'},{inputFormat:'WAV · 32 位浮点',float32:true}),
    logEntry('warning','原样保留',{cid:'2'},{inputFormat:'WAV · 32 位浮点',float32:true}),
    logEntry('info','处理完成',{cid:'3'},{inputFormat:'MP3'}),
    logEntry('info','处理完成',{cid:'4'},{inputFormat:'FLAC'})
  ]
  assert.deepEqual(wavStats(events),{total:2,floats:1})
})

test('log stays usable without IndexedDB and clearing it resets the current list', async () => {
  const { entries, log, clearLog, unavailable } = useLog()
  await Promise.all([log('info','one'),log('success','two')])
  assert.equal(unavailable.value,true)
  assert.deepEqual(entries.value.map(e=>e.message),['two','one'])
  for (let i=0;i<logLimit;i++) await log('info',String(i))
  assert.equal(entries.value.length,logLimit)
  assert.equal(entries.value.at(-1).message,'0')
  await clearLog()
  assert.equal(entries.value.length,0)
})
