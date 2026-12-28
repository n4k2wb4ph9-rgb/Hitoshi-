<script lang='ts'>
  import { Load } from '.'

  import type { HTMLAttributes } from 'svelte/elements'

  import { banner, cover, title, type Media } from '#lib/modules/anilist'
  import { fetchMediaArtwork } from '#lib/modules/tmdb'
  import { breakpoints } from '#lib/utils'

  export let media: Media

  type $$Props = HTMLAttributes<HTMLImageElement> & { media: Media }

  $: src = $breakpoints.md ? banner(media) : cover(media)
  $: isYoutube = src?.startsWith('https://i.ytimg.com/')
  let className: $$Props['class'] = ''
  export { className as class }

  // hq720 or maxresdefault is highest, but default so omitted
  const sizes = ['sddefault', 'hqdefault', 'mqdefault', 'default']
  let sizeAttempt = 0

  function verifyThumbnail (e: Event) {
    if (!isYoutube) return
    const img = e.target as HTMLImageElement
    if (img.naturalWidth === 120 && img.naturalHeight === 90) {
      img.src = `https://i.ytimg.com/vi/${media.trailer?.id}/${sizes[sizeAttempt++]}.jpg`
    }
  }

  $: id = media.id

  $: titles = [media.title?.english, media.title?.userPreferred, media.title?.romaji, media.title?.native, ...(media.synonyms ?? [])]
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)

</script>

{#await fetchMediaArtwork(id, titles, media.format, media.seasonYear ?? media.startDate?.year)}
  {#if src}
    <Load {src} alt={title(media)} class={className} on:load={verifyThumbnail} />
  {/if}
{:then artwork}
  {#if artwork.backdropUrl}
    <Load src={artwork.backdropUrl} alt={title(media)} class={className} />
  {:else if src}
    <Load {src} alt={title(media)} class={className} on:load={verifyThumbnail} />
  {/if}
{:catch}
  {#if src}
    <Load {src} alt={title(media)} class={className} on:load={verifyThumbnail} />
  {/if}
{/await}
