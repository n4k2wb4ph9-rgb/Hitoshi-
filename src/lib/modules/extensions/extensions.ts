import { dedupeAiring, episodes, type Media, isSingleEpisode } from '../anilist'
import { buildTmdbImageUrl } from '../tmdb'

import type { TorrentResult, WebSeedFile, WebSeedResult } from './types'
import type { EpisodesResponse, Titles, Episode, TmdbEpisode } from '../anizip/types'
import type { videoResolutions } from '../settings'
import type { AnitomyResult } from 'anitomyscript'

export let fillerEpisodes: Record<number, number[] | undefined> = {}

if (typeof fetch !== 'undefined') {
  fetch('https://raw.githubusercontent.com/ThaUnknown/filler-scrape/master/filler.json')
    .then(async res => {
      if (res.ok) fillerEpisodes = await res.json()
    })
    .catch(() => {})
}

export class ExtensionError extends Error {
  extension
  error
  name = 'ExtensionError'

  constructor (error: Error, extension: string) {
    super()
    this.error = error
    this.extension = extension
  }
}

export type StreamedTorrentResult = TorrentResult & { extension: Set<string>, parseObject: AnitomyResult }

export interface SingleEpisode {
  episode: number
  image?: string
  stillUrl?: string
  summary?: string
  rating?: string
  runtime?: number
  title?: Titles
  tmdbTitle?: string
  tmdbOverview?: string
  tmdbRuntime?: number
  length?: number
  airdate?: string
  airingAt?: Date
  filler: boolean
  anidbEid?: number
  tvdbId?: number
  tvdbShowId?: number
  absoluteEpisodeNumber?: number
  seasonNumber?: number
  tmdbEpisodeNumber?: number
}

export function episodeByAirDate (alDate: Date | undefined, episodeMap: Map<string, Episode & { airdatems?: number }>, episode: number): (Episode & { airdatems?: number }) | undefined {
  if (!alDate || !+alDate) return episodeMap.get('' + episode)

  const closestEpisodes: Episode[] = [...episodeMap.values()].reduce<Episode[]>((prev, curr) => {
    if (!prev[0]) return [curr]
    const prevDate = Math.abs(+new Date(prev[0].airdate ?? 0) - +alDate)
    const currDate = Math.abs(+new Date(curr.airdate ?? 0) - +alDate)
    if (prevDate === currDate) {
      prev.push(curr)
      return prev
    }
    if (currDate < prevDate) return [curr]
    return prev
  }, [])

  if (!closestEpisodes.length) return episodeMap.get('' + episode)

  return closestEpisodes.reduce((prev, curr) => {
    return Math.abs(Number(curr.episode) - episode) < Math.abs(Number(prev.episode) - episode) ? curr : prev
  })
}

export function makeEpisodeList (media: Media, episodesRes?: EpisodesResponse | null) {
  const count = episodes(media, episodesRes)
  const alSchedule: Record<number, Date | undefined> = {}

  for (const { a: airingAt, e: episode } of dedupeAiring(media)) {
    alSchedule[episode] = new Date(airingAt * 1000)
  }

  if (!alSchedule[1] && isSingleEpisode(media) && media.startDate) {
    alSchedule[1] = new Date(media.startDate.year ?? 0, (media.startDate.month ?? 1) - 1, media.startDate.day ?? 1)
  }

  const episodeList: SingleEpisode[] = []
  const filtered = new Map<string, Episode & { airdatems?: number }>()
  const now = Date.now()
  for (const [key, value] of Object.entries(episodesRes?.episodes ?? {})) {
    filtered.set(key, { ...value, airdatems: value.airdate ? +new Date(value.airdate) : undefined })
  }

  const tmdbBySeasonEpisode = new Map<string, TmdbEpisode>()
  const tmdbByAirDate = new Map<string, TmdbEpisode>()
  for (const [season, seasonEpisodes] of Object.entries(episodesRes?.tmdbSeasons ?? {})) {
    for (const tmdbEpisode of seasonEpisodes) {
      if (typeof tmdbEpisode.episode_number === 'number') tmdbBySeasonEpisode.set(`${season}:${tmdbEpisode.episode_number}`, tmdbEpisode)
      if (tmdbEpisode.air_date && !tmdbByAirDate.has(tmdbEpisode.air_date)) tmdbByAirDate.set(tmdbEpisode.air_date, tmdbEpisode)
    }
  }
  const tmdbSeasonKeys = Object.keys(episodesRes?.tmdbSeasons ?? {}).filter(season => (episodesRes?.tmdbSeasons?.[season] ?? []).length > 0)

  const findTmdbEpisode = (resolvedEpisode: (Episode & { airdatems?: number }) | undefined, episode: number) => {
    if (!episodesRes?.tmdbSeasons) return undefined

    const seasonNumber = resolvedEpisode?.tmdbSeasonNumber ?? resolvedEpisode?.seasonNumber
    const rawEpisodeNumber = resolvedEpisode?.tmdbEpisodeNumber ?? resolvedEpisode?.episodeNumber ?? Number(resolvedEpisode?.episode)
    const episodeNumber = Number.isFinite(rawEpisodeNumber) ? rawEpisodeNumber : undefined

    if (seasonNumber != null && episodeNumber != null) {
      const exact = tmdbBySeasonEpisode.get(`${seasonNumber}:${episodeNumber}`)
      if (exact) return exact
    }

    const airDate = (resolvedEpisode?.airdate ?? resolvedEpisode?.airDate)?.slice(0, 10)
    if (airDate) {
      const byDate = tmdbByAirDate.get(airDate)
      if (byDate) return byDate
    }

    // AniZip-less synthesized entries have no airdate/season info; fall back to
    // AniList's per-episode air schedule (UTC date, or next day for late-night
    // JST slots) so multi-season titles still match TMDB stills/titles.
    const scheduleDate = alSchedule[episode]
    if (scheduleDate) {
      const bySchedule = tmdbByAirDate.get(scheduleDate.toISOString().slice(0, 10)) ??
        tmdbByAirDate.get(new Date(scheduleDate.getTime() + 86_400_000).toISOString().slice(0, 10))
      if (bySchedule) return bySchedule
    }

    if (tmdbSeasonKeys.length === 1) {
      const onlySeason = tmdbSeasonKeys[0]
      if (episodeNumber != null) {
        const byEpisode = tmdbBySeasonEpisode.get(`${onlySeason}:${episodeNumber}`)
        if (byEpisode) return byEpisode
      }
      const byAbsoluteEpisode = tmdbBySeasonEpisode.get(`${onlySeason}:${episode}`)
      if (byAbsoluteEpisode) return byAbsoluteEpisode
    }

    return undefined
  }

  const hasSpecial = !!episodesRes?.specialCount
  const hasCountMatch = episodes(media) === (episodesRes?.episodeCount ?? 0)
  for (let episode = 1; episode <= count; episode++) {
    const airingAt = alSchedule[episode]
    const hasEpisode = episodesRes?.episodes?.[Number(episode)]
    const needsValidation = !(!hasSpecial || (hasEpisode && hasCountMatch))
    const resolvedEpisode = needsValidation ? episodeByAirDate(airingAt, filtered, episode) : filtered.get('' + episode)

    if (needsValidation && resolvedEpisode) {
      for (const [key, value] of filtered.entries()) {
        if (
          (value.anidbEid != null && value.anidbEid === resolvedEpisode.anidbEid) ||
          (value.airdatems != null && value.airdatems < (resolvedEpisode.airdatems ?? now))
        ) {
          filtered.delete(key)
        }
      }
    }

    const { image, summary, overview, rating, title, length, airdate, anidbEid, runtime, tvdbId, absoluteEpisodeNumber, stillUrl: resolvedStillUrl, tmdbStillPath, tmdbTitle: resolvedTmdbTitle, tmdbOverview, tmdbRuntime: resolvedTmdbRuntime, seasonNumber, episodeNumber } = resolvedEpisode ?? {}
    const tmdbEpisode = findTmdbEpisode(resolvedEpisode, episode)
    const stillUrl = resolvedStillUrl ?? buildTmdbImageUrl(tmdbEpisode?.still_path ?? tmdbStillPath)
    const tmdbTitle = tmdbEpisode?.name ?? resolvedTmdbTitle
    const mergedOverview = tmdbEpisode?.overview ?? tmdbOverview
    const mergedRuntime = tmdbEpisode?.runtime ?? resolvedTmdbRuntime ?? runtime
    const mergedTitle: Titles | undefined = tmdbTitle ? Object.assign({}, title, { en: tmdbTitle }) : title
    episodeList.push({
      episode,
      image: stillUrl ?? image,
      stillUrl,
      summary: mergedOverview ?? summary ?? overview,
      rating,
      title: mergedTitle,
      tmdbTitle,
      tmdbOverview: mergedOverview,
      tmdbRuntime: mergedRuntime,
      length: mergedRuntime ?? length,
      airdate,
      airingAt,
      filler: !!fillerEpisodes[media.id]?.includes(episode),
      anidbEid,
      runtime: mergedRuntime,
      tvdbId,
      absoluteEpisodeNumber,
      seasonNumber: seasonNumber ?? tmdbEpisode?.season_number,
      tmdbEpisodeNumber: tmdbEpisode?.episode_number ?? episodeNumber
    })
  }
  return episodeList
}

export const extensions = new class Extensions {
  createTitles (media: Media) {
    return [...new Set(
      Object.values(media.title ?? {})
        .concat(media.synonyms)
        .filter((name): name is string => name != null && name.length > 3)
    )]
  }

  async * torrentResults (_opts: { media: Media, episode: number, resolution: keyof typeof videoResolutions }): AsyncGenerator<{ results: StreamedTorrentResult[], error?: ExtensionError }> {
    yield { results: [] }
  }

  async nzbQuery (_hash: string, _media: Media, _episode: number, _fileInfo: string | string[], _name: string) {
    return [] as string[]
  }

  async webSeedQuery (_hash: string, _media: Media, _episode: number, _files: WebSeedFile | WebSeedFile[], _name: string) {
    return [] as WebSeedResult[]
  }

  async subtitlesQuery (_media: Media, _episode: number) {
    return [] as Array<{ url: string, language: string }>
  }

  dedupe <T extends TorrentResult & { extension: Set<string> }> (entries: T[]): T[] {
    return entries
  }
}()
