import { writable } from 'simple-store-svelte'
import { derived, get } from 'svelte/store'
import { persisted } from 'svelte-persisted-store'
import { toast } from 'svelte-sonner'

import client from '../auth/client'
import { w2globby } from '../w2g/lobby'

import type { FileInfo, LibraryEntry, PeerInfo, ProtocolStatus, TorrentFile, TorrentInfo } from '#lib/native-types'
import type { Media } from '../anilist'

import { getVideoSourceMimeType, resolveVideoSource, type VideoSource } from '#lib/videoSource'

function showError (message: string, error: unknown, id?: string) {
  console.error(error)
  toast.error(message, {
    description: error instanceof Error ? error.message : 'Unknown error',
    duration: 15_000,
    id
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

const emptyProtocolStatus: ProtocolStatus = {
  dht: false,
  lsd: false,
  pex: false,
  nat: false,
  forwarding: false,
  persisting: false,
  streaming: false
}

export interface ActivePlaybackSession {
  media: Media
  id: string
  episode: number
  source: VideoSource
  files: TorrentFile[]
}

export interface LastPlayedEntry {
  media: Media
  id: string
  episode: number
  sourceUrl?: string
  sourceType?: string
  sourceLabel?: string
}

export const server = new class WebPlaybackClient {
  last = persisted<LastPlayedEntry | null>('last-playback', null)
  active = writable<Promise<ActivePlaybackSession | null> | null>(null)
  downloaded = writable(new Set<string>())

  stats = writable<TorrentInfo>(emptyTorrentInfo)
  protocol = writable<ProtocolStatus>(emptyProtocolStatus)
  peers = writable<PeerInfo[]>([])
  activeTorrents = writable<TorrentInfo[]>([])
  files = writable<FileInfo[]>([])
  trackers = derived(writable<Record<string, { seeders?: number, leechers?: number, downloads?: number, status?: string, failed?: boolean, downloaded?: number, complete?: number, incomplete?: number }>>({}), ($trackers) =>
    Object.entries($trackers).map(([announce, trackers]) => ({ announce, ...trackers }))
  )

  library = writable<LibraryEntry[]>([])

  constructor () {
    const last = get(this.last)
    if (last?.media) {
      const override: VideoSource | undefined = last.sourceUrl
        ? {
            url: last.sourceUrl,
            type: getVideoSourceMimeType(last.sourceUrl, last.sourceType),
            label: last.sourceLabel
          }
        : undefined
      this.playEpisode(last.media, last.episode, override)
    }
  }

  async updateLibrary () {
    this.library.value = []
    this.downloaded.value = new Set()
  }

  async cachedTorrents () {
    this.downloaded.value = new Set()
  }

  playEpisode (media: Media, episode: number, overrideSource?: VideoSource) {
    if (!media) return
    const sessionId = `${media.id}-${episode}`
    client.setInitialState(media, episode)

    const promise = this._loadVideoSource(sessionId, media, episode, overrideSource)
    this.active.value = promise
    promise.catch(error => showError('Failed to load video source', error))
    w2globby.value?.mediaChange({ episode, mediaId: media.id, torrent: sessionId })
    return promise
  }

  playStreamUrl (url: string, media: Media, episode: number, label = 'Custom Stream') {
    const trimmed = url.trim()
    if (!trimmed) return
    return this.playEpisode(media, episode, {
      url: trimmed,
      type: getVideoSourceMimeType(trimmed),
      label,
      crossOrigin: 'anonymous',
      subtitles: []
    })
  }

  playHash (_infoHash: string, media: Media, episode: number, sourceUrl?: string | ArrayBufferView) {
    if (typeof sourceUrl === 'string' && /^https?:\/\//i.test(sourceUrl.trim())) {
      return this.playStreamUrl(sourceUrl, media, episode)
    }
    return this.playEpisode(media, episode)
  }

  async playIdentifier (identifier: ArrayBufferView | string, media: Media, episode: number) {
    if (typeof identifier === 'string' && /^https?:\/\//i.test(identifier.trim())) {
      return await this.playStreamUrl(identifier, media, episode)
    }
    return await this.playEpisode(media, episode)
  }

  async backgroundDownload (_hash?: string, _mediaID?: number, _episode?: number, _source?: string | ArrayBufferView) {
    toast.info('Downloads are disabled in the standalone web app.')
    return []
  }

  async removeBackgroundDownloads (_hashes?: string[]) {}

  async _loadVideoSource (id: string, media: Media, episode: number, overrideSource?: VideoSource): Promise<ActivePlaybackSession> {
    const source = overrideSource?.url
      ? { ...overrideSource, type: getVideoSourceMimeType(overrideSource.url, overrideSource.type) }
      : await resolveVideoSource({ media, episode })

    const mime = source.type ?? getVideoSourceMimeType(source.url) ?? 'video/mp4'
    const file: TorrentFile = {
      name: source.label || `${media.title?.userPreferred || 'Episode'} - ${episode}.mp4`,
      hash: id,
      type: mime,
      size: 0,
      path: source.url,
      url: source.url,
      lan: source.url,
      id: 0
    }

    this.last.set({
      media,
      id,
      episode,
      sourceUrl: source.url,
      sourceType: source.type,
      sourceLabel: source.label
    })

    return { media, id, episode, source, files: [file] }
  }

  async _addNZBs () {}
  async _addHTTPWebSeeds () {}
}()
