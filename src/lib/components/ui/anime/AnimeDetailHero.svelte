<script lang='ts'>
  import Check from '@lucide/svelte/icons/check'
  import ChevronLeft from '@lucide/svelte/icons/chevron-left'
  import Plus from '@lucide/svelte/icons/plus'
  import Share2 from '@lucide/svelte/icons/share-2'

  import { Load } from '#lib/components/ui/img'

  interface Props {
    logoUrl: string | null
    fallbackBackdropUrl: string | null
    titleText: string
    metaLine: string
    scrolled: boolean
    isBookmarked: boolean
    onBack: () => void
    onShare: () => void
    onToggleBookmark: () => void
  }

  /* eslint-disable prefer-const -- $props destructuring must stay reactive (let) */
  let {
    logoUrl,
    fallbackBackdropUrl,
    titleText,
    metaLine,
    scrolled,
    isBookmarked,
    onBack,
    onShare,
    onToggleBookmark
  }: Props = $props()
  /* eslint-enable prefer-const */

  const glassButtonClass = 'flex size-11 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white backdrop-blur transition active:scale-95'
</script>

<!-- floating back / share circles: hand off to the sticky bar on scroll -->
<button type='button' aria-label='Go back' onclick={onBack} class='fixed left-4 top-10 z-40 transition-opacity duration-200 md:left-6 md:top-6 {glassButtonClass} {scrolled ? 'pointer-events-none opacity-0' : 'opacity-100'}'>
  <ChevronLeft size={24} />
</button>
<button type='button' aria-label='Share' onclick={onShare} class='fixed right-4 top-10 z-40 transition-opacity duration-200 md:right-6 md:top-6 {glassButtonClass} {scrolled ? 'pointer-events-none opacity-0' : 'opacity-100'}'>
  <Share2 size={20} />
</button>

<!-- sticky title bar: small centered logo, back left, + right -->
<header class='pointer-events-none fixed inset-x-0 top-0 z-40 transition-all duration-300 {scrolled ? 'pointer-events-auto translate-y-0 opacity-100' : '-translate-y-full opacity-0'}'>
  <div class='relative flex h-[54px] items-center justify-between border-b border-white/10 bg-black/45 px-2 backdrop-blur-xl'>
    <button type='button' aria-label='Go back' onclick={onBack} class='flex size-11 items-center justify-center text-white'>
      <ChevronLeft size={22} />
    </button>
    <div class='pointer-events-none absolute left-1/2 max-w-[55%] -translate-x-1/2'>
      {#if logoUrl}
        <Load src={logoUrl} alt={titleText} class='mx-auto block h-8 w-auto max-w-full object-contain' />
      {:else}
        <span class='block truncate text-[15px] font-bold text-white'>{titleText}</span>
      {/if}
    </div>
    <button type='button' aria-label={isBookmarked ? 'Remove from planning' : 'Add to planning'} aria-pressed={isBookmarked} onclick={onToggleBookmark} class='flex size-11 items-center justify-center text-white transition active:scale-95'>
      {#if isBookmarked}
        <Check size={20} />
      {:else}
        <Plus size={20} />
      {/if}
    </button>
  </div>
</header>

<section class='relative w-full overflow-hidden'>
  {#if fallbackBackdropUrl}
    <div class='absolute inset-0'>
      <Load src={fallbackBackdropUrl} alt='' class='size-full object-cover object-[50%_30%]' />
    </div>
  {/if}
  <div class='absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/50 to-transparent' />
  <div class='absolute inset-x-0 bottom-0 h-2/3' style='background: radial-gradient(70% 60% at 50% 72%, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.18) 60%, transparent 100%)' />
  <div class='absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-background via-background/55 to-transparent' />

  <div class='relative z-10 mx-auto flex min-h-[68svh] w-full max-w-[1600px] flex-col items-center justify-end px-5 pb-7 md:px-14'>
    <div class='flex flex-col items-center transition-all duration-300 {scrolled ? 'scale-95 opacity-0' : 'scale-100 opacity-100'}'>
      {#if logoUrl}
        <div class='flex w-full justify-center'>
          <Load src={logoUrl} alt={titleText} class='block mx-auto max-h-24 w-auto max-w-[85%] object-contain drop-shadow-[0_2px_24px_rgba(0,0,0,0.55)] md:max-h-28' />
        </div>
      {:else}
        <h1 class='max-w-4xl select-all text-balance text-center text-4xl font-black leading-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] md:text-6xl'>{titleText}</h1>
      {/if}
      {#if metaLine}
        <p class='mt-4 text-center text-[15px] font-bold tracking-wide text-white drop-shadow-[0_1px_8px_rgba(0,0,0,0.6)] md:text-lg'>{metaLine}</p>
      {/if}
    </div>
  </div>
</section>
