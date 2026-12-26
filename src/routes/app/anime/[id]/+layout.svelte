<script lang='ts'>
  import { onDestroy } from 'svelte'

  import type { LayoutData } from './$types'

  import { searchStore } from '#lib'
  import AnimeDetailHero from '#lib/components/ui/anime/AnimeDetailHero.svelte'
  import { bannerSrc, hideBanner } from '#lib/components/ui/banner'
  import * as Dialog from '#lib/components/ui/dialog'
  import { playEp } from '#lib/components/ui/player/mediahandler.svelte'
  import { chooseBackdrop, fetchMetadataArtwork, loadLogoDisplayUrl, type MetadataArtwork } from '#lib/metadataApi'
  import { banner, cover, desc, format, title } from '#lib/modules/anilist'
  import { authAggregator, fav, list, progress } from '#lib/modules/auth'
  import native from '#lib/modules/native'
  import { dragScroll } from '#lib/modules/navigate'
  import { settings, SUPPORTS } from '#lib/modules/settings'
  import { breakpoints, cn, colors } from '#lib/utils'
  import { goto } from '$app/navigation'

  export let data: LayoutData

  $: anime = data.anime
  $: info = data.info
  $: media = $info.data?.Media ?? $anime.Media!

  $: trailerId = media.trailer?.id
  let open = false

  $: bannerSrc.value = media
  hideBanner.value = false

  // anime-metadata-api artwork: clearlogo overlay + backdrop fallback.
  // Fetch is non-blocking (backdrop + text title render immediately) and
  // abortable on route change; any failure leaves the page unchanged.
  let artwork: MetadataArtwork | null = null
  let logoLoaded = false
  let logoDisplayUrl = ''
  let metadataForId: number | null = null
  let metadataController: AbortController | null = null
  let existingBackdropFailed = false
  let backdropProbeFor = ''
  let backdropProbe: HTMLImageElement | null = null
  let loggedBackdropChoice = ''

  $: existingBackdrop = $breakpoints.md ? banner(media) : cover(media)
  $: backdropChoice = chooseBackdrop(existingBackdropFailed ? null : existingBackdrop, artwork?.backdrop ?? null)
  $: fallbackBackdrop = backdropChoice.source === 'api' ? backdropChoice : null

  async function loadArtwork (id: number) {
    if (typeof window === 'undefined') return
    metadataController?.abort()
    const controller = new AbortController()
    metadataController = controller
    artwork = null
    logoLoaded = false
    logoDisplayUrl = ''
    existingBackdropFailed = false
    const result = await fetchMetadataArtwork(id, { signal: controller.signal })
    if (controller.signal.aborted || metadataForId !== id) return
    artwork = result
    const logo = result?.logo
    if (!logo) return
    try {
      const loaded = await loadLogoDisplayUrl(logo.url)
      if (metadataForId !== id) return
      logoDisplayUrl = loaded.displayUrl
      logoLoaded = true
      console.info(`[Metadata] logo loaded field=${logo.field} language=${logo.language ?? 'unknown'} trimmed=${loaded.trimmed}`)
    } catch {
      if (metadataForId !== id) return
      console.info(`[Metadata] logo failed to load field=${logo.field}; keeping text title`)
    }
  }

  $: if (media.id && media.id !== metadataForId) {
    metadataForId = media.id
    loadArtwork(media.id).catch(() => undefined)
  }

  $: if (existingBackdrop && typeof window !== 'undefined') {
    const key = `${media.id}:${existingBackdrop}`
    if (key !== backdropProbeFor) {
      backdropProbeFor = key
      const img = new Image()
      backdropProbe = img
      img.onerror = () => {
        if (backdropProbeFor !== key) return
        existingBackdropFailed = true
        console.info('[Metadata] existing backdrop failed to load')
      }
      img.src = existingBackdrop
    }
  }

  $: if (backdropChoice.source === 'api') {
    const key = `${media.id}:${backdropChoice.url}`
    if (key !== loggedBackdropChoice) {
      loggedBackdropChoice = key
      console.info(`[Metadata] backdrop fallback taken reason=${existingBackdropFailed ? 'existing-load-failed' : 'existing-missing'} kind=${backdropChoice.kind} field=${backdropChoice.field}`)
    }
  }

  onDestroy(() => {
    metadataController?.abort()
    if (backdropProbe) {
      backdropProbe.onerror = null
      backdropProbe = null
    }
  })

  function share () {
    native.share({
      title: `Watch on Hayase - ${media.title?.romaji ?? ''}`,
      text: desc(media),
      url: `https://hayase.watch/anime/${media.id}`
    })
  }

  function handleScroll (e: Event) {
    const target = e.target as HTMLDivElement
    hideBanner.value = target.scrollTop > 100
  }

  $: ({ r, g, b } = colors(media.coverImage?.color ?? undefined))

  $: listStore = list(media)
  $: spoiler = $settings.hideSpoilers && ['CURRENT', 'PLANNING'].includes($listStore!)

  interface Tag {
    id?: number | null
    rank?: number | null
  }
  function sortTags (a?: Tag | null, b?: Tag | null) {
    if ((b?.rank ?? 0) > (a?.rank ?? 0)) return 1
    if ((b?.rank ?? 0) < (a?.rank ?? 0)) return -1
    return (a?.id ?? 0) - (b?.id ?? 0)
  }

  $: progressStore = progress(media)
  $: heroTitle = title(media)
  $: formatLabel = media.format === 'TV' ? 'TV Show' : format(media)
  $: countryLabel = media.countryOfOrigin === 'JP' ? 'Anime' : (typeof media.countryOfOrigin === 'string' && media.countryOfOrigin ? media.countryOfOrigin : null)
  $: heroMetaLine = [formatLabel, countryLabel, (media.genres ?? []).find(g => !!g)].filter((v): v is string => !!v).join(' · ')
  $: heroBadges = [media.seasonYear ?? media.startDate?.year, media.duration ? `${media.duration}m` : null, media.weightedScore ? `${spoiler ? 50 : media.weightedScore}%` : null].filter((v): v is string | number => v != null).join(' · ')
  $: playEpisodeNum = $listStore === 'COMPLETED' ? 1 : (($progressStore ?? 0) + 1)
  $: playLabel = $listStore === 'COMPLETED' ? 'Rewatch' : ($listStore === 'CURRENT' || $listStore === 'REPEATING' || $listStore === 'PAUSED') ? 'Continue' : 'Watch Now'
  $: isFavorite = fav(media)
  $: heroTags = (media.tags ?? [])
    .filter((t): t is NonNullable<typeof t> => !!t)
    .sort(sortTags)
    .flatMap(tag => {
      if (tag.isAdult && !$settings.showHentai) return []
      const tagSpoiler = !!tag.isMediaSpoiler || !!tag.isGeneralSpoiler
      const under = tagSpoiler && SUPPORTS.isUnderPowered
      return [{ key: tag.name, text: tag.name, blurred: tagSpoiler && !under, hiddenText: under }]
    })

  function playEpisodeNow () {
    $playEp(media, playEpisodeNum)
  }

  async function toggleFavorite () {
    await authAggregator.toggleFav(media.id)
  }

  async function toggleBookmark () {
    if (!$listStore) {
      await authAggregator.entry({ id: media.id, status: 'PLANNING' })
    } else {
      await authAggregator.delete(media)
    }
  }

  function downloadEpisode () {
    if (!$settings.backgroundDownloads) return
    searchStore.set({ media, episode: playEpisodeNum, download: true })
  }

  async function openExternal (url: string) {
    await native.openURL(url)
  }

  function goBack () {
    if (typeof window !== 'undefined' && window.history.length > 1) window.history.back()
    else goto('/#/app/home')
  }
</script>

<div class='relative min-w-0 -ml-14 pl-14 grow items-center flex flex-col h-full overflow-y-auto pb-10' use:dragScroll on:scroll={handleScroll} style:--custom={media.coverImage?.color ?? '#fff'} style:--red={r} style:--green={g} style:--blue={b}>
  <AnimeDetailHero
    {media}
    logoUrl={artwork?.logo && logoLoaded ? logoDisplayUrl : null}
    fallbackBackdropUrl={fallbackBackdrop?.url ?? null}
    titleText={heroTitle}
    metaLine={heroMetaLine}
    synopsis={desc(media)}
    metaBadges={heroBadges}
    playLabel={playLabel}
    isFavorite={isFavorite}
    isBookmarked={!!$listStore}
    showTrailer={!!trailerId}
    onPlay={playEpisodeNow}
    onToggleFavorite={toggleFavorite}
    onToggleBookmark={toggleBookmark}
    onDownload={downloadEpisode}
    onShare={share}
    onTrailer={() => { open = true }}
    onOpenExternal={openExternal}
    onBack={goBack}
  />
  <div class='relative z-10 w-full max-w-[1600px] mx-auto px-4 md:px-14'>
    {#if heroTags.length}
      <div class='mt-3 flex gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden' use:dragScroll>
        {#each heroTags as tag (tag.key)}
          <button type='button' class='shrink-0 rounded-full border border-border bg-secondary/60 px-3 py-1 text-xs text-foreground/80 transition hover:bg-secondary' on:click={() => goto('/#/app/search', { state: { search: { tag: [tag.text] } } })}>
            <span class={cn('transition-[filter]', tag.blurred && 'blur-[3px]', tag.hiddenText && 'text-transparent selection:text-muted-foreground')}>{tag.text}</span>
          </button>
        {/each}
      </div>
    {/if}
    <slot />
  </div>
</div>
<Dialog.Root portal='#root' bind:open>
  {#if trailerId}
    <Dialog.Content class='flex justify-center max-h-[80%] h-full max-w-max'>
      <iframe credentialless class='h-full max-w-full aspect-video max-h-full rounded' src={`https://www.youtube-nocookie.com/embed/${trailerId}?autoplay=1&cc_lang_pref=ja&rel=0`} frameborder='0' allow='autoplay' allowfullscreen title={media.title?.userPreferred ?? ''} />
    </Dialog.Content>
  {/if}
</Dialog.Root>
