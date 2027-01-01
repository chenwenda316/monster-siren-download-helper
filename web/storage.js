import { createStore, get, set } from 'idb-keyval'

export const library = createStore('msmd-web-v2','library')
const key = 'first-use-guide-v1'

// Storage can be blocked in private browsing and embedded pages.
export async function hasSeenGuide(env = window) {
  try {
    if (env.sessionStorage.getItem(key)) {
      // A quick reload may have interrupted the IndexedDB transaction.
      rememberGuide(env)
      return true
    }
  } catch {}
  try { return await get(key,library) === true } catch { return false }
}

export async function rememberGuide(env = window) {
  try { env.sessionStorage.setItem(key,'1') } catch {}
  try {
    await set(key,true,library)
    env.sessionStorage.removeItem(key)
  } catch {}
}
