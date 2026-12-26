<script lang='ts'>
  import Shadow from '#lib/components/Shadow.svelte'
  import * as Avatar from '#lib/components/ui/avatar'
  import { Button } from '#lib/components/ui/button'
  import { Load } from '#lib/components/ui/img'
  import { authAggregator } from '#lib/modules/auth'
  import ksclient from '#lib/modules/auth/kitsu'
  import native from '#lib/modules/native'
  import { since } from '#lib/utils'

  const STATUSES = ['CURRENT', 'PLANNING', 'COMPLETED', 'PAUSED', 'DROPPED', 'REPEATING'] as const

  const viewer = authAggregator.viewer
  const medialists = authAggregator.medialists
  const kitsuFavorites = ksclient.favorites

  $: profile = $viewer ?? authAggregator.profile()

  let service: string | null = null
  $: {
    if ($viewer && authAggregator.anilist()) service = 'AniList'
    else if ($viewer && authAggregator.kitsu()) service = 'Kitsu'
    else if ($viewer && authAggregator.mal()) service = 'MAL'
    else if ($viewer && authAggregator.simkl()) service = 'Simkl'
    else service = null
  }

  $: entries = [...$medialists.values()]
  $: statusCounts = STATUSES
    .map(status => ({ status, count: entries.filter(entry => entry.status === status).length }))
    .filter(({ count }) => count > 0)

  $: stats = profile?.statistics?.anime
  $: genres = (stats?.genres ?? []).filter(Boolean)
  $: favoritesCount = Object.keys($kitsuFavorites).length
  $: minutesWatched = stats?.minutesWatched ?? 0
  $: watchedLabel = minutesWatched
    ? since(new Date(Date.now() - minutesWatched * 60 * 1000)).replace('ago', 'watched')
    : '0 minutes watched'

  // AniList/Kitsu createdAt are epoch seconds; MAL's viewer mapping stores milliseconds.
  $: createdAt = profile?.createdAt ?? 0
  $: joinedLabel = createdAt ? since(new Date(createdAt > 100_000_000_000 ? createdAt : createdAt * 1000)) : ''

  let externalUrl = ''
  $: {
    if (!profile || !service) externalUrl = ''
    else if (service === 'AniList') externalUrl = `https://anilist.co/user/${profile.name}`
    else if (service === 'Kitsu') externalUrl = `https://kitsu.app/users/${profile.name}`
    else if (service === 'MAL') externalUrl = `https://myanimelist.net/profile/${profile.name}`
    else externalUrl = `https://simkl.com/profile/${profile.name}`
  }
</script>

<div class='grow h-full min-w-0 md:-ml-14 md:pl-14 overflow-y-scroll'>
  <div class='flex flex-col gap-4 p-4 max-w-3xl mx-auto w-full'>
    <div class='font-weight-bold text-xl font-bold'>Profile</div>

    {#if profile}
      <div class='bg-accent rounded-md overflow-hidden'>
        <div class='w-full h-36 relative bg-primary/10'>
          {#if profile.bannerImage}
            <Load src={profile.bannerImage} alt='' class='absolute top-0 left-0 size-full opacity-60 pointer-events-none object-cover' />
          {/if}
        </div>
        <div class='px-6 pb-6 -mt-10 relative flex flex-col gap-3'>
          <Avatar.Root class='size-20 ring-4 ring-background bg-background'>
            <Avatar.Image src={profile.avatar?.large ?? ''} alt={profile.name} />
            <Avatar.Fallback>{profile.name}</Avatar.Fallback>
          </Avatar.Root>
          <div>
            <div class='text-2xl font-extrabold text-ellipsis overflow-clip'>{profile.name}</div>
            <div class='text-sm text-muted-foreground'>
              {service} profile{#if joinedLabel} · Joined {joinedLabel}{/if}
            </div>
            {#if profile.donatorBadge && profile.donatorBadge !== 'Donator'}
              <div class='mt-2 inline-block rounded bg-muted px-2 py-0.5 text-xs'>{profile.donatorBadge}</div>
            {/if}
          </div>

          {#if profile.about}
            <Shadow html={profile.about} class='w-full text-sm' />
          {:else}
            <div class='text-sm text-muted-foreground'>No bio yet.</div>
          {/if}

          <div class='grid grid-cols-3 gap-3'>
            <div class='bg-muted rounded p-3'>
              <div class='text-xl font-bold'>{stats?.count ?? entries.length}</div>
              <div class='text-xs text-muted-foreground'>anime</div>
            </div>
            <div class='bg-muted rounded p-3'>
              <div class='text-xl font-bold'>{stats?.episodesWatched ?? 0}</div>
              <div class='text-xs text-muted-foreground'>episodes</div>
            </div>
            <div class='bg-muted rounded p-3'>
              <div class='text-xl font-bold'>{watchedLabel}</div>
              <div class='text-xs text-muted-foreground'>watch time</div>
            </div>
          </div>

          {#if genres.length}
            <div class='flex flex-wrap gap-2'>
              {#each genres as genre (genre?.genre)}
                {#if genre?.genre}
                  <span class='rounded bg-muted px-2 py-0.5 text-xs'>{genre.genre}: {genre.count}</span>
                {/if}
              {/each}
            </div>
          {/if}

          {#if externalUrl}
            <div>
              <Button variant='secondary' on:click={() => native.openURL(externalUrl)}>Open {service} profile</Button>
            </div>
          {/if}
        </div>
      </div>

      <div class='bg-accent rounded-md p-6 flex flex-col gap-3'>
        <div class='font-bold'>My lists</div>
        {#if entries.length}
          <div class='grid grid-cols-2 sm:grid-cols-3 gap-3'>
            {#each statusCounts as { status, count } (status)}
              <div class='bg-muted rounded p-3'>
                <div class='text-xl font-bold'>{count}</div>
                <div class='text-xs text-muted-foreground'>{status}</div>
              </div>
            {/each}
          </div>
          {#if service === 'Kitsu'}
            <div class='text-sm text-muted-foreground'>{favoritesCount} favorites</div>
          {/if}
        {:else}
          <div class='text-sm text-muted-foreground'>No list entries loaded yet.</div>
        {/if}
        {#if service === 'Kitsu' || service === 'MAL'}
          <div class='text-xs text-muted-foreground'>Friend watch progress isn't available for {service} yet.</div>
        {/if}
      </div>
    {:else}
      <div class='bg-accent rounded-md p-6 flex flex-col gap-3'>
        <div class='font-bold'>You aren't logged in yet</div>
        <div class='text-sm text-muted-foreground'>
          Log in with AniList, Kitsu, MyAnimeList, or Simkl to see your profile and lists here.
        </div>
        <div>
          <Button href='/#/app/settings/accounts'>Go to Account Settings</Button>
        </div>
      </div>
    {/if}
  </div>
</div>
