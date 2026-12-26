// anime-metadata-api client: AniList ID -> clearlogo/backdrop artwork.
//
// Used by the anime detail page to overlay transparent title artwork on the
// backdrop. Every failure path (down, slow, malformed) resolves to null so
// the page renders exactly as it would without this API. Logs go through
// the patched console, so they surface in the Debug page capture as
// [Metadata] lines. No credentials of any kind are sent client-side.

export const DEFAULT_METADATA_API_URL = 'https://anime-metadata-api.vercel.app'
export const METADATA_TIMEOUT_MS = 8000

export type MetadataShape = 'vercel' | 'render' | 'unknown'

export interface MetadataLogo {
  url: string
  field: string
  language: string | null
}

export interface MetadataBackdrop {
  url: string
  kind: 'Banner' | 'Fanart'
  field: string
}

export interface MetadataArtwork {
  logo: MetadataLogo | null
  backdrop: MetadataBackdrop | null
  shape: MetadataShape
}

interface ImageEntry {
  coverType?: unknown
  type?: unknown
  url?: unknown
  language?: unknown
}

type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean
  status: number
  json: () => Promise<unknown>
}>

export interface FetchMetadataOptions {
  baseUrl?: string
  timeoutMs?: number
  signal?: AbortSignal
  fetchFn?: FetchFn
}

export function getMetadataApiBase (explicitBase?: string): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
  const candidates = [env?.VITE_METADATA_API_URL, explicitBase, DEFAULT_METADATA_API_URL]
  for (const candidate of candidates) {
    const trimmed = candidate?.trim()
    if (trimmed) return trimmed.replace(/\/+$/, '')
  }
  return DEFAULT_METADATA_API_URL
}

function getEntries (data: Record<string, unknown>, key: string): ImageEntry[] {
  const list = data[key]
  if (!Array.isArray(list)) return []
  return list.filter((entry): entry is ImageEntry => typeof entry === 'object' && entry !== null)
}

function entryUrl (entry: ImageEntry): string | null {
  return typeof entry.url === 'string' && entry.url.trim() ? entry.url : null
}

function entryLanguage (entry: ImageEntry): string | null {
  return typeof entry.language === 'string' && entry.language.trim() ? entry.language : null
}

function pickEntry (entries: ImageEntry[], key: 'coverType' | 'type', kind: string): ImageEntry | null {
  const matches = entries.filter(entry => entry[key] === kind && entryUrl(entry))
  if (!matches.length) return null
  const english = matches.find(entry => entryLanguage(entry)?.toLowerCase() === 'en')
  return english ?? matches[0] ?? null
}

function detectShape (data: Record<string, unknown>): MetadataShape {
  if (typeof data.clearLogo === 'string' && data.clearLogo) return 'render'
  if (Array.isArray(data.artwork)) return 'render'
  if (Array.isArray(data.images)) return 'vercel'
  return 'unknown'
}

export function parseMetadataArtwork (json: unknown): MetadataArtwork | null {
  if (typeof json !== 'object' || json === null) return null
  const root = json as Record<string, unknown>
  const data = (typeof root.data === 'object' && root.data !== null ? root.data : root) as Record<string, unknown>

  const images = getEntries(data, 'images')
  const artwork = getEntries(data, 'artwork')
  const shape = detectShape(data)

  let logo: MetadataLogo | null = null
  const imagesLogo = pickEntry(images, 'coverType', 'Clearlogo')
  if (imagesLogo) {
    const url = entryUrl(imagesLogo)
    if (url) logo = { url, field: 'images.Clearlogo', language: entryLanguage(imagesLogo) }
  }
  if (!logo && typeof data.clearLogo === 'string' && data.clearLogo.trim()) {
    logo = { url: data.clearLogo, field: 'clearLogo', language: null }
  }
  if (!logo) {
    const artworkLogo = pickEntry(artwork, 'type', 'Clearlogo')
    if (artworkLogo) {
      const url = entryUrl(artworkLogo)
      if (url) logo = { url, field: 'artwork.Clearlogo', language: entryLanguage(artworkLogo) }
    }
  }

  let backdrop: MetadataBackdrop | null = null
  const banner = pickEntry(images, 'coverType', 'Banner') ?? pickEntry(artwork, 'type', 'Banner')
  if (banner) {
    const url = entryUrl(banner)
    if (url) {
      backdrop = {
        url,
        kind: 'Banner',
        field: banner.coverType === 'Banner' ? 'images.Banner' : 'artwork.Banner'
      }
    }
  }
  if (!backdrop) {
    const fanart = pickEntry(images, 'coverType', 'Fanart') ?? pickEntry(artwork, 'type', 'Fanart')
    if (fanart) {
      const url = entryUrl(fanart)
      if (url) {
        backdrop = {
          url,
          kind: 'Fanart',
          field: fanart.coverType === 'Fanart' ? 'images.Fanart' : 'artwork.Fanart'
        }
      }
    }
  }

  return { logo, backdrop, shape }
}

export type BackdropChoice =
  | { url: string, source: 'existing' }
  | { url: string, source: 'api', kind: MetadataBackdrop['kind'], field: string }
  | { url: null, source: 'none' }

export function chooseBackdrop (existingBackdropUrl: string | null | undefined, apiBackdrop: MetadataBackdrop | null): BackdropChoice {
  if (existingBackdropUrl) return { url: existingBackdropUrl, source: 'existing' }
  if (apiBackdrop) return { url: apiBackdrop.url, source: 'api', kind: apiBackdrop.kind, field: apiBackdrop.field }
  return { url: null, source: 'none' }
}

export async function fetchMetadataArtwork (anilistId: number, options: FetchMetadataOptions = {}): Promise<MetadataArtwork | null> {
  const base = getMetadataApiBase(options.baseUrl)
  const timeoutMs = options.timeoutMs ?? METADATA_TIMEOUT_MS
  const fetchFn: FetchFn = options.fetchFn ?? ((url, init) => fetch(url, init))

  console.info(`[Metadata] fetch start anilistId=${anilistId} base=${base}`)

  if (options.signal?.aborted) {
    console.info(`[Metadata] fetch aborted anilistId=${anilistId} reason=external-signal`)
    return null
  }

  const controller = new AbortController()
  const abortState = { timedOut: false, externalAborted: false }
  const onExternalAbort = () => {
    abortState.externalAborted = true
    controller.abort()
  }
  options.signal?.addEventListener('abort', onExternalAbort, { once: true })
  const timer = setTimeout(() => {
    abortState.timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const response = await fetchFn(`${base}/api/episodes/${anilistId}`, { signal: controller.signal })
    if (!response.ok) {
      console.info(`[Metadata] fetch failed anilistId=${anilistId} status=${response.status}`)
      return null
    }

    let json: unknown
    try {
      json = await response.json()
    } catch {
      console.info(`[Metadata] fetch failed anilistId=${anilistId} reason=parse-error`)
      return null
    }

    const artwork = parseMetadataArtwork(json)
    if (!artwork) {
      console.info(`[Metadata] fetch failed anilistId=${anilistId} reason=malformed-response`)
      return null
    }

    console.info(`[Metadata] fetch ok anilistId=${anilistId} shape=${artwork.shape} logo=${artwork.logo ? 'yes' : 'no'} backdrop=${artwork.backdrop ? artwork.backdrop.kind : 'no'}`)
    if (artwork.logo) {
      console.info(`[Metadata] logo found field=${artwork.logo.field} language=${artwork.logo.language ?? 'unknown'}`)
    }
    return artwork
  } catch {
    if (abortState.timedOut) {
      console.info(`[Metadata] fetch failed anilistId=${anilistId} reason=timeout timeout=${timeoutMs}ms`)
    } else if (abortState.externalAborted) {
      console.info(`[Metadata] fetch aborted anilistId=${anilistId} reason=external-signal`)
    } else {
      console.info(`[Metadata] fetch failed anilistId=${anilistId} reason=network-error`)
    }
    return null
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}
