import test from 'node:test'
import assert from 'node:assert/strict'
import { browserProfile, browserTip, downloadLocation } from '../web/guide.js'
import { hasSeenGuide, rememberGuide } from '../web/storage.js'

const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/132.0 Safari/537.36'
const android = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0 Mobile Safari/537.36'
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'
const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15'

test('specific browsers and embedded apps take precedence over shared engine tokens', () => {
  for (const [userAgent, name, mobile, ios = false, embedded = false] of [
    [desktop, 'Chrome', false],
    [desktop + ' Edg/132.0', 'Edge', false],
    [desktop + ' OPR/116.0', 'Opera', false],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0', 'Firefox', false],
    [android + ' SamsungBrowser/27.0', 'Samsung Internet', true],
    [android + ' MicroMessenger/8.0.50', '微信', true, false, true],
    [android + ' MQQBrowser/6.2 QQ/9.0.0', 'QQ', true, false, true],
    [iphone + ' CriOS/132.0 Mobile/15E148 Safari/604.1', 'Chrome', true, true],
    [iphone + ' FxiOS/128.0 Mobile/15E148 Safari/605.1.15', 'Firefox', true, true],
    [iphone + ' Version/17.4 Mobile/15E148 Safari/604.1', 'Safari', true, true],
    ['Unknown/1.0', '浏览器', false]
  ]) {
    const result = browserProfile({navigator:{userAgent}, isSecureContext:true})
    assert.deepEqual([result.name, result.mobile, result.ios, result.embedded],
      [name, mobile, ios, embedded], userAgent)
  }
})

test('client hints identify Edge and mobile mode despite a generic Chrome UA', () => {
  const brands = ['Not A(Brand', 'Chromium', 'Microsoft Edge'].map(brand => ({brand, version:'132'}))
  const navigator = {userAgent:desktop, userAgentData:{brands, mobile:true}}
  const result = browserProfile({navigator, isSecureContext:true})
  assert.equal(result.name, 'Edge')
  assert.equal(result.mobile, true)
})

test('desktop Safari UA distinguishes a touch iPad from a Mac', () => {
  for (const maxTouchPoints of [0, 5]) {
    const navigator = {userAgent:safari, platform:'MacIntel', maxTouchPoints}
    const result = browserProfile({navigator, isSecureContext:true})
    assert.deepEqual([result.name, result.ios, result.mobile], ['Safari', maxTouchPoints > 1, maxTouchPoints > 1])
  }
})

test('folder selection depends on a secure context and a callable picker, not browser name', () => {
  for (const [userAgent, isSecureContext, showDirectoryPicker, expected] of [
    [safari, true, () => {}, true],
    [desktop, false, () => {}, false],
    [desktop, true, undefined, false],
    [desktop, true, true, false]
  ]) {
    const result = browserProfile({navigator:{userAgent}, isSecureContext, showDirectoryPicker})
    assert.equal(result.secure, isSecureContext)
    assert.equal(result.canPick, expected)
  }
})

test('save instructions follow the platform, embedded app and security context', () => {
  const profile = (userAgent, isSecureContext=true) => browserProfile({navigator:{userAgent},isSecureContext})
  assert.match(downloadLocation(profile(iphone+' CriOS/135.0 Mobile/15E148')),/文件.*App/)
  assert.match(downloadLocation(profile(android)),/Chrome.*下载/)
  assert.match(downloadLocation(profile(safari)),/Safari/)
  assert.match(downloadLocation(profile('Firefox/128.0')),/Firefox/)
  assert.match(browserTip(profile(android+' MicroMessenger/8.0')),/在浏览器中打开/)
  assert.match(browserTip(profile(desktop,false)),/HTTPS/)
})

test('without IndexedDB, the first-use flag falls back to this tab and tolerates blocked storage', async () => {
  const data = new Map()
  const env = {sessionStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}}
  assert.equal(await hasSeenGuide(env),false)
  const writing = rememberGuide(env)
  assert.equal(data.size,1,'a synchronous flag must survive immediate reload')
  await writing
  assert.equal(await hasSeenGuide(env),true)
  assert.equal(data.size,1)
  const blocked = {get sessionStorage() { throw Error('unavailable') }}
  await rememberGuide(blocked)
  assert.equal(await hasSeenGuide(blocked),false)
})
