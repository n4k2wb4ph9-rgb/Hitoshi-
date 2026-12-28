export type * from './types.d.ts'

export interface Image {
  coverType?: 'Banner' | 'Poster' | 'Fanart' | 'Clearlogo'
  url?: string
}

export interface Mappings {
  animeplanet_id?: string
  kitsu_id?: number
  mal_id?: number
  type?: string
  anilist_id?: number
  anisearch_id?: number
  anidb_id?: number
  notifymoe_id?: string
  livechart_id?: number
  thetvdb_id?: number
  imdb_id?: string
  themoviedb_id?: string
}

export interface TmdbDebugInfo {
  hasApiKey: boolean
  fanartKey?: boolean
  fanartError?: string
  tvdbId?: number | null
  kind?: 'tv' | 'movie' | null
  anilistId: number
  tmdbId: number | null
  source: 'mapping' | 'images-endpoint' | 'imdb-find' | 'title-search' | 'NONE'
  seasonsFetched: number[]
  episodesMatched: number
  episodesTotal: number
  logoCount: number
  aniZipOk?: boolean
  error?: string
}

export interface TmdbEpisode {
  id?: number
  name?: string
  overview?: string
  still_path?: string | null
  runtime?: number | null
  episode_number?: number
  season_number?: number
  air_date?: string
}

export type Languages = 'x-jat' | 'ru' | 'ar' | 'nl' | 'lt' | 'tr' | 'uk' | 'fa' | 'ja' | 'zh' | 'en' | 'de' | 'fr' | 'it' | 'es' | 'ko' | 'pl' | 'pt' | 'pt-BR' | 'es-CA' | 'cs' | 'fi' | 'he' | 'hu' | 'ro' | 'bg' | 'zh-Hant' | 'zh-Hans' | 'es-419'

export type Titles = Record<Languages, string>

export interface Episode {
  tvdbShowId?: number
  tvdbId?: number
  seasonNumber?: number // TVDB shit
  episodeNumber?: number // TVDB shit
  absoluteEpisodeNumber?: number // TVDB shit
  title?: Titles
  airDate?: string
  airDateUtc?: string
  runtime?: number
  overview?: string
  image?: string
  episode: string // anidb
  anidbEid?: number
  length?: number
  airdate?: string
  rating?: string
  summary?: string
  finaleType?: string
  stillUrl?: string
  tmdbStillPath?: string | null
  tmdbTitle?: string
  tmdbOverview?: string
  tmdbRuntime?: number
  tmdbSeasonNumber?: number
  tmdbEpisodeNumber?: number
}

export type Episodes = Record<string | number, Episode>

export interface EpisodesResponse {
  titles?: Titles
  episodes?: Episodes
  episodeCount?: number
  specialCount?: number
  images?: Image[]
  mappings?: Mappings
  tmdbId?: number
  logoUrl?: string
  tmdbSeasons?: Record<string, TmdbEpisode[]>
  tmdbDebug?: TmdbDebugInfo
}

export interface MappingsResponse {
  animeplanet_id?: string
  kitsu_id?: number
  mal_id?: number
  type?: string
  anilist_id?: number
  anisearch_id?: number
  anidb_id?: number
  notifymoe_id?: string
  livechart_id?: number
  thetvdb_id?: number
  imdb_id?: string
  themoviedb_id?: string
}

export interface ImagesResponse {
  backdrops?: Backdrop[]
  id?: number
  logos?: Backdrop[]
  posters?: Backdrop[]
}

export interface Backdrop {
  file_path: string
  width: number
  height: number
  aspect_ratio: number
  iso_639_1?: string
  vote_average: number
  vote_count: number
}
