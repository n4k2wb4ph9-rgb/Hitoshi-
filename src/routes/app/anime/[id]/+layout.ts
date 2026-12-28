import { error } from '@sveltejs/kit'
import { get } from 'svelte/store'

import type { LayoutLoad } from './$types'

import { getParentForSpecial } from '#lib/modules/anilist'
import client, { asyncStore } from '#lib/modules/anilist/client'
import { IDMedia } from '#lib/modules/anilist/queries'
import { episodes } from '#lib/modules/anizip'
import { enrichEpisodesWithTmdb } from '#lib/modules/tmdb'

function errorMessageOf (value: unknown) {
  const err = (value as { error?: { message?: string } } | null | undefined)?.error
  return err?.message
}

export const load: LayoutLoad = async ({ params, fetch }) => {
  const id = Number(params.id)
  const store = asyncStore(IDMedia, { id }, { requestPolicy: 'cache-first' })

  const info = client.animePage(id)

  // Subscribe immediately so the cache-and-network fetch runs concurrently
  // with the AniZip/asyncStore awaits below; get(info) alone would subscribe
  // too late and miss the data. Resolves with first data, error, or timeout.
  type InfoValue = Parameters<Parameters<typeof info.subscribe>[0]>[0]
  const infoDataPromise = new Promise<InfoValue['data']>(resolve => {
    let settled = false
    let unsub: () => void = () => {}
    unsub = info.subscribe(v => {
      if (settled) return
      if (v.data) {
        settled = true
        unsub()
        resolve(v.data)
      } else if (v.error) {
        settled = true
        unsub()
        resolve(undefined)
      }
    })
    setTimeout(() => {
      if (!settled) {
        settled = true
        unsub()
        resolve(undefined)
      }
    }, 2000)
  })

  let eps = await episodes(id, fetch)
  let epsId = id

  // asyncStore rejects on GraphQL errors (e.g. rate limits). Never let that
  // abort the load before TMDB enrichment has had a chance to run.
  let aniListError: string | undefined
  const storeResult = await store.catch((err: unknown) => {
    aniListError = err instanceof Error ? err.message : String(err)
    return null
  })

  if (!eps?.mappings?.anidb_id && storeResult) {
    const parentID = getParentForSpecial(get(storeResult).Media!)
    if (parentID) {
      eps = await episodes(parentID, fetch)
      epsId = parentID
    }
  }

  try {
    // Fall back to the animePage store's data for titles when asyncStore
    // rejected (e.g. AniList rate limit) so TMDB title search can still run.
    // Awaited briefly: the store was subscribed at load start (above), so its
    // cache-and-network fetch has usually settled by now.
    const infoData = storeResult ? undefined : await infoDataPromise
    const media = storeResult ? get(storeResult).Media : infoData?.Media
    const titles = media
      ? [media.title?.english, media.title?.userPreferred, media.title?.romaji, media.title?.native, ...(media.synonyms ?? [])]
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : undefined
    eps = await enrichEpisodesWithTmdb(eps, epsId, fetch, titles, media?.format, media?.seasonYear ?? media?.startDate?.year)

    const infoError = errorMessageOf(get(info))
    const combinedError = [aniListError, infoError].filter(Boolean).join('; ')
    if (combinedError && eps?.tmdbDebug) {
      eps.tmdbDebug.error = eps.tmdbDebug.error ? `${eps.tmdbDebug.error}; AniList: ${combinedError}` : `AniList: ${combinedError}`
    }

    return {
      eps,
      info,
      anime: storeResult!
    }
  } catch (err) {
    return error(500, err as Error)
  }
}
