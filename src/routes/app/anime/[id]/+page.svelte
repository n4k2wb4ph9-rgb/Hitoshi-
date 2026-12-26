<script lang='ts'>
  import Check from '@lucide/svelte/icons/check'
  import ChevronDown from '@lucide/svelte/icons/chevron-down'
  import ChevronRight from '@lucide/svelte/icons/chevron-right'
  import Play from '@lucide/svelte/icons/play'
  import { SvelteFlowProvider } from '@xyflow/svelte'

  import type { PageData } from './$types'

  import EpisodesList from '#lib/components/EpisodesList.svelte'
  import Recommendation from '#lib/components/ui/cards/recommendation.svelte'
  import { Threads } from '#lib/components/ui/forums'
  import { Load } from '#lib/components/ui/img'
  import { playEp } from '#lib/components/ui/player/mediahandler.svelte'
  import { Relations } from '#lib/components/ui/relations'
  import * as Tabs from '#lib/components/ui/tabs'
  import { Themes } from '#lib/components/ui/themes'
  import '@xyflow/svelte/dist/style.css'
  import { duration, format, season, status } from '#lib/modules/anilist'
  import { list, progress } from '#lib/modules/auth'
  import { makeEpisodeList } from '#lib/modules/extensions'
  import { dragScroll } from '#lib/modules/navigate'
  import { cn } from '#lib/utils'
  import { goto } from '$app/navigation'

  export let data: PageData

  $: anime = data.anime

  $: info = data.info

  $: media = $info.data?.Media ?? $anime.Media!

  let expanded = false

  $: mediaId = media.id

  $: eps = data.eps

  let value: string

  let showAll = false
  let showAllFor = -1
  $: if (media.id !== showAllFor) {
    showAllFor = media.id
    showAll = false
  }

  $: episodeList = makeEpisodeList(media, eps)
  $: statusStore = list(media)
  $: progressStore = progress(media)
  $: watchedProgress = $statusStore === 'COMPLETED' ? 0 : ($progressStore ?? 0)

  $: relatedNodes = (media.relations?.edges ?? []).flatMap(edge => {
    const node = edge?.node
    return node?.coverImage?.extraLarge ? [node] : []
  })

  $: infoItems = [
    { label: 'Format', value: format(media) },
    { label: 'Status', value: status(media) },
    { label: 'Season', value: season(media) || '—' },
    { label: 'Episodes', value: `${media.episodes ?? '—'}` },
    { label: 'Duration', value: duration(media) ?? '—' },
    { label: 'Score', value: media.weightedScore ? `${media.weightedScore}%` : '—' },
    { label: 'Studio', value: media.studios?.nodes?.[0]?.name ?? '—' },
    { label: 'Source', value: media.source ? media.source.replace(/_/g, ' ') : '—' }
  ]

  function playEpisode (episode: number) {
    $playEp(media, episode)
  }

  function openSection (tab: string) {
    value = tab
    showAll = true
  }
</script>

<div class='flex flex-col gap-8'>
  <section>
    <h2 class='text-lg font-bold'>Information</h2>
    <dl class='mt-3 grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4'>
      {#each infoItems as item (item.label)}
        <div>
          <dt class='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>{item.label}</dt>
          <dd class='mt-0.5 text-sm font-medium'>{item.value}</dd>
        </div>
      {/each}
    </dl>
  </section>

  {#if episodeList?.length}
    <section>
      <h2 class='text-lg font-bold'>Season 1</h2>
      <div class='mt-3 flex gap-3 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden' use:dragScroll>
        {#each episodeList as ep (ep.episode)}
          <button type='button' class='w-44 shrink-0 text-left sm:w-52' on:click={() => playEpisode(ep.episode)}>
            <div class='relative aspect-video w-full overflow-hidden rounded-lg bg-secondary'>
              {#if ep.image}
                <Load src={ep.image} alt='' class='size-full object-cover' />
              {:else}
                <div class='flex size-full items-center justify-center text-muted-foreground'>
                  <Play size={20} />
                </div>
              {/if}
              {#if watchedProgress >= ep.episode}
                <span class='absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-black/60 text-white'>
                  <Check size={12} />
                </span>
              {/if}
            </div>
            <p class='mt-1.5 text-sm font-semibold'>Episode {ep.episode}</p>
            <p class='line-clamp-2 text-xs text-muted-foreground'>{ep.title?.en ?? ''}</p>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if relatedNodes.length}
    <section>
      <button type='button' class='flex items-center gap-0.5 text-lg font-bold' on:click={() => openSection('relations')}>
        Related
        <ChevronRight size={18} />
      </button>
      <div class='mt-3 flex gap-3 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden' use:dragScroll>
        {#each relatedNodes as node (node.id)}
          <button type='button' class='w-28 shrink-0 text-left sm:w-32' on:click={() => goto(`/#/app/anime/${node.id}`)}>
            <div class='aspect-[2/3] w-full overflow-hidden rounded-lg bg-secondary'>
              <Load src={node.coverImage?.extraLarge ?? ''} alt={node.title?.userPreferred ?? ''} class='size-full object-cover' />
            </div>
            <p class='mt-1.5 line-clamp-2 text-xs font-medium'>{node.title?.userPreferred ?? ''}</p>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  <div>
    <button type='button' aria-expanded={showAll} class='flex w-full items-center justify-between rounded-2xl border border-border bg-secondary/50 px-4 py-3 text-left text-sm font-semibold transition hover:bg-secondary' on:click={() => { showAll = !showAll }}>
      <span>Episodes, relations, threads, themes &amp; recommendations</span>
      <ChevronDown size={18} class={cn('shrink-0 transition-transform', showAll && 'rotate-180')} />
    </button>
  </div>

  {#if showAll}
    <Tabs.Root bind:value class='w-full' activateOnFocus={false} orientation='horizontal'>
      <div class='flex justify-start overflow-x-auto' use:dragScroll>
        <Tabs.List orientation='horizontal'>
          <Tabs.Trigger value='episodes' tabindex={0} class='px-8 data-[state=active]:bg-custom data-[state=active]:text-contrast data-[state=active]:font-bold'>Episodes</Tabs.Trigger>
          <Tabs.Trigger value='relations' tabindex={0} class='px-8 data-[state=active]:bg-custom data-[state=active]:text-contrast data-[state=active]:font-bold'>Relations</Tabs.Trigger>
          <Tabs.Trigger value='threads' tabindex={0} class='px-8 data-[state=active]:bg-custom data-[state=active]:text-contrast data-[state=active]:font-bold'>Threads</Tabs.Trigger>
          <Tabs.Trigger value='themes' tabindex={0} class='px-8 data-[state=active]:bg-custom data-[state=active]:text-contrast data-[state=active]:font-bold'>Themes</Tabs.Trigger>
          <Tabs.Trigger value='recommendations' tabindex={0} class='px-8 data-[state=active]:bg-custom data-[state=active]:text-contrast data-[state=active]:font-bold'>Recommendations</Tabs.Trigger>
        </Tabs.List>
      </div>
      <Tabs.Content value='episodes' tabindex={-1}>
        <EpisodesList {media} {eps} following={info} class='overflow-y-visible' />
      </Tabs.Content>
      <Tabs.Content value='relations' tabindex={-1}>
        {#if value === 'relations'}
          <div class={cn('border border-border rounded overflow-clip mt-3 transition-[height]', expanded ? 'h-[80vh]' : 'h-72')}>
            <SvelteFlowProvider>
              <Relations {media} bind:expanded />
            </SvelteFlowProvider>
          </div>
        {/if}
      </Tabs.Content>
      <Tabs.Content value='threads' tabindex={-1}>
        {#key mediaId}
          {#if value === 'threads'}
            <Threads {media} initial={info} />
          {/if}
        {/key}
      </Tabs.Content>
      <Tabs.Content value='themes' tabindex={-1}>
        {#key mediaId}
          {#if value === 'themes'}
            <Themes {media} />
          {/if}
        {/key}
      </Tabs.Content>
      <Tabs.Content value='recommendations' tabindex={-1}>
        {#key mediaId}
          {#if value === 'recommendations'}
            <div class='pointer-events-auto grid justify-center grid-cols-[repeat(auto-fill,minmax(184px,max-content))]'>
              <Recommendation query={info} />
            </div>
          {/if}
        {/key}
      </Tabs.Content>
    </Tabs.Root>
  {/if}
</div>
