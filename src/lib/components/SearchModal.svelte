<script lang='ts'>
  import Play from '@lucide/svelte/icons/play'
  import { toast } from 'svelte-sonner'

  import { Button } from './ui/button'
  import { Banner } from './ui/img'
  import { Input } from './ui/input'
  import { Label } from './ui/label'

  import { searchStore } from '#lib'
  import * as Dialog from '#lib/components/ui/dialog'
  import { title } from '#lib/modules/anilist'
  import { server } from '#lib/modules/torrent'
  import { colors } from '#lib/utils'
  import { DEFAULT_SAMPLE_VIDEO } from '#lib/videoSource'
  import { goto } from '$app/navigation'

  $: open = !!$searchStore?.media

  let customUrl = ''

  function close (state = false) {
    if (!state) {
      open = false
      searchStore.set(undefined)
      customUrl = ''
    }
  }

  async function playDefault () {
    if (!$searchStore?.media) return
    const { media, episode } = $searchStore
    server.playEpisode(media, episode)
    close()
    await goto('/#/app/player')
  }

  async function playCustomUrl () {
    if (!$searchStore?.media) return
    const trimmed = customUrl.trim()
    if (!/^https?:\/\//i.test(trimmed)) {
      toast.error('Enter a valid http:// or https:// .m3u8 or .mp4 stream URL.')
      return
    }
    const { media, episode } = $searchStore
    server.playStreamUrl(trimmed, media, episode)
    close()
    await goto('/#/app/player')
  }

  $: ({ r, g, b } = colors($searchStore?.media.coverImage?.color ?? undefined))
</script>

<Dialog.Root bind:open onOpenChange={close} portal='#episodeListTarget'>
  <Dialog.Content class='bg-background max-w-xl w-[calc(100%-2rem)] p-0 overflow-hidden z-[100] gap-0 rounded-xl'>
    {#if $searchStore}
      <div class='relative h-32 overflow-hidden flex items-end'>
        <Banner media={$searchStore.media} class='object-cover size-full absolute inset-0 opacity-40' />
        <div class='absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent' />
        <div class='relative px-6 pb-4 w-full min-w-0'>
          <div class='text-2xl font-bold truncate'>{title($searchStore.media)}</div>
          <div class='text-xs text-muted-foreground'>Episode {$searchStore.episode}</div>
        </div>
      </div>

      <div class='p-6 space-y-5' style:--custom={$searchStore.media.coverImage?.color ?? '#fff'} style:--red={r} style:--green={g} style:--blue={b}>
        <div class='space-y-2'>
          <Label for='episode-number'>Episode</Label>
          <Input id='episode-number' type='number' inputmode='numeric' pattern='[0-9]*' min='1' max='65536' bind:value={$searchStore.episode} />
        </div>

        <Button on:click={playDefault} class='w-full font-bold bg-custom select:bg-custom-600 text-contrast gap-2'>
          <Play size={16} fill='currentColor' />
          Play with Default Source ({DEFAULT_SAMPLE_VIDEO.label})
        </Button>

        <form class='space-y-2 pt-2 border-t border-border' on:submit|preventDefault={playCustomUrl}>
          <Label for='custom-stream-url'>Or paste a direct stream URL (.m3u8 or .mp4)</Label>
          <div class='flex gap-2'>
            <Input
              id='custom-stream-url'
              type='url'
              inputmode='url'
              placeholder='https://example.com/stream.m3u8'
              bind:value={customUrl}
              class='flex-1 min-w-0'
            />
            <Button type='submit' variant='secondary'>Play</Button>
          </div>
          <p class='text-xs text-muted-foreground'>
            To resolve anime streams automatically, configure <code class='font-mono'>src/lib/videoSource.ts</code>.
          </p>
        </form>
      </div>
    {/if}
  </Dialog.Content>
</Dialog.Root>
