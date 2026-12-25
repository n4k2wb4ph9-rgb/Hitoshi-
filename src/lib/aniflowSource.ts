import { get } from 'svelte/store'

import type { VideoChapter, VideoSource, VideoSourceRequest, VideoSubtitleTrack } from '#lib/videoSource'

import { settings } from '#lib/modules/settings/settings'
import { registerVideoSourceResolver } from '#lib/videoSource'

const SERVERS = ['flow', 'kitty', 'yuri', 'zuri', 'buzz'] as const
type AniFlowAudio = 'sub' | 'dub'

const REQUEST_TIMEOUT_MS = 15_000

// Hayase matches subtitle tracks against $settings.subtitleLanguage, whose
// values are the 3-letter keys of `languageCodes` in
// src/lib/modules/settings/util.ts (eng, spa, fre, ger, …). AniFlow labels
// tracks with English names ("English") or 2-letter codes ("en"), so map
// both onto those keys. Note Hayase's Indonesian key is `idn`, not `ind`.
const LANGUAGE_NAME_CODES: Record<string, string> = {
  english: 'eng',
  spanish: 'spa',
  french: 'fre',
  german: 'ger',
  italian: 'ita',
  portuguese: 'por',
  polish: 'pol',
  russian: 'rus',
  arabic: 'ara',
  japanese: 'jpn',
  chinese: 'chi',
  korean: 'kor',
  thai: 'tha',
  indonesian: 'idn',
  hindi: 'hin',
  dutch: 'dut',
  turkish: 'tur',
  vietnamese: 'vie',
  ukrainian: 'ukr',
  czech: 'cze',
  greek: 'gre',
  hungarian: 'hun',
  romanian: 'rum',
  swedish: 'swe',
  norwegian: 'nor',
  danish: 'dan',
  finnish: 'fin',
  slovak: 'slo',
  hebrew: 'heb',
  bengali: 'ben',
  persian: 'per',
  malayalam: 'mal'
}

const LANGUAGE_TWO_LETTER_CODES: Record<string, string> = {
  en: 'eng',
  ja: 'jpn',
  es: 'spa',
  fr: 'fre',
  de: 'ger',
  it: 'ita',
  pt: 'por',
  pl: 'pol',
  ru: 'rus',
  ar: 'ara',
  zh: 'chi',
  ko: 'kor',
  th: 'tha',
  id: 'idn',
  hi: 'hin',
  nl: 'dut',
  tr: 'tur',
  vi: 'vie',
  uk: 'ukr',
  cs: 'cze',
  el: 'gre',
  hu: 'hun',
  ro: 'rum',
  sv: 'swe',
  no: 'nor',
  da: 'dan',
  fi: 'fin',
  sk: 'slo',
  he: 'heb',
  bn: 'ben',
  fa: 'per',
  ml: 'mal'
}

// ISO 639-2 codes whose bibliographic variant differs from Hayase's key;
// any other 3-letter code passes through unchanged (see languageCode).
const LANGUAGE_THREE_LETTER_ALIASES: Record<string, string> = {
  fra: 'fre',
  deu: 'ger',
  zho: 'chi',
  nld: 'dut',
  ces: 'cze',
  ell: 'gre',
  ron: 'rum',
  ind: 'idn',
  fas: 'per'
}

interface AniFlowSubtitle {
  language?: string
  label?: string
  url?: string
}

interface AniFlowSkipSegment {
  start?: number
  end?: number
}

interface AniFlowSkipTimes {
  intro?: AniFlowSkipSegment
  outro?: AniFlowSkipSegment
}

interface AniFlowStream {
  url?: string
  format?: string
  server?: string
  audio?: string
  subtitles?: AniFlowSubtitle[]
  skipTimes?: AniFlowSkipTimes
}

/**
 * Documented AniFlow `GET /api/play` response nests everything under `stream`.
 *
 * The hosted instance at `api.aniflow.cc` (verified 2026-12-25, TASK 4.1)
 * instead returns a flattened shape: top-level `streamUrl`/`url`/`m3u8`/
 * `fullM3u8`, top-level `subtitles`, and top-level `intro`/`outro` (alongside
 * `chapters`/`allServers`). Both shapes carry the same endpoints and data;
 * the optional top-level fields below only exist so the flattened response
 * parses. No additional endpoint is invented.
 */
interface AniFlowPlayResponse {
  success?: boolean
  stream?: AniFlowStream
  // Flattened shape returned by the hosted instance (see above).
  streamUrl?: string
  url?: string
  m3u8?: string
  fullM3u8?: string
  format?: string
  server?: string
  subtitles?: AniFlowSubtitle[]
  skipTimes?: AniFlowSkipTimes
  intro?: AniFlowSkipSegment
  outro?: AniFlowSkipSegment
}

function pickBase (...candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim()
    if (trimmed) return trimmed.replace(/\/+$/, '')
  }
  return 'http://localhost:3000'
}

function resolveBaseUrl (explicitBase?: string): string {
  return pickBase(
    import.meta.env.VITE_ANIFLOW_BASE_URL,
    import.meta.env.PUBLIC_ANIFLOW_BASE_URL,
    explicitBase,
    'http://localhost:3000'
  )
}

function getAudioPreference (): AniFlowAudio {
  try {
    // The resolver request carries no preferences, so read Hayase's own
    // "Preferred Audio Language" setting (Settings → Player) directly:
    // English audio is a dub, anything else (default Japanese) is a sub.
    if (typeof window === 'undefined') return 'sub'
    const audioLanguage = get(settings).audioLanguage
    return audioLanguage === 'eng' ? 'dub' : 'sub'
  } catch {
    // SSR / store unavailable — fall through to the default.
    return 'sub'
  }
}

/** Resolve a possibly-relative proxy URL (e.g. `/api/proxy/m3u8?...`) against the AniFlow base. */
function resolveUrl (url: string, base: string): string {
  try {
    return new URL(url, `${base}/`).href
  } catch {
    return url
  }
}

/**
 * Map an AniFlow language value (English name, 2-letter code, or 3-letter
 * code) onto Hayase's 3-letter `languageCodes` key. Returns undefined for
 * values that cannot be mapped and are not already a 3-letter code, so the
 * track simply omits `language` instead of emitting an unmatched code.
 */
function languageCode (language: string): string | undefined {
  const normalized = language.trim().toLowerCase()
  if (!normalized) return undefined
  if (LANGUAGE_NAME_CODES[normalized]) return LANGUAGE_NAME_CODES[normalized]
  // Hosted instance labels tracks like "English (Full Subtitles [9volt])";
  // map on the leading word so those still resolve to a language code.
  const leading = normalized.split(/[^a-z]/)[0] ?? ''
  if (LANGUAGE_NAME_CODES[leading]) return LANGUAGE_NAME_CODES[leading]
  if (LANGUAGE_TWO_LETTER_CODES[normalized]) return LANGUAGE_TWO_LETTER_CODES[normalized]
  if (LANGUAGE_THREE_LETTER_ALIASES[normalized]) return LANGUAGE_THREE_LETTER_ALIASES[normalized]
  if (/^[a-z]{3}$/.test(normalized)) return normalized
  return undefined
}

function subtitleLanguageCode (subtitle: AniFlowSubtitle): string | undefined {
  return languageCode(subtitle.language ?? '') ?? languageCode(subtitle.label ?? '')
}

interface MappedSubtitle {
  url: string
  label?: string
  language?: string
  english: boolean
  full: boolean
}

function mapSubtitles (subtitles: AniFlowSubtitle[] | undefined, base: string): VideoSubtitleTrack[] {
  if (!Array.isArray(subtitles)) return []
  const mapped: MappedSubtitle[] = []
  for (const subtitle of subtitles) {
    const rawUrl = subtitle.url
    if (!rawUrl) continue
    const label = subtitle.label ?? subtitle.language
    const code = subtitleLanguageCode(subtitle)
    mapped.push({
      url: resolveUrl(rawUrl, base),
      ...(label ? { label } : {}),
      ...(code ? { language: code } : {}),
      english: code === 'eng',
      full: `${subtitle.label ?? ''} ${subtitle.language ?? ''}`.toLowerCase().includes('full')
    })
  }

  // Mark exactly one English track default: the "full subtitles" variant if
  // AniFlow provides one, otherwise the first English track. Hayase's canvas
  // subtitle path selects every flagged track in load order, so multiple
  // defaults would race and the last-loaded would win non-deterministically.
  // Array order is otherwise preserved as AniFlow returned it.
  let defaultIndex = mapped.findIndex(track => track.english && track.full)
  if (defaultIndex === -1) defaultIndex = mapped.findIndex(track => track.english)

  return mapped.map((track, index) => ({
    url: track.url,
    ...(track.label ? { label: track.label } : {}),
    ...(track.language ? { language: track.language } : {}),
    format: 'vtt',
    default: index === defaultIndex
  }))
}

function validSegment (segment: AniFlowSkipSegment | undefined): segment is AniFlowSkipSegment & { start: number, end: number } {
  return typeof segment?.start === 'number' && typeof segment?.end === 'number' && Number.isFinite(segment.start) && Number.isFinite(segment.end) && segment.end > segment.start
}

function buildChapters (skipTimes: AniFlowSkipTimes | undefined): VideoChapter[] {
  const chapters: VideoChapter[] = []
  // AniFlow skip times are in SECONDS; VideoChapter is in milliseconds.
  const intro = skipTimes?.intro
  if (validSegment(intro)) {
    chapters.push({ start: intro.start * 1000, end: intro.end * 1000, text: 'OP' })
  }
  const outro = skipTimes?.outro
  if (validSegment(outro)) {
    chapters.push({ start: outro.start * 1000, end: outro.end * 1000, text: 'ED' })
  }
  return chapters
}

function mimeTypeFor (format: string | undefined, url: string): string {
  if (format === 'hls') return 'application/vnd.apple.mpegurl'
  if (format === 'mp4') return 'video/mp4'
  // The flattened hosted shape carries no `format`; AniFlow proxy URLs are
  // HLS (they contain `/m3u8` but do not end in `.m3u8`), so set the MIME
  // type explicitly rather than letting it be inferred from the extension.
  const clean = url.split('?')[0]?.split('#')[0]?.toLowerCase() ?? ''
  if (clean.endsWith('.mp4') || clean.endsWith('.m4v')) return 'video/mp4'
  return 'application/vnd.apple.mpegurl'
}

function directUrl ({ base, anilistId, episode, audio }: { base: string, anilistId: number | string, episode: number, audio: AniFlowAudio }): VideoSource {
  return {
    url: `${base}/meu8/ani/${anilistId}/${episode}/${audio}?server=flow`,
    type: 'application/vnd.apple.mpegurl',
    label: `FLOW · ${audio.toUpperCase()}`,
    crossOrigin: 'anonymous',
    subtitles: []
  }
}

/**
 * Wire AniFlow as the playable stream source via the existing
 * `registerVideoSourceResolver` hook in `videoSource.ts`.
 *
 * Tries each server (`flow`, `kitty`, `yuri`, `zuri`, `buzz`) against
 * `GET {base}/api/play` with a 15-second timeout per request. If every
 * server fails, falls back to the direct `/meu8/ani/...` playlist URL.
 * Never throws and never rejects: unexpected failures return `null`, which
 * lets `resolveVideoSource()` fall back to `DEFAULT_SAMPLE_VIDEO`.
 */
export function registerAniFlowSource (explicitBase?: string): void {
  const base = resolveBaseUrl(explicitBase)

  registerVideoSourceResolver(async (request: VideoSourceRequest): Promise<VideoSource | null> => {
    try {
      const anilistId = request.media.id
      const episode = request.episode
      const audio = getAudioPreference()

      for (const server of SERVERS) {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
        try {
          const playUrl = `${base}/api/play?anilistId=${encodeURIComponent(String(anilistId))}&episode=${encodeURIComponent(String(episode))}&audio=${audio}&server=${server}`
          const response = await fetch(playUrl, { signal: controller.signal })
          if (!response.ok) continue

          const data: AniFlowPlayResponse | null = await response.json().catch(() => null)
          if (!data || data.success === false) continue

          const stream = data.stream
          const rawUrl = stream?.url ?? data.streamUrl ?? data.url ?? data.m3u8 ?? data.fullM3u8
          if (!rawUrl) continue
          const url = resolveUrl(rawUrl, base)

          console.info(`[AniFlow] anilistId=${anilistId} ep=${episode} audio=${audio} → server=${server} url=${url.slice(0, 120)}`)

          const skipTimes: AniFlowSkipTimes | undefined = stream?.skipTimes ?? data.skipTimes ?? (data.intro || data.outro ? { intro: data.intro, outro: data.outro } : undefined)

          return {
            url,
            type: mimeTypeFor(stream?.format ?? data.format, url),
            label: `${server.toUpperCase()} · ${audio.toUpperCase()}`,
            crossOrigin: 'anonymous',
            subtitles: mapSubtitles(stream?.subtitles ?? data.subtitles, base),
            chapters: buildChapters(skipTimes)
          }
        } catch {
          // Timeout, network error, malformed JSON — try the next server.
          continue
        } finally {
          clearTimeout(timeout)
        }
      }

      return directUrl({ base, anilistId, episode, audio })
    } catch {
      return null
    }
  })
}
