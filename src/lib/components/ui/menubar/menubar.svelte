<script lang='ts'>
  import ArrowLeft from '@lucide/svelte/icons/arrow-left'
  import ArrowRight from '@lucide/svelte/icons/arrow-right'

  import { Button } from '../button'

  import { debug, settings, SUPPORTS } from '#lib/modules/settings'
  import { afterNavigate } from '$app/navigation'

  let currentPosition = typeof history !== 'undefined' ? history.length : 1
  let totalPositions = 0

  $: hasNext = currentPosition < totalPositions
  $: hasPrevious = currentPosition > 1

  afterNavigate((navigation) => {
    if (navigation.type === 'popstate' && navigation.delta !== undefined) {
      currentPosition += navigation.delta
    } else {
      currentPosition = history.length
    }
    totalPositions = history.length
  })

  function next () {
    if (hasNext) history.forward()
  }
  function previous () {
    if (hasPrevious) history.back()
  }
</script>

{#if !SUPPORTS.isMobile && $settings.showNavigation}
  <div class='w-full top-0 z-[2000] flex justify-between pointer-events-none absolute h-8'>
    <div class='flex gap-1.5 items-end ml-14 pointer-events-auto'>
      <Button size='icon-sm' variant='ghost' disabled={!hasPrevious} class='p-1 shrink-0 text-foreground' tabindex={-1} on:click={previous}>
        <ArrowLeft strokeWidth='1.2' class='size-5' />
      </Button>
      <Button size='icon-sm' variant='ghost' disabled={!hasNext} class='p-1 shrink-0 text-foreground' tabindex={-1} on:click={next}>
        <ArrowRight strokeWidth='1.2' class='size-5' />
      </Button>
    </div>
  </div>
{/if}
{#if $debug}
  <div class='z-[1000] text-center fixed font-bold pointer-events-none top-0 left-0 bg-[#f63220] shadow-[0_0_0_999px_#f63220] [clip-path:inset(0_-100%)] origin-top-right -translate-x-[29.3%] -rotate-45'>Debug Mode!</div>
{/if}
