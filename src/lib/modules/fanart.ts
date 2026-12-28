import { safefetch } from '#lib/utils'

interface FanartImage {
  url?: string
  likes?: number
  lang?: string
}

interface FanartImagesResponse {
  status?: string
  clearlogo?: FanartImage[]
  hdtvlogo?: FanartImage[]
  clearart?: FanartImage[]
  hdclearart?: FanartImage[]
  movielogo?: FanartImage[]
  hdmovielogo?: FanartImage[]
  movieart?: FanartImage[]
  hdmovieclearart?: FanartImage[]
}

const fanartLogoCache = new Map<string, Promise<string | null>>()

// How the last Fanart request failed ('network error' = no response at all,
// 'api error' = Fanart returned an error body), for diagnostics.
let lastFanartError: string | null = null

export function getLastFanartError () {
  return lastFanartError
}

function noteFanartResponse (data: FanartImagesResponse | null) {
  if (!data) lastFanartError = 'network error'
  else if (data.status === 'error') lastFanartError = 'api error'
}

export function getFanartApiKey () {
  const raw = import.meta.env.VITE_FANART_API_KEY?.trim().replace(/^["']+|["']+$/g, '')
  return raw || undefined
}

function pickFromPool (images: FanartImage[]) {
  const valid = images.filter(image => image?.url)
  if (!valid.length) return null
  const english = valid.filter(image => image.lang === 'en')
  const pool = english.length ? english : valid
  return [...pool].sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))[0]?.url ?? null
}

function pickFanartLogo (data: FanartImagesResponse | null) {
  if (!data) return null
  // Primary: dedicated logo images; secondary: clearart (logo with artwork)
  const groups = [
    [...(data.clearlogo ?? []), ...(data.hdtvlogo ?? []), ...(data.movielogo ?? []), ...(data.hdmovielogo ?? [])],
    [...(data.clearart ?? []), ...(data.hdclearart ?? []), ...(data.movieart ?? []), ...(data.hdmovieclearart ?? [])]
  ]
  for (const group of groups) {
    const url = pickFromPool(group)
    if (url) return url
  }
  return null
}

// Fanart.tv IDs: /v3/tv is keyed by TVDB id (or TMDB id with ?source=tmdb,
// which keeps the lookup in the TMDB namespace), /v3/movies by TMDB id.
// `kind` (from TMDB probing) prevents TV/movie numeric-id collisions from
// ever returning the wrong title's logo.
export function fetchFanartLogoUrl (tmdbId: number, tvdbId: number | null, kind: 'tv' | 'movie' | null, _fetch: typeof fetch = fetch) {
  const apiKey = getFanartApiKey()
  if (!apiKey) return Promise.resolve(null)

  const cached = fanartLogoCache.get(String(tmdbId))
  if (cached) return cached

  const request = (async () => {
    const key = encodeURIComponent(apiKey)
    lastFanartError = null
    if (kind === 'movie') {
      const data = await safefetch<FanartImagesResponse>(_fetch, `https://webservice.fanart.tv/v3/movies/${tmdbId}?api_key=${key}`)
      noteFanartResponse(data)
      return pickFanartLogo(data)
    }
    if (tvdbId) {
      const data = await safefetch<FanartImagesResponse>(_fetch, `https://webservice.fanart.tv/v3/tv/${tvdbId}?api_key=${key}`)
      noteFanartResponse(data)
      const logo = pickFanartLogo(data)
      if (logo) return logo
    }
    const data = await safefetch<FanartImagesResponse>(_fetch, `https://webservice.fanart.tv/v3/tv/${tmdbId}?api_key=${key}&source=tmdb`)
    noteFanartResponse(data)
    return pickFanartLogo(data)
  })().then(url => {
    // Never cache a miss for the whole app session
    if (!url) fanartLogoCache.delete(String(tmdbId))
    return url
  })
  fanartLogoCache.set(String(tmdbId), request)
  return request
}
