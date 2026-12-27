import Debug from 'debug'

import { mappings } from './anizip'

import type { EpisodesResponse, Mappings, TmdbEpisode } from './anizip/types'

import { safefetch } from '#lib/utils'

const debug = Debug('ui:tmdb')

export interface TmdbSeasonResponse {
  id?: number
  name?: string
  season_number?: number
  episodes?: TmdbEpisode[]
}

export interface TmdbImage {
  file_path: string
  iso_639_1?: string | null
  width?: number
  height?: number
  vote_average?: number
}

export interface TmdbImagesResponse {
  logos?: TmdbImage[]
  posters?: TmdbImage[]
  backdrops?: TmdbImage[]
}

export interface TmdbFindResponse {
  movie_results?: Array<{ id: number }>
  tv_results?: Array<{ id: number }>
}

const seasonCache = new Map<string, Promise<TmdbSeasonResponse | null>>()
const logoCache = new Map<string, Promise<string | null>>()
const findCache = new Map<string, Promise<number | null>>()

export function getTmdbApiKey () {
  const env = import.meta.env as Record<string, string | undefined>
  return env.VITE_TMDB_API_KEY?.trim() || undefined
}

export function buildTmdbImageUrl (filePath: string | null | undefined, size = 'w500') {
  if (!filePath) return undefined
  if (/^https?:\/\//i.test(filePath)) return filePath
  return `https://image.tmdb.org/t/p/${size}${filePath.startsWith('/') ? filePath : `/${filePath}`}`
}

async function tmdbFetchJson<T> (path: string, _fetch: typeof fetch) {
  const apiKey = getTmdbApiKey()
  if (!apiKey) return null
  const separator = path.includes('?') ? '&' : '?'
  return await safefetch<T>(_fetch, `https://api.themoviedb.org/3${path}${separator}api_key=${encodeURIComponent(apiKey)}`)
}

function parseTmdbId (value: string | number | undefined | null) {
  const id = Number(value)
  return Number.isFinite(id) && id > 0 ? Math.trunc(id) : null
}

export async function resolveTmdbIdFromMappings (mapping: Mappings | undefined | null, _fetch: typeof fetch = fetch) {
  const directId = parseTmdbId(mapping?.themoviedb_id)
  if (directId) return directId

  const imdbId = mapping?.imdb_id?.trim()
  if (!imdbId || !getTmdbApiKey()) return null

  const cached = findCache.get(imdbId)
  if (cached) return await cached

  const request = (async () => {
    const data = await tmdbFetchJson<TmdbFindResponse>(`/find/${encodeURIComponent(imdbId)}?external_source=imdb_id`, _fetch)
    return parseTmdbId(data?.tv_results?.[0]?.id)
  })()
  findCache.set(imdbId, request)
  debug('resolved tmdb id from imdb', imdbId, await request)
  return await request
}

export function fetchTmdbSeason (tmdbId: number, seasonNumber: number, _fetch: typeof fetch = fetch) {
  const key = `${tmdbId}:${seasonNumber}`
  const cached = seasonCache.get(key)
  if (cached) return cached

  const request = tmdbFetchJson<TmdbSeasonResponse>(`/tv/${tmdbId}/season/${seasonNumber}`, _fetch)
  seasonCache.set(key, request)
  return request
}

export function fetchTmdbLogoUrl (tmdbId: number, _fetch: typeof fetch = fetch) {
  const cached = logoCache.get(String(tmdbId))
  if (cached) return cached

  const request = (async () => {
    const data = await tmdbFetchJson<TmdbImagesResponse>(`/tv/${tmdbId}/images?include_image_language=en,null`, _fetch)
    const logos = (data?.logos ?? []).filter(logo => logo?.file_path)
    const logo = logos.find(image => image.iso_639_1 === 'en') ??
      logos.find(image => !image.iso_639_1) ??
      logos[0]
    return buildTmdbImageUrl(logo?.file_path) ?? null
  })()
  logoCache.set(String(tmdbId), request)
  return request
}

export function getTmdbSeasonNumbers (episodesRes: EpisodesResponse | null | undefined) {
  const seasons = new Set<number>()
  for (const episode of Object.values(episodesRes?.episodes ?? {})) {
    const seasonNumber = episode?.seasonNumber ?? episode?.tmdbSeasonNumber
    if (typeof seasonNumber === 'number' && Number.isFinite(seasonNumber) && seasonNumber > 0) seasons.add(Math.trunc(seasonNumber))
  }
  return seasons.size ? [...seasons].sort((a, b) => a - b) : [1]
}

export function findTmdbEpisode (
  seasons: Record<string, TmdbEpisode[]> | undefined,
  seasonNumber: number | undefined,
  episodeNumber: number | undefined,
  fallbackEpisodeNumber?: number
) {
  if (!seasons) return undefined

  const bySeasonEpisode = (season: number, episode: number) => seasons[String(season)]?.find(episodeData => episodeData.episode_number === episode)

  if (seasonNumber != null && episodeNumber != null) {
    const exact = bySeasonEpisode(seasonNumber, episodeNumber)
    if (exact) return exact
  }

  if (episodeNumber != null) {
    const seasonOne = bySeasonEpisode(1, episodeNumber)
    if (seasonOne) return seasonOne
  }

  if (fallbackEpisodeNumber != null) {
    const seasonOne = bySeasonEpisode(1, fallbackEpisodeNumber)
    if (seasonOne) return seasonOne
  }

  if (seasonNumber == null && episodeNumber != null) {
    for (const seasonEpisodes of Object.values(seasons)) {
      const found = seasonEpisodes.find(episodeData => episodeData.episode_number === episodeNumber)
      if (found) return found
    }
  }

  if (seasonNumber == null && fallbackEpisodeNumber != null) {
    for (const seasonEpisodes of Object.values(seasons)) {
      const found = seasonEpisodes.find(episodeData => episodeData.episode_number === fallbackEpisodeNumber)
      if (found) return found
    }
  }

  return undefined
}

function finiteNumber (value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

export async function enrichEpisodesWithTmdb (
  episodesRes: EpisodesResponse | null,
  anilistId: number,
  _fetch: typeof fetch = fetch
): Promise<EpisodesResponse | null> {
  if (!episodesRes || !getTmdbApiKey()) return episodesRes

  try {
    let mapping = episodesRes.mappings
    if (!mapping?.themoviedb_id && !mapping?.imdb_id) {
      const fetchedMapping = await mappings(anilistId, _fetch)
      if (fetchedMapping) {
        mapping = { ...mapping, ...fetchedMapping }
        episodesRes.mappings = mapping
      }
    }

    const tmdbId = await resolveTmdbIdFromMappings(mapping, _fetch)
    if (!tmdbId) return episodesRes

    episodesRes.tmdbId = tmdbId
    debug('fetching tmdb enrichment for anilist', anilistId, 'tmdb', tmdbId)

    const seasonNumbers = getTmdbSeasonNumbers(episodesRes)
    const [logoUrl, seasonResponses] = await Promise.all([
      fetchTmdbLogoUrl(tmdbId, _fetch),
      Promise.all(seasonNumbers.map(seasonNumber => fetchTmdbSeason(tmdbId, seasonNumber, _fetch)))
    ])

    if (logoUrl) episodesRes.logoUrl = logoUrl

    const seasons: Record<string, TmdbEpisode[]> = {}
    seasonNumbers.forEach((seasonNumber, index) => {
      seasons[String(seasonNumber)] = (seasonResponses[index]?.episodes ?? []).filter(episode => typeof episode?.episode_number === 'number')
    })
    episodesRes.tmdbSeasons = seasons

    for (const [key, episode] of Object.entries(episodesRes.episodes ?? {})) {
      const absoluteEpisode = finiteNumber(key)
      const episodeNumber = episode.episodeNumber ?? finiteNumber(episode.episode) ?? absoluteEpisode
      const tmdbEpisode = findTmdbEpisode(seasons, episode.seasonNumber ?? episode.tmdbSeasonNumber, episodeNumber, absoluteEpisode)
      if (!tmdbEpisode) continue

      episode.tmdbSeasonNumber = tmdbEpisode.season_number ?? episode.seasonNumber
      episode.tmdbEpisodeNumber = tmdbEpisode.episode_number
      if (tmdbEpisode.still_path) {
        episode.tmdbStillPath = tmdbEpisode.still_path
        episode.stillUrl = buildTmdbImageUrl(tmdbEpisode.still_path)
      }
      if (tmdbEpisode.name) episode.tmdbTitle = tmdbEpisode.name
      if (tmdbEpisode.overview) episode.tmdbOverview = tmdbEpisode.overview
      if (typeof tmdbEpisode.runtime === 'number' && tmdbEpisode.runtime > 0) episode.tmdbRuntime = tmdbEpisode.runtime
    }
  } catch (err) {
    debug('tmdb enrichment failed, falling back to anizip data', err)
  }

  return episodesRes
}
