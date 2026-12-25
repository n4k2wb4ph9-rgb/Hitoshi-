<script lang='ts' context='module'>
  import { derived } from 'svelte/store'

  import type { ActivePlaybackSession } from '#lib/modules/torrent/client'
  import type { ResolvedFile } from './resolver'

  import type { AnitomyResult } from 'anitomyscript'

  import { server } from '#lib/modules/torrent'

  function toSessionView (session: ActivePlaybackSession | null): { session: ActivePlaybackSession, resolvedFiles: ResolvedFile[] } | null {
    if (!session) return null
    const resolvedFiles: ResolvedFile[] = session.files.map(file => {
      const parseObject: AnitomyResult = {
        anime_title: [session.media.title?.userPreferred ?? ''],
        episode_number: [String(session.episode)],
        file_name: [file.name],
        anime_season: [],
        anime_type: [],
        anime_year: [],
        audio_term: [],
        device_compatibility: [],
        episode_prefix: [],
        episode_title: [],
        file_checksum: [],
        file_extension: [],
        language: [],
        other: [],
        release_group: [],
        release_information: [],
        release_version: [],
        source: [],
        subtitles: [],
        video_resolution: [],
        video_term: [],
        volume_number: [],
        volume_prefix: [],
        season_prefix: [],
        episode_number_alt: [],
        unknown: []
      }
      return {
        ...file,
        metadata: {
          episode: session.episode,
          media: session.media,
          failed: false,
          parseObject
        }
      }
    })
    return { session, resolvedFiles }
  }

  const active = derived(server.active, $active => ($active ? $active.then(toSessionView) : null))
</script>

<script lang='ts'>
  import { persisted } from 'svelte-persisted-store'

  import Mediahandler from './mediahandler.svelte'

  import { page } from '#lib/app-state'
  import { Button } from '#lib/components/ui/button'
  import { isPlaying } from '#lib/modules/idle'
  import SUPPORTS from '#lib/modules/settings/supports'
  import { cn } from '#lib/utils'
  import { goto } from '$app/navigation'

  $: isMiniplayer = $page.route.id !== '/app/player'

  function openPlayer () {
    if (!isMiniplayer) return
    if (!dragging) goto('/#/app/player')
  }

  let wrapper: HTMLDivElement
  let dragging = false

  const bottom = persisted('player-bottom', '0px')
  const right = persisted('player-right', '100%')

  let firstX = 0
  let firstY = 0

  function calculatePosition (e: PointerEvent) {
    if (!isMiniplayer) return
    if (firstX === 0) {
      firstX = e.offsetX
      firstY = e.offsetY
    } else if (!dragging && Math.abs(firstX - e.offsetX) > 3 && Math.abs(firstY - e.offsetY) > 3) {
      dragging = true
    }
    if (!dragging) return
    $bottom = e.offsetY - initialY + 'px'
    $right = e.offsetX - initialX + 'px'
  }

  function endHover () {
    if (!isMiniplayer) return
    activePointer = null
    dragging = false
    firstX = 0
    firstY = 0
  }

  let activePointer: number | null = null
  let initialX = 0
  let initialY = 0

  function startDragging ({ offsetX, offsetY, pointerId }: PointerEvent) {
    if (!isMiniplayer) return
    activePointer = pointerId
    initialX = offsetX
    initialY = offsetY

    try {
      if (pointerId) wrapper.setPointerCapture(pointerId)
    } catch {}
  }
  function endDragging ({ pointerId, clientX, clientY }: PointerEvent) {
    if (!isMiniplayer || pointerId !== activePointer) return
    activePointer = null
    if (!dragging) openPlayer()
    const istop = window.innerHeight / 2 - clientY >= 0
    const isleft = window.innerWidth / 2 - clientX >= 0
    $bottom = istop ? '-100vb' : '0px'
    $right = isleft ? '-100vi' : '100%'
    dragging = false
    try {
      if (pointerId && wrapper.hasPointerCapture?.(pointerId)) wrapper.releasePointerCapture(pointerId)
    } catch {}
  }
</script>

<div class={cn('size-full', isMiniplayer && 'z-[49] absolute top-0 left-0 pointer-events-none cursor-pointer touch-none')}
  bind:this={wrapper}
  on:pointerdown={startDragging}
  on:pointerup={endDragging}
  on:pointermove|self={calculatePosition}
  on:pointerleave|self={endHover}
  on:pointercancel={endHover}>
  <div class={cn(
    'w-full flex',
    isMiniplayer ? 'pointer-events-auto max-w-[22rem] px-4 absolute bottom-0 right-0 [&>*]:rounded-lg [&>*]:overflow-clip miniplayer transition-transform duration-[500ms] ease-[cubic-bezier(0.3,1.5,0.8,1)]' : 'size-full',
    dragging && isMiniplayer && 'dragging',
    !$isPlaying && !SUPPORTS.isAndroidTV && 'paused desktop:select:paused-show mobile:active:paused-show mobile:focus-visible:paused-show'
  )} style:--top={$bottom} style:--left={$right}>
    {#if $active}
      {#await $active}
        <div class='w-full flex flex-col gap-2 justify-center items-center bg-background {isMiniplayer ? 'aspect-video' : 'h-full'} text-center text-foreground' on:click={openPlayer}>
          <div class='border-[3px] rounded-[50%] w-10 h-10 drop-shadow-lg border-transparent border-t-primary animate-spin' />
          Loading video stream...
        </div>
      {:then view}
        {#if view}
          <Mediahandler session={view.session} resolvedFiles={view.resolvedFiles} />
        {:else if !isMiniplayer}
          <div class='w-full flex flex-col gap-4 justify-center items-center bg-background h-full text-center text-foreground px-6'>
            <div class='text-lg font-semibold'>Nothing is playing</div>
            <p class='text-sm text-muted-foreground max-w-md'>Select an anime episode to play using the configured video source or paste a direct .m3u8 / .mp4 stream URL.</p>
            <Button on:click={() => goto('/#/app/home')}>Browse Anime</Button>
          </div>
        {/if}
      {:catch error}
        {#if !isMiniplayer}
          <div class='w-full flex flex-col gap-2 justify-center items-center bg-background h-full text-center text-foreground px-6'>
            Failed to load video stream.<br />
            <span class='text-muted-foreground text-sm'>{error instanceof Error ? error.message : 'Unknown error'}</span>
          </div>
        {/if}
      {/await}
    {:else if !isMiniplayer}
      <div class='w-full flex flex-col gap-4 justify-center items-center bg-background h-full text-center text-foreground px-6'>
        <div class='text-lg font-semibold'>Nothing is playing</div>
        <p class='text-sm text-muted-foreground max-w-md'>Select an anime episode to play using the configured video source or paste a direct .m3u8 / .mp4 stream URL.</p>
        <Button on:click={() => goto('/#/app/home')}>Browse Anime</Button>
      </div>
    {/if}
  </div>
</div>

<style>
  @property --top {
    syntax: '<length-percentage>';
    inherits: false;
    initial-value: 0px;
  }

  @property --left {
    syntax: '<length-percentage>';
    inherits: false;
    initial-value: 0px;
  }

  .paused {
    --padding-right: calc(100% - 3rem);
    --padding-left: calc(-100vi + 3rem);
  }
  .miniplayer {
    transform: translate3d(
      clamp(
        calc(var(--padding-left, -100vi + 100%)),
        var(--left),
        var(--padding-right, 0px)
      ),
      clamp(
        calc(-100vb + 100% + 1rem),
        var(--top),
        -1rem
      ),
      0
    );
  }

  .dragging {
    transform: translate3d(
      clamp(
        calc(-100vi + 10%),
        calc(-100vi + 100% + var(--left)),
        90%
      ),
      clamp(
        calc(-100vb + 10%),
        calc(-100vb + 100% + var(--top)),
        90%
      ),
      0
    ) !important;
  }
</style>
