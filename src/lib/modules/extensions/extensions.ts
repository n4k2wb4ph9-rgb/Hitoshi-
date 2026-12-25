import { dedupeAiring, episodes, type Media, isSingleEpisode } from '../anilist'

import type { TorrentResult, WebSeedFile, WebSeedResult } from './types'
import type { EpisodesResponse, Titles, Episode } from '../anizip/types'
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
  summary?: string
  rating?: string
  runtime?: number
  title?: Titles
  length?: number
  airdate?: string
  airingAt?: Date
  filler: boolean
  anidbEid?: number
  tvdbId?: number
  tvdbShowId?: number
  absoluteEpisodeNumber?: number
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

    const { image, summary, overview, rating, title, length, airdate, anidbEid, runtime, tvdbId, absoluteEpisodeNumber } = resolvedEpisode ?? {}
    episodeList.push({
      episode,
      image,
      summary: summary ?? overview,
      rating,
      title,
      length,
      airdate,
      airingAt,
      filler: !!fillerEpisodes[media.id]?.includes(episode),
      anidbEid,
      runtime,
      tvdbId,
      absoluteEpisodeNumber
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
