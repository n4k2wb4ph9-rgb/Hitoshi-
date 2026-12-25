import ChromeCast from './chromecast.ts'
import SUPPORTS from './settings/supports'

import type { AuthResponse, Native, TorrentInfo } from '#lib/native-types'

function makeAuth<T> (popup: Window | null, callback: (data: string) => T | undefined) {
  return new Promise<T>((resolve, reject) => {
    if (!popup) return reject(new Error('Failed to open popup'))
    const destroy = (err?: Error) => {
      channel.close()
      clearTimeout(timeout)
      if (err) reject(err)
      popup.close()
    }
    const timeout = setTimeout(() => destroy(new Error('Authentication timed out')), 5 * 60 * 1000)
    const channel = new BroadcastChannel('hayase-auth')
    channel.onmessage = ({ data }) => {
      const res = callback(data)
      if (!res) return
      resolve(res)
      destroy()
    }
  })
}

const emptyTorrentInfo: TorrentInfo = {
  name: '',
  progress: 0,
  size: { total: 0, downloaded: 0, uploaded: 0 },
  speed: { down: 0, up: 0 },
  time: { remaining: 0, elapsed: 0 },
  peers: { seeders: 0, leechers: 0, wires: 0 },
  pieces: { total: 0, size: 0 },
  hash: ''
}

function safeOpenExternal (url: string) {
  if (typeof document === 'undefined') return
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  anchor.click()
}

const browserNative: Native = {
  authAL: (url: string) => {
    return makeAuth(
      window.open(url, 'authframe', SUPPORTS.isMobile ? 'popup' : 'popup,width=382,height=582'),
      search => {
        if (search.includes('access_token=')) {
          return Object.fromEntries(new URLSearchParams(search).entries()) as unknown as AuthResponse
        }
      }
    )
  },
  authMAL: (url: string) => {
    return makeAuth(
      window.open(url, 'authframe', SUPPORTS.isMobile ? 'popup' : 'popup,width=540,height=782'),
      search => {
        if (search.startsWith('?code=')) {
          return Object.fromEntries(new URLSearchParams(search).entries()) as unknown as { code: string, state: string }
        }
      }
    )
  },
  restart: async () => location.reload(),
  openURL: async (url: string) => { safeOpenExternal(url) },
  selectPlayer: async () => '',
  selectDownload: async (_type?: 'cache' | 'internal' | 'sdcard') => '',
  share: async (...args) => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share(...args)
    }
  },
  setAngle: async () => undefined,
  // Web fork: return the in-app captured log buffer (see #lib/logCapture)
  // instead of the upstream native file log. Dynamic import avoids a
  // module cycle (logCapture → settings → native).
  getLogs: async () => {
    try {
      const { formatCapturedLogs, getCapturedLogs } = await import('#lib/logCapture')
      return formatCapturedLogs(getCapturedLogs())
    } catch {
      return ''
    }
  },
  getDeviceInfo: async () => ({ platform: 'web', userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '' }),
  openUIDevtools: async () => undefined,
  openTorrentDevtools: async () => undefined,
  minimise: async () => undefined,
  maximise: async () => undefined,
  focus: async () => { if (typeof window !== 'undefined') window.focus() },
  close: async () => undefined,
  checkUpdate: async () => undefined,
  updateAndRestart: async () => undefined,
  updateReady: async () => undefined,
  toggleDiscordDetails: async () => undefined,
  unsafeUseInternalALAPI: async () => undefined,
  setMediaSession: async (metadata) => {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: metadata.title,
        artist: metadata.description,
        artwork: metadata.image ? [{ src: metadata.image }] : []
      })
    }
  },
  setPositionState: async (state) => {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && 'setPositionState' in navigator.mediaSession) {
      try {
        if (state.duration && Number.isFinite(state.duration) && state.duration > 0) {
          navigator.mediaSession.setPositionState(state)
        }
      } catch {}
    }
  },
  setPlayBackState: async (state) => {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = state
    }
  },
  setActionHandler: async (action, handler) => {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.setActionHandler(action, handler)
      } catch {}
    }
  },
  checkAvailableSpace: async () => Number.MAX_SAFE_INTEGER,
  checkIncomingConnections: async () => false,
  updatePeerCounts: async () => [],
  isApp: 'browser',
  addTorrent: async () => [],
  activeTorrents: async () => [],
  rescanTorrents: async () => undefined,
  deleteTorrents: async () => undefined,
  removeBackgroundTorrents: async () => undefined,
  library: async () => [],
  attachments: async () => [],
  tracks: async () => [],
  subtitles: async () => undefined,
  chapters: async () => [],
  version: async () => 'web',
  updateSettings: async () => undefined,
  setDOH: async () => undefined,
  cachedTorrents: async () => [],
  spawnPlayer: async () => undefined,
  setHideToTray: async () => undefined,
  setExperimentalGPU: async () => undefined,
  transparency: async () => undefined,
  setZoom: async () => undefined,
  navigate: async () => undefined,
  downloadProgress: async () => undefined,
  updateProgress: async () => undefined,
  createNZB: async () => undefined,
  createHTTPWebSeed: async () => undefined,
  getDisplays: ChromeCast.getDisplays,
  castPlay: ChromeCast.castPlay,
  castClose: ChromeCast.castClose,
  enableCORS: async () => undefined,
  torrentInfo: async () => emptyTorrentInfo,
  fileInfo: async () => [],
  peerInfo: async () => [],
  trackers: async () => ({}),
  protocolStatus: async () => ({
    dht: false,
    lsd: false,
    pex: false,
    nat: false,
    forwarding: false,
    persisting: false,
    streaming: false
  }),
  defaultTransparency: () => false,
  errors: async () => undefined,
  debug: async () => undefined,
  profile: async () => undefined,
  updateToNewEndpoint: async () => undefined,
  accentColor: async () => 'AccentColor',
  pluginDelete: async () => undefined,
  pluginImport: async () => { throw new Error('Plugins are not supported in the standalone web app.') },
  pluginList: async () => [],
  pluginPopup: async () => undefined
}

export default browserNative
