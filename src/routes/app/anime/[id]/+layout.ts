import { error } from '@sveltejs/kit'
import { get } from 'svelte/store'

import type { LayoutLoad } from './$types'

import { getParentForSpecial } from '#lib/modules/anilist'
import client, { asyncStore } from '#lib/modules/anilist/client'
import { IDMedia } from '#lib/modules/anilist/queries'
import { episodes } from '#lib/modules/anizip'
import { enrichEpisodesWithTmdb } from '#lib/modules/tmdb'

export const load: LayoutLoad = async ({ params, fetch }) => {
  const id = Number(params.id)
  const store = asyncStore(IDMedia, { id }, { requestPolicy: 'cache-first' })

  const info = client.animePage(id)
  let eps = await episodes(id, fetch)
  let epsId = id

  if (!eps?.mappings?.anidb_id) {
    const anime = await store
    const parentID = getParentForSpecial(get(anime).Media!)
    if (parentID) {
      eps = await episodes(parentID, fetch)
      epsId = parentID
    }
  }

  try {
    const anime = await store
    const media = get(anime).Media
    const titles = media
      ? [media.title?.english, media.title?.userPreferred, media.title?.romaji, media.title?.native, ...(media.synonyms ?? [])]
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : undefined
    eps = await enrichEpisodesWithTmdb(eps, epsId, fetch, titles)
    return {
      eps,
      info,
      anime
    }
  } catch (err) {
    return error(500, err as Error)
  }
}
