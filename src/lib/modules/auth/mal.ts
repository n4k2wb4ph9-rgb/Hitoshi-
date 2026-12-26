import Debug from 'debug'
import { writable } from 'simple-store-svelte'
import { derived, get, readable } from 'svelte/store'
import { persisted } from 'svelte-persisted-store'
import { toast } from 'svelte-sonner'

import { client, type Media } from '../anilist'
import { mappings, mappingsByMalId } from '../anizip'
import native from '../native'
import { malClientID, SUPPORTS } from '../settings'

import type { Entry, FullMediaList, UserFrag } from '../anilist/queries'
import type { ResultOf, VariablesOf } from 'gql.tada'

import { arrayEqual } from '#lib/utils'
import { dev } from '$app/env'

const debug = Debug('ui:mal')

type ALMediaStatus = 'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING'

const MAL_TO_AL_STATUS: Record<MALMediaStatus, ALMediaStatus> = {
  watching: 'CURRENT',
  plan_to_watch: 'PLANNING',
  completed: 'COMPLETED',
  dropped: 'DROPPED',
  on_hold: 'PAUSED'
}

const AL_TO_MAL_STATUS: Record<ALMediaStatus, MALMediaStatus> = {
  CURRENT: 'watching',
  PLANNING: 'plan_to_watch',
  COMPLETED: 'completed',
  DROPPED: 'dropped',
  PAUSED: 'on_hold',
  REPEATING: 'watching'
}

type MALMediaStatus = 'watching' | 'completed' | 'on_hold' | 'dropped' | 'plan_to_watch'

interface MALOAuth {
  token_type: string
  expires_in: number
  access_token: string
  refresh_token: string
  created_at: number
}

interface MALUser {
  id: number
  name: string
  picture?: string
  gender?: string
  joined_at: string
  anime_statistics?: {
    num_items: number
    num_episodes: number
    num_days: number
  }
}

interface MALListUpdate {
  status: MALMediaStatus
  num_watched_episodes?: number
  score?: number
  num_times_rewatched?: number
  is_rewatching?: boolean
  rewatch_value?: number
  start_date?: string
  finish_date?: string
}

interface MALStatus {
  status: MALMediaStatus
  score: number
  num_episodes_watched: number
  is_rewatching: boolean
  updated_at: string
  start_date?: string
  finish_date?: string
  num_times_rewatched: number
}

interface MALAnimeListItem {
  node: {
    id: number
    title: string
    main_picture?: {
      medium: string
      large: string
    }
    num_episodes: number
    status: string
    my_list_status: MALStatus
  }
}

const MAL_PKCE_STORAGE_KEY = 'mal-oauth-pkce'

// Must match the bundled default client ID in modules/settings/settings.ts
// (the unexported `malID` const behind the `malClientID` store default).
const DEFAULT_MAL_CLIENT_ID = 'd93b624a92e431a9b6dfe7a66c0c5bbb'

export interface MALRedirectResolution {
  redirect: string
  branch: string
  clientSource: 'default' | 'custom'
}

/**
 * Choose the MAL OAuth `redirect_uri`.
 *
 * - Native shell (`isBrowserWeb === false`): legacy upstream values,
 *   unchanged (`hayase://authorize/` on iOS, localhost in dev, hayase.app
 *   in prod) — the shell handles those schemes/hosts itself.
 * - Web fork: `VITE_AUTH_REDIRECT` env override wins when set (deployment
 *   config — set only together with a matching MAL registration, and bake
 *   it in before build). Otherwise the origin-derived
 *   `<origin>/authorize` is used ONLY for a custom MAL client ID, because
 *   MAL validates redirect_uri against the client registration: the
 *   bundled default client is registered for hayase.app, so switching it
 *   to this origin would silently break the default flow. Default-client
 *   web stays on legacy values and `login()` logs a warning explaining
 *   the registration step needed to unlock the origin redirect.
 */
export function resolveMALRedirect (input: { isBrowserWeb: boolean, isIOS: boolean, dev: boolean, clientID: string, origin: string, envRedirect?: string }): MALRedirectResolution {
  const clientSource: MALRedirectResolution['clientSource'] = input.clientID.trim() === DEFAULT_MAL_CLIENT_ID ? 'default' : 'custom'
  const legacy = input.isIOS ? 'hayase://authorize/' : input.dev ? 'http://localhost:7344' : 'https://hayase.app'

  if (!input.isBrowserWeb) {
    return {
      redirect: legacy,
      branch: input.isIOS ? 'native-ios' : input.dev ? 'native-dev' : 'native-prod',
      clientSource
    }
  }

  const envRedirect = input.envRedirect?.trim()
  if (envRedirect) return { redirect: envRedirect, branch: 'web-env-override', clientSource }
  if (clientSource === 'custom' && input.origin) {
    return { redirect: `${input.origin}/authorize`, branch: 'web-origin-custom-client', clientSource }
  }
  return { redirect: legacy, branch: 'web-default-client-legacy', clientSource }
}

const ENDPOINTS = {
  API_BASE: 'https://api.myanimelist.net/v2',
  API_OAUTH: 'https://myanimelist.net/v1/oauth2/token',
  API_AUTHORIZE: 'https://myanimelist.net/v1/oauth2/authorize',
  API_USER: 'https://api.myanimelist.net/v2/users/@me',
  API_ANIME_LIST: 'https://api.myanimelist.net/v2/users/@me/animelist',
  API_ANIME: 'https://api.myanimelist.net/v2/anime'
} as const

/**
 * Browser-web MAL fetches must go through the same-origin proxy in
 * scripts/static-server.mjs (`/__mal/*`). On-device evidence (2026-12-26):
 * after the redirect fix, iOS Safari delivered the code
 * (`authMAL resolved ... state_matches=true`) and dispatched the token
 * POST, but the cross-origin fetch itself failed with Safari's
 * "Load failed" before any HTTP response. Native shells are unaffected:
 * they keep direct https (or cors:// on iOS) from `_request`. For token
 * grants the proxy also applies MAL client authentication server-side
 * (Basic scheme; secret from its MAL_CLIENT_SECRET env var when the app
 * has one, never in the browser), which MAL requires for both
 * authorization_code and refresh_token grants.
 */
export function browserMALProxyTarget (url: string | URL): string | URL {
  try {
    const parsed = typeof url === 'string' ? new URL(url) : url
    if (parsed.origin === 'https://myanimelist.net' && parsed.pathname === '/v1/oauth2/token') return '/__mal/token'
    if (parsed.origin === 'https://api.myanimelist.net' && parsed.pathname.startsWith('/v2/')) return `/__mal${parsed.pathname}${parsed.search}`
    return url
  } catch {
    return url
  }
}

export default new class MALSync {
  auth = persisted<MALOAuth | undefined>('malAuth', undefined)
  viewer = persisted<ResultOf<typeof UserFrag> | undefined>('malViewer', undefined)
  userlist = writable(new Map<number, ResultOf<typeof FullMediaList>>()) // al id to al mapped mal entry
  malToAL = persisted<Record<number, number>>('malToAL', {})
  ALToMal: Record<number, number> = {}

  continueIDs = readable<number[]>([], set => {
    let oldvalue: number[] = []
    const sub = this.userlist.subscribe(entries => {
      debug('continueIDs: checking for IDs')
      if (!entries.size) return []

      const ids: number[] = []

      for (const [alId, entry] of entries) {
        if (entry.status === 'REPEATING' || entry.status === 'CURRENT') {
          ids.push(alId)
        }
      }

      debug('continueIDs: found IDs', ids)
      if (arrayEqual(oldvalue, ids)) return
      oldvalue = ids
      debug('continueIDs: setting new IDs', ids)
      set(ids)
    })
    return sub
  })

  planningIDs = readable<number[]>([], set => {
    let oldvalue: number[] = []
    const sub = this.userlist.subscribe(entries => {
      debug('planningIDs: checking for IDs')
      if (!entries.size) return []

      const ids: number[] = []

      for (const [alId, entry] of entries) {
        if (entry.status === 'PLANNING') {
          ids.push(alId)
        }
      }

      debug('planningIDs: found IDs', ids)
      if (arrayEqual(oldvalue, ids)) return
      oldvalue = ids
      debug('planningIDs: setting new IDs', ids)
      set(ids)
    })
    return sub
  })

  constructor () {
    this.auth.subscribe((auth) => {
      if (auth) this._user()
    })
  }

  async _request<T = object> (url: string | URL, method: string, body?: URLSearchParams): Promise<T | { error: string }> {
    let auth = get(this.auth)
    try {
      if (auth) {
        const expiresAt = (auth.created_at + auth.expires_in) * 1000

        if (expiresAt < Date.now() - 1000 * 60 * 5 && !body?.get('refresh_token')) { // 5 minutes before expiry
          auth = await this._refresh(auth)
        }
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/x-www-form-urlencoded'
      }

      if (auth) {
        headers.Authorization = `Bearer ${auth.access_token}`
      }
      // if android append body to the URL
      if (SUPPORTS.isAndroid && body) {
        if (url instanceof URL) {
          url.search = body.toString()
        } else {
          url += '?' + body.toString()
        }
        body = undefined
      }

      // The cors:// scheme is handled by the upstream native iOS shell's
      // WebView. In the web fork the native layer is always the browser
      // (native.isApp === 'browser'), where fetch('cors://…') is invalid —
      // so iOS Safari must keep the https URL.
      if (SUPPORTS.isIOS && native.isApp !== 'browser') url = url.toString().replace(/^https/, 'cors')

      // Web fork: same-origin proxy (see browserMALProxyTarget). Native
      // shells keep the direct/cors URLs above.
      if (native.isApp === 'browser') url = browserMALProxyTarget(url)

      const res = await fetch(url, {
        method,
        headers,
        body
      })

      if (!res.ok) {
        const errorText = await res.text()
        throw new Error(`HTTP ${res.status}: ${errorText}`)
      }

      if (method === 'DELETE') return undefined as T

      return await res.json() as T
    } catch (error) {
      const err = error as Error
      toast.error('MAL Error', { description: err.message, duration: 15_000 })
      console.error(err)

      return {
        error: err.message
      }
    }
  }

  async _get<T> (target: string, params: Record<string, unknown> = {}): Promise<T | { error: string }> {
    const url = new URL(target)

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.append(key, String(value))
    }

    return await this._request<T>(url, 'GET')
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async _post <T> (url: string, body?: Record<string, any>): Promise<T | { error: string }> {
    return await this._request<T>(url, 'POST', new URLSearchParams(body))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async _patch<T> (url: string, body: Record<string, any>): Promise<T | { error: string }> {
    return await this._request<T>(url, 'PATCH', new URLSearchParams(body))
  }

  async _delete<T> (url: string): Promise<T | { error: string }> {
    return await this._request<T>(url, 'DELETE')
  }

  async _refresh (auth?: MALOAuth) {
    debug('Refreshing MAL token')
    if (!auth?.refresh_token) return auth

    this.auth.set(undefined)
    const data = await this._post<MALOAuth>(
      ENDPOINTS.API_OAUTH,
      {
        client_id: get(malClientID),
        grant_type: 'refresh_token',
        refresh_token: auth.refresh_token
      }
    )

    if ('access_token' in data) {
      data.created_at = Math.floor(Date.now() / 1000)

      this.auth.set(data)

      return data
    } else {
      debug('Failed to refresh MAL token: ' + data.error)
    }

    return auth
  }

  async login () {
    debug('Logging in to MAL')
    const clientID = get(malClientID)
    const state = crypto.randomUUID().replaceAll('-', '')
    const challenge = (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '')

    // Redirect selection is gated in resolveMALRedirect() (see its docs):
    // native shell keeps legacy values; the web fork uses our own origin
    // only with a custom MAL client ID (or VITE_AUTH_REDIRECT), because
    // MAL validates redirect_uri against the client registration and the
    // bundled default client is registered for hayase.app.
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const { redirect, branch: redirectBranch, clientSource } = resolveMALRedirect({
      isBrowserWeb: native.isApp === 'browser',
      isIOS: SUPPORTS.isIOS,
      dev,
      clientID,
      origin,
      envRedirect: import.meta.env.VITE_AUTH_REDIRECT
    })

    // Persist PKCE verifier + state so they survive the popup round-trip
    // even if the opener context is reloaded or evicted (mobile browsers).
    try {
      globalThis.sessionStorage?.setItem(MAL_PKCE_STORAGE_KEY, JSON.stringify({ state, verifier: challenge, createdAt: Date.now() }))
    } catch {}

    console.info(`[MAL OAuth] login start client_source=${clientSource} redirect_uri=${redirect} branch=${redirectBranch} isIOS=${SUPPORTS.isIOS} challenge_len=${challenge.length} state_len=${state.length}`)

    if (native.isApp === 'browser' && clientSource === 'default' && redirectBranch === 'web-default-client-legacy') {
      console.warn(`[MAL OAuth] default MAL client in use: redirect_uri=${redirect} is the legacy registered redirect, so callback delivery on this origin (${origin || 'unknown'}) may fail. Register your own MAL app with redirect URI ${origin}/authorize and set its client ID in Settings → Accounts to enable the origin redirect.`)
    }

    const authorizeUrl = `${ENDPOINTS.API_AUTHORIZE}?response_type=code&client_id=${clientID}&state=${state}&code_challenge=${challenge}&code_challenge_method=plain&redirect_uri=${redirect}`

    let code: string
    let returnedState: string | undefined
    try {
      ({ code, state: returnedState } = await native.authMAL(authorizeUrl))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`[MAL OAuth] authMAL rejected outcome=timeout-or-popup-closed error=${message}`)
      throw error
    }
    console.info(`[MAL OAuth] authMAL resolved code_present=${!!code} code_len=${code?.length ?? 0} state_present=${!!returnedState} state_matches=${returnedState === state}`)

    // Prefer the persisted verifier when its state matches this attempt;
    // fall back to the in-memory local. Either way it is single-use.
    let verifier = challenge
    try {
      const raw = globalThis.sessionStorage?.getItem(MAL_PKCE_STORAGE_KEY)
      const stored = raw ? JSON.parse(raw) as { state?: string, verifier?: string } : undefined
      if (stored?.verifier && stored.state === state) {
        verifier = stored.verifier
      } else if (stored) {
        console.warn('[MAL OAuth] persisted PKCE state mismatch; using in-memory verifier')
      }
    } catch {}
    try {
      globalThis.sessionStorage?.removeItem(MAL_PKCE_STORAGE_KEY)
    } catch {}

    console.info(`[MAL OAuth] token request dispatch endpoint=${ENDPOINTS.API_OAUTH} keys=client_id,grant_type,code,code_verifier,redirect_uri code_len=${code?.length ?? 0} verifier_len=${verifier.length} redirect_uri=${redirect}`)

    const data = await this._post<MALOAuth>(
      ENDPOINTS.API_OAUTH,
      {
        client_id: clientID,
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        redirect_uri: redirect
      }
    )

    if ('access_token' in data) {
      console.info(`[MAL OAuth] token exchange success token_type=${data.token_type} expires_in=${data.expires_in} has_access_token=true has_refresh_token=${!!data.refresh_token}`)
      this.auth.set({
        ...data,
        created_at: Math.floor(Date.now() / 1000)
      })
    } else {
      console.error(`[MAL OAuth] token exchange failed error=${'error' in data ? data.error : 'missing_access_token'}`)
    }
  }

  logout () {
    localStorage.removeItem('malViewer')
    localStorage.removeItem('malAuth')
    localStorage.removeItem('malToAL')
    native.restart()
  }

  async _user () {
    debug('Fetching MAL user data')
    const res = await this._get<MALUser>(ENDPOINTS.API_USER, {
      fields: 'anime_statistics'
    })

    if ('error' in res) return

    debug('MAL user data fetched successfully', res)

    this.viewer.set({
      id: res.id,
      name: res.name,
      about: '',
      avatar: {
        large: res.picture ?? null
      },
      bannerImage: null,
      createdAt: +new Date(res.joined_at),
      isFollowing: false,
      isFollower: false,
      donatorBadge: null,
      options: null,
      statistics: {
        anime: {
          count: res.anime_statistics?.num_items ?? 0,
          minutesWatched: res.anime_statistics?.num_days ?? 0 * 24 * 60, // Convert days to minutes
          episodesWatched: res.anime_statistics?.num_episodes ?? 0,
          genres: null
        }
      }
    })

    await this._loadUserList()
  }

  async _loadUserList () {
    debug('Loading MAL user list')
    const entryMap = new Map<number, ResultOf<typeof FullMediaList>>()

    let hasNextPage = true
    let page = 0

    let data: MALAnimeListItem[] = []

    while (hasNextPage) {
      const res = await this._get<{ data: MALAnimeListItem[] }>(ENDPOINTS.API_ANIME_LIST, {
        sort: 'list_updated_at',
        fields: 'node.my_list_status',
        nsfw: true,
        limit: 1000,
        offset: page * 1000
      })

      if ('error' in res) break

      hasNextPage = res.data.length === 1000
      page++

      data = data.concat(res.data)
    }

    const ids = data.map(item => item.node.id)

    debug('MAL user list loaded with', data.length, 'entries and IDs:', ids)

    const cached = get(this.malToAL)

    const unknown = ids.filter(id => !cached[id])
    debug('Fetching MAL compound IDs for', unknown.length, 'unknown entries')
    const malToAl = await client.malIdsCompound(unknown)

    for (const item of data) {
      const malId = item.node.id
      const alId = cached[malId] ?? malToAl[malId] ?? await this._getAlId(malId)

      if (!alId) continue

      cached[malId] = alId
      this.ALToMal[alId] = malId
      entryMap.set(alId, this._malEntryToAl(item.node.my_list_status, item.node.id, alId))
    }

    this.malToAL.set(cached)

    debug('MAL user list entries mapped to AL IDs:', entryMap.size)

    this.userlist.set(entryMap)
  }

  _malEntryToAl (item: MALStatus, id: number, mediaId: number): ResultOf<typeof FullMediaList> {
    return {
      id,
      mediaId,
      status: item.is_rewatching ? 'REPEATING' : MAL_TO_AL_STATUS[item.status],
      progress: item.num_episodes_watched,
      score: item.score,
      repeat: item.num_times_rewatched,
      customLists: null
    }
  }

  async _getMalId (alId: number): Promise<number | undefined> {
    const malId = this.ALToMal[alId]
    if (malId) return malId

    const res = await mappings(alId)
    if (!res?.mal_id) return

    const malIdStr = res.mal_id
    this.ALToMal[alId] = malIdStr
    this.malToAL.update(m => ({ ...m, [malIdStr]: alId }))
    return malIdStr
  }

  async _getAlId (malId: number): Promise<number | undefined> {
    const alId = get(this.malToAL)[malId]
    if (alId) return alId

    const res = await mappingsByMalId(malId)
    if (!res?.anilist_id) return

    const alIdStr = res.anilist_id
    this.malToAL.update(m => ({ ...m, [malId]: alIdStr }))
    this.ALToMal[alIdStr] = malId
    return alIdStr
  }

  hasAuth = derived(this.viewer, (viewer) => {
    return viewer !== undefined && !!viewer.id
  })

  id () {
    return get(this.viewer)?.id
  }

  profile (): ResultOf<typeof UserFrag> | undefined {
    debug('Fetching MAL user profile')
    return get(this.viewer)
  }

  // QUERIES/MUTATIONS

  schedule (onList: boolean | null = true, date: Date) {
    const ids = [...this.userlist.value.keys()]
    debug('Fetching MAL schedule with IDs:', ids)
    return client.schedule(onList && ids.length ? ids : undefined, undefined, date)
  }

  async toggleFav (id: number) {
    // MAL doesn't have a public favorites API endpoint
  }

  async deleteEntry (media: Media) {
    debug('Deleting MAL entry for media ID', media.id)
    const malId = media.idMal ?? await this._getMalId(media.id)
    if (!malId) return

    const res = await this._delete<undefined>(`${ENDPOINTS.API_ANIME}/${malId}/my_list_status`)

    if (res && 'error' in res) return

    this.userlist.update(map => {
      map.delete(media.id)
      return map
    })
  }

  following (id: number) {
    return null // MAL doesn't support following functionality
  }

  async entry (variables: VariablesOf<typeof Entry>) {
    debug('Updating MAL entry for media ID', variables.id, 'with variables', variables)
    const targetMediaId = variables.id
    const malId = (await client.single(targetMediaId)).data?.Media?.idMal ?? await this._getMalId(targetMediaId)

    if (!malId) {
      toast.error('MAL Sync', {
        description: 'Could not find MAL ID for this media.'
      })
      return
    }

    const status = AL_TO_MAL_STATUS[variables.status!]
    const body: MALListUpdate = {
      status,
      is_rewatching: variables.status === 'REPEATING'
    }

    if (variables.progress) body.num_watched_episodes = variables.progress
    if (variables.score) body.score = variables.score / 10
    if (variables.repeat) body.num_times_rewatched = variables.repeat

    const today = new Date().toISOString().split('T')[0]!
    const notrepeating = (!variables.repeat || variables.repeat === 0)
    if (status === 'watching' && notrepeating && variables.progress === 1) body.start_date = today
    if (status === 'completed' && notrepeating) body.finish_date = today

    const res = await this._patch<MALStatus>(`${ENDPOINTS.API_ANIME}/${malId}/my_list_status`, body)

    if ('error' in res) return

    this.userlist.update(map => {
      map.set(targetMediaId, this._malEntryToAl(res, targetMediaId, targetMediaId))
      return map
    })
  }
}()
