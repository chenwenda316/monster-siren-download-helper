import test from 'node:test'
import assert from 'node:assert/strict'
import { useDownloads } from '../web/downloads.js'

test.beforeEach(() => { globalThis.window = { addEventListener() {} } })
test.afterEach(() => { delete globalThis.window })

function memory(initial={}) {
  const data = new Map(Object.entries(initial))
  return {
    read:async key => data.get(key),
    write:async entries => { for (const [key,value] of entries) data.set(key,value) }
  }
}

function directory(id) {
  return {
    kind:'directory', name:'音乐收藏', id, permission:'granted', requests:[],
    async isSameEntry(other) { return other.id === id },
    async queryPermission({mode}) { return mode === 'readwrite' ? this.permission : 'denied' },
    async requestPermission({mode}) { this.requests.push(mode); return this.permission }
  }
}

async function reload(storage, canPick=true) {
  const jobs = useDownloads(() => {},canPick,storage)
  await jobs.ready
  return jobs
}

test('reopening restores the selected folder and isolates histories even for identical folder names', async () => {
  const store = memory({browser:['1']})
  const jobs = await reload(store)
  window.showDirectoryPicker = async () => directory('a')
  assert.equal(await jobs.choose(),true)
  assert.equal(jobs.records.value.size,0)
  jobs.records.value.add('2')
  await jobs.persist()
  await jobs.destination(directory('b'))
  assert.equal(jobs.records.value.size,0)
  jobs.records.value.add('3')
  await jobs.persist()
  await jobs.destination(directory('a'))
  const reopened = await reload(store)
  assert.equal(reopened.folder.value.id,'a')
  assert.equal(reopened.needsPermission.value,false)
  assert.deepEqual([...reopened.records.value],['2'])
  await reopened.destination(directory('b'))
  assert.deepEqual([...reopened.records.value],['3'])
  await reopened.destination(null)
  const browser = await reload(store)
  assert.equal(browser.folder.value,null)
  assert.equal(browser.previous.value,null)
  assert.deepEqual([...browser.records.value],['1'])
})

test('restore and download only check access, refusal keeps the destination available for another attempt', async () => {
  const folder = directory('a')
  folder.permission = 'prompt'
  const store = memory({directories:[folder],'active-directory':0,'folder-0':['7']})
  const jobs = await reload(store)
  assert.equal(jobs.needsPermission.value,true)
  assert.equal(await jobs.start([]),'permission')
  assert.equal(jobs.state.busy,false)
  assert.deepEqual(folder.requests,[])
  folder.permission = 'denied'
  assert.equal(await jobs.authorize(),false)
  assert.equal(jobs.denied.value,true)
  assert.equal(jobs.needsPermission.value,true)
  assert.equal(jobs.folder.value,folder)
  folder.permission = 'granted'
  assert.equal(await jobs.authorize(),true)
  assert.equal(jobs.state.title,'等待下载')
  assert.equal(jobs.denied.value,false)
  assert.equal(jobs.needsPermission.value,false)
  assert.deepEqual([...jobs.records.value],['7'])
  folder.permission = 'prompt'
  assert.equal(await jobs.start([]),'permission','access can expire while the page is open')
  assert.deepEqual(folder.requests,['readwrite','readwrite'])
})

test('a legacy folder history is only a suggestion until the user confirms', async () => {
  const folder = directory('b')
  const store = memory({directories:[directory('a'),folder],'folder-1':['4'],browser:['5']})
  const jobs = await reload(store)
  assert.equal(jobs.folder.value,null)
  assert.equal(jobs.previous.value,folder)
  assert.deepEqual([...jobs.records.value],['5'])
  assert.deepEqual(folder.requests,[])
  assert.equal(await jobs.authorize(),true)
  assert.equal(jobs.previous.value,null)
  const reopened = await reload(store)
  assert.equal(reopened.folder.value,folder)
  assert.deepEqual([...reopened.records.value],['4'])
})

test('a cancelled picker or an unsupported browser leaves the saved destination intact', async () => {
  const folder = directory('a')
  const store = memory({directories:[folder],'active-directory':0,browser:['9']})
  const jobs = await reload(store)
  window.showDirectoryPicker = async () => { throw new DOMException('Cancelled','AbortError') }
  assert.equal(await jobs.choose(),false)
  assert.equal(jobs.folder.value,folder)
  assert.equal(jobs.state.warning,'')
  const unsupported = await reload(store,false)
  assert.equal(unsupported.folder.value,null)
  assert.equal(unsupported.previous.value,null)
  assert.deepEqual([...unsupported.records.value],['9'])
  assert.equal((await reload(store)).folder.value,folder)
})

test('blocked storage still permits using the selected directory for this page', async () => {
  const blocked = async () => { throw Error('unavailable') }
  const jobs = await reload({read:blocked,write:blocked})
  const folder = directory('a')
  assert.equal(await jobs.destination(folder),true)
  assert.equal(jobs.storageError.value,true)
  assert.equal(jobs.folder.value,folder)
  jobs.records.value.add('6')
  await jobs.persist()
  assert.deepEqual([...jobs.records.value],['6'])
})
