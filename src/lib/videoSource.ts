import type { Media } from '#lib/modules/anilist'

export interface VideoSubtitleTrack {
  /** Direct URL to a `.vtt` or `.ass` (or `.srt`) subtitle file */
  url: string
  /** Display label in the subtitle picker (e.g. "English", "Japanese") */
  label?: string
  /** BCP-47 or ISO 639-2 language code (e.g. "en", "eng", "jpn") */
  language?: string
  /** Subtitle format override; inferred from file extension if omitted */
  format?: 'vtt' | 'ass' | 'srt'
  /** Select this subtitle track automatically when playback begins */
  default?: boolean
}

export interface VideoChapter {
  /** Start timestamp in milliseconds */
  start: number
  /** End timestamp in milliseconds */
  end: number
  /** Chapter label (e.g. "OP", "Episode", "ED") */
  text: string
}

export interface VideoSource {
  /** Direct HTTPS URL to a `.m3u8` (HLS) or `.mp4` stream */
  url: string
  /** MIME type override; inferred from URL extension if omitted */
  type?: string
  /** Optional display label for the selected source */
  label?: string
  /** Optional CORS setting for the `<video>` element */
  crossOrigin?: 'anonymous' | 'use-credentials' | ''
  /** Optional external subtitle tracks (`.vtt`, `.ass`, `.srt`) */
  subtitles?: VideoSubtitleTrack[]
  /** Optional font URLs for ASS/JASSUB rendering */
  fonts?: string[]
  /** Optional chapter markers in milliseconds */
  chapters?: VideoChapter[]
}

export interface VideoSourceRequest {
  media: Media
  episode: number
}

export type VideoSourceResolver = (request: VideoSourceRequest) => Promise<VideoSource | null> | VideoSource | null

/**
 * Public CORS-friendly sample stream used so playback works immediately out of the box.
 *
 * Alternatives you can swap in for testing:
 * - HLS (.m3u8): https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8
 * - MP4 (.mp4):  https://remotion.media/video-30m.mp4
 */
export const DEFAULT_SAMPLE_VIDEO: VideoSource = {
  url: 'https://remotion.media/video-30m.mp4',
  type: 'video/mp4',
  label: 'Sample MP4 Stream',
  crossOrigin: 'anonymous',
  subtitles: []
}

let customResolver: VideoSourceResolver | null = null

/**
 * Register a custom video source resolver at runtime to supply `.m3u8` or `.mp4`
 * streams and subtitle tracks for any AniList media + episode.
 *
 * Example:
 * ```ts
 * import { registerVideoSourceResolver } from '#lib/videoSource'
 *
 * registerVideoSourceResolver(async ({ media, episode }) => {
 *   const res = await fetch(`https://your-api.example/stream/${media.id}/${episode}`)
 *   return await res.json() // { url, type, subtitles, chapters }
 * })
 * ```
 */
export function registerVideoSourceResolver (resolver: VideoSourceResolver | null) {
  customResolver = resolver
}

/** Infer MIME type for `<source type="...">` from a stream URL. */
export function getVideoSourceMimeType (url: string, explicitType?: string): string | undefined {
  if (explicitType) return explicitType
  const cleanUrl = url.split('?')[0]?.split('#')[0]?.toLowerCase() ?? ''
  if (cleanUrl.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl'
  if (cleanUrl.endsWith('.mp4') || cleanUrl.endsWith('.m4v')) return 'video/mp4'
  if (cleanUrl.endsWith('.webm')) return 'video/webm'
  if (cleanUrl.endsWith('.mov')) return 'video/quicktime'
  return undefined
}

/**
 * Resolve the playable web stream for an anime episode.
 *
 * Replace the fallback return below with your own API lookup, or call
 * `registerVideoSourceResolver(...)` during app startup.
 */
export async function resolveVideoSource (request: VideoSourceRequest): Promise<VideoSource> {
  if (customResolver) {
    const resolved = await customResolver(request)
    if (resolved?.url) {
      return {
        ...resolved,
        type: getVideoSourceMimeType(resolved.url, resolved.type)
      }
    }
  }

  return {
    ...DEFAULT_SAMPLE_VIDEO,
    type: getVideoSourceMimeType(DEFAULT_SAMPLE_VIDEO.url, DEFAULT_SAMPLE_VIDEO.type)
  }
}
