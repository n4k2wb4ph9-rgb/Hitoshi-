import { safefetch } from '#lib/utils'

interface FanartImage {
  url?: string
  likes?: number
  lang?: string
}

interface FanartImagesResponse {
  clearlogo?: FanartImage[]
  clearart?: FanartImage[]
}

const fanartLogoCache = new Map<string, Promise<string | null>>()

export function getFanartApiKey () {
  const raw = import.meta.env.VITE_FANART_API_KEY?.trim().replace(/^["']+|["']+$/g, '')
  return raw || undefined
}

function pickFanartLogo (data: FanartImagesResponse | null) {
  const candidates = [...(data?.clearlogo ?? []), ...(data?.clearart ?? [])].filter(image => image?.url)
  if (!candidates.length) return null
  const byLikes = (a: FanartImage, b: FanartImage) => (b.likes ?? 0) - (a.likes ?? 0)
  const english = candidates.filter(image => image.lang === 'en')
  const pool = english.length ? english : candidates
  return [...pool].sort(byLikes)[0]?.url ?? null
}

export function fetchFanartLogoUrl (tmdbId: number, _fetch: typeof fetch = fetch) {
  const apiKey = getFanartApiKey()
  if (!apiKey) return Promise.resolve(null)

  const cached = fanartLogoCache.get(String(tmdbId))
  if (cached) return cached

  const request = (async () => {
    const tvLogo = pickFanartLogo(await safefetch<FanartImagesResponse>(_fetch, `https://webservice.fanart.tv/v3/tv/${tmdbId}?api_key=${encodeURIComponent(apiKey)}`))
    return tvLogo ?? pickFanartLogo(await safefetch<FanartImagesResponse>(_fetch, `https://webservice.fanart.tv/v3/movies/${tmdbId}?api_key=${encodeURIComponent(apiKey)}`))
  })().then(url => {
    // Never cache a miss for the whole app session
    if (!url) fanartLogoCache.delete(String(tmdbId))
    return url
  })
  fanartLogoCache.set(String(tmdbId), request)
  return request
}
