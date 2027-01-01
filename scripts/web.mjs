import './ride.mjs'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { copyFile, readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { resolve } from 'node:path'

const dest = resolve('dist/web')
await build({
  configFile: false,
  root: 'web', base: './', plugins: [vue()],
  build: { outDir: dest, emptyOutDir: true, target: 'es2022' }
})
await mkdir(dest + '/codec', { recursive: true })
const flac = 'node_modules/wav2flac/pkg/'
await copyFile(flac + 'esm/index.min.js', dest + '/codec/wav2flac.min.js')
await copyFile(flac + 'wav2flac.wasm', dest + '/codec/wav2flac.wasm')
const taglib = 'node_modules/taglib-wasm/dist/'
await copyFile(taglib + 'index.browser.js', dest + '/codec/taglib.browser.js')
for (const name of ['taglib-wrapper.js','taglib-web.wasm']) {
  await copyFile(taglib + name, dest + '/codec/' + name)
}
await copyFile('php-relay/api.php', dest + '/api.php')
const deps = ['vue', 'bootstrap', 'bootstrap-icons', 'fflate', 'wav2flac', 'idb-keyval', 'mp3tag.js', 'taglib-wasm', '@msgpack/msgpack',
  'p-queue', 'p-retry', 'p-timeout', 'eventemitter3', 'is-network-error']
const licenses = await Promise.all(deps.map(async name => {
  const dir = 'node_modules/' + name + '/'
  const file = (await readdir(dir)).find(f => /^licen[sc]e(\.txt)?$/i.test(f))
  return name + '\n\n' + await readFile(dir + file, 'utf8')
}))
for (const file of [flac + 'THIRD_PARTY_LICENSES.txt','node_modules/taglib-wasm/NOTICE','node_modules/taglib-wasm/legal/COPYING.LGPL']) {
  licenses.push(await readFile(file,'utf8'))
}
await writeFile(dest + '/LICENSES.txt', licenses.join('\n\n'))
const zip = {}
for (const item of await readdir(dest, { recursive: true, withFileTypes: true })) {
  if (item.isFile()) {
    const path = resolve(item.parentPath,item.name)
    zip[path.slice(dest.length+1).replaceAll('\\','/')] = await readFile(path)
  }
}
const packed = zipSync(zip, {level: 9})
await writeFile('dist/MSMD-Web.zip',packed)
console.log('dist/MSMD-Web.zip',packed.length,'bytes')
