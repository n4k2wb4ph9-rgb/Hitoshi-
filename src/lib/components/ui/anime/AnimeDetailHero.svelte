<script lang='ts'>
  import Bookmark from '@lucide/svelte/icons/bookmark'
  import Check from '@lucide/svelte/icons/check'
  import ChevronLeft from '@lucide/svelte/icons/chevron-left'
  import Download from '@lucide/svelte/icons/download'
  import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical'
  import Heart from '@lucide/svelte/icons/heart'
  import Play from '@lucide/svelte/icons/play'
  import Share2 from '@lucide/svelte/icons/share-2'

  import type { Media } from '#lib/modules/anilist'

  import EntryEditor from '#lib/components/EntryEditor.svelte'
  import { Load } from '#lib/components/ui/img'

  interface Props {
    media: Media
    logoUrl: string | null
    fallbackBackdropUrl: string | null
    titleText: string
    metaLine: string
    synopsis: string
    metaBadges: string
    playLabel: string
    isFavorite: boolean
    isBookmarked: boolean
    showTrailer: boolean
    onPlay: () => void
    onToggleFavorite: () => void
    onToggleBookmark: () => void
    onDownload: () => void
    onShare: () => void
    onTrailer: () => void
    onOpenExternal: (url: string) => void
    onBack: () => void
  }

  /* eslint-disable prefer-const -- $props destructuring must stay reactive (let) */
  let {
    media,
    logoUrl,
    fallbackBackdropUrl,
    titleText,
    metaLine,
    synopsis,
    metaBadges,
    playLabel,
    isFavorite,
    isBookmarked,
    showTrailer,
    onPlay,
    onToggleFavorite,
    onToggleBookmark,
    onDownload,
    onShare,
    onTrailer,
    onOpenExternal,
    onBack
  }: Props = $props()
  /* eslint-enable prefer-const */

  let menuOpen = $state(false)
  let menuWrap = $state<HTMLDivElement | null>(null)
  let synopsisOpen = $state(false)

  const anilistUrl = $derived(`https://anilist.co/anime/${media.id}`)
  const malUrl = $derived(media.idMal ? `https://myanimelist.net/anime/${media.idMal}` : null)

  $effect(() => {
    if (media.id) {
      menuOpen = false
      synopsisOpen = false
    }
  })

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

  const menuItemClass = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/90 transition hover:bg-white/10 active:bg-white/15'
  const glassButtonClass = 'flex size-12 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white backdrop-blur transition active:scale-95'
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<!-- floating back / share circles stay put during scroll, like the reference -->
<button type='button' aria-label='Go back' onclick={onBack} class='fixed left-4 top-10 z-40 md:left-6 md:top-6 {glassButtonClass}'>
  <ChevronLeft size={24} />
</button>
<button type='button' aria-label='Share' onclick={onShare} class='fixed right-4 top-10 z-40 md:right-6 md:top-6 {glassButtonClass}'>
  <Share2 size={20} />
</button>

<section class='relative w-full'>
  {#if fallbackBackdropUrl}
    <div class='absolute inset-0'>
      <Load src={fallbackBackdropUrl} alt='' class='size-full object-cover object-[50%_30%]' />
    </div>
  {/if}
  <div class='absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/50 to-transparent' />
  <!-- legibility scrim around the logo area -->
  <div class='absolute inset-x-0 bottom-0 h-2/3' style='background: radial-gradient(70% 60% at 50% 72%, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.18) 60%, transparent 100%)' />
  <!-- bottom blend into page background (no seam) -->
  <div class='absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-background via-background/55 to-transparent' />

  <div class='relative z-10 mx-auto flex min-h-[90svh] w-full max-w-[1600px] flex-col justify-end px-5 pb-6 md:px-14'>
    {#if logoUrl}
      <div class='flex w-full justify-center'>
        <Load src={logoUrl} alt={titleText} class='block mx-auto max-h-20 w-auto max-w-[82%] object-contain drop-shadow-[0_2px_24px_rgba(0,0,0,0.55)] md:max-h-32 md:max-w-[46%]' />
      </div>
    {:else}
      <h1 class='mx-auto max-w-4xl select-all text-balance text-center text-4xl font-black leading-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] md:text-6xl'>{titleText}</h1>
    {/if}

    {#if metaLine}
      <p class='mt-3 text-center text-[15px] font-bold tracking-wide text-white drop-shadow-[0_1px_8px_rgba(0,0,0,0.6)] md:text-lg'>{metaLine}</p>
    {/if}

    <!-- action row -->
    <div class='mt-5 flex flex-nowrap items-center justify-center gap-3'>
      <button type='button' onclick={onPlay} class='flex h-12 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-white px-8 text-base font-bold text-black shadow-lg transition active:scale-95'>
        <Play size={19} fill='currentColor' />
        {playLabel}
      </button>
      <div class='shrink-0 [&>button]:size-12 [&>button]:rounded-full [&>button]:border [&>button]:border-white/25 [&>button]:bg-white/15 [&>button]:text-white [&>button]:backdrop-blur'>
        <EntryEditor {media} />
      </div>
      <div class='relative shrink-0' bind:this={menuWrap}>
        <button type='button' aria-haspopup='menu' aria-expanded={menuOpen} aria-label='More actions' onclick={() => { menuOpen = !menuOpen }} class={glassButtonClass}>
          <EllipsisVertical size={21} />
        </button>
        {#if menuOpen}
          <div role='menu' class='absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-white/10 bg-neutral-900/95 p-1.5 text-left shadow-2xl backdrop-blur'>
            <button type='button' role='menuitem' onclick={runAndClose(onToggleFavorite)} class={menuItemClass}>
              <Heart size={18} fill={isFavorite ? 'currentColor' : 'transparent'} />
              Favorite
              {#if isFavorite}<Check size={16} class='ml-auto' />{/if}
            </button>
            <button type='button' role='menuitem' onclick={runAndClose(onToggleBookmark)} class={menuItemClass}>
              <Bookmark size={18} fill={isBookmarked ? 'currentColor' : 'transparent'} />
              {isBookmarked ? 'Remove from planning' : 'Add to planning'}
              {#if isBookmarked}<Check size={16} class='ml-auto' />{/if}
            </button>
            <button type='button' role='menuitem' onclick={runAndClose(onDownload)} class={menuItemClass}>
              <Download size={18} />
              Download episode
            </button>
            {#if showTrailer}
              <button type='button' role='menuitem' onclick={runAndClose(onTrailer)} class={menuItemClass}>
                <Play size={18} />
                Watch trailer
              </button>
            {/if}
            <div class='my-1 h-px bg-white/10' />
            <button type='button' role='menuitem' onclick={runAndClose(() => onOpenExternal(anilistUrl))} class={menuItemClass}>
              AniList
            </button>
            {#if malUrl}
              <button type='button' role='menuitem' onclick={runAndClose(() => onOpenExternal(malUrl))} class={menuItemClass}>
                MyAnimeList
              </button>
            {/if}
          </div>
        {/if}
      </div>
    </div>

    {#if synopsis}
      <div class='mt-5 max-w-3xl'>
        <div class='relative'>
          <p class='whitespace-pre-wrap text-base font-semibold leading-snug text-white/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)] md:text-lg {synopsisOpen ? '' : 'line-clamp-3'}'>{synopsis}</p>
          {#if !synopsisOpen}
            <button type='button' onclick={() => { synopsisOpen = true }} class='absolute bottom-0 right-0 rounded-full bg-white/25 px-2.5 py-1 text-[11px] font-bold tracking-wide text-white backdrop-blur-sm'>MORE</button>
          {/if}
        </div>
        {#if synopsisOpen}
          <div class='mt-1 flex justify-end'>
            <button type='button' onclick={() => { synopsisOpen = false }} class='rounded-full bg-white/25 px-2.5 py-1 text-[11px] font-bold tracking-wide text-white backdrop-blur-sm'>LESS</button>
          </div>
        {/if}
      </div>
    {/if}

    {#if metaBadges}
      <p class='mt-3 text-sm font-bold text-white/90 drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)] md:text-base'>{metaBadges}</p>
    {/if}
  </div>
</section>
