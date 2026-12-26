import type { HandleClientError } from '@sveltejs/kit/hooks'

import { registerAniFlowSource } from '#lib/aniflowSource'
import { installLogCapture } from '#lib/logCapture'
import SUPPORTS from '#lib/modules/settings/supports'

installLogCapture()
registerAniFlowSource()

// this is for oauth callbacks, which don't fit hash routing: MAL redirects to the app root (default client) or to /authorize (custom client /
// VITE_AUTH_REDIRECT) with ?code=... in the search params, and AniList (implicit grant) redirects to the registered /authorize with
// #access_token=... in the fragment; rewrite either form to the hash-routed authorize page, which relays it to the opener window over
// BroadcastChannel('hayase-auth')
export const init = () => {
  if ((location.pathname === '/' || location.pathname === '/authorize') && location.search.startsWith('?code')) {
    history.replaceState(null, '', '/#/authorize' + location.search)
    return
  }
  if ((location.pathname === '/' || location.pathname === '/authorize') && location.hash.includes('access_token=')) {
    const params = new URLSearchParams(location.hash.startsWith('#') ? location.hash.slice(1) : location.hash)
    if (params.has('access_token')) history.replaceState(null, '', `/#/authorize?${params.toString()}`)
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker.getRegistrations()
      .then(regs => regs.forEach(reg => reg.unregister()))
      .catch(() => {})
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js', { type: 'module' }).catch(() => {})
    }, { once: true })
  }
}

if (SUPPORTS.isIOS || SUPPORTS.isAndroidTV) {
  let customFS: Element | undefined

  try {
    Object.defineProperty(document, 'fullscreenElement', {
      get: () => customFS,
      configurable: true,
      enumerable: true
    })
  } catch {}

  Element.prototype.requestFullscreen = function (opts) {
    if (document.fullscreenElement === this) return Promise.resolve()
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    customFS = this
    this.classList.add('custom-fullscreen')
    document.dispatchEvent(new Event('fullscreenchange'))
    return Promise.resolve()
  }

  Document.prototype.exitFullscreen = function () {
    if (!customFS) return Promise.resolve()
    customFS.classList.remove('custom-fullscreen')
    customFS = undefined
    document.dispatchEvent(new Event('fullscreenchange'))
    return Promise.resolve()
  }
}

if (typeof Promise.withResolvers === 'undefined') {
  Promise.withResolvers = function <T> () {
    let resolve!: (value: T | PromiseLike<T>) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((_resolve, _reject) => {
      resolve = _resolve
      reject = _reject
    })
    return { promise, resolve, reject }
  }
}

if (typeof Object.groupBy === 'undefined') {
  Object.groupBy = <T, K extends string | number | symbol>(arr: T[], callback: (item: T, index: number) => K) => {
    return [...arr].reduce<Partial<Record<K, T[]>>>((acc: Partial<Record<K, T[]>>, currentValue, index) => {
      const key = callback(currentValue, index)
      acc[key] ??= []
      acc[key]!.push(currentValue)
      return acc
    }, {})
  }
}

if (!Array.prototype.at) {
  // eslint-disable-next-line no-extend-native
  Array.prototype.at = function <T> (this: T[], index: number): T | undefined {
    const len = this.length
    const relativeIndex = Math.trunc(index) || 0
    const k = relativeIndex >= 0 ? relativeIndex : len + relativeIndex
    if (k < 0 || k >= len) return undefined
    return this[k]
  }
}
// randomUUID
if (typeof crypto.randomUUID === 'undefined') {
  crypto.randomUUID = () => {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0
      const v = c === 'x' ? r : (r & 0x3 | 0x8)
      return v.toString(16)
    }) as `${string}-${string}-${string}-${string}-${string}`
  }
}

export const handleError: HandleClientError = async ({ error }) => {
  console.error(error)

  if (error instanceof Error) {
    return { message: error.message }
  }

  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return { message: error.message }
  }

  return { message: 'Internal Error' }
}
