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
    playLabel: string
    isFavorite: boolean
    isBookmarked: boolean
    showTrailer: boolean
    scrolled: boolean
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
    playLabel,
    isFavorite,
    isBookmarked,
    showTrailer,
    scrolled,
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

  const anilistUrl = $derived(`https://anilist.co/anime/${media.id}`)
  const malUrl = $derived(media.idMal ? `https://myanimelist.net/anime/${media.idMal}` : null)

  $effect(() => {
    if (media.id) menuOpen = false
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
  const glassButtonClass = 'flex size-11 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white backdrop-blur transition active:scale-95'
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<!-- sticky mini bar: cross-fades in on scroll as the hero logo fades out -->
<div class='pointer-events-none fixed inset-x-0 top-0 z-40 border-b border-white/10 bg-black/60 backdrop-blur-md transition-all duration-300 {scrolled ? 'pointer-events-auto translate-y-0 opacity-100' : '-translate-y-full opacity-0'}'>
  <div class='mx-auto flex h-14 w-full max-w-[1600px] items-center gap-3 px-4'>
    {#if logoUrl}
      <Load src={logoUrl} alt={titleText} class='h-8 w-auto max-w-[45%] object-contain' />
    {:else}
      <span class='min-w-0 truncate text-base font-bold text-white'>{titleText}</span>
    {/if}
    <span class='flex-1' />
    <button type='button' onclick={onPlay} class='flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-black shadow transition active:scale-95'>
      <Play size={16} fill='currentColor' />
      {playLabel}
    </button>
  </div>
</div>

<section class='relative w-full'>
  {#if fallbackBackdropUrl}
    <div class='absolute inset-0 transition-opacity duration-500 {scrolled ? 'opacity-5' : 'opacity-100'}'>
      <Load src={fallbackBackdropUrl} alt='' class='size-full object-cover' />
    </div>
  {/if}
  <!-- legibility scrim for light artwork/logos -->
  <div class='absolute inset-0' style='background: radial-gradient(65% 55% at 50% 42%, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.25) 55%, transparent 100%)' />
  <div class='absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/60 to-transparent' />
  <!-- bottom blend into page background (no seam) -->
  <div class='absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-background via-background/70 to-transparent' />

  <button type='button' aria-label='Go back' onclick={onBack} class='absolute left-4 top-4 z-20 md:left-6 md:top-6 {glassButtonClass}'>
    <ChevronLeft size={22} />
  </button>
  <button type='button' aria-label='Share' onclick={onShare} class='absolute right-4 top-4 z-20 md:right-6 md:top-6 {glassButtonClass}'>
    <Share2 size={19} />
  </button>

  <div class='relative z-10 mx-auto flex min-h-[460px] w-full max-w-[1600px] flex-col items-center justify-center px-4 py-28 text-center md:min-h-[580px]'>
    <div class='flex w-full flex-col items-center gap-5 transition-opacity duration-300 {scrolled ? 'opacity-0' : 'opacity-100'}'>
      {#if logoUrl}
        <div class='flex w-full justify-center'>
          <Load src={logoUrl} alt={titleText} class='block mx-auto max-h-28 w-auto max-w-[88%] object-contain drop-shadow-[0_2px_24px_rgba(0,0,0,0.55)] md:max-h-40 md:max-w-[60%]' />
        </div>
      {:else}
        <h1 class='max-w-4xl select-all text-balance text-4xl font-black leading-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] md:text-6xl'>{titleText}</h1>
      {/if}
      {#if metaLine}
        <p class='text-sm font-semibold tracking-wide text-white/85 drop-shadow-[0_1px_8px_rgba(0,0,0,0.6)] md:text-base'>{metaLine}</p>
      {/if}
    </div>
  </div>
</section>

<!-- action row -->
<div class='relative z-10 mx-auto flex w-full max-w-[1600px] flex-nowrap items-center justify-center gap-3 px-4 pt-5'>
  <button type='button' onclick={onPlay} class='flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-white px-6 text-sm font-bold text-black shadow-lg transition active:scale-95 md:text-base'>
    <Play size={18} fill='currentColor' />
    {playLabel}
  </button>
  <div class='shrink-0 [&>button]:size-11 [&>button]:rounded-full [&>button]:border [&>button]:border-white/25 [&>button]:bg-white/15 [&>button]:text-white [&>button]:backdrop-blur'>
    <EntryEditor {media} />
  </div>
  <div class='relative shrink-0' bind:this={menuWrap}>
    <button type='button' aria-haspopup='menu' aria-expanded={menuOpen} aria-label='More actions' onclick={() => { menuOpen = !menuOpen }} class={glassButtonClass}>
      <EllipsisVertical size={20} />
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
