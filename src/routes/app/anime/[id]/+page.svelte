<script lang='ts'>
  import Check from '@lucide/svelte/icons/check'
  import ChevronDown from '@lucide/svelte/icons/chevron-down'
  import ChevronRight from '@lucide/svelte/icons/chevron-right'
  import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical'
  import Maximize2 from '@lucide/svelte/icons/maximize-2'
  import Play from '@lucide/svelte/icons/play'
  import Share2 from '@lucide/svelte/icons/share-2'
  import { SvelteFlowProvider } from '@xyflow/svelte'
  import { onMount } from 'svelte'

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
  import { authAggregator, list, progress } from '#lib/modules/auth'
  import { makeEpisodeList } from '#lib/modules/extensions'
  import native from '#lib/modules/native'
  import { dragScroll } from '#lib/modules/navigate'
  import { settings } from '#lib/modules/settings'
  import { cn } from '#lib/utils'
  import { afterNavigate, goto } from '$app/navigation'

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

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

  function formatReleased (d?: { year?: number | null, month?: number | null, day?: number | null } | null) {
    if (!d?.year) return undefined
    const parts: string[] = []
    if (d.month) parts.push(MONTHS[d.month - 1] ?? '')
    if (d.day) parts.push(`${d.day},`)
    parts.push(`${d.year}`)
    return parts.filter(Boolean).join(' ')
  }

  $: releasedLabel = formatReleased(media.startDate) ?? (media.seasonYear ? `${media.seasonYear}` : undefined)
  $: regionLabel = media.countryOfOrigin === 'JP' ? 'Japan' : media.countryOfOrigin === 'CN' ? 'China' : media.countryOfOrigin === 'KR' ? 'South Korea' : (typeof media.countryOfOrigin === 'string' && media.countryOfOrigin ? media.countryOfOrigin : undefined)

  $: infoRows = [
    { label: 'Studio', value: media.studios?.nodes?.[0]?.name },
    { label: 'Released', value: releasedLabel },
    { label: 'Rated', value: media.isAdult ? '18+' : undefined },
    { label: 'Region of Origin', value: regionLabel }
  ].filter((r): r is { label: string, value: string } => !!r.value)

  $: relatedNodes = (media.relations?.edges ?? []).flatMap(edge => {
    const node = edge?.node
    return node?.coverImage?.extraLarge ? [{ node, relationType: edge?.relationType ?? '' }] : []
  })

  interface CastPerson {
    name?: { full?: string | null }
    image?: { large?: string | null }
  }

  interface CastEdge {
    node?: CastPerson
    voiceActors?: CastPerson[]
  }

  interface CastMember {
    name: string
    role: string
    image: string | null
  }

  const CAST_QUERY = 'query ($id: Int) { Media(id: $id, type: ANIME) { characters(sort: ROLE, perPage: 14) { edges { node { name { full } image { large } } voiceActors(language: JAPANESE) { name { full } image { large } } } } } }'

  let castMembers: CastMember[] = []
  let castFor = -1

  async function loadCast (id: number) {
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: CAST_QUERY, variables: { id } })
      })
      if (!res.ok) return
      const raw: unknown = await res.json()
      const edges = (raw as { data?: { Media?: { characters?: { edges?: CastEdge[] } } } }).data?.Media?.characters?.edges ?? []
      if (castFor !== id) return
      castMembers = edges.flatMap(edge => {
        const va = edge.voiceActors?.[0]
        const name = va?.name?.full ?? edge.node?.name?.full
        if (!name) return []
        return [{
          name,
          role: edge.node?.name?.full ?? '',
          image: va?.image?.large ?? edge.node?.image?.large ?? null
        }]
      })
    } catch {
      // cast rail stays hidden when AniList has no cast data for this title
    }
  }

  function ensureCastLoaded () {
    if (castFor === media.id) return
    castFor = media.id
    castMembers = []
    loadCast(media.id)
  }

  onMount(ensureCastLoaded)
  afterNavigate(ensureCastLoaded)

  function castInitials (name: string) {
    return name.split(' ').map(w => w.charAt(0)).slice(0, 2).join('').toUpperCase()
  }

  function playEpisode (episode: number) {
    $playEp(media, episode)
  }

  function openSection (tab: string) {
    value = tab
    showAll = true
  }

  let openEpMenu: number | null = null

  function toggleEpMenu (episode: number) {
    openEpMenu = openEpMenu === episode ? null : episode
  }

  async function markEpisodeWatched (episode: number) {
    await authAggregator.entry({ id: media.id, status: $statusStore ?? 'CURRENT', progress: episode })
  }

  function shareEpisode (ep: { episode: number, title?: { en?: string | null } | null }) {
    native.share({
      title: `${media.title?.romaji ?? ''} — Episode ${ep.episode}`,
      text: ep.title?.en ?? '',
      url: `https://hayase.watch/anime/${media.id}`
    })
  }

  function handleWindowClick (event: MouseEvent) {
    if (!openEpMenu) return
    if ((event.target as HTMLElement).closest('.ep-card')) return
    openEpMenu = null
  }

  function formatAirDate (d?: string | Date | null) {
    if (!d) return ''
    const date = new Date(d)
    if (Number.isNaN(date.getTime())) return ''
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  function formatRelation (relationType?: string | null) {
    if (!relationType) return ''
    return relationType.replace(/_/g, ' ').toLowerCase().replace(/^\w|\s\w/g, c => c.toUpperCase())
  }
</script>

<svelte:window on:click={handleWindowClick} />

<div class='flex flex-col gap-10'>
  {#if infoRows.length}
    <section>
      <dl class='flex flex-col gap-4'>
        {#each infoRows as row (row.label)}
          <div>
            <dt class='text-[15px] font-bold text-white'>{row.label}</dt>
            <dd class='mt-0.5 text-[15px] text-white/55'>{row.value}</dd>
          </div>
        {/each}
      </dl>
    </section>
  {/if}

  {#if episodeList?.length}
    <section>
      <h2 class='text-xl font-bold md:text-2xl'>Season 1</h2>
      <div class='mt-3 flex snap-x gap-3 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden' use:dragScroll>
        {#each episodeList as ep (ep.episode)}
          {@const watched = watchedProgress >= ep.episode}
          {@const epSpoiler = !watched && $statusStore !== 'COMPLETED' && $statusStore !== 'REPEATING' && $settings.hideSpoilers}
          {@const runtime = ep.length ?? ep.runtime ?? media.duration}
          <div class='group relative aspect-video w-[85%] max-w-[350px] shrink-0 snap-start overflow-hidden rounded-2xl bg-secondary'>
            {#if ep.image}
              <Load src={ep.image} alt='' class={cn('absolute inset-0 size-full object-cover transition-[filter]', epSpoiler && 'blur-[6px]')} />
            {:else}
              <div class='absolute inset-0 flex items-center justify-center text-muted-foreground'>
                <Play size={24} />
              </div>
            {/if}
            <div class='absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent' />
            <button type='button' aria-label={`Play episode ${ep.episode}`} class='absolute inset-0' on:click={() => playEpisode(ep.episode)} />
            <p class='absolute left-3.5 top-3 text-[11px] font-bold uppercase tracking-widest text-white/80'>
              Episode {ep.episode}
              {#if ep.airdate ?? ep.airingAt}
                <span class='ml-2 font-semibold normal-case tracking-normal text-white/60'>{formatAirDate(ep.airdate ?? ep.airingAt)}</span>
              {/if}
            </p>
            <div class='pointer-events-none absolute inset-x-0 bottom-0 p-3.5'>
              <p class={cn('line-clamp-1 text-[17px] font-bold text-white', epSpoiler && 'blur-[3px]')}>{ep.title?.en ?? ''}</p>
              <p class={cn('mt-0.5 line-clamp-2 text-[13px] leading-snug text-white/80', epSpoiler && 'blur-[3px]')}>{ep.summary ?? ''}</p>
              <div class='mt-2 flex items-center justify-between'>
                <span class='flex items-center gap-1.5 text-[13px] font-semibold text-white/90'>
                  {#if runtime}
                    <Maximize2 size={12} />
                    {runtime}m
                  {/if}
                </span>
                <button type='button' aria-label='Episode options' aria-haspopup='menu' aria-expanded={openEpMenu === ep.episode} class='pointer-events-auto flex size-8 items-center justify-center rounded-full text-white/85 transition hover:bg-white/10' on:click|stopPropagation={() => toggleEpMenu(ep.episode)}>
                  <EllipsisVertical size={16} class='rotate-90' />
                </button>
              </div>
            </div>
            {#if openEpMenu === ep.episode}
              <div role='menu' class='absolute bottom-14 right-2 z-20 w-48 rounded-xl border border-white/10 bg-neutral-900/95 p-1 shadow-2xl backdrop-blur'>
                <button type='button' role='menuitem' class='flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-white/90 transition hover:bg-white/10' on:click={() => { openEpMenu = null; playEpisode(ep.episode) }}>
                  <Play size={15} /> Go to Episode
                </button>
                <button type='button' role='menuitem' class='flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-white/90 transition hover:bg-white/10' on:click={() => { openEpMenu = null; markEpisodeWatched(ep.episode) }}>
                  <Check size={15} /> Mark as Watched
                </button>
                <button type='button' role='menuitem' class='flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-white/90 transition hover:bg-white/10' on:click={() => { openEpMenu = null; shareEpisode(ep) }}>
                  <Share2 size={15} /> Share
                </button>
              </div>
            {/if}
            {#if watched}
              <span class='absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-black/60 text-white'>
                <Check size={12} />
              </span>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if relatedNodes.length}
    <section>
      <button type='button' class='flex items-center gap-0.5 text-xl font-bold md:text-2xl' on:click={() => openSection('relations')}>
        Related
        <ChevronRight size={20} />
      </button>
      <div class='mt-3 flex gap-3 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden' use:dragScroll>
        {#each relatedNodes as related (related.node.id)}
          <button type='button' class='w-32 shrink-0 snap-start text-left sm:w-36' on:click={() => goto(`/#/app/anime/${related.node.id}`)}>
            <div class='aspect-[2/3] w-full overflow-hidden rounded-xl bg-secondary'>
              <Load src={related.node.coverImage?.extraLarge ?? ''} alt={related.node.title?.userPreferred ?? ''} class='size-full object-cover' />
            </div>
            <p class='mt-2 line-clamp-2 text-[13px] font-semibold leading-tight'>{related.node.title?.userPreferred ?? ''}</p>
            {#if related.relationType}
              <p class='mt-0.5 text-xs text-muted-foreground'>{formatRelation(related.relationType)}</p>
            {/if}
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if castMembers.length}
    <section>
      <h2 class='flex items-center gap-0.5 text-xl font-bold md:text-2xl'>
        Cast &amp; Crew
        <ChevronRight size={20} />
      </h2>
      <div class='mt-3 flex gap-4 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden' use:dragScroll>
        {#each castMembers as member, i (`${member.name}-${i}`)}
          <div class='flex w-20 shrink-0 flex-col items-center text-center'>
            <div class='size-20 overflow-hidden rounded-full bg-gradient-to-br from-slate-500 to-slate-800'>
              {#if member.image}
                <Load src={member.image} alt={member.name} class='size-full object-cover' />
              {:else}
                <span class='flex size-full items-center justify-center text-[22px] font-bold text-white'>{castInitials(member.name)}</span>
              {/if}
            </div>
            <p class='mt-2 line-clamp-1 text-[13px] font-medium'>{member.name}</p>
            {#if member.role && member.role !== member.name}
              <p class='line-clamp-1 text-xs text-muted-foreground'>{member.role}</p>
            {/if}
          </div>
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
