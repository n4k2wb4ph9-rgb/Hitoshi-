<script lang='ts'>
  import Check from '@lucide/svelte/icons/check'
  import Download from '@lucide/svelte/icons/download'
  import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical'
  import Heart from '@lucide/svelte/icons/heart'
  import Play from '@lucide/svelte/icons/play'
  import Share2 from '@lucide/svelte/icons/share-2'
  import { onDestroy } from 'svelte'

  import type { LayoutData } from './$types'

  import { searchStore } from '#lib'
  import EntryEditor from '#lib/components/EntryEditor.svelte'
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
  $: heroPills = [media.seasonYear ?? media.startDate?.year, media.duration ? `${media.duration}m` : null, media.weightedScore ? `${spoiler ? 50 : media.weightedScore}%` : null].filter((v): v is string | number => v != null).map(v => `${v}`)
  let synopsisOpen = false
  let synopsisFor = -1
  $: if (media.id !== synopsisFor) {
    synopsisFor = media.id
    synopsisOpen = false
  }

  let menuOpen = false
  let menuFor = -1
  let menuWrap: HTMLDivElement | undefined
  $: if (media.id !== menuFor) {
    menuFor = media.id
    menuOpen = false
  }

  function handleWindowClick (event: MouseEvent) {
    if (!menuOpen || !menuWrap) return
    if (menuWrap.contains(event.target as Node)) return
    menuOpen = false
  }

  function handleWindowKeydown (event: KeyboardEvent) {
    if (event.key === 'Escape') menuOpen = false
  }

  function runAndClose (fn: () => void) {
    return () => {
      fn()
      menuOpen = false
    }
  }

  async function markWatched () {
    await authAggregator.entry({ id: media.id, status: 'COMPLETED', progress: media.episodes ?? 0 })
  }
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

<svelte:window on:click={handleWindowClick} on:keydown={handleWindowKeydown} />

<div class='relative min-w-0 -ml-14 pl-14 grow items-center flex flex-col h-full overflow-y-auto pb-10' use:dragScroll on:scroll={handleScroll} style:--custom={media.coverImage?.color ?? '#fff'} style:--red={r} style:--green={g} style:--blue={b}>
  <AnimeDetailHero
    logoUrl={artwork?.logo && logoLoaded ? logoDisplayUrl : null}
    fallbackBackdropUrl={fallbackBackdrop?.url ?? null}
    titleText={heroTitle}
    metaLine={heroMetaLine}
    scrolled={$hideBanner}
    isBookmarked={!!$listStore}
    onBack={goBack}
    onShare={share}
    onToggleBookmark={toggleBookmark}
  />
  <div class='relative z-10 w-full max-w-[1600px] mx-auto px-4 md:px-14'>
    <div class='flex flex-nowrap items-center gap-3 pt-6'>
      <button type='button' class='flex h-[50px] min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-bold text-black shadow-lg transition active:scale-[.98]' on:click={playEpisodeNow}>
        <Play size={18} fill='currentColor' />
        {playLabel}
      </button>
      <div class='shrink-0 [&>button]:size-[50px] [&>button]:rounded-full [&>button]:border [&>button]:border-white/15 [&>button]:bg-white/10 [&>button]:text-white [&>button]:backdrop-blur'>
        {#key media}
          <EntryEditor {media} />
        {/key}
      </div>
      <div class='relative shrink-0' bind:this={menuWrap}>
        <button type='button' aria-haspopup='menu' aria-expanded={menuOpen} aria-label='More actions' class='flex size-[50px] shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white backdrop-blur transition active:scale-95' on:click={() => { menuOpen = !menuOpen }}>
          <EllipsisVertical size={20} />
        </button>
        {#if menuOpen}
          <div role='menu' class='absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-white/10 bg-neutral-900/95 p-1.5 shadow-2xl backdrop-blur'>
            <button type='button' role='menuitem' class='flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/90 transition hover:bg-white/10' on:click={runAndClose(toggleFavorite)}>
              <Heart size={18} fill={isFavorite ? 'currentColor' : 'transparent'} />
              Favorite
              {#if isFavorite}<Check size={16} class='ml-auto' />{/if}
            </button>
            <button type='button' role='menuitem' class='flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/90 transition hover:bg-white/10' on:click={runAndClose(downloadEpisode)}>
              <Download size={18} />
              Download episode
            </button>
            <button type='button' role='menuitem' class='flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/90 transition hover:bg-white/10' on:click={runAndClose(share)}>
              <Share2 size={18} />
              Share
            </button>
            <button type='button' role='menuitem' class='flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/90 transition hover:bg-white/10' on:click={runAndClose(markWatched)}>
              <Check size={18} />
              Mark as Watched
            </button>
            <div class='my-1 h-px bg-white/10' />
            <button type='button' role='menuitem' class='flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/90 transition hover:bg-white/10' on:click={runAndClose(() => openExternal(`https://anilist.co/anime/${media.id}`))}>
              AniList
            </button>
            {#if media.idMal}
              <button type='button' role='menuitem' class='flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/90 transition hover:bg-white/10' on:click={runAndClose(() => openExternal(`https://myanimelist.net/anime/${media.idMal}`))}>
                MyAnimeList
              </button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
    <div class='mt-5 max-w-3xl'>
      <p class='whitespace-pre-wrap text-[15px] leading-relaxed text-white/70 {synopsisOpen ? '' : 'line-clamp-3'}'>{desc(media)}<button type='button' class='float-right ml-3 mt-[3px] rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold tracking-wide text-white' on:click={() => { synopsisOpen = !synopsisOpen }}>{synopsisOpen ? 'LESS' : 'MORE'}</button></p>
    </div>
    {#if heroPills.length}
      <div class='mt-4 flex flex-wrap gap-1.5'>
        {#each heroPills as pill, i (pill + i)}
          <span class='rounded-full border border-white/10 bg-white/[.06] px-2.5 py-1 text-xs font-medium text-white/60'>{pill}</span>
        {/each}
      </div>
    {/if}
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
