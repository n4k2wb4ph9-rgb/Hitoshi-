import Debug from 'debug'

import { mappings } from './anizip'
import { fetchFanartLogoUrl, getFanartApiKey, getLastFanartError } from './fanart'

import type { EpisodesResponse, ImagesResponse, Mappings, TmdbDebugInfo, TmdbEpisode } from './anizip/types'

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

export interface TmdbTvDetailsResponse {
  id?: number
  seasons?: Array<{ season_number?: number, episode_count?: number, name?: string }>
}

export interface TmdbMovieDetailsResponse {
  title?: string
  overview?: string
  runtime?: number
  backdrop_path?: string | null
  poster_path?: string | null
}

export interface TmdbSearchResult {
  id: number
  name?: string
  original_name?: string
  title?: string
  original_title?: string
  first_air_date?: string
  release_date?: string
  popularity?: number
  vote_count?: number
}

export interface TmdbSearchResponse {
  results?: TmdbSearchResult[]
}

const seasonCache = new Map<string, Promise<TmdbSeasonResponse | null>>()
const tmdbArtworkCache = new Map<string, Promise<TmdbArtworkResult>>()
const tvdbIdCache = new Map<string, Promise<number | null>>()
const findCache = new Map<string, Promise<number | null>>()
const tvSeasonsCache = new Map<string, Promise<number[]>>()
const aniZipImagesCache = new Map<number, Promise<ImagesResponse | null>>()

// Last TMDB HTTP/network failure in the current enrichment run (e.g. "HTTP 401").
// Folded into TmdbDebugInfo.error so a rejected key or blocked request is visible
// instead of silently indistinguishable from an empty result. Cleared per enrichment.
let lastTmdbError: string | null = null

function getLastTmdbError () {
  return lastTmdbError
}

function resetLastTmdbError () {
  lastTmdbError = null
}

function tmdbDebugEnabled () {
  if (import.meta.env.DEV) return true
  try {
    return localStorage.getItem('tmdb:debug') === '1'
  } catch {
    return false
  }
}

function tmdbLog (...args: unknown[]) {
  if (tmdbDebugEnabled()) console.debug('[tmdb]', ...args)
}

function tmdbWarn (...args: unknown[]) {
  console.warn('[tmdb]', ...args)
}

export function getTmdbApiKey () {
  const raw = import.meta.env.VITE_TMDB_API_KEY?.trim().replace(/^["']+|["']+$/g, '')
  return raw || undefined
}

function isBearerToken (key: string) {
  // TMDB v4 read access tokens are long JWTs (eyJ... with dots); v3 keys are 32-char hex
  return key.startsWith('eyJ') || (key.includes('.') && key.length > 80)
}

export function buildTmdbImageUrl (filePath: string | null | undefined, size = 'w500') {
  if (!filePath) return undefined
  if (/^https?:\/\//i.test(filePath)) return filePath
  if (filePath.startsWith('/t/p/')) return `https://image.tmdb.org${filePath}`
  return `https://image.tmdb.org/t/p/${size}${filePath.startsWith('/') ? filePath : `/${filePath}`}`
}

async function tmdbFetchJson<T> (path: string, _fetch: typeof fetch) {
  const apiKey = getTmdbApiKey()
  if (!apiKey) return null
  const separator = path.includes('?') ? '&' : '?'
  const useBearer = isBearerToken(apiKey)
  const url = useBearer
    ? `https://api.themoviedb.org/3${path}`
    : `https://api.themoviedb.org/3${path}${separator}api_key=${encodeURIComponent(apiKey)}`
  try {
    const res = useBearer
      ? await _fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } })
      : await _fetch(url)
    if (!res.ok) {
      lastTmdbError = `HTTP ${res.status}`
      tmdbLog('request failed', res.status, path)
      tmdbWarn('request failed', res.status, path)
      return null
    }
    const data: T = await res.json()
    return data
  } catch (err) {
    lastTmdbError = 'network error'
    tmdbLog('request error', path, err)
    tmdbWarn('request error', path, err)
    return null
  }
}

function parseTmdbId (value: string | number | undefined | null) {
  const id = Number(value)
  return Number.isFinite(id) && id > 0 ? Math.trunc(id) : null
}

function fetchAniZipTmdbImages (anilistId: number, _fetch: typeof fetch) {
  const cached = aniZipImagesCache.get(anilistId)
  if (cached) return cached

  const request = safefetch<ImagesResponse>(_fetch, `https://hayase.ani.zip/v2/images/tmdb?anilist_id=${anilistId}`)
    .then(data => {
      // Never cache a failed AniZip response for the whole app session
      if (!data) aniZipImagesCache.delete(anilistId)
      return data
    })
  aniZipImagesCache.set(anilistId, request)
  return request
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
    tmdbLog('imdb find', imdbId, 'tv:', data?.tv_results?.length ?? 0, 'movie:', data?.movie_results?.length ?? 0)
    return parseTmdbId(data?.tv_results?.[0]?.id) ?? parseTmdbId(data?.movie_results?.[0]?.id)
  })().then(id => {
    if (!id) findCache.delete(imdbId)
    return id
  })
  findCache.set(imdbId, request)
  return await request
}

function normalizeTitle (value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
}

async function searchTmdbByTitles (titles: string[] | undefined, _fetch: typeof fetch, format?: string | null, year?: number | null) {
  if (!titles?.length || !getTmdbApiKey()) return null

  // AniList titles often carry season/year decorations TMDB series names lack
  // (e.g. "Ranma1/2 (2024) Season 3" is TMDB series "Ranma1/2"); add stripped
  // variants to both the wanted set (matching) and the query list (searching).
  // Downstream season/airdate matching picks the actual season.
  const stripDecorations = (value: string) =>
    normalizeTitle(value)
      .replace(/\b\d{4}\b/g, ' ')
      .replace(/\b(season|cour|part)\s*\d*\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  const wanted = new Set<string>()
  for (const title of titles) {
    const normalized = normalizeTitle(title)
    if (normalized) wanted.add(normalized)
    const stripped = stripDecorations(title)
    if (stripped) wanted.add(stripped)
  }
  if (!wanted.size) return null

  // Release years to prefer among otherwise-equal matches: years named in the
  // AniList titles plus the AniList seasonYear/startDate year when supplied.
  // (TMDB sometimes dates a film by a later territory release, so this is a
  // preference only — popularity decides when no candidate matches the year.)
  const wantedYears = new Set<string>(titles.flatMap(t => t.match(/\b(?:19|20)\d{2}\b/g) ?? []))
  if (year) wantedYears.add(String(year))

  // TMDB often suffixes film titles AniList lacks (e.g. the anime film is
  // "A Silent Voice: The Movie" on TMDB vs AniList "A Silent Voice"), so
  // movie matching also accepts titles equal modulo a trailing
  // "the movie"/"movie".
  const stripMovieSuffix = (normalized: string) =>
    normalized.replace(/\s+(?:the\s+)?movie$/, '').trim()
  const wantedLoose = new Set([...wanted].map(stripMovieSuffix))

  const queries = [...new Set(titles.flatMap(t => {
    const raw = t.trim()
    if (!raw) return []
    const stripped = raw
      .replace(/\(\d{4}\)/g, '')
      .replace(/\bseason\s*\d+/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
    return stripped && stripped !== raw ? [raw, stripped] : [raw]
  }))]

  for (const title of queries) {
    const cacheKey = `search:${format ?? ''}:${year ?? ''}:${title}`
    let cached = findCache.get(cacheKey)
    if (!cached) {
      cached = (async () => {
        const isExact = (result: TmdbSearchResult) =>
          [result.name, result.original_name, result.title, result.original_title].some(name => name && wanted.has(normalizeTitle(name)))
        const isFranchise = (result: TmdbSearchResult) =>
          [result.name, result.original_name].some(name => {
            if (!name) return false
            const normalized = normalizeTitle(name)
            return normalized.length >= 3 && [...wanted].some(w => w.startsWith(normalized) || normalized.startsWith(w))
          })
        const searchTv = async () => {
          const data = await tmdbFetchJson<TmdbSearchResponse>(`/search/tv?query=${encodeURIComponent(title)}&include_adult=false`, _fetch)
          const results = data?.results ?? []
          // Exact title first; then franchise prefix (e.g. AniList "Clannad: After Story" -> TMDB series "Clannad",
          // whose season 2 is After Story — airdate/season matching downstream picks the right season).
          // When several exact matches exist (e.g. Ranma1/2 1989 vs 2024), prefer the one whose
          // first air year appears in the AniList titles.
          const exactMatches = results.filter(result => isExact(result))
          let accepted = exactMatches[0]
          if (exactMatches.length > 1 && wantedYears.size) {
            accepted = exactMatches.find(result => result.first_air_date && wantedYears.has(result.first_air_date.slice(0, 4))) ?? accepted
          }
          accepted ??= results.slice(0, 5).find(isFranchise)
          tmdbLog('tv title search', title, 'results:', results.length, 'accepted:', accepted?.id ?? null)
          return accepted
        }
        const searchMovie = async () => {
          // Exact match only, modulo TMDB's trailing "The Movie" suffix:
          // franchise-prefix matching could grab a different film. TMDB lists
          // an unrelated film literally titled "A Silent Voice" (2017)
          // alongside the anime "A Silent Voice: The Movie", so among
          // title-matching candidates prefer the AniList release year, then
          // TMDB popularity/votes (the real film vs an obscure namesake).
          const data = await tmdbFetchJson<TmdbSearchResponse>(`/search/movie?query=${encodeURIComponent(title)}&include_adult=false`, _fetch)
          const results = data?.results ?? []
          const isMovieMatch = (result: TmdbSearchResult) =>
            [result.title, result.original_title].some(name => {
              if (!name) return false
              const normalized = normalizeTitle(name)
              return !!normalized && (wanted.has(normalized) || wanted.has(stripMovieSuffix(normalized)) || wantedLoose.has(normalized))
            })
          let pool = results.filter(isMovieMatch)
          if (wantedYears.size) {
            const byYear = pool.filter(result => result.release_date && wantedYears.has(result.release_date.slice(0, 4)))
            if (byYear.length) pool = byYear
          }
          pool.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || (b.vote_count ?? 0) - (a.vote_count ?? 0))
          const accepted = pool[0]
          tmdbLog('movie title search', title, 'results:', results.length, 'accepted:', accepted?.id ?? null)
          return accepted
        }
        // AniList format is authoritative when known: movies search movies
        // first so a same-named TV series can't win the match (and vice versa).
        const accepted = format === 'MOVIE'
          ? (await searchMovie()) ?? (await searchTv())
          : (await searchTv()) ?? (await searchMovie())
        return parseTmdbId(accepted?.id)
      })().then(id => {
        if (!id) findCache.delete(cacheKey)
        return id
      })
      findCache.set(cacheKey, cached)
    }
    const id = await cached
    if (id) return id
  }

  return null
}

async function resolveTmdbId (anilistId: number, mapping: Mappings | undefined | null, titles: string[] | undefined, _fetch: typeof fetch, format?: string | null, year?: number | null): Promise<{ tmdbId: number | null, source: TmdbDebugInfo['source'] }> {
  const directId = parseTmdbId(mapping?.themoviedb_id)
  if (directId) {
    tmdbLog('tmdbId from mappings.themoviedb_id', { anilistId, tmdbId: directId })
    return { tmdbId: directId, source: 'mapping' }
  }

  const aniZipImages = await fetchAniZipTmdbImages(anilistId, _fetch)
  tmdbLog('anizip tmdb images step', { anilistId, id: aniZipImages?.id ?? null, logos: aniZipImages?.logos?.length ?? 0 })
  const fromImagesId = parseTmdbId(aniZipImages?.id)
  if (fromImagesId) {
    tmdbLog('tmdbId from anizip tmdb images id', { anilistId, tmdbId: fromImagesId })
    return { tmdbId: fromImagesId, source: 'images-endpoint' }
  }

  const fromImdbId = await resolveTmdbIdFromMappings(mapping, _fetch)
  if (fromImdbId) {
    tmdbLog('tmdbId from imdb_id /find', { anilistId, tmdbId: fromImdbId })
    return { tmdbId: fromImdbId, source: 'imdb-find' }
  }

  const fromSearchId = await searchTmdbByTitles(titles, _fetch, format, year)
  if (fromSearchId) {
    tmdbLog('tmdbId from exact title search', { anilistId, tmdbId: fromSearchId })
    return { tmdbId: fromSearchId, source: 'title-search' }
  }

  return { tmdbId: null, source: 'NONE' }
}

export function fetchTmdbSeason (tmdbId: number, seasonNumber: number, _fetch: typeof fetch = fetch) {
  const key = `${tmdbId}:${seasonNumber}`
  const cached = seasonCache.get(key)
  if (cached) return cached

  const request = (async () => {
    const data = await tmdbFetchJson<TmdbSeasonResponse>(`/tv/${tmdbId}/season/${seasonNumber}`, _fetch)
    tmdbLog('season fetch', { tmdbId, seasonNumber, episodes: data?.episodes?.length ?? 0 })
    return data
  })().then(data => {
    if (!data) seasonCache.delete(key)
    return data
  })
  seasonCache.set(key, request)
  return request
}

function fetchTmdbTvSeasonNumbers (tmdbId: number, _fetch: typeof fetch) {
  const cached = tvSeasonsCache.get(String(tmdbId))
  if (cached) return cached

  const request = (async () => {
    const data = await tmdbFetchJson<TmdbTvDetailsResponse>(`/tv/${tmdbId}`, _fetch)
    const seasons = (data?.seasons ?? [])
      .flatMap(season => typeof season.season_number === 'number' && season.season_number > 0 && (season.episode_count ?? 0) > 0 ? [Math.trunc(season.season_number)] : [])
      .sort((a, b) => a - b)
    tmdbLog('tmdb tv seasons', { tmdbId, seasons })
    return seasons
  })().then(seasons => {
    if (!seasons.length) tvSeasonsCache.delete(String(tmdbId))
    return seasons
  })
  tvSeasonsCache.set(String(tmdbId), request)
  return request
}

function pickLogoUrl (logos: Array<{ file_path?: string, iso_639_1?: string | null }> | undefined) {
  const valid = (logos ?? []).filter(logo => logo?.file_path)
  const logo = valid.find(image => image.iso_639_1 === 'en') ??
    valid.find(image => !image.iso_639_1) ??
    valid[0]
  return buildTmdbImageUrl(logo?.file_path) ?? null
}

function pickBackdropUrl (images: Array<{ file_path?: string, iso_639_1?: string | null, vote_average?: number }> | undefined) {
  const valid = (images ?? []).filter(image => image?.file_path)
  if (!valid.length) return null
  const byVote = (a: { vote_average?: number }, b: { vote_average?: number }) => (b.vote_average ?? 0) - (a.vote_average ?? 0)
  // Prefer language-neutral (no-language) artwork; English next, then anything
  const neutral = valid.filter(image => !image.iso_639_1)
  const english = valid.filter(image => image.iso_639_1 === 'en')
  const pool = neutral.length ? neutral : (english.length ? english : valid)
  return buildTmdbImageUrl([...pool].sort(byVote)[0]?.file_path, 'w1280') ?? null
}

interface TmdbArtworkResult {
  logoUrl: string | null
  logoCount: number
  backdropUrl: string | null
  kind: 'tv' | 'movie' | null
}

function fetchTmdbArtworkById (tmdbId: number, _fetch: typeof fetch) {
  const cached = tmdbArtworkCache.get(String(tmdbId))
  if (cached) return cached

  const request = (async (): Promise<TmdbArtworkResult> => {
    let data = await tmdbFetchJson<TmdbImagesResponse>(`/tv/${tmdbId}/images?include_image_language=en,null`, _fetch)
    const tvData = data
    // Movie IDs 404 on /tv — fall back to the movie images endpoint
    data ??= await tmdbFetchJson<TmdbImagesResponse>(`/movie/${tmdbId}/images?include_image_language=en,null`, _fetch)
    const kind: TmdbArtworkResult['kind'] = tvData ? 'tv' : (data ? 'movie' : null)
    const logos = (data?.logos ?? []).filter(logo => logo?.file_path)
    const backdropUrl = pickBackdropUrl(data?.backdrops)
    tmdbLog('tmdb artwork', { tmdbId, logos: logos.length, backdrop: !!backdropUrl, kind })
    if (!logos.length) tmdbLog('no logos returned by tmdb images', { tmdbId })
    return { logoUrl: pickLogoUrl(logos), logoCount: logos.length, backdropUrl, kind }
  })().then(result => {
    if (!result.logoCount && !result.backdropUrl) tmdbArtworkCache.delete(String(tmdbId))
    return result
  })
  tmdbArtworkCache.set(String(tmdbId), request)
  return request
}

function fetchTmdbLogoResult (tmdbId: number, _fetch: typeof fetch) {
  return fetchTmdbArtworkById(tmdbId, _fetch).then(result => ({ url: result.logoUrl, count: result.logoCount }))
}

interface TmdbExternalIdsResponse {
  tvdb_id?: number | null
}

// TVDB id for a TMDB series (needed by Fanart.tv's /v3/tv endpoint),
// via TMDB external_ids. Null for movies / unmapped series / failures.
function fetchTmdbTvdbId (tmdbId: number, _fetch: typeof fetch) {
  const cached = tvdbIdCache.get(String(tmdbId))
  if (cached) return cached

  const request = (async () => {
    const data = await tmdbFetchJson<TmdbExternalIdsResponse>(`/tv/${tmdbId}/external_ids`, _fetch)
    return parseTmdbId(data?.tvdb_id)
  })().then(id => {
    if (!id) tvdbIdCache.delete(String(tmdbId))
    return id
  })
  tvdbIdCache.set(String(tmdbId), request)
  return request
}

export function fetchTmdbLogoUrl (tmdbId: number, _fetch: typeof fetch = fetch) {
  return fetchTmdbLogoResult(tmdbId, _fetch).then(result => result.url)
}

export interface MediaArtwork {
  tmdbId: number | null
  logoUrl: string | null
  backdropUrl: string | null
}

const mediaArtworkCache = new Map<number, Promise<MediaArtwork>>()

// Artwork for lightweight surfaces (home banner, hover preview): logo only
// from Fanart.tv; backdrop prefers TMDB, then AniZip.
// Resolves with nulls (never rejects) when nothing is available so components
// can fall back to AniList artwork / text.
export function fetchMediaArtwork (anilistId: number, titles?: string[], format?: string | null, year?: number | null, _fetch: typeof fetch = fetch) {
  const cached = mediaArtworkCache.get(anilistId)
  if (cached) return cached

  const request = (async (): Promise<MediaArtwork> => {
    const mapping = await mappings(anilistId, _fetch)
    const resolved = await resolveTmdbId(anilistId, mapping ?? undefined, titles, _fetch, format, year)
    const tmdbId = resolved.tmdbId

    let logoUrl: string | null = null
    let backdropUrl: string | null = null
    if (tmdbId) {
      const tmdbArtwork = await fetchTmdbArtworkById(tmdbId, _fetch)
      backdropUrl = tmdbArtwork.backdropUrl
      // Logos come only from Fanart.tv (no TMDB/AniZip logo fallbacks); TV
      // lookups need the TVDB id (AniZip mapping shortcut, else TMDB
      // external_ids), movies use the TMDB id.
      const tvdbId = parseTmdbId(mapping?.thetvdb_id) ?? (tmdbArtwork.kind === 'tv' ? await fetchTmdbTvdbId(tmdbId, _fetch) : null)
      logoUrl = await fetchFanartLogoUrl(tmdbId, tvdbId, tmdbArtwork.kind, _fetch)
    }
    if (!backdropUrl) {
      const aniZipImages = await fetchAniZipTmdbImages(anilistId, _fetch)
      backdropUrl = pickBackdropUrl(aniZipImages?.backdrops)
    }
    tmdbLog('media artwork', { anilistId, tmdbId, logo: !!logoUrl, backdrop: !!backdropUrl })
    return { tmdbId, logoUrl, backdropUrl }
  })().then(result => {
    if (!result.logoUrl && !result.backdropUrl) mediaArtworkCache.delete(anilistId)
    return result
  })
  mediaArtworkCache.set(anilistId, request)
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

function hasExplicitSeasonNumbers (episodesRes: EpisodesResponse | null | undefined) {
  return Object.values(episodesRes?.episodes ?? {}).some(episode => {
    const seasonNumber = episode?.seasonNumber ?? episode?.tmdbSeasonNumber
    return typeof seasonNumber === 'number' && Number.isFinite(seasonNumber) && seasonNumber > 0
  })
}

export function findTmdbEpisode (
  seasons: Record<string, TmdbEpisode[]> | undefined,
  seasonNumber: number | undefined,
  episodeNumber: number | undefined,
  fallbackEpisodeNumber?: number,
  airDate?: string
) {
  if (!seasons) return undefined

  const bySeasonEpisode = (season: number, episode: number) => seasons[String(season)]?.find(episodeData => episodeData.episode_number === episode)

  if (seasonNumber != null && episodeNumber != null) {
    const exact = bySeasonEpisode(seasonNumber, episodeNumber)
    if (exact) return exact
  }

  const date = airDate?.slice(0, 10)
  if (date) {
    for (const seasonEpisodes of Object.values(seasons)) {
      const found = seasonEpisodes.find(episodeData => episodeData.air_date === date)
      if (found) return found
    }
  }

  const nonEmptySeasonKeys = Object.keys(seasons).filter(key => (seasons[key]?.length ?? 0) > 0)
  if (nonEmptySeasonKeys.length === 1) {
    const onlySeason = Number(nonEmptySeasonKeys[0])
    if (episodeNumber != null) {
      const found = bySeasonEpisode(onlySeason, episodeNumber)
      if (found) return found
    }
    if (fallbackEpisodeNumber != null) {
      const found = bySeasonEpisode(onlySeason, fallbackEpisodeNumber)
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
  _fetch: typeof fetch = fetch,
  titles?: string[],
  format?: string | null,
  year?: number | null
): Promise<EpisodesResponse | null> {
  const hasApiKey = !!getTmdbApiKey()
  tmdbLog('enrich start', { anilistId, hasApiKey })
  resetLastTmdbError()
  const dbg: TmdbDebugInfo = {
    hasApiKey,
    fanartKey: !!getFanartApiKey(),
    anilistId,
    tmdbId: null,
    source: 'NONE',
    seasonsFetched: [],
    episodesMatched: 0,
    episodesTotal: 0,
    logoCount: 0,
    // AniZip /v1/episodes returning null must not abort enrichment: TMDB title
    // search only needs AniList titles, so continue with an empty stub.
    aniZipOk: episodesRes != null
  }
  episodesRes ??= { episodes: {} }
  episodesRes.tmdbDebug = dbg
  if (!hasApiKey) {
    dbg.error = 'VITE_TMDB_API_KEY missing at build time'
    return episodesRes
  }

  try {
    let mapping = episodesRes.mappings
    if (!mapping?.themoviedb_id && !mapping?.imdb_id) {
      const fetchedMapping = await mappings(anilistId, _fetch)
      if (fetchedMapping) {
        mapping = { ...mapping, ...fetchedMapping }
        episodesRes.mappings = mapping
      }
    }

    tmdbLog('mappings step', { anilistId, mappings: mapping ?? null })
    const resolved = await resolveTmdbId(anilistId, mapping, titles, _fetch, format, year)
    dbg.tmdbId = resolved.tmdbId
    dbg.source = resolved.source
    const tmdbId = resolved.tmdbId
    if (!tmdbId) {
      const tmdbError = getLastTmdbError()
      dbg.error = tmdbError
        ? `${tmdbError}; could not resolve TMDB id from mappings/images/imdb/search`
        : 'could not resolve TMDB id from mappings/images/imdb/search'
      tmdbWarn('could not resolve TMDB id, keeping anizip data', { anilistId, mappings: mapping ?? null })
      return episodesRes
    }

    episodesRes.tmdbId = tmdbId
    debug('fetching tmdb enrichment for anilist', anilistId, 'tmdb', tmdbId)

    const tmdbSeasonNumbers = await fetchTmdbTvSeasonNumbers(tmdbId, _fetch)
    const explicitSeasons = hasExplicitSeasonNumbers(episodesRes) ? getTmdbSeasonNumbers(episodesRes) : []
    let fetchSeasons: number[]
    if (explicitSeasons.length) {
      const overlap = explicitSeasons.filter(season => tmdbSeasonNumbers.includes(season))
      fetchSeasons = overlap.length ? overlap : (tmdbSeasonNumbers.length ? tmdbSeasonNumbers : explicitSeasons)
    } else {
      fetchSeasons = tmdbSeasonNumbers.length ? tmdbSeasonNumbers : [1]
    }
    fetchSeasons = fetchSeasons.slice(0, 15)
    dbg.seasonsFetched = fetchSeasons
    tmdbLog('season plan', { anilistId, tmdbId, aniZipSeasons: explicitSeasons, tmdbSeasons: tmdbSeasonNumbers, fetching: fetchSeasons })

    const [tmdbArtwork, seasonResponses] = await Promise.all([
      fetchTmdbArtworkById(tmdbId, _fetch),
      Promise.all(fetchSeasons.map(seasonNumber => fetchTmdbSeason(tmdbId, seasonNumber, _fetch)))
    ])

    // Series logos come only from Fanart.tv (no TMDB/AniZip logo fallbacks);
    // the TMDB images probe above establishes tv/movie kind and logo counts.
    dbg.logoCount = tmdbArtwork.logoCount
    dbg.kind = tmdbArtwork.kind
    const tvdbId = parseTmdbId(mapping?.thetvdb_id) ?? (tmdbArtwork.kind === 'tv' ? await fetchTmdbTvdbId(tmdbId, _fetch) : null)
    dbg.tvdbId = tvdbId
    const fanartLogo = await fetchFanartLogoUrl(tmdbId, tvdbId, tmdbArtwork.kind, _fetch)
    dbg.fanartError = getLastFanartError() ?? undefined
    if (fanartLogo) {
      episodesRes.logoUrl = fanartLogo
    } else {
      tmdbLog('no fanart logo, keeping text title', { anilistId, tmdbId })
    }

    // Movies have no TMDB seasons to merge stills/overviews from — attach the
    // movie's own backdrop/overview/title/runtime to its single episode entry
    // (synthesizing it when AniZip provided none) so the card shows a
    // thumbnail and description like TV episodes do.
    if (tmdbArtwork.kind === 'movie') {
      const details = await tmdbFetchJson<TmdbMovieDetailsResponse>(`/movie/${tmdbId}`, _fetch)
      if (details) {
        const stillUrl = buildTmdbImageUrl(details.backdrop_path, 'w1280') ?? buildTmdbImageUrl(details.poster_path, 'w780')
        const runtime = details.runtime && details.runtime > 0 ? details.runtime : undefined
        const first = Object.values(episodesRes.episodes ?? {})[0]
        if (first) {
          // TMDB backdrop/runtime win over AniZip's movie entry (its poster
          // image and bogus short length are wrong for films)
          if (stillUrl) first.stillUrl = stillUrl
          if (details.overview && !first.tmdbOverview) first.tmdbOverview = details.overview
          if (details.title && !first.tmdbTitle) first.tmdbTitle = details.title
          if (runtime) first.tmdbRuntime = runtime
        } else {
          episodesRes.episodes = {
            1: {
              episode: '1',
              stillUrl,
              image: stillUrl,
              summary: details.overview,
              tmdbTitle: details.title,
              tmdbOverview: details.overview,
              tmdbRuntime: runtime,
              runtime,
              length: runtime
            }
          }
          episodesRes.episodeCount = 1
        }
        tmdbLog('movie details attached', { anilistId, tmdbId, still: !!stillUrl, overview: !!details.overview })
      }
    }

    const seasons: Record<string, TmdbEpisode[]> = {}
    fetchSeasons.forEach((seasonNumber, index) => {
      seasons[String(seasonNumber)] = (seasonResponses[index]?.episodes ?? []).filter(episode => typeof episode?.episode_number === 'number')
    })
    episodesRes.tmdbSeasons = seasons

    let matched = 0
    dbg.episodesTotal = Object.keys(episodesRes.episodes ?? {}).length
    for (const [key, episode] of Object.entries(episodesRes.episodes ?? {})) {
      const absoluteEpisode = finiteNumber(key)
      const episodeNumber = episode.episodeNumber ?? finiteNumber(episode.episode) ?? absoluteEpisode
      const tmdbEpisode = findTmdbEpisode(seasons, episode.seasonNumber ?? episode.tmdbSeasonNumber, episodeNumber, absoluteEpisode, episode.airdate ?? episode.airDate)
      if (!tmdbEpisode) continue
      matched++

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
    dbg.episodesMatched = matched
    tmdbLog('episode matches', { anilistId, tmdbId, matched, total: dbg.episodesTotal })
  } catch (err) {
    dbg.error = err instanceof Error ? err.message : String(err)
    tmdbWarn('tmdb enrichment failed, falling back to anizip data', err)
    debug('tmdb enrichment failed, falling back to anizip data', err)
  }

  // Surface TMDB HTTP/network failures when TMDB contributed nothing (no logo
  // and no matched episodes) so they are not mistaken for empty results.
  const tmdbError = getLastTmdbError()
  if (tmdbError && !dbg.error && !episodesRes.logoUrl && dbg.episodesMatched === 0) {
    dbg.error = tmdbError
  }

  return episodesRes
}
