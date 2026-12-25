// Standalone browser-compatible type definitions replacing `github:hayase-app/native`

export interface AuthResponse {
  access_token: string
  token_type: string
  expires_in: string
}

export interface SubtitleTrack {
  number: number
  type: string
  language?: string
  name?: string
  header?: string
  url?: string
  default?: boolean
  forced?: boolean
  _compressed?: boolean
}

export interface SubtitleEventPayload {
  text: string
  time: number
  duration: number
}

export interface Attachment {
  filename: string
  mimetype: string
  url: string
}

export interface ChapterItem {
  start: number
  end: number
  text: string
}

export interface SessionMetadata {
  title: string
  description: string
  image: string
}

export interface TorrentFile {
  name: string
  hash: string
  type: string
  size: number
  path: string
  url: string
  lan?: string
  id: number
}

export interface TorrentInfo {
  name: string
  progress: number
  size: {
    total: number
    downloaded: number
    uploaded: number
  }
  speed: {
    down: number
    up: number
  }
  time: {
    remaining: number
    elapsed: number
  }
  peers: {
    seeders: number
    leechers: number
    wires: number
  }
  pieces: {
    total: number
    size: number
  }
  hash: string
}

export interface PeerInfo {
  ip: string
  seeder: boolean
  client: string
  progress: number
  size: {
    downloaded: number
    uploaded: number
  }
  speed: {
    down: number
    up: number
  }
  time: number
  flags: Array<'encrypted' | 'incoming' | 'outgoing' | 'utp'>
}

export interface FileInfo {
  name: string
  path: string
  length: number
  progress: number
  size: number
  selections?: number
}

export interface LibraryEntry {
  mediaID: number
  episode: number
  files: number
  hash: string
  progress: number
  date: number
  size: number
  name: string
}

export interface TrackerStatus {
  seeders?: number
  leechers?: number
  downloads?: number
  status?: string
  failed?: boolean
  complete?: number
  incomplete?: number
  downloaded?: number
  message?: string
}

export interface ProtocolStatus {
  dht: boolean
  lsd: boolean
  pex: boolean
  nat: boolean
  forwarding: boolean
  persisting: boolean
  streaming: boolean
}

export interface PeerCountResult {
  hash: string
  complete: string
  downloaded: string
  incomplete: string
}

export interface DisplayInfo {
  friendlyName: string
  host: string
}

export interface PluginInfo {
  id: string
  name: string
  version?: string
  description?: string
  author?: string
  icon?: string
  url?: string
  enabled?: boolean
  permissions?: string[]
  [key: string]: unknown
}

export interface Native {
  authAL: (url: string) => Promise<AuthResponse>
  authMAL: (url: string) => Promise<{ code: string, state: string }>
  restart: () => Promise<void>
  openURL: (url: string) => Promise<void>
  selectPlayer: () => Promise<string>
  selectDownload: (type?: 'cache' | 'internal' | 'sdcard') => Promise<string>
  share: (data?: ShareData) => Promise<void>
  setAngle: (angle: string) => Promise<void>
  getLogs: () => Promise<string>
  getDeviceInfo: () => Promise<Record<string, unknown>>
  openUIDevtools: () => Promise<void>
  openTorrentDevtools: () => Promise<void>
  minimise: () => Promise<void>
  maximise: () => Promise<void>
  focus: () => Promise<void>
  close: () => Promise<void>
  checkUpdate: () => Promise<void>
  updateAndRestart: () => Promise<void>
  updateReady: () => Promise<void>
  toggleDiscordDetails: (enabled: boolean) => Promise<void>
  unsafeUseInternalALAPI: () => Promise<void>
  setMediaSession: (metadata: SessionMetadata, mediaId?: number, duration?: number) => Promise<void>
  setPositionState: (state: MediaPositionState, playbackState?: MediaSessionPlaybackState) => Promise<void>
  setPlayBackState: (state: MediaSessionPlaybackState) => Promise<void>
  setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => Promise<void>
  checkAvailableSpace: () => Promise<number>
  checkIncomingConnections: (port?: number) => Promise<boolean>
  updatePeerCounts: (hashes: string[]) => Promise<PeerCountResult[]>
  isApp: string | undefined
  addTorrent: (id: string | ArrayBufferView, mediaID: number, episode: number, background?: boolean) => Promise<TorrentFile[]>
  activeTorrents: () => Promise<TorrentInfo[]>
  rescanTorrents: (hashes?: string[]) => Promise<void>
  deleteTorrents: (hashes: string[], deleteFiles?: boolean, deleteEntry?: boolean) => Promise<void>
  removeBackgroundTorrents: (hashes: string[]) => Promise<void>
  library: () => Promise<LibraryEntry[]>
  attachments: (hash: string, id: number) => Promise<Attachment[]>
  tracks: (hash: string, id: number) => Promise<SubtitleTrack[]>
  subtitles: (hash: string, id: number, cb: (subtitle: SubtitleEventPayload, trackNumber: number) => void) => Promise<void>
  chapters: (hash: string, id: number) => Promise<ChapterItem[]>
  version: () => Promise<string>
  updateSettings: (settings: Record<string, unknown>) => Promise<void>
  setDOH: (url?: string) => Promise<void>
  cachedTorrents: () => Promise<string[]>
  spawnPlayer: (args?: unknown) => Promise<void>
  setHideToTray: (hide: boolean) => Promise<void>
  setExperimentalGPU: (enabled: boolean) => Promise<void>
  transparency: (enabled: boolean) => Promise<void>
  setZoom: (zoom: number) => Promise<void>
  navigate: (cb: (event: { target: string, value: string }) => void) => Promise<void>
  downloadProgress: (progress: number) => Promise<void>
  updateProgress: (cb: (progress: number) => void) => Promise<void>
  createNZB: (hash: string, nzb: string) => Promise<void>
  createHTTPWebSeed: (hash: string, url: string, authorization?: string, index?: number, rateLimit?: number) => Promise<void>
  getDisplays: (cb: (displays: DisplayInfo[]) => void) => Promise<void>
  castPlay: (host: string, hash: string, id: number, media: Record<string, unknown>) => Promise<void>
  castClose: (host: string) => Promise<void>
  enableCORS: (urls: string[]) => Promise<void>
  torrentInfo: (id: string) => Promise<TorrentInfo>
  fileInfo: (id: string) => Promise<FileInfo[]>
  peerInfo: (id: string) => Promise<PeerInfo[]>
  trackers: (id: string) => Promise<Record<string, TrackerStatus>>
  protocolStatus: (id?: string) => Promise<ProtocolStatus>
  defaultTransparency: () => boolean
  errors: (cb: (err: Error | undefined) => void) => Promise<void>
  debug: (enabled: boolean | string) => Promise<void>
  profile: (cb?: unknown) => Promise<void>
  updateToNewEndpoint: (endpoint: string) => Promise<void>
  accentColor: () => Promise<string>
  pluginDelete: (id: string) => Promise<void>
  pluginImport: (url?: string) => Promise<PluginInfo | undefined>
  pluginList: () => Promise<PluginInfo[]>
  pluginPopup: (id: string) => Promise<void>
}
