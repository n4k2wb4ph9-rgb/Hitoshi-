<script lang='ts'>
  import Menu from '@lucide/svelte/icons/menu'
  import X from '@lucide/svelte/icons/x'

  import { Button } from '../button'

  import { page } from '#lib/app-state'
  import { breakpoints } from '#lib/utils'
  import { afterNavigate } from '$app/navigation'

  let open = false // 152 x 140

  afterNavigate(() => {
    open = false
  })

  let container: HTMLDivElement | undefined

  function outsideclick (node: HTMLDivElement) {
    const ctrl = new AbortController()

    node.addEventListener('click', e => {
      if (!container || container.contains(e.target as Node)) return
      open = false
    }, ctrl)

    return { destroy: () => ctrl.abort() }
  }

  $: isHome = $page.route.id === '/app/home'
  $: isAnimeDetail = $page.route.id === '/app/anime/[id]'
</script>

<svelte:window use:outsideclick />

{#if !$breakpoints.md}
  {#if !isAnimeDetail}
    <div class='shrink-0 z-50 bg-background absolute left-4 bottom-4 size-[64px] flex flex-col items-end justify-end rounded-md overflow-clip transition-[width,height] group-fullscreen/fullscreen:hidden' class:!w-[176px]={open} class:!h-[240px]={open} bind:this={container}>
      <div class='p-2 grid grid-cols-3 gap-2 shrink-0'>
        <slot />
      </div>
      <Button variant='ghost' class='m-2 px-2 relative shrink-0' size='icon-lg' on:click={() => { open = !open }}>
        {#if open}
          <X size={18} fill='currentColor' class='pointer-events-none' />
        {:else}
          <Menu size={18} fill='currentColor' class='pointer-events-none' />
        {/if}
      </Button>
    </div>
  {/if}
{:else}
  <div class='w-14 p-2 md:pl-0 flex flex-col z-10 shrink-0 {isHome ? 'bg-background' : '' } gap-2 group-fullscreen/fullscreen:hidden'>
    <slot />
  </div>
{/if}
