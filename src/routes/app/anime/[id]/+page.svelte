<script lang='ts'>
  import { SvelteFlowProvider } from '@xyflow/svelte'
  import { onDestroy, onMount, tick } from 'svelte'
  import '@xyflow/svelte/dist/style.css'

  import type { Media } from '#lib/modules/anilist'
  import type { ImagesResponse } from '#lib/modules/anizip/types'
  import type { SingleEpisode } from '#lib/modules/extensions'
  import type { PageData } from './$types'

  import { searchStore } from '#lib'
  import EntryEditor from '#lib/components/EntryEditor.svelte'
  import Anilist from '#lib/components/icons/Anilist.svelte'
  import MyAnimeList from '#lib/components/icons/MyAnimeList.svelte'
  import Recommendation from '#lib/components/ui/cards/recommendation.svelte'
  import * as Dialog from '#lib/components/ui/dialog'
  import { Threads } from '#lib/components/ui/forums'
  import { playEp } from '#lib/components/ui/player/mediahandler.svelte'
  import { Profile } from '#lib/components/ui/profile'
  import { Relations } from '#lib/components/ui/relations'
  import { Themes } from '#lib/components/ui/themes'
  import {
    client,
    cover,
    desc,
    episodes as getEpisodeCount,
    format as formatLabel,
    notes,
    relation as relationLabel,
    season as seasonLabel,
    status as statusLabel,
    title as getTitle
  } from '#lib/modules/anilist'
  import { minutes as trailerMinutesStore } from '#lib/modules/anilist/trailer'
  import { episodesCached } from '#lib/modules/anizip'
  import { authAggregator, fav, list, of as ofProgress, progress as progressStoreFn } from '#lib/modules/auth'
  import { makeEpisodeList } from '#lib/modules/extensions'
  import native from '#lib/modules/native'
  import { settings, SUPPORTS } from '#lib/modules/settings'
  import { isTmdbDebugEnabled } from '#lib/modules/tmdb'
  import { liveAnimeProgress } from '#lib/modules/watchProgress'
  import { since } from '#lib/utils'
  import { goto } from '$app/navigation'

  export let data: PageData

  $: anime = data.anime
  $: info = data.info
  $: eps = data.eps
  $: media = ($info.data?.Media ?? ($anime ? $anime.Media! : undefined)) as Media
  $: fullMedia = $info.data?.Media
  $: mediaId = media.id

  // Reset per-media transient UI state when navigating between anime entries
  let lastMediaId = 0
  let tmdbImages: ImagesResponse | null = null
  let showTmdbDebug = false
  let logoFailed = false
  let posterFailed = false
  let coverDialogOpen = false
  let trailerDialogOpen = false
  let entryEditorOpen = false
  let quickActionsOpen = false
  let downloadNotice = ''
  let downloadNoticeTimer: ReturnType<typeof setTimeout> | null = null

  let scrollEl: HTMLDivElement | undefined
  let shellEl: HTMLDivElement | undefined
  let heroLogoWrapEl: HTMLDivElement | undefined
  let synopsisTextEl: HTMLParagraphElement | undefined
  let episodesCarouselEl: HTMLDivElement | undefined
  let trailersCarouselEl: HTMLDivElement | undefined
  let sheetScrollEl: HTMLDivElement | undefined
  let sheetHeaderEl: HTMLElement | undefined
  let listPageScrollEl: HTMLDivElement | undefined
  let episodePageScrollEl: HTMLDivElement | undefined
  let epMenuEl: HTMLDivElement | undefined
  let trMenuEl: HTMLDivElement | undefined

  type FeaturePanel = 'relations' | 'threads' | 'themes' | 'recommendations'

  // Overlay & topbar states
  let moreSheetOpen = false
  let listKind: 'episodes' | 'trailers' | 'related' | 'cast' | null = null
  let featurePanel: FeaturePanel | null = null
  let relationsExpanded = false
  let detailEpisode: SingleEpisode | null = null
  let topbarVisible = false

  $: isScrollLocked = moreSheetOpen || listKind !== null || detailEpisode !== null || featurePanel !== null

  const featurePanelTitles: Record<FeaturePanel, string> = {
    relations: 'Relations',
    threads: 'Threads',
    themes: 'Themes',
    recommendations: 'Recommendations'
  }

  async function loadTmdbImages (id: number) {
    try {
      const res = await episodesCached(id)
      if (id === lastMediaId) tmdbImages = res
    } catch {
      if (id === lastMediaId) tmdbImages = null
    }
  }

  function resetForMedia (id: number) {
    if (id === lastMediaId) return
    lastMediaId = id
    tmdbImages = null
    logoFailed = false
    posterFailed = false
    quickActionsOpen = false
    moreSheetOpen = false
    listKind = null
    detailEpisode = null
    featurePanel = null
    closeEpisodeMenu()
    closeTrailerMenu()
    loadTmdbImages(id)
    if (scrollEl) scrollEl.scrollTop = 0
    topbarVisible = false
    tick().then(() => {
      syncMoreVisibility()
      updateTopbar()
    })
  }

  $: resetForMedia(mediaId)

  // Logo selection: loader-enriched TMDB logo (full URL from eps.logoUrl) first,
  // then page-local AniZip images fallback (file_path may be a bare TMDB path)
  $: loaderLogoUrl = !logoFailed ? (eps?.logoUrl ?? '') : ''
  $: pageLogoUrl = (() => {
    if (logoFailed || !tmdbImages?.logos?.length) return ''
    const sorted = [...tmdbImages.logos].sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0))
    const filePath = sorted.find(l => l.iso_639_1 === 'en')?.file_path ??
      sorted.find(l => l.iso_639_1 == null)?.file_path ??
      sorted[0]?.file_path ??
      ''
    if (!filePath) return ''
    return /^https?:\/\//i.test(filePath) ? filePath : `https://image.tmdb.org/t/p/w500${filePath.startsWith('/') ? filePath : `/${filePath}`}`
  })()
  $: logoUrl = loaderLogoUrl || pageLogoUrl

  $: posterUrl = !posterFailed ? (cover(media) ?? '') : ''
  $: displayTitle = getTitle(media)
  $: nativeTitle = media.title?.native ?? media.title?.romaji ?? ''
  $: romajiTitle = media.title?.romaji ?? media.title?.native ?? ''
  $: secondaryTitle = romajiTitle.toLowerCase().trim() === displayTitle.toLowerCase().trim() ? nativeTitle : romajiTitle

  // Auth & list stores
  const viewer = client.client.viewer
  $: listStore = list(media)
  $: progressStore = progressStoreFn(media)
  $: ofStore = ofProgress(media, eps)
  $: watchProgress = liveAnimeProgress(mediaId)
  $: episodeCount = getEpisodeCount(media, eps)
  $: episodeList = makeEpisodeList(media, eps)
  $: completed = $listStore === 'COMPLETED'
  $: rewatching = $listStore === 'REPEATING'
  $: currentProgress = completed ? episodeCount : ($progressStore ?? 0)
  $: nextPlayEpisode = completed ? 1 : ($progressStore ?? 0) + 1
  $: playLabel = completed ? 'Rewatch' : ($listStore === 'CURRENT' || $listStore === 'REPEATING' || $listStore === 'PAUSED') ? 'Continue' : 'Watch Now'
  $: isBookmarked = !!$listStore
  $: isFav = fav(media)
  $: spoilerGlobal = $settings.hideSpoilers && ['CURRENT', 'PLANNING'].includes($listStore ?? '')
  $: underPoweredSpoilerGlobal = spoilerGlobal && SUPPORTS.isUnderPowered

  // Follower entries (real AniList following list)
  $: followerEntries = ($viewer?.viewer?.id && $info.data?.following?.mediaList?.filter(e => e?.user?.id !== $viewer.viewer?.id)) || []

  // Trailer (real AniList single trailer + duration check)
  $: trailerId = media.trailer?.id ?? ''
  $: trailerSite = media.trailer?.site?.toLowerCase() ?? ''
  $: isYoutubeTrailer = !!trailerId && (!trailerSite || trailerSite === 'youtube')
  $: trailerMinutes = trailerMinutesStore(isYoutubeTrailer ? trailerId : undefined)
  $: trailerIsMedia = (episodeCount === 1 || !episodeCount) && !!media.duration && $trailerMinutes === media.duration
  $: trailers = (() => {
    if (!isYoutubeTrailer) return []
    return [{
      id: trailerId,
      title: trailerIsMedia ? `${displayTitle} (Full on YouTube)` : `${displayTitle} Trailer`,
      duration: $trailerMinutes > 0 ? `${$trailerMinutes}m` : '',
      imageUrl: fullMedia?.trailer?.thumbnail ?? `https://i.ytimg.com/vi/${trailerId}/hqdefault.jpg`,
      youtubeUrl: `https://www.youtube.com/watch?v=${trailerId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${trailerId}?autoplay=1&cc_lang_pref=ja&rel=0`
    }]
  })()

  // Related (real AniList relations edges)
  interface RelatedItem {
    id: number
    title: string
    subtitle: string
    isAnime: boolean
    posterUrl: string
  }
  $: relatedItems = (() => {
    const seen = new Set<number>()
    const out: RelatedItem[] = []
    for (const edge of media.relations?.edges ?? []) {
      const node = edge?.node
      if (!node || seen.has(node.id)) continue
      seen.add(node.id)
      out.push({
        id: node.id,
        title: node.title?.userPreferred ?? 'Untitled',
        subtitle: relationLabel(edge.relationType === 'SAME_UNIVERSE' ? 'OTHER' : (edge.relationType ?? null)),
        isAnime: node.type === 'ANIME',
        posterUrl: node.coverImage?.extraLarge ?? ''
      })
    }
    return out
  })()

  // Cast & crew (real AniList characters with Japanese VAs + staff)
  interface CastItem {
    key: string
    actor: string
    character: string
    photoUrl: string
    initials: string
  }
  function getInitials (name: string) {
    const parts = name.trim().split(/\s+/).filter(Boolean)
    const first = parts[0]
    const last = parts[parts.length - 1]
    if (!first) return ''
    if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase()
    return ((first[0] ?? '') + (last[0] ?? '')).toUpperCase()
  }
  $: castItems = (() => {
    const items: CastItem[] = []
    for (const edge of fullMedia?.characters?.edges ?? []) {
      const characterName = edge?.node?.name?.full ?? ''
      const va = edge?.voiceActors?.[0]
      const actorName = va?.name?.full ?? characterName
      if (!actorName) continue
      items.push({
        key: `c-${edge?.id ?? characterName}`,
        actor: actorName,
        character: va ? characterName : (edge?.role ? edge.role.charAt(0) + edge.role.slice(1).toLowerCase() : ''),
        photoUrl: va?.image?.large ?? edge?.node?.image?.large ?? '',
        initials: getInitials(actorName)
      })
    }
    for (const edge of fullMedia?.staff?.edges ?? []) {
      const staffName = edge?.node?.name?.full ?? ''
      if (!staffName) continue
      items.push({
        key: `s-${edge?.id ?? staffName}`,
        actor: staffName,
        character: edge?.role ?? '',
        photoUrl: edge?.node?.image?.large ?? '',
        initials: getInitials(staffName)
      })
    }
    return items
  })()

  // Real metadata lines (no fake ratings/badges/languages/copyright)
  $: shortFormat = (() => {
    switch (media.format) {
      case 'TV': return 'TV Show'
      case 'TV_SHORT': return 'TV Short'
      case 'MOVIE': return 'Movie'
      case 'SPECIAL': return 'Special'
      case 'OVA': return 'OVA'
      case 'ONA': return 'ONA'
      case 'MUSIC': return 'Music'
      default: return ''
    }
  })()

  $: topTypeChips = (() => {
    const chips: Array<{ label: string, action: () => void }> = []
    if (shortFormat && media.format) {
      chips.push({ label: shortFormat, action: () => goto('/#/app/search', { state: { search: { format: [media.format] } } }) })
    }
    for (const genre of (media.genres ?? []).slice(0, 2)) {
      if (!genre) continue
      chips.push({ label: genre, action: () => goto('/#/app/search', { state: { search: { genre: [genre] } } }) })
    }
    return chips
  })()

  $: releaseYear = media.startDate?.year ?? media.seasonYear ?? null
  $: runtimeLabel = media.duration ? `${media.duration}m` : ''
  $: yearRuntimeText = [releaseYear ? String(releaseYear) : '', runtimeLabel].filter(Boolean).join(' · ')
  $: synopsisText = desc(media)

  const SOURCE_MAP: Record<string, string> = {
    ORIGINAL: 'Original',
    MANGA: 'Manga',
    LIGHT_NOVEL: 'Light Novel',
    VISUAL_NOVEL: 'Visual Novel',
    VIDEO_GAME: 'Video Game',
    OTHER: 'Other',
    NOVEL: 'Novel',
    DOUJINSHI: 'Doujinshi',
    ANIME: 'Anime',
    WEB_NOVEL: 'Web Novel',
    LIVE_ACTION: 'Live Action',
    GAME: 'Game',
    COMIC: 'Comic',
    MULTIMEDIA_PROJECT: 'Multimedia Project',
    PICTURE_BOOK: 'Picture Book'
  }

  $: formattedStartDate = (() => {
    const sd = media.startDate
    if (!sd?.year) return ''
    if (sd.month && sd.day) {
      return new Date(sd.year, sd.month - 1, sd.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    }
    if (sd.month) {
      return new Date(sd.year, sd.month - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    }
    return String(sd.year)
  })()

  $: regionLabel = (() => {
    const code = typeof media.countryOfOrigin === 'string' ? media.countryOfOrigin : ''
    if (!code) return ''
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
    } catch {
      return code
    }
  })()

  $: studioNames = (media.studios?.nodes ?? []).map(s => s?.name).filter((n): n is string => !!n).join(', ')

  $: informationRows = (() => {
    const rows: Array<{ label: string, value: string }> = []
    if (studioNames) rows.push({ label: 'Studio', value: studioNames })
    if (formattedStartDate) rows.push({ label: 'Released', value: formattedStartDate })
    if (media.format) rows.push({ label: 'Format', value: formatLabel(media) })
    if (media.status) rows.push({ label: 'Status', value: statusLabel(media) })
    const s = seasonLabel(media)
    if (s) rows.push({ label: 'Season', value: s.charAt(0).toUpperCase() + s.slice(1) })
    if ($ofStore) rows.push({ label: 'Episodes', value: $ofStore })
    else if (episodeCount > 0) rows.push({ label: 'Episodes', value: String(episodeCount) })
    if (media.duration) rows.push({ label: 'Runtime', value: `${media.duration}m` })
    const sourceName = media.source ? SOURCE_MAP[media.source] : ''
    if (sourceName) rows.push({ label: 'Source', value: sourceName })
    if (regionLabel) rows.push({ label: 'Region of Origin', value: regionLabel })
    return rows
  })()

  // Sorted tags (exact existing sorting + spoiler/hentai gating)
  interface Tag {
    id: number
    name: string
    isMediaSpoiler: boolean | null
    isGeneralSpoiler: boolean | null
    rank: number | null
    isAdult: boolean | null
  }
  function sortTags (a?: Tag | null, b?: Tag | null) {
    if ((b?.rank ?? 0) > (a?.rank ?? 0)) return 1
    if ((b?.rank ?? 0) < (a?.rank ?? 0)) return -1
    return (a?.id ?? 0) - (b?.id ?? 0)
  }
  $: visibleTags = (media.tags ?? [])
    .filter((t): t is NonNullable<typeof t> => !!t && !(t.isAdult && !$settings.showHentai))
    .sort(sortTags)

  // Episode pagination inside full-screen All Episodes list page
  const EPISODES_PER_PAGE = 24
  let episodeListPage = 1
  $: totalEpisodePages = Math.max(1, Math.ceil(episodeList.length / EPISODES_PER_PAGE))
  $: pagedEpisodeList = episodeList.slice((episodeListPage - 1) * EPISODES_PER_PAGE, episodeListPage * EPISODES_PER_PAGE)

  // Helpers
  function formatEpisodeAirDate (ep: SingleEpisode) {
    const raw = ep.airingAt ?? (ep.airdate ? new Date(ep.airdate) : null)
    if (!raw || Number.isNaN(raw.getTime())) return ''
    return raw.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }
  function episodeDuration (ep: SingleEpisode) {
    const mins = ep.length ?? ep.runtime ?? media.duration
    return mins ? `${mins}m` : ''
  }
  function episodeIsWatched (epNumber: number) {
    return completed || currentProgress >= epNumber
  }
  function episodeHasSpoiler (epNumber: number) {
    return !episodeIsWatched(epNumber) && !completed && !rewatching && $settings.hideSpoilers
  }
  function getSafeHttpUrl (raw?: string | null) {
    if (!raw) return ''
    try {
      const parsed = new URL(raw.trim())
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : ''
    } catch {
      return ''
    }
  }
  function copyTextFallback (text: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).catch(() => {})
    }
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy') } catch {}
    document.body.removeChild(ta)
    return Promise.resolve()
  }

  // Primary Actions
  function playEpisode (epNumber: number) {
    $playEp(media, epNumber)
  }
  function shareShow () {
    const url = `https://hayase.watch/anime/${media.id}`
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      native.share({ title: `Watch on Hayase - ${displayTitle}`, text: synopsisText, url }).catch(() => {})
    } else {
      copyTextFallback(url)
    }
  }
  function handleBack () {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
    } else {
      goto('/#/app/home')
    }
  }
  async function toggleFavorite () {
    await authAggregator.toggleFav(media.id)
  }
  async function toggleBookmark () {
    if (!$listStore) {
      await authAggregator.entry({ id: media.id, status: 'PLANNING' })
    } else {
      await authAggregator.delete(media)
    }
  }
  function handleDownload () {
    if ($settings.backgroundDownloads) {
      searchStore.set({ media, episode: nextPlayEpisode, download: true })
      return
    }
    downloadNotice = 'Enable background downloads in Client > Downloads'
    if (downloadNoticeTimer) clearTimeout(downloadNoticeTimer)
    downloadNoticeTimer = setTimeout(() => { downloadNotice = '' }, 3200)
  }
  function openRelated (item: RelatedItem) {
    listKind = null
    if (item.isAnime) {
      goto(`/#/app/anime/${item.id}`)
    } else {
      native.openURL(`https://anilist.co/manga/${item.id}`)
    }
  }

  // Synopsis overflow
  let moreOverflowing = false
  function syncMoreVisibility () {
    if (!synopsisTextEl) return
    moreOverflowing = synopsisTextEl.scrollHeight > synopsisTextEl.clientHeight + 1
  }
  $: if (synopsisText && synopsisTextEl) {
    tick().then(syncMoreVisibility)
  }

  // Topbar hysteresis (tracked against our own scroll container)
  let topbarRaf: number | null = null
  const TOPBAR_SHOW_AT = 60
  const TOPBAR_HIDE_AT = 96

  function updateTopbar () {
    topbarRaf = null
    if (epMenuOpen && scrollEl && Math.abs(scrollEl.scrollTop - epMenuOpenedScrollY) > 6) {
      closeEpisodeMenu()
    }
    if (trMenuOpen && scrollEl && Math.abs(scrollEl.scrollTop - trMenuOpenedScrollY) > 6) {
      closeTrailerMenu()
    }
    if (isScrollLocked || !heroLogoWrapEl || !scrollEl) return
    const containerTop = scrollEl.getBoundingClientRect().top
    const bottom = heroLogoWrapEl.getBoundingClientRect().bottom - containerTop
    if (!topbarVisible && bottom <= TOPBAR_SHOW_AT) {
      topbarVisible = true
    } else if (topbarVisible && bottom >= TOPBAR_HIDE_AT) {
      topbarVisible = false
    }
  }

  function onScroll () {
    topbarRaf ??= requestAnimationFrame(updateTopbar)
  }

  function openMoreSheet () {
    moreSheetOpen = true
    if (sheetScrollEl) sheetScrollEl.scrollTop = 0
  }
  function closeMoreSheet () {
    moreSheetOpen = false
    sheetDragTransform = ''
    sheetDragging = false
  }
  function openListPage (kind: 'episodes' | 'trailers' | 'related' | 'cast') {
    if (kind === 'episodes') {
      episodeListPage = Math.max(1, Math.floor((!completed ? ($progressStore ?? 0) : 0) / EPISODES_PER_PAGE) + 1)
    }
    listKind = kind
    if (listPageScrollEl) listPageScrollEl.scrollTop = 0
  }
  function closeListPage () {
    listKind = null
  }
  function openFeaturePanel (kind: 'relations' | 'threads' | 'themes' | 'recommendations') {
    featurePanel = kind
  }
  function closeFeaturePanel () {
    featurePanel = null
    relationsExpanded = false
  }
  function openEpisodePage (ep: SingleEpisode) {
    detailEpisode = ep
    if (episodePageScrollEl) episodePageScrollEl.scrollTop = 0
  }
  function closeEpisodePage () {
    detailEpisode = null
  }
  function shareEpisode (ep: SingleEpisode) {
    const url = `https://hayase.watch/anime/${media.id}`
    const label = `${displayTitle} — Episode ${ep.episode}${ep.title?.en ? `: ${ep.title.en}` : ''}`
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      native.share({ title: label, url }).catch(() => {})
    } else {
      copyTextFallback(url)
    }
  }

  // Swipe-down to dismiss MORE sheet
  let sheetDragStartY: number | null = null
  let sheetDragDeltaY = 0
  let sheetDragging = false
  let sheetDragTransform = ''

  function onSheetTouchStart (e: TouchEvent) {
    if (!moreSheetOpen) return
    const target = e.target as HTMLElement | null
    if (target?.closest('.ad-sheet-close-btn')) return
    const fromHeader = !!sheetHeaderEl && sheetHeaderEl.contains(target)
    if (!fromHeader && sheetScrollEl && sheetScrollEl.scrollTop > 0) return
    sheetDragStartY = e.touches[0]?.clientY ?? null
    sheetDragDeltaY = 0
    sheetDragging = false
  }
  function onSheetTouchMove (e: TouchEvent) {
    if (sheetDragStartY === null || !moreSheetOpen) return
    const dy = (e.touches[0]?.clientY ?? sheetDragStartY) - sheetDragStartY
    if (dy > 0) {
      sheetDragging = true
      sheetDragDeltaY = dy
      if (e.cancelable) e.preventDefault()
      sheetDragTransform = `translateY(${dy}px)`
    } else if (sheetDragging) {
      sheetDragDeltaY = 0
      sheetDragTransform = 'translateY(0)'
    }
  }
  function onSheetTouchEnd () {
    if (sheetDragStartY === null) return
    const shouldClose = sheetDragging && sheetDragDeltaY > 90
    sheetDragStartY = null
    sheetDragging = false
    if (shouldClose) {
      closeMoreSheet()
    } else {
      sheetDragTransform = ''
    }
  }

  // Context Menu positioning (shared for Episode & Trailer ••• menus)
  function computeMenuPos (menuEl: HTMLElement | undefined, anchorBtn: HTMLElement, menuW: number) {
    const rect = anchorBtn.getBoundingClientRect()
    const menuH = menuEl?.offsetHeight || 136
    const margin = 12
    const gap = 8
    const shellRect = shellEl?.getBoundingClientRect()
    const minLeft = Math.max(margin, (shellRect?.left ?? 0) + margin)
    const maxLeft = Math.min(window.innerWidth - margin - menuW, (shellRect?.right ?? window.innerWidth) - margin - menuW)
    let left = rect.right - menuW
    if (left < minLeft) left = minLeft
    if (left > maxLeft) left = maxLeft
    const openAbove = rect.top > menuH + gap + 65
    let top = openAbove ? rect.top - menuH - gap : rect.bottom + gap
    if (top < margin) top = margin
    if (top + menuH > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - margin - menuH)
    }
    const originX = Math.max(12, Math.min(menuW - 12, rect.left + rect.width / 2 - left))
    const originY = openAbove ? menuH : 0
    return {
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      origin: `${Math.round(originX)}px ${Math.round(originY)}px`
    }
  }

  // Episode ••• popover menu
  let activeEpisode: SingleEpisode | null = null
  let activeEpisodeBtn: HTMLElement | null = null
  let epMenuOpen = false
  let epMenuClosing = false
  let epMenuPos = { left: '0px', top: '0px', origin: 'bottom right' }
  let epMenuOpenedScrollY = 0
  let epMenuTimer: ReturnType<typeof setTimeout> | null = null

  function toggleEpisodeMenu (ep: SingleEpisode, anchorBtn: HTMLElement) {
    if (epMenuOpen && activeEpisodeBtn === anchorBtn) {
      closeEpisodeMenu()
      return
    }
    if (trMenuOpen) closeTrailerMenu()
    if (epMenuTimer) { clearTimeout(epMenuTimer); epMenuTimer = null }
    activeEpisode = ep
    activeEpisodeBtn = anchorBtn
    epMenuClosing = false
    epMenuPos = computeMenuPos(epMenuEl, anchorBtn, 224)
    epMenuOpenedScrollY = scrollEl?.scrollTop ?? 0
    epMenuOpen = true
  }
  function closeEpisodeMenu () {
    if (!epMenuOpen) return
    epMenuOpen = false
    epMenuClosing = true
    if (epMenuTimer) clearTimeout(epMenuTimer)
    epMenuTimer = setTimeout(() => { epMenuClosing = false; epMenuTimer = null }, 190)
  }
  async function toggleEpisodeWatched (ep: SingleEpisode) {
    const watched = episodeIsWatched(ep.episode)
    const targetProgress = watched ? Math.max(0, ep.episode - 1) : ep.episode
    const targetStatus = !watched && episodeCount > 0 && targetProgress >= episodeCount ? 'COMPLETED' : 'CURRENT'
    closeEpisodeMenu()
    await authAggregator.entry({ id: media.id, status: targetStatus, progress: targetProgress })
  }

  // Trailer ••• popover menu
  interface TrailerItem {
    id: string
    title: string
    duration: string
    imageUrl: string
    youtubeUrl: string
    embedUrl: string
  }
  let activeTrailer: TrailerItem | null = null
  let activeTrailerBtn: HTMLElement | null = null
  let trMenuOpen = false
  let trMenuClosing = false
  let trMenuPos = { left: '0px', top: '0px', origin: 'bottom right' }
  let trMenuOpenedScrollY = 0
  let trMenuTimer: ReturnType<typeof setTimeout> | null = null

  function toggleTrailerMenu (tr: TrailerItem, anchorBtn: HTMLElement) {
    if (trMenuOpen && activeTrailerBtn === anchorBtn) {
      closeTrailerMenu()
      return
    }
    if (epMenuOpen) closeEpisodeMenu()
    if (trMenuTimer) { clearTimeout(trMenuTimer); trMenuTimer = null }
    activeTrailer = tr
    activeTrailerBtn = anchorBtn
    trMenuClosing = false
    trMenuPos = computeMenuPos(trMenuEl, anchorBtn, 204)
    trMenuOpenedScrollY = scrollEl?.scrollTop ?? 0
    trMenuOpen = true
  }
  function closeTrailerMenu () {
    if (!trMenuOpen) return
    trMenuOpen = false
    trMenuClosing = true
    if (trMenuTimer) clearTimeout(trMenuTimer)
    trMenuTimer = setTimeout(() => { trMenuClosing = false; trMenuTimer = null }, 190)
  }
  function shareTrailer (tr: TrailerItem) {
    const url = getSafeHttpUrl(tr.youtubeUrl)
    if (!url) return
    closeTrailerMenu()
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      native.share({ title: tr.title, url }).catch(() => {})
    } else {
      copyTextFallback(url)
    }
  }

  function handleKeydown (e: KeyboardEvent) {
    if (e.key !== 'Escape') return
    if (trMenuOpen) closeTrailerMenu()
    else if (epMenuOpen) closeEpisodeMenu()
    else if (detailEpisode) closeEpisodePage()
    else if (featurePanel) closeFeaturePanel()
    else if (moreSheetOpen) closeMoreSheet()
    else if (listKind) closeListPage()
  }

  function handleResize () {
    if (epMenuOpen) closeEpisodeMenu()
    if (trMenuOpen) closeTrailerMenu()
    syncMoreVisibility()
    topbarRaf ??= requestAnimationFrame(updateTopbar)
  }

  onMount(() => {
    showTmdbDebug = isTmdbDebugEnabled()
    syncMoreVisibility()
    updateTopbar()
    window.addEventListener('resize', handleResize)
    window.addEventListener('keydown', handleKeydown)
  })

  onDestroy(() => {
    window.removeEventListener('resize', handleResize)
    window.removeEventListener('keydown', handleKeydown)
    if (topbarRaf !== null) cancelAnimationFrame(topbarRaf)
    if (epMenuTimer) clearTimeout(epMenuTimer)
    if (trMenuTimer) clearTimeout(trMenuTimer)
    if (downloadNoticeTimer) clearTimeout(downloadNoticeTimer)
  })
</script>

<svelte:head>
  <title>{displayTitle}</title>
</svelte:head>

<div class='ad-root' class:is-locked={isScrollLocked} bind:this={scrollEl} onscroll={onScroll}>
  <div class='ad-shell' bind:this={shellEl}>
    <!-- Sticky top bar on scroll + persistent nav buttons -->
    <div class='ad-chrome-layer'>
      <header class='ad-topbar' class:is-visible={topbarVisible} aria-hidden={!topbarVisible}>
        <div class='ad-topbar-logo-slot'>
          {#if logoUrl}
            <img class='ad-topbar-logo-img' src={logoUrl} alt={displayTitle} onerror={() => { logoFailed = true }} />
          {:else}
            <span class='ad-topbar-logo-text'>{displayTitle}</span>
          {/if}
        </div>
      </header>

      <button type='button' class='ad-nav-circle ad-nav-circle--back' aria-label='Back' onclick={handleBack}>
        <svg width='21' height='21' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.9' stroke-linecap='round' stroke-linejoin='round' style='transform: translateX(-1px);' aria-hidden='true'>
          <polyline points='15 18 9 12 15 6' />
        </svg>
      </button>

      <button type='button' class='ad-nav-circle ad-nav-circle--share' aria-label='Share' onclick={shareShow}>
        <svg width='21' height='21' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
          <path d='M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7' />
          <polyline points='16 6 12 2 8 6' />
          <line x1='12' y1='2' x2='12' y2='15' />
        </svg>
      </button>
    </div>

    <main>
      <!-- 1. Full-screen Hero -->
      <section class='ad-hero' aria-label='Show overview'>
        <button type='button' class='ad-hero-media' aria-label='View full cover art' onclick={() => { if (posterUrl) coverDialogOpen = true }}>
          {#if posterUrl}
            <img class='ad-hero-poster-img' src={posterUrl} alt={displayTitle} onerror={() => { posterFailed = true }} />
          {:else}
            <div class='ad-hero-poster-placeholder' aria-hidden='true' />
          {/if}
        </button>
        <div class='ad-hero-blur' aria-hidden='true' />
        <div class='ad-hero-fade' aria-hidden='true' />

        <div class='ad-hero-content'>
          <div class='ad-hero-logo-wrap' bind:this={heroLogoWrapEl}>
            {#if logoUrl}
              <img class='ad-hero-logo-img' src={logoUrl} alt={displayTitle} onerror={() => { logoFailed = true }} />
            {:else}
              <h1 class='ad-hero-title-text'>{displayTitle}</h1>
            {/if}
          </div>
          {#if showTmdbDebug}
            <div class='ad-tmdb-debug'>
              tmdb | key: {eps?.tmdbDebug?.hasApiKey ? 'yes' : 'no'} | anilist: {mediaId} | tmdbId: {eps?.tmdbDebug?.tmdbId ?? 'NONE'} ({eps?.tmdbDebug?.source ?? 'NONE'}) | seasons: {(eps?.tmdbDebug?.seasonsFetched ?? []).join(',') || '-'} | matched: {eps?.tmdbDebug?.episodesMatched ?? 0}/{eps?.tmdbDebug?.episodesTotal ?? 0} | logos: {eps?.tmdbDebug?.logoCount ?? 0}{#if eps?.tmdbDebug?.error} | error: {eps.tmdbDebug.error}{/if}{#if $info?.error} | AniList: {$info.error.message}{/if}
            </div>
          {/if}
        </div>
      </section>

      <!-- Below the hero -->
      <div class='ad-content-sections'>
        {#if topTypeChips.length > 0}
          <p class='ad-type-line'>
            {#each topTypeChips as chip, i (chip.label)}
              {#if i > 0}<span class='ad-type-sep' aria-hidden='true'>·</span>{/if}<button type='button' class='ad-type-chip' onclick={chip.action}>{chip.label}</button>
            {/each}
          </p>
        {/if}

        <!-- 2. Watch Now + Add button -->
        <div class='ad-watch-row'>
          <button type='button' class='ad-btn-watch' onclick={() => playEpisode(nextPlayEpisode)}>
            <svg width='11' height='11' viewBox='0 0 14 14' fill='currentColor' aria-hidden='true'>
              <polygon points='2.5,1.5 12.5,7 2.5,12.5' />
            </svg>
            <span>{playLabel}</span>
          </button>
          <button
            type='button'
            class='ad-btn-watchlist'
            class:is-open={quickActionsOpen}
            aria-label={quickActionsOpen ? 'Close actions' : 'More actions'}
            aria-expanded={quickActionsOpen}
            aria-controls='ad-quick-actions-collapse'
            onclick={() => { quickActionsOpen = !quickActionsOpen }}
          >
            <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
              <line x1='12' y1='5' x2='12' y2='19' />
              <line x1='5' y1='12' x2='19' y2='12' />
            </svg>
          </button>
        </div>

        <!-- Expandable quick-actions drawer (preserves Relations, Threads, Themes, Recommendations + Edit List, Favorite, Bookmark, Download) -->
        <div class='ad-quick-actions-collapse' id='ad-quick-actions-collapse' class:is-open={quickActionsOpen} aria-hidden={!quickActionsOpen}>
          <div class='ad-quick-actions-inner'>
            <div class='ad-quick-actions-row' role='group' aria-label='Quick actions'>
              <button type='button' class='ad-quick-action-btn' class:is-active={featurePanel === 'relations'} tabindex={quickActionsOpen ? 0 : -1} onclick={() => openFeaturePanel('relations')}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'>
                    <path d='M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.2 4.72' />
                    <path d='M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07l1.62-1.62' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>Relations</span>
              </button>

              <button type='button' class='ad-quick-action-btn' class:is-active={featurePanel === 'threads'} tabindex={quickActionsOpen ? 0 : -1} onclick={() => openFeaturePanel('threads')}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'>
                    <path d='M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>Threads</span>
              </button>

              <button type='button' class='ad-quick-action-btn' class:is-active={featurePanel === 'themes'} tabindex={quickActionsOpen ? 0 : -1} onclick={() => openFeaturePanel('themes')}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'>
                    <path d='M9 18V5l12-2v13' />
                    <circle cx='6' cy='18' r='3' />
                    <circle cx='18' cy='16' r='3' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>Themes</span>
              </button>

              <button type='button' class='ad-quick-action-btn' class:is-active={featurePanel === 'recommendations'} tabindex={quickActionsOpen ? 0 : -1} onclick={() => openFeaturePanel('recommendations')}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'>
                    <polygon points='12 2.5 14.9 8.4 21.5 9.3 16.7 14 17.8 20.5 12 17.4 6.2 20.5 7.3 14 2.5 9.3 9.1 8.4 12 2.5' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>Recommendations</span>
              </button>
            </div>

            <div class='ad-quick-actions-row ad-quick-actions-row--secondary' role='group' aria-label='Library actions'>
              <button type='button' class='ad-quick-action-btn' tabindex={quickActionsOpen ? 0 : -1} onclick={() => { entryEditorOpen = true }}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='23' height='23' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'>
                    <path d='M12 20h9' />
                    <path d='M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>Edit List</span>
              </button>

              <button type='button' class='ad-quick-action-btn' class:is-active={isFav} aria-pressed={isFav} tabindex={quickActionsOpen ? 0 : -1} onclick={toggleFavorite}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='23' height='23' viewBox='0 0 24 24' fill={isFav ? 'currentColor' : 'none'} stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'>
                    <path d='M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>{isFav ? 'Favorited' : 'Favorite'}</span>
              </button>

              <button type='button' class='ad-quick-action-btn' class:is-active={isBookmarked} aria-pressed={isBookmarked} tabindex={quickActionsOpen ? 0 : -1} onclick={toggleBookmark}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='23' height='23' viewBox='0 0 24 24' fill={isBookmarked ? 'currentColor' : 'none'} stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'>
                    <path d='M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>{isBookmarked ? 'Saved' : 'Bookmark'}</span>
              </button>

              <button type='button' class='ad-quick-action-btn' class:is-dim={!$settings.backgroundDownloads} tabindex={quickActionsOpen ? 0 : -1} onclick={handleDownload}>
                <span class='ad-quick-action-circle' aria-hidden='true'>
                  <svg width='23' height='23' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'>
                    <path d='M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' />
                    <polyline points='7 10 12 15 17 10' />
                    <line x1='12' y1='15' x2='12' y2='3' />
                  </svg>
                </span>
                <span class='ad-quick-action-label'>Download</span>
              </button>
            </div>
            {#if downloadNotice}
              <p class='ad-download-notice'>{downloadNotice}</p>
            {/if}
          </div>
        </div>

        <!-- Real Meta Row (only real data — hides unavailable age rating/HD/SDH badges) -->
        {#if yearRuntimeText || (media.weightedScore && !underPoweredSpoilerGlobal) || media.isAdult}
          <div class='ad-meta-row'>
            {#if yearRuntimeText}
              <span>{yearRuntimeText}</span>
            {/if}
            {#if media.weightedScore && !underPoweredSpoilerGlobal}
              <button
                type='button'
                class='ad-meta-age ad-meta-score-btn'
                onclick={() => goto('/#/app/search', { state: { search: { sort: ['SCORE_DESC'] } } })}
              >
                <span class='ad-score-blur' class:is-blurred={spoilerGlobal}>
                  {spoilerGlobal ? '50' : media.weightedScore}%
                </span>
              </button>
            {/if}
            {#if media.isAdult}
              <span class='ad-meta-badges'>
                <span class='ad-meta-badge ad-meta-badge--outlined'>18+</span>
              </span>
            {/if}
          </div>
        {/if}

        <!-- Synopsis + MORE pill -->
        {#if synopsisText}
          <div class='ad-synopsis-wrap is-collapsed'>
            <p class='ad-synopsis-text' bind:this={synopsisTextEl}>{synopsisText}</p>
            <div class='ad-synopsis-more-overlay' class:is-hidden={!moreOverflowing}>
              <button type='button' class='ad-btn-more' aria-expanded={moreSheetOpen} onclick={openMoreSheet}>MORE</button>
            </div>
          </div>
        {/if}

        <!-- Episodes Carousel -->
        {#if episodeList.length > 0}
          <section class='ad-section-block' aria-labelledby='ad-episodes-heading'>
            <button type='button' class='ad-section-heading-btn' id='ad-episodes-heading' onclick={() => openListPage('episodes')}>
              <span>Episodes</span>
              <svg width='17' height='17' viewBox='0 0 24 24' fill='none' stroke='rgba(255, 255, 255, 0.45)' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
                <polyline points='9 18 15 12 9 6' />
              </svg>
            </button>
            <div class='ad-carousel' role='list' bind:this={episodesCarouselEl} onscroll={() => { if (epMenuOpen) closeEpisodeMenu() }}>
              {#each episodeList as ep (ep.episode)}
                {@const watched = episodeIsWatched(ep.episode)}
                {@const target = !completed && currentProgress + 1 === ep.episode}
                {@const epSpoiler = episodeHasSpoiler(ep.episode)}
                {@const epUnderPowered = epSpoiler && SUPPORTS.isUnderPowered}
                {@const durText = episodeDuration(ep)}
                <article class='ad-episode-card' class:is-target={target} class:is-filler={ep.filler} role='listitem'>
                  {#if ep.image && !epUnderPowered}
                    <img class='ad-episode-media-img' class:is-blurred={epSpoiler} src={ep.image} alt='Episode {ep.episode}: {ep.title?.en ?? `Episode ${ep.episode}`}' loading='lazy' decoding='async' />
                  {:else}
                    <div class='ad-episode-media-placeholder' aria-hidden='true' />
                  {/if}
                  <div class='ad-episode-blur' aria-hidden='true' />
                  <div class='ad-episode-scrim' aria-hidden='true' />

                  <button
                    type='button'
                    class='ad-card-play-overlay'
                    aria-label='Play Episode {ep.episode}: {ep.title?.en ?? `Episode ${ep.episode}`}'
                    onclick={() => playEpisode(ep.episode)}
                  />

                  <div class='ad-episode-body'>
                    <div class='ad-episode-kicker-row'>
                      <span class='ad-episode-kicker'>EPISODE {ep.episode}</span>
                      {#if ep.filler}
                        <span class='ad-episode-filler-tag'>FILLER</span>
                      {/if}
                    </div>
                    <h3 class='ad-episode-title'>{ep.title?.en ?? `Episode ${ep.episode}`}</h3>
                    {#if epUnderPowered}
                      <div class='ad-episode-desc ad-episode-desc--hidden'>Hidden to avoid spoilers</div>
                    {:else if ep.summary}
                      <p class='ad-episode-desc' class:is-blurred={epSpoiler}>{notes(ep.summary)}</p>
                    {/if}

                    {#if watched}
                      <div class='ad-ep-progress-track'><div class='ad-ep-progress-fill' style='width: 100%;' /></div>
                    {:else if $watchProgress?.episode === ep.episode}
                      <div class='ad-ep-progress-track'><div class='ad-ep-progress-fill' style='width: {Math.min(100, Math.max(0, $watchProgress.progress))}%;' /></div>
                    {/if}

                    <div class='ad-episode-footer'>
                      <span class='ad-episode-duration'>{durText}</span>
                      <button
                        type='button'
                        class='ad-episode-more-btn'
                        aria-label='More options for Episode {ep.episode}'
                        aria-haspopup='menu'
                        aria-expanded={epMenuOpen && activeEpisode?.episode === ep.episode}
                        onclick={(e) => { e.stopPropagation(); toggleEpisodeMenu(ep, e.currentTarget) }}
                      >
                        <svg width='16' height='16' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
                          <circle cx='5' cy='12' r='2' />
                          <circle cx='12' cy='12' r='2' />
                          <circle cx='19' cy='12' r='2' />
                        </svg>
                      </button>
                    </div>
                  </div>
                </article>
              {/each}
            </div>
          </section>
        {/if}

        <!-- Trailers Carousel (only when real trailer exists) -->
        {#if trailers.length > 0}
          <section class='ad-section-block' aria-labelledby='ad-trailers-heading'>
            <button type='button' class='ad-section-heading-btn' id='ad-trailers-heading' onclick={() => openListPage('trailers')}>
              <span>Trailers</span>
              <svg width='17' height='17' viewBox='0 0 24 24' fill='none' stroke='rgba(255, 255, 255, 0.45)' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
                <polyline points='9 18 15 12 9 6' />
              </svg>
            </button>
            <div class='ad-carousel' role='list' bind:this={trailersCarouselEl} onscroll={() => { if (trMenuOpen) closeTrailerMenu() }}>
              {#each trailers as tr (tr.id)}
                <article class='ad-trailer-card' role='listitem'>
                  <img class='ad-trailer-media-img' src={tr.imageUrl} alt={tr.title} loading='lazy' decoding='async' />
                  <div class='ad-trailer-blur' aria-hidden='true' />
                  <div class='ad-trailer-scrim' aria-hidden='true' />

                  <button
                    type='button'
                    class='ad-card-play-overlay'
                    aria-label='Play trailer: {tr.title}'
                    onclick={() => { trailerDialogOpen = true }}
                  />

                  <div class='ad-trailer-body'>
                    <h3 class='ad-trailer-title'>{tr.title}</h3>
                    <div class='ad-trailer-footer'>
                      <span class='ad-trailer-meta-left'>
                        <span class='ad-trailer-arrow-badge' aria-hidden='true'>
                          <svg width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'>
                            <line x1='7' y1='17' x2='17' y2='7' />
                            <polyline points='8 7 17 7 17 16' />
                          </svg>
                        </span>
                        {#if tr.duration}
                          <span class='ad-trailer-duration'>{tr.duration}</span>
                        {/if}
                      </span>
                      <button
                        type='button'
                        class='ad-trailer-more-btn'
                        aria-label='More options for {tr.title}'
                        aria-haspopup='menu'
                        aria-expanded={trMenuOpen && activeTrailer?.id === tr.id}
                        onclick={(e) => { e.stopPropagation(); toggleTrailerMenu(tr, e.currentTarget) }}
                      >
                        <svg width='16' height='16' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
                          <circle cx='5' cy='12' r='2' />
                          <circle cx='12' cy='12' r='2' />
                          <circle cx='19' cy='12' r='2' />
                        </svg>
                      </button>
                    </div>
                  </div>
                </article>
              {/each}
            </div>
          </section>
        {/if}

        <!-- Related Carousel (real AniList relations) -->
        {#if relatedItems.length > 0}
          <section class='ad-section-block' aria-labelledby='ad-related-heading'>
            <button type='button' class='ad-section-heading-btn' id='ad-related-heading' onclick={() => openListPage('related')}>
              <span>Related</span>
              <svg width='17' height='17' viewBox='0 0 24 24' fill='none' stroke='rgba(255, 255, 255, 0.45)' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
                <polyline points='9 18 15 12 9 6' />
              </svg>
            </button>
            <div class='ad-carousel' role='list'>
              {#each relatedItems as item (item.id)}
                <button type='button' class='ad-related-item' role='listitem' aria-label={item.title} onclick={() => openRelated(item)}>
                  <div class='ad-related-poster-wrap'>
                    {#if item.posterUrl}
                      <img class='ad-related-poster-img' src={item.posterUrl} alt={item.title} loading='lazy' decoding='async' />
                    {:else}
                      <div class='ad-related-poster-placeholder' aria-hidden='true' />
                    {/if}
                  </div>
                  <span class='ad-related-title'>{item.title}</span>
                  <span class='ad-related-subtitle'>{item.subtitle}</span>
                </button>
              {/each}
            </div>
          </section>
        {/if}

        <!-- Cast & crew Carousel (real AniList characters & staff) -->
        {#if castItems.length > 0}
          <section class='ad-section-block' aria-labelledby='ad-cast-heading'>
            <button type='button' class='ad-section-heading-btn' id='ad-cast-heading' onclick={() => openListPage('cast')}>
              <span>Cast &amp; crew</span>
              <svg width='17' height='17' viewBox='0 0 24 24' fill='none' stroke='rgba(255, 255, 255, 0.45)' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
                <polyline points='9 18 15 12 9 6' />
              </svg>
            </button>
            <div class='ad-carousel ad-cast-carousel' role='list'>
              {#each castItems as person (person.key)}
                <div class='ad-cast-item' role='listitem'>
                  <div class='ad-cast-photo-wrap'>
                    {#if person.photoUrl}
                      <img class='ad-cast-photo-img' src={person.photoUrl} alt={person.actor} loading='lazy' decoding='async' />
                    {:else}
                      <span class='ad-cast-initials'>{person.initials}</span>
                    {/if}
                  </div>
                  <span class='ad-cast-actor'>{person.actor}</span>
                  {#if person.character}
                    <span class='ad-cast-character'>{person.character}</span>
                  {/if}
                </div>
              {/each}
            </div>
          </section>
        {/if}

        <!-- Bottom Details (Real Information, Genres & Tags, Following, External Links — hides unavailable Copyright/Languages/Accessibility) -->
        <div class='ad-bottom-fade' aria-hidden='true' />
        <div class='ad-bottom-details'>
          {#if informationRows.length > 0}
            <section class='ad-info-section'>
              <h2 class='ad-info-heading'>Information</h2>
              <div class='ad-info-list'>
                {#each informationRows as entry (entry.label)}
                  <div class='ad-info-item'>
                    <span class='ad-info-label'>{entry.label}</span>
                    <span class='ad-info-value'>{entry.value}</span>
                  </div>
                {/each}
              </div>
            </section>
          {/if}

          {#if (media.genres?.length ?? 0) > 0 || visibleTags.length > 0}
            <section class='ad-info-section'>
              <h2 class='ad-info-heading'>Genres &amp; Tags</h2>
              <div class='ad-chips-wrap'>
                {#each media.genres ?? [] as genre (genre)}
                  {#if genre}
                    <button type='button' class='ad-chip' onclick={() => goto('/#/app/search', { state: { search: { genre: [genre] } } })}>{genre}</button>
                  {/if}
                {/each}
                {#each visibleTags as tag (tag.id ?? tag.name)}
                  {@const tagSpoiler = !!tag.isMediaSpoiler || !!tag.isGeneralSpoiler}
                  {@const tagUnderPowered = tagSpoiler && SUPPORTS.isUnderPowered}
                  <button
                    type='button'
                    class='ad-chip ad-chip--tag'
                    onclick={() => goto('/#/app/search', { state: { search: { tag: [tag.name] } } })}
                  >
                    <span class:is-tag-blurred={tagSpoiler && !tagUnderPowered} class:is-tag-hidden={tagUnderPowered}>{tag.name}</span>
                  </button>
                {/each}
              </div>
            </section>
          {/if}

          {#if followerEntries.length > 0}
            <section class='ad-info-section'>
              <h2 class='ad-info-heading'>Following</h2>
              <div class='ad-followers-row'>
                {#each followerEntries as followerEntry, i (followerEntry?.user?.id ?? i)}
                  {#if followerEntry?.user}
                    <Profile user={followerEntry.user} />
                  {/if}
                {/each}
              </div>
            </section>
          {/if}

          <section class='ad-info-section'>
            <h2 class='ad-info-heading'>Links</h2>
            <div class='ad-links-row'>
              <button type='button' class='ad-ext-link' onclick={() => native.openURL(`https://anilist.co/anime/${media.id}`)}>
                <Anilist class='size-4' />
                <span>AniList</span>
              </button>
              {#if media.idMal}
                <button type='button' class='ad-ext-link' onclick={() => native.openURL(`https://myanimelist.net/anime/${media.idMal}`)}>
                  <MyAnimeList class='size-4 flex-center' />
                  <span>MyAnimeList</span>
                </button>
              {/if}
            </div>
          </section>
        </div>
      </div>
    </main>
  </div>

  <!-- 1. MORE Bottom Sheet -->
  <div class='ad-sheet-backdrop' class:is-open={moreSheetOpen} aria-hidden={!moreSheetOpen} onclick={closeMoreSheet} />
  <div
    class='ad-more-sheet'
    class:is-open={moreSheetOpen}
    class:is-dragging={sheetDragging}
    style:transform={sheetDragging ? sheetDragTransform : ''}
    role='dialog'
    aria-modal='true'
    aria-labelledby='ad-sheet-title'
    aria-hidden={!moreSheetOpen}
  >
    <header
      class='ad-sheet-header'
      bind:this={sheetHeaderEl}
      ontouchstart={onSheetTouchStart}
      ontouchmove={onSheetTouchMove}
      ontouchend={onSheetTouchEnd}
      ontouchcancel={onSheetTouchEnd}
    >
      <h2 class='ad-sheet-title' id='ad-sheet-title'>{displayTitle}</h2>
      {#if secondaryTitle && secondaryTitle !== displayTitle}
        <p class='ad-sheet-subtitle'>{secondaryTitle}</p>
      {:else if shortFormat}
        <p class='ad-sheet-subtitle'>{shortFormat}</p>
      {/if}
      <button type='button' class='ad-sheet-close-btn' aria-label='Close' onclick={closeMoreSheet}>
        <svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
          <line x1='18' y1='6' x2='6' y2='18' />
          <line x1='6' y1='6' x2='18' y2='18' />
        </svg>
      </button>
    </header>
    <div
      class='ad-sheet-scroll'
      bind:this={sheetScrollEl}
      ontouchstart={onSheetTouchStart}
      ontouchmove={onSheetTouchMove}
      ontouchend={onSheetTouchEnd}
      ontouchcancel={onSheetTouchEnd}
    >
      <p class='ad-sheet-synopsis'>{synopsisText}</p>
      {#if yearRuntimeText || (media.weightedScore && !underPoweredSpoilerGlobal) || media.isAdult}
        <div class='ad-sheet-meta-row'>
          {#if yearRuntimeText}
            <span>{yearRuntimeText}</span>
          {/if}
          {#if media.weightedScore && !underPoweredSpoilerGlobal}
            <span class='ad-meta-age'>
              <span class:is-blurred={spoilerGlobal}>{spoilerGlobal ? '50' : media.weightedScore}%</span>
            </span>
          {/if}
          {#if media.isAdult}
            <span class='ad-meta-badges'>
              <span class='ad-meta-badge ad-meta-badge--outlined'>18+</span>
            </span>
          {/if}
        </div>
      {/if}
      {#if informationRows.length > 0}
        <div class='ad-sheet-details'>
          <section class='ad-info-section'>
            <h2 class='ad-info-heading'>Information</h2>
            <div class='ad-info-list'>
              {#each informationRows as entry (entry.label)}
                <div class='ad-info-item'>
                  <span class='ad-info-label'>{entry.label}</span>
                  <span class='ad-info-value'>{entry.value}</span>
                </div>
              {/each}
            </div>
          </section>
        </div>
      {/if}
    </div>
  </div>

  <!-- 2. Full-screen slide-in List Page (Episodes / Trailers / Related / Cast & Crew) -->
  <section class='ad-list-page' class:is-open={listKind !== null} role='dialog' aria-modal='true' aria-labelledby='ad-list-page-title' aria-hidden={listKind === null}>
    <header class='ad-list-page-header'>
      <div class='ad-list-page-header-inner'>
        <button type='button' class='ad-list-page-back' aria-label='Back' onclick={closeListPage}>
          <svg width='21' height='21' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.9' stroke-linecap='round' stroke-linejoin='round' style='transform: translateX(-1px);' aria-hidden='true'>
            <polyline points='15 18 9 12 15 6' />
          </svg>
        </button>
        <h2 class='ad-list-page-title' id='ad-list-page-title'>
          {#if listKind === 'episodes'}Episodes
          {:else if listKind === 'trailers'}Trailers
          {:else if listKind === 'related'}Related
          {:else if listKind === 'cast'}Cast &amp; Crew
          {/if}
        </h2>
      </div>
    </header>
    <div class='ad-list-page-scroll' role='list' bind:this={listPageScrollEl}>
      {#if listKind === 'episodes'}
        {#each pagedEpisodeList as ep (ep.episode)}
          {@const epSpoiler = episodeHasSpoiler(ep.episode)}
          {@const epUnderPowered = epSpoiler && SUPPORTS.isUnderPowered}
          <div class='ad-list-row ad-list-row--trailer' role='listitem'>
            <button type='button' class='ad-list-row-hit' onclick={() => { closeListPage(); openEpisodePage(ep) }}>
              <div class='ad-list-thumb'>
                {#if ep.image && !epUnderPowered}
                  <img class='ad-list-media-img' class:is-blurred={epSpoiler} src={ep.image} alt='Episode {ep.episode}' loading='lazy' decoding='async' />
                {:else}
                  <span class='ad-list-media-ph' aria-hidden='true' />
                {/if}
              </div>
              <div class='ad-list-row-text'>
                <p class='ad-list-item-title'>{ep.episode}. {ep.title?.en ?? `Episode ${ep.episode}`}</p>
                <p class='ad-list-item-sub'>
                  {[episodeDuration(ep), episodeIsWatched(ep.episode) ? 'Watched' : '', ep.filler ? 'Filler' : ''].filter(Boolean).join(' · ')}
                </p>
              </div>
            </button>
            <button type='button' class='ad-list-more-btn' aria-label='More options for Episode {ep.episode}' onclick={(e) => { e.stopPropagation(); toggleEpisodeMenu(ep, e.currentTarget) }}>
              <svg width='18' height='18' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
                <circle cx='5' cy='12' r='2' />
                <circle cx='12' cy='12' r='2' />
                <circle cx='19' cy='12' r='2' />
              </svg>
            </button>
          </div>
        {/each}
        {#if totalEpisodePages > 1}
          <div class='ad-list-pagination'>
            <button type='button' class='ad-page-btn' disabled={episodeListPage <= 1} onclick={() => { episodeListPage -= 1; if (listPageScrollEl) listPageScrollEl.scrollTop = 0 }}>Prev</button>
            <span class='ad-page-info'>Page {episodeListPage} / {totalEpisodePages}</span>
            <button type='button' class='ad-page-btn' disabled={episodeListPage >= totalEpisodePages} onclick={() => { episodeListPage += 1; if (listPageScrollEl) listPageScrollEl.scrollTop = 0 }}>Next</button>
          </div>
        {/if}
      {:else if listKind === 'trailers'}
        {#each trailers as tr (tr.id)}
          <div class='ad-list-row ad-list-row--trailer' role='listitem'>
            <button type='button' class='ad-list-row-hit' onclick={() => { trailerDialogOpen = true }}>
              <div class='ad-list-thumb'>
                <img class='ad-list-media-img' src={tr.imageUrl} alt={tr.title} loading='lazy' decoding='async' />
              </div>
              <div class='ad-list-row-text'>
                <p class='ad-list-item-title'>{tr.title}</p>
                {#if tr.duration}
                  <p class='ad-list-item-sub'>{tr.duration}</p>
                {/if}
              </div>
            </button>
            <button type='button' class='ad-list-more-btn' aria-label='More options for {tr.title}' onclick={(e) => { e.stopPropagation(); toggleTrailerMenu(tr, e.currentTarget) }}>
              <svg width='18' height='18' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
                <circle cx='5' cy='12' r='2' />
                <circle cx='12' cy='12' r='2' />
                <circle cx='19' cy='12' r='2' />
              </svg>
            </button>
          </div>
        {/each}
      {:else if listKind === 'related'}
        {#each relatedItems as item (item.id)}
          <button type='button' class='ad-list-row ad-list-row--related' role='listitem' onclick={() => openRelated(item)}>
            <div class='ad-list-poster'>
              {#if item.posterUrl}
                <img class='ad-list-media-img' src={item.posterUrl} alt={item.title} loading='lazy' decoding='async' />
              {:else}
                <span class='ad-list-media-ph' aria-hidden='true' />
              {/if}
            </div>
            <div class='ad-list-row-text'>
              <p class='ad-list-item-title'>{item.title}</p>
              <p class='ad-list-item-sub'>{item.subtitle}</p>
            </div>
          </button>
        {/each}
      {:else if listKind === 'cast'}
        {#each castItems as person (person.key)}
          <div class='ad-list-row ad-list-row--cast' role='listitem'>
            <div class='ad-list-avatar'>
              {#if person.photoUrl}
                <img class='ad-list-media-img' src={person.photoUrl} alt={person.actor} loading='lazy' decoding='async' />
              {:else}
                <span class='ad-list-avatar-initials'>{person.initials}</span>
              {/if}
            </div>
            <div class='ad-list-row-text'>
              <p class='ad-list-item-title'>{person.actor}</p>
              {#if person.character}
                <p class='ad-list-item-sub'>{person.character}</p>
              {/if}
            </div>
          </div>
        {/each}
      {/if}
    </div>
  </section>

  <!-- Feature Slide-in Panels (reuses real Relations, Threads, Themes, Recommendation components) -->
  <section class='ad-list-page ad-feature-panel' class:is-open={featurePanel !== null} role='dialog' aria-modal='true' aria-hidden={featurePanel === null}>
    <header class='ad-list-page-header'>
      <button type='button' class='ad-list-page-back' aria-label='Back' onclick={closeFeaturePanel}>
        <svg width='21' height='21' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.9' stroke-linecap='round' stroke-linejoin='round' style='transform: translateX(-1px);' aria-hidden='true'>
          <polyline points='15 18 9 12 15 6' />
        </svg>
      </button>
      <h2 class='ad-list-page-title'>{featurePanel ? featurePanelTitles[featurePanel] : ''}</h2>
    </header>
    <div class='ad-list-page-scroll ad-feature-panel-scroll'>
      {#if featurePanel === 'relations'}
        <div class='ad-relations-box' class:is-expanded={relationsExpanded}>
          <SvelteFlowProvider>
            <Relations {media} bind:expanded={relationsExpanded} />
          </SvelteFlowProvider>
        </div>
      {:else if featurePanel === 'threads'}
        {#key mediaId}
          <div class='ad-feature-pad'>
            <Threads {media} initial={info} />
          </div>
        {/key}
      {:else if featurePanel === 'themes'}
        {#key mediaId}
          <div class='ad-feature-pad'>
            <Themes {media} />
          </div>
        {/key}
      {:else if featurePanel === 'recommendations'}
        {#key mediaId}
          <div class='ad-rec-grid'>
            <Recommendation query={info} />
          </div>
        {/key}
      {/if}
    </div>
  </section>

  <!-- Full-screen black Episode Detail Page -->
  <section class='ad-episode-page' class:is-open={detailEpisode !== null} role='dialog' aria-modal='true' aria-labelledby='ad-episode-page-title' aria-hidden={detailEpisode === null}>
    <header class='ad-episode-page-header'>
      <div class='ad-episode-page-header-inner'>
        <button type='button' class='ad-episode-page-icon-btn' aria-label='Back' onclick={closeEpisodePage}>
          <svg width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.9' stroke-linecap='round' stroke-linejoin='round' style='transform: translateX(-1px);' aria-hidden='true'>
            <polyline points='15 18 9 12 15 6' />
          </svg>
        </button>
        <button type='button' class='ad-episode-page-icon-btn' aria-label='Share' onclick={() => detailEpisode && shareEpisode(detailEpisode)}>
          <svg width='21' height='21' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
            <path d='M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7' />
            <polyline points='16 6 12 2 8 6' />
            <line x1='12' y1='2' x2='12' y2='15' />
          </svg>
        </button>
      </div>
    </header>
    <div class='ad-episode-page-scroll' bind:this={episodePageScrollEl}>
      {#if detailEpisode}
        {@const epSpoiler = episodeHasSpoiler(detailEpisode.episode)}
        {@const epUnderPowered = epSpoiler && SUPPORTS.isUnderPowered}
        {@const epFollowers = followerEntries.filter(e => e?.progress === detailEpisode?.episode)}
        {@const epDate = formatEpisodeAirDate(detailEpisode)}
        {@const epDur = episodeDuration(detailEpisode)}
        <div class='ad-episode-page-media'>
          {#if detailEpisode.image && !epUnderPowered}
            <img class:is-blurred={epSpoiler} src={detailEpisode.image} alt={detailEpisode.title?.en ?? `Episode ${detailEpisode.episode}`} />
          {:else}
            <div class='ad-episode-page-media-ph' aria-hidden='true' />
          {/if}
        </div>
        <div class='ad-episode-page-head'>
          <p class='ad-episode-page-show'>{displayTitle}</p>
          <h2 class='ad-episode-page-title' id='ad-episode-page-title'>{detailEpisode.title?.en ?? `Episode ${detailEpisode.episode}`}</h2>
          {#if (media.genres?.length ?? 0) > 0}
            <p class='ad-episode-page-genres'>{media.genres?.slice(0, 3).join(' · ')}</p>
          {/if}
        </div>
        <button type='button' class='ad-episode-page-watch' onclick={() => detailEpisode && playEpisode(detailEpisode.episode)}>
          <svg width='12' height='12' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
            <path d='M6.5 4.2a1 1 0 0 1 1.5-.86l12 7.8a1 1 0 0 1 0 1.72l-12 7.8a1 1 0 0 1-1.5-.86V4.2z' />
          </svg>
          <span>Watch Now</span>
        </button>
        {#if !epUnderPowered && detailEpisode.summary}
          <p class='ad-episode-page-desc' class:is-blurred={epSpoiler}>E{detailEpisode.episode}: {notes(detailEpisode.summary)}</p>
        {/if}
        <div class='ad-episode-page-meta'>
          <span>{[epDate || (detailEpisode.airingAt ? since(detailEpisode.airingAt) : ''), epDur].filter(Boolean).join(' · ')}</span>
          <span class='ad-episode-page-badges'>
            {#if detailEpisode.rating && !epUnderPowered}
              <span class='ad-meta-badge ad-meta-badge--outlined' class:is-blurred={epSpoiler}>★ {epSpoiler ? '5.0' : detailEpisode.rating}</span>
            {/if}
            {#if detailEpisode.filler}
              <span class='ad-meta-badge ad-meta-badge--filler'>FILLER</span>
            {/if}
          </span>
        </div>
        {#if epFollowers.length > 0}
          <div class='ad-episode-page-followers'>
            <span class='ad-info-label'>Friends here</span>
            <div class='ad-followers-row'>
              {#each epFollowers as fe, i (fe?.user?.id ?? i)}
                {#if fe?.user}
                  <Profile user={fe.user} />
                {/if}
              {/each}
            </div>
          </div>
        {/if}
      {/if}
    </div>
  </section>

  <!-- Episode ••• Context Menu -->
  <div class='ad-episode-menu-backdrop' class:is-active={epMenuOpen} aria-hidden={!epMenuOpen} onclick={closeEpisodeMenu} />
  <div
    class='ad-episode-menu'
    class:is-open={epMenuOpen}
    class:is-closing={epMenuClosing}
    style:left={epMenuPos.left}
    style:top={epMenuPos.top}
    style:transform-origin={epMenuPos.origin}
    role='menu'
    aria-label='Episode options'
    aria-hidden={!epMenuOpen}
    bind:this={epMenuEl}
  >
    <button type='button' class='ad-episode-menu-item' role='menuitem' onclick={() => { const ep = activeEpisode; closeEpisodeMenu(); if (ep) openEpisodePage(ep) }}>
      <span>Go to Episode</span>
      <svg width='19' height='19' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
        <circle cx='12' cy='12' r='9.25' />
        <line x1='12' y1='11.2' x2='12' y2='16.2' />
        <circle cx='12' cy='7.8' r='0.6' fill='currentColor' stroke='currentColor' stroke-width='0.8' />
      </svg>
    </button>
    <button type='button' class='ad-episode-menu-item' role='menuitem' onclick={() => activeEpisode && toggleEpisodeWatched(activeEpisode)}>
      <span>{activeEpisode && episodeIsWatched(activeEpisode.episode) ? 'Mark as Unwatched' : 'Mark as Watched'}</span>
      <svg width='19' height='19' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
        <circle cx='12' cy='12' r='9.25' />
        <polyline points='8.4 12.4 10.9 14.9 15.8 9.6' />
      </svg>
    </button>
    <button type='button' class='ad-episode-menu-item' role='menuitem' onclick={() => { const ep = activeEpisode; closeEpisodeMenu(); if (ep) shareEpisode(ep) }}>
      <span>Share</span>
      <svg width='19' height='19' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>
        <path d='M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7' />
        <polyline points='16 6 12 2 8 6' />
        <line x1='12' y1='2' x2='12' y2='15' />
      </svg>
    </button>
  </div>

  <!-- Trailer ••• Context Menu -->
  <div class='ad-episode-menu-backdrop' class:is-active={trMenuOpen} aria-hidden={!trMenuOpen} onclick={closeTrailerMenu} />
  <div
    class='ad-episode-menu ad-episode-menu--trailer'
    class:is-open={trMenuOpen}
    class:is-closing={trMenuClosing}
    style:left={trMenuPos.left}
    style:top={trMenuPos.top}
    style:transform-origin={trMenuPos.origin}
    role='menu'
    aria-label='Trailer options'
    aria-hidden={!trMenuOpen}
    bind:this={trMenuEl}
  >
    <button type='button' class='ad-episode-menu-item ad-episode-menu-item--text' role='menuitem' onclick={() => activeTrailer && shareTrailer(activeTrailer)}>Share</button>
    {#if activeTrailer && getSafeHttpUrl(activeTrailer.youtubeUrl)}
      <a class='ad-episode-menu-item ad-episode-menu-item--text' role='menuitem' href={getSafeHttpUrl(activeTrailer.youtubeUrl)} target='_blank' rel='noopener noreferrer' onclick={closeTrailerMenu}>Watch on YouTube</a>
    {/if}
  </div>

  <!-- Existing EntryEditor Dialog (triggered from quick-actions Edit List button) -->
  {#key mediaId}
    <EntryEditor {media} bind:open={entryEditorOpen} showTrigger={false} />
  {/key}

  <!-- Existing Cover Lightbox Dialog -->
  <Dialog.Root portal='#root' bind:open={coverDialogOpen}>
    <Dialog.Content class='flex justify-center p-0 overflow-clip max-w-md'>
      {#if posterUrl}
        <img src={posterUrl} alt={displayTitle} class='size-full object-cover' />
      {/if}
    </Dialog.Content>
  </Dialog.Root>

  <!-- Existing YouTube Trailer Dialog -->
  {#if isYoutubeTrailer}
    <Dialog.Root portal='#root' bind:open={trailerDialogOpen}>
      <Dialog.Content class='flex justify-center max-h-[80%] h-full max-w-max'>
        <iframe
          class='h-full max-w-full aspect-video max-h-full rounded'
          src={`https://www.youtube-nocookie.com/embed/${trailerId}?autoplay=1&cc_lang_pref=ja&rel=0`}
          frameborder='0'
          allow='autoplay'
          allowfullscreen
          title={media.title?.userPreferred ?? ''}
        />
      </Dialog.Content>
    </Dialog.Root>
  {/if}
</div>

<style>
  .ad-root {
    --hero-rgb: 0, 0, 0;
    --bg-page: #000000;
    --safe-top: env(safe-area-inset-top, 0px);
    --safe-bottom: env(safe-area-inset-bottom, 0px);
    --safe-left: env(safe-area-inset-left, 0px);
    --safe-right: env(safe-area-inset-right, 0px);

    flex: 1 1 0%;
    min-width: 0;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    background-color: var(--bg-page);
    color: #ffffff;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    position: relative;
  }

  .ad-root.is-locked {
    overflow-y: hidden;
  }

  .ad-root *,
  .ad-root *::before,
  .ad-root *::after {
    box-sizing: border-box;
    -webkit-tap-highlight-color: transparent;
  }

  .ad-root button {
    font-family: inherit;
    cursor: pointer;
  }

  .ad-root button:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 2px;
  }

  .ad-shell {
    width: 100%;
    min-width: 0;
    max-width: 430px;
    min-height: 100%;
    margin: 0 auto;
    position: relative;
    background-color: var(--bg-page);
    overflow-x: clip;
  }

  /* Sticky top bar & persistent nav buttons */
  .ad-chrome-layer {
    position: sticky;
    top: 0;
    width: 100%;
    height: calc(var(--safe-top) + 65px);
    margin-bottom: calc(-1 * (var(--safe-top) + 65px));
    z-index: 30;
    pointer-events: none;
  }

  .ad-topbar {
    position: absolute;
    inset: 0;
    z-index: 1;
    padding-top: var(--safe-top);
    padding-left: calc(74px + var(--safe-left));
    padding-right: calc(74px + var(--safe-right));
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.8);
    backdrop-filter: blur(24px) saturate(180%);
    -webkit-backdrop-filter: blur(24px) saturate(180%);
    border-bottom: 0.5px solid rgba(255, 255, 255, 0.12);
    opacity: 0;
    transform: translateY(-100%);
    pointer-events: none;
    will-change: transform, opacity;
    transition:
      transform 220ms cubic-bezier(0.4, 0, 1, 1),
      opacity 220ms ease-in;
  }

  .ad-topbar.is-visible {
    opacity: 1;
    transform: translateY(0);
    pointer-events: auto;
    transition:
      transform 300ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 300ms ease-out;
  }

  .ad-topbar-logo-slot {
    display: flex;
    align-items: center;
    justify-content: center;
    max-width: 100%;
  }

  .ad-topbar-logo-img {
    max-width: 140px;
    max-height: 26px;
    width: auto;
    height: auto;
    object-fit: contain;
    display: block;
  }

  .ad-topbar-logo-text {
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ad-nav-circle {
    position: absolute;
    top: calc(var(--safe-top) + 10px);
    z-index: 2;
    width: 45px;
    height: 45px;
    border-radius: 50%;
    background: transparent;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: auto;
    transition: transform 0.15s ease, opacity 0.15s ease;
  }

  .ad-nav-circle svg {
    filter: drop-shadow(0 1px 4px rgba(0, 0, 0, 0.45));
  }

  .ad-nav-circle:active {
    opacity: 0.55;
    transform: scale(0.92);
  }

  .ad-nav-circle--back {
    left: calc(16px + var(--safe-left));
  }

  .ad-nav-circle--share {
    right: calc(16px + var(--safe-right));
  }

  /* 1. Full-screen Hero */
  .ad-hero {
    position: relative;
    width: 100%;
    height: 100svh;
    max-height: 100vh;
    background-color: var(--bg-page);
    overflow: visible;
  }

  .ad-hero-media {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: -136px;
    width: 100%;
    z-index: 0;
    overflow: hidden;
    background-color: var(--bg-page);
    display: block;
  }

  .ad-hero-poster-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
  }

  .ad-hero-poster-placeholder {
    width: 100%;
    height: 100%;
    background:
      radial-gradient(circle at 72% 18%, rgba(244, 114, 152, 0.48) 0%, rgba(244, 114, 152, 0) 44%),
      radial-gradient(circle at 26% 26%, rgba(125, 198, 232, 0.44) 0%, rgba(125, 198, 232, 0) 48%),
      radial-gradient(circle at 55% 46%, rgba(226, 178, 108, 0.28) 0%, rgba(226, 178, 108, 0) 46%),
      linear-gradient(180deg, #98a2b3 0%, #7c8089 45%, #5c606a 80%, #3d4047 100%);
  }

  .ad-hero-blur {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -136px;
    height: 136px;
    z-index: 1;
    backdrop-filter: blur(22px);
    -webkit-backdrop-filter: blur(22px);
    mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.25) 22%, rgba(0, 0, 0, 0.7) 55%, #000000 85%);
    -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.25) 22%, rgba(0, 0, 0, 0.7) 55%, #000000 85%);
    pointer-events: none;
  }

  .ad-hero-fade {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -136px;
    height: 136px;
    z-index: 1;
    background: linear-gradient(
      to bottom,
      rgba(var(--hero-rgb), 0) 0%,
      rgba(var(--hero-rgb), 0.14) 18%,
      rgba(var(--hero-rgb), 0.42) 42%,
      rgba(var(--hero-rgb), 0.76) 68%,
      rgba(var(--hero-rgb), 0.94) 86%,
      var(--bg-page) 100%
    );
    pointer-events: none;
  }

  .ad-hero-content {
    position: relative;
    z-index: 2;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    padding: calc(var(--safe-top) + 72px) 16px calc(30px + var(--safe-bottom));
    pointer-events: none;
  }

  .ad-hero-logo-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 auto;
    max-width: 285px;
    width: 100%;
  }

  .ad-hero-logo-img {
    max-width: 285px;
    max-height: 60px;
    width: auto;
    height: auto;
    object-fit: contain;
    display: block;
  }

  .ad-hero-title-text {
    margin: 0;
    font-size: 38px;
    line-height: 42px;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: #ffffff;
    text-align: center;
    max-width: 285px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 2px 14px rgba(0, 0, 0, 0.35);
  }

  .ad-tmdb-debug {
    margin-top: 10px;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.72);
    color: #fbbf24;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    line-height: 16px;
    text-align: center;
    max-width: 100%;
    overflow-x: auto;
    white-space: nowrap;
    pointer-events: none;
  }

  /* Below-the-hero content */
  .ad-content-sections {
    position: relative;
    z-index: 2;
    background: linear-gradient(
      to bottom,
      rgba(var(--hero-rgb), 0) 0px,
      rgba(var(--hero-rgb), 0) 130px,
      var(--bg-page) 136px,
      var(--bg-page) 100%
    );
    padding-top: 10px;
    padding-bottom: 0;
  }

  .ad-type-line {
    margin: 0 24px 14px;
    text-align: center;
    font-size: 16px;
    line-height: 20px;
    font-weight: 700;
    color: #ffffff;
    letter-spacing: -0.01em;
  }

  .ad-type-chip {
    font-weight: 700;
    font-size: 16px;
    line-height: 20px;
    color: #ffffff;
  }

  .ad-type-sep {
    margin: 0 5px;
    color: rgba(255, 255, 255, 0.7);
  }

  /* 2. Watch Now + Add button */
  .ad-watch-row {
    margin: 0 24px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .ad-btn-watch {
    flex: 1;
    height: 42px;
    border-radius: 8px;
    background-color: #f2f2f7 !important;
    color: #000000 !important;
    font-size: 16px;
    line-height: 20px;
    font-weight: 700;
    letter-spacing: -0.01em;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    transition: transform 0.15s ease, opacity 0.15s ease;
  }

  .ad-btn-watch:active {
    transform: scale(0.985);
    opacity: 0.9;
  }

  .ad-btn-watchlist {
    flex: 0 0 42px;
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: rgba(118, 118, 128, 0.36) !important;
    backdrop-filter: blur(20px) saturate(150%);
    -webkit-backdrop-filter: blur(20px) saturate(150%);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.2s ease, background-color 0.2s ease;
  }

  .ad-btn-watchlist:active {
    transform: scale(0.94);
  }

  .ad-btn-watchlist svg {
    transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .ad-btn-watchlist.is-open {
    background: rgba(118, 118, 128, 0.52) !important;
  }

  .ad-btn-watchlist.is-open svg {
    transform: rotate(45deg);
  }

  /* Expandable quick-actions row */
  .ad-quick-actions-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition:
      grid-template-rows 0.3s cubic-bezier(0.22, 1, 0.36, 1),
      opacity 0.24s ease;
  }

  .ad-quick-actions-collapse.is-open {
    grid-template-rows: 1fr;
    opacity: 1;
  }

  .ad-quick-actions-inner {
    overflow: hidden;
  }

  .ad-quick-actions-row {
    margin: 0 10px;
    padding: 18px 0 6px;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0;
    transform: translateY(-10px);
    transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .ad-quick-actions-row--secondary {
    padding-top: 8px;
  }

  .ad-quick-actions-collapse.is-open .ad-quick-actions-row {
    transform: translateY(0);
  }

  .ad-quick-action-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 56px;
    min-height: 56px;
    color: #ffffff;
    transition: opacity 0.16s ease, transform 0.15s ease;
  }

  .ad-quick-action-circle {
    width: 32px;
    height: 32px;
    background: transparent;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .ad-quick-action-btn:active {
    opacity: 0.45;
    transform: scale(0.95);
  }

  .ad-quick-action-btn.is-active {
    opacity: 0.6;
  }

  .ad-quick-action-btn.is-dim {
    opacity: 0.45;
  }

  .ad-quick-action-label {
    font-size: 10px;
    line-height: 13px;
    font-weight: 500;
    letter-spacing: -0.02em;
    color: rgba(255, 255, 255, 0.8);
    text-align: center;
    white-space: nowrap;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ad-download-notice {
    margin: 6px 24px 0;
    text-align: center;
    font-size: 12px;
    color: rgba(255, 255, 255, 0.65);
  }

  .ad-meta-row {
    margin: 14px 16px 0;
    display: flex;
    align-items: center;
    gap: 9px;
    flex-wrap: nowrap;
    font-size: 15px;
    line-height: 20px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.78);
  }

  .ad-meta-age {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: rgba(255, 255, 255, 0.88);
    font-weight: 700;
  }

  .ad-score-blur.is-blurred,
  .is-blurred {
    filter: blur(5px);
  }

  .ad-meta-badges {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: 1px;
  }

  .ad-meta-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 17px;
    padding: 0 4.5px;
    border-radius: 3.5px;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1;
    white-space: nowrap;
  }

  .ad-meta-badge--outlined {
    border: 1.2px solid rgba(255, 255, 255, 0.45);
    color: rgba(255, 255, 255, 0.82);
  }

  .ad-meta-badge--filler {
    background-color: #facc15;
    color: #000000;
    font-weight: 800;
  }

  .ad-synopsis-wrap {
    position: relative;
    margin: 12px 16px 0;
  }

  .ad-synopsis-text {
    margin: 0;
    font-size: 16px;
    font-weight: 500;
    line-height: 22px;
    color: rgba(255, 255, 255, 0.88);
    letter-spacing: -0.01em;
    text-align: left;
  }

  .ad-synopsis-wrap.is-collapsed .ad-synopsis-text {
    max-height: 44px;
    overflow: hidden;
  }

  .ad-synopsis-more-overlay {
    position: absolute;
    right: 0;
    bottom: 0;
    height: 22px;
    padding-left: 44px;
    display: flex;
    align-items: center;
    background: linear-gradient(
      to right,
      rgba(var(--hero-rgb), 0) 0%,
      rgba(var(--hero-rgb), 0.92) 40%,
      var(--bg-page) 52%
    );
  }

  .ad-synopsis-more-overlay.is-hidden {
    display: none;
  }

  .ad-btn-more {
    height: 21px;
    padding: 0 9px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.14) !important;
    color: rgba(255, 255, 255, 0.92);
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 21px;
    text-transform: uppercase;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  /* Section blocks */
  .ad-section-block {
    margin-top: 28px;
  }

  .ad-section-heading-btn {
    margin: 0 0 12px 16px;
    font-size: 21px;
    line-height: 25px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .ad-carousel {
    display: flex;
    flex-direction: row;
    gap: 12px;
    padding: 0 16px;
    overflow-x: auto;
    overflow-y: hidden;
    scroll-snap-type: x mandatory;
    scroll-padding-left: 16px;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }

  .ad-carousel::-webkit-scrollbar {
    display: none;
  }

  /* Episode Cards (227x240px, 10px radius) */
  .ad-episode-card {
    position: relative;
    flex: 0 0 227px;
    width: 227px;
    height: 240px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    overflow: hidden;
    scroll-snap-align: start;
    background-color: #1c1c1e;
  }

  .ad-episode-card.is-target {
    border-color: rgba(255, 255, 255, 0.55);
  }

  .ad-episode-card.is-filler {
    border-color: rgba(250, 204, 21, 0.85);
  }

  .ad-episode-media-img,
  .ad-trailer-media-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
    display: block;
  }

  .ad-episode-media-placeholder {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    background: linear-gradient(155deg, #3a404c 0%, #24262e 55%, #16171c 100%);
  }

  .ad-episode-blur {
    position: absolute;
    inset: 0;
    backdrop-filter: blur(22px) saturate(135%);
    -webkit-backdrop-filter: blur(22px) saturate(135%);
    mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0) 28%, rgba(0, 0, 0, 0.72) 48%, #000000 62%);
    -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0) 28%, rgba(0, 0, 0, 0.72) 48%, #000000 62%);
    pointer-events: none;
  }

  .ad-episode-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      to bottom,
      rgba(0, 0, 0, 0) 26%,
      rgba(24, 24, 28, 0.48) 50%,
      rgba(18, 18, 22, 0.82) 100%
    );
    pointer-events: none;
  }

  .ad-episode-body {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 12px;
    display: flex;
    flex-direction: column;
    text-align: left;
    pointer-events: none;
  }

  .ad-episode-kicker-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .ad-episode-kicker {
    font-size: 13px;
    line-height: 16px;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.6);
    text-transform: uppercase;
    letter-spacing: 0.01em;
  }

  .ad-episode-filler-tag {
    font-size: 9px;
    line-height: 12px;
    font-weight: 800;
    color: #000000;
    background: #facc15;
    border-radius: 3px;
    padding: 0 4px;
    letter-spacing: 0.03em;
  }

  .ad-episode-title {
    margin: 2px 0 3px;
    font-size: 17px;
    line-height: 21px;
    font-weight: 700;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ad-episode-desc {
    margin: 0;
    font-size: 15px;
    line-height: 19px;
    font-weight: 400;
    color: rgba(255, 255, 255, 0.8);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .ad-episode-desc--hidden {
    font-style: italic;
    color: rgba(255, 255, 255, 0.45);
  }

  .ad-ep-progress-track {
    margin-top: 8px;
    height: 2px;
    width: 100%;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.22);
    overflow: hidden;
  }

  .ad-ep-progress-fill {
    height: 100%;
    background: #ffffff;
  }

  .ad-episode-footer {
    position: relative;
    z-index: 2;
    margin-top: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .ad-episode-duration {
    font-size: 14px;
    line-height: 18px;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.85);
  }

  .ad-episode-more-btn,
  .ad-trailer-more-btn {
    width: 28px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    color: rgba(255, 255, 255, 0.72);
    pointer-events: auto;
  }

  .ad-card-play-overlay {
    position: absolute;
    inset: 0 0 36px 0;
    z-index: 1;
  }

  /* 3. Trailers (224x157px, 10px radius) */
  .ad-trailer-card {
    position: relative;
    flex: 0 0 224px;
    width: 224px;
    height: 157px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    overflow: hidden;
    scroll-snap-align: start;
    background-color: #1c1c1e;
  }

  .ad-trailer-blur {
    position: absolute;
    inset: 0;
    backdrop-filter: blur(20px) saturate(130%);
    -webkit-backdrop-filter: blur(20px) saturate(130%);
    mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0) 36%, rgba(0, 0, 0, 0.7) 58%, #000000 76%);
    -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0) 36%, rgba(0, 0, 0, 0.7) 58%, #000000 76%);
    pointer-events: none;
  }

  .ad-trailer-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      to bottom,
      rgba(0, 0, 0, 0) 34%,
      rgba(20, 20, 24, 0.52) 60%,
      rgba(16, 16, 20, 0.84) 100%
    );
    pointer-events: none;
  }

  .ad-trailer-body {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    text-align: left;
    pointer-events: none;
  }

  .ad-trailer-title {
    margin: 0;
    font-size: 15px;
    line-height: 19px;
    font-weight: 700;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ad-trailer-footer {
    position: relative;
    z-index: 2;
    margin-top: 6px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .ad-trailer-meta-left {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .ad-trailer-arrow-badge {
    width: 17px;
    height: 17px;
    border-radius: 50%;
    background-color: #ffffff;
    color: #000000;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ad-trailer-duration {
    font-size: 14px;
    line-height: 18px;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.9);
  }

  /* 4. Related (95x143px, 8px radius) */
  .ad-related-item {
    flex: 0 0 95px;
    width: 95px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    text-align: left;
    scroll-snap-align: start;
  }

  .ad-related-poster-wrap {
    width: 95px;
    height: 143px;
    border-radius: 8px;
    overflow: hidden;
    background-color: #1c1c1e;
  }

  .ad-related-poster-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .ad-related-poster-placeholder {
    width: 100%;
    height: 100%;
    background: linear-gradient(160deg, #3d424b 0%, #23262d 100%);
  }

  .ad-related-title {
    margin: 6px 0 0;
    font-size: 13px;
    line-height: 16px;
    font-weight: 500;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ad-related-subtitle {
    margin: 1px 0 0;
    font-size: 12px;
    line-height: 15px;
    font-weight: 400;
    color: rgba(255, 255, 255, 0.55);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* 5. Cast & crew (95px circular photos) */
  .ad-cast-carousel {
    gap: 14px;
  }

  .ad-cast-item {
    flex: 0 0 95px;
    width: 95px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    scroll-snap-align: start;
  }

  .ad-cast-photo-wrap {
    width: 95px;
    height: 95px;
    border-radius: 50%;
    overflow: hidden;
    background: linear-gradient(180deg, #4b445f 0%, #37314a 100%);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .ad-cast-photo-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
    display: block;
  }

  .ad-cast-initials {
    font-size: 28px;
    font-weight: 800;
    color: #ffffff;
  }

  .ad-cast-actor {
    margin: 8px 0 0;
    font-size: 14px;
    line-height: 17px;
    font-weight: 500;
    color: #ffffff;
    text-align: center;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .ad-cast-character {
    margin: 2px 0 0;
    font-size: 13px;
    line-height: 16px;
    font-weight: 400;
    color: rgba(255, 255, 255, 0.55);
    text-align: center;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  /* Bottom Details */
  .ad-bottom-fade {
    width: 100%;
    height: 24px;
    background: linear-gradient(to bottom, var(--bg-page) 0%, #000000 100%);
  }

  .ad-bottom-details {
    background-color: #000000;
    padding: 4px 20px calc(44px + var(--safe-bottom));
  }

  .ad-info-section + .ad-info-section {
    margin-top: 32px;
  }

  .ad-info-heading {
    margin: 0 0 18px;
    font-size: 24px;
    line-height: 28px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #ffffff;
  }

  .ad-info-list {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .ad-info-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .ad-info-label {
    font-size: 15px;
    line-height: 20px;
    font-weight: 700;
    color: #ffffff;
  }

  .ad-info-value {
    font-size: 15px;
    line-height: 20px;
    font-weight: 700;
    color: #8e8e93;
  }

  .ad-chips-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ad-chip {
    padding: 5px 11px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.12) !important;
    color: #ffffff;
    font-size: 13px;
    line-height: 16px;
    font-weight: 600;
  }

  .ad-chip--tag {
    background: rgba(255, 255, 255, 0.06) !important;
    border: 1px dashed rgba(255, 255, 255, 0.25) !important;
    color: rgba(255, 255, 255, 0.78);
  }

  .is-tag-blurred {
    filter: blur(5px);
    transition: filter 0.15s ease;
  }
  .ad-chip--tag:hover .is-tag-blurred,
  .ad-chip--tag:focus-visible .is-tag-blurred {
    filter: blur(0);
  }
  .is-tag-hidden {
    color: transparent;
  }

  .ad-followers-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ad-links-row {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .ad-ext-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 14px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.12) !important;
    color: #ffffff;
    font-size: 14px;
    font-weight: 700;
  }

  /* 1. MORE bottom sheet */
  .ad-sheet-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgba(0, 0, 0, 0.56);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.28s ease;
  }

  .ad-sheet-backdrop.is-open {
    opacity: 1;
    pointer-events: auto;
  }

  .ad-more-sheet {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100dvh;
    z-index: 70;
    background-color: #000000;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transform: translateY(100%);
    visibility: hidden;
    transition:
      transform 0.34s cubic-bezier(0.22, 1, 0.36, 1),
      visibility 0s linear 0.34s;
    will-change: transform;
    pointer-events: none;
  }

  .ad-more-sheet.is-open {
    transform: translateY(0);
    visibility: visible;
    transition:
      transform 0.34s cubic-bezier(0.22, 1, 0.36, 1),
      visibility 0s linear 0s;
    pointer-events: auto;
  }

  .ad-more-sheet.is-dragging {
    transition: none;
  }

  .ad-sheet-header {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    height: calc(var(--safe-top) + 64px);
    padding: calc(var(--safe-top) + 10px) 68px 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: #000000;
    border-bottom: 0.5px solid rgba(255, 255, 255, 0.08);
    touch-action: none;
  }

  .ad-sheet-title {
    margin: 0;
    font-size: 17px;
    line-height: 21px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .ad-sheet-subtitle {
    margin: 1px 0 0;
    font-size: 15px;
    line-height: 19px;
    font-weight: 500;
    color: rgba(255, 255, 255, 0.85);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .ad-sheet-close-btn {
    position: absolute;
    top: calc(var(--safe-top) + 12px);
    right: calc(16px + var(--safe-right));
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: rgba(118, 118, 128, 0.36) !important;
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.15s ease;
  }

  .ad-sheet-close-btn:active {
    transform: scale(0.92);
  }

  .ad-sheet-scroll {
    flex: 1;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    background-color: #000000;
    padding: calc(var(--safe-top) + 72px) 20px calc(38px + var(--safe-bottom));
    max-width: 430px;
    width: 100%;
    margin: 0 auto;
  }

  .ad-sheet-synopsis {
    margin: 0;
    font-size: 16px;
    line-height: 22px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.94);
    letter-spacing: -0.01em;
  }

  .ad-sheet-meta-row {
    margin: 16px 0 24px;
    display: flex;
    align-items: center;
    gap: 9px;
    flex-wrap: nowrap;
    font-size: 15px;
    line-height: 20px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.82);
  }

  .ad-sheet-details .ad-info-section + .ad-info-section {
    margin-top: 28px;
  }

  /* 2. Full-screen slide-in list pages */
  .ad-list-page {
    position: fixed;
    inset: 0;
    width: 100%;
    z-index: 50;
    background-color: #000000;
    display: flex;
    flex-direction: column;
    transform: translateX(100%);
    visibility: hidden;
    transition:
      transform 0.32s cubic-bezier(0.22, 1, 0.36, 1),
      visibility 0s linear 0.32s;
    will-change: transform;
    pointer-events: none;
  }

  .ad-feature-panel {
    z-index: 54;
  }

  .ad-list-page.is-open {
    transform: translateX(0);
    visibility: visible;
    transition:
      transform 0.32s cubic-bezier(0.22, 1, 0.36, 1),
      visibility 0s linear 0s;
    pointer-events: auto;
  }

  .ad-list-page-header {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    height: calc(var(--safe-top) + 62px);
    padding-top: var(--safe-top);
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.78);
    backdrop-filter: blur(22px) saturate(160%);
    -webkit-backdrop-filter: blur(22px) saturate(160%);
    border-bottom: 0.5px solid rgba(255, 255, 255, 0.1);
  }

  .ad-list-page-header-inner {
    position: relative;
    width: 100%;
    max-width: 430px;
    height: 100%;
    padding-left: 72px;
    padding-right: 72px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .ad-feature-panel .ad-list-page-header {
    padding-left: 72px;
    padding-right: 72px;
  }

  .ad-list-page-back {
    position: absolute;
    top: 9px;
    left: calc(16px + var(--safe-left));
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: transparent;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.15s ease, opacity 0.15s ease;
  }

  .ad-feature-panel .ad-list-page-back {
    top: calc(var(--safe-top) + 9px);
  }

  .ad-list-page-back:active {
    opacity: 0.55;
    transform: scale(0.92);
  }

  .ad-list-page-title {
    margin: 0;
    font-size: 18px;
    line-height: 22px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ad-list-page-scroll {
    flex: 1;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    padding: calc(var(--safe-top) + 68px) 0 calc(32px + var(--safe-bottom));
    width: 100%;
    max-width: 430px;
    margin: 0 auto;
  }

  .ad-feature-panel-scroll {
    max-width: none;
    padding-left: 12px;
    padding-right: 12px;
  }

  .ad-feature-pad {
    max-width: 1100px;
    margin: 0 auto;
  }

  .ad-relations-box {
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 10px;
    overflow: hidden;
    height: 70vh;
    transition: height 0.2s ease;
  }

  .ad-relations-box.is-expanded {
    height: calc(100dvh - 100px);
  }

  .ad-rec-grid {
    max-width: 1200px;
    margin: 0 auto;
    display: grid;
    justify-content: center;
    grid-template-columns: repeat(auto-fill, minmax(160px, max-content));
    gap: 8px;
  }

  .ad-list-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 20px;
    width: 100%;
    text-align: left;
  }

  .ad-list-row-hit {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 14px;
    text-align: left;
  }

  .ad-list-row-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-self: stretch;
    padding: 6px 0;
  }

  .ad-list-row:not(:last-child) .ad-list-row-text::after {
    content: "";
    position: absolute;
    right: 20px;
    bottom: 0;
    height: 0.5px;
    background-color: rgba(255, 255, 255, 0.16);
  }

  .ad-list-row--related:not(:last-child) .ad-list-row-text::after {
    left: 82px;
  }

  .ad-list-row--trailer:not(:last-child) .ad-list-row-text::after {
    left: 118px;
  }

  .ad-list-row--cast:not(:last-child) .ad-list-row-text::after {
    left: 102px;
  }

  .ad-list-row--cast {
    gap: 16px;
    padding: 9px 20px;
  }

  .ad-list-poster {
    flex: 0 0 48px;
    width: 48px;
    height: 72px;
    border-radius: 6px;
    overflow: hidden;
    background-color: #1c1c1e;
  }

  .ad-list-thumb {
    flex: 0 0 84px;
    width: 84px;
    height: 47px;
    border-radius: 6px;
    overflow: hidden;
    background-color: #1c1c1e;
  }

  .ad-list-avatar {
    flex: 0 0 66px;
    width: 66px;
    height: 66px;
    border-radius: 50%;
    overflow: hidden;
    background: linear-gradient(180deg, #4b445f 0%, #37314a 100%);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .ad-list-avatar-initials {
    font-size: 26px;
    line-height: 1;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #ffffff;
    text-transform: uppercase;
  }

  .ad-list-media-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
    display: block;
  }

  .ad-list-media-ph {
    width: 100%;
    height: 100%;
    display: block;
    background: linear-gradient(155deg, #3a404c 0%, #1c1c1e 100%);
  }

  .ad-list-item-title {
    margin: 0;
    font-size: 16px;
    line-height: 20px;
    font-weight: 700;
    color: #ffffff;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .ad-list-item-sub {
    margin: 2px 0 0;
    font-size: 15px;
    line-height: 19px;
    font-weight: 600;
    color: #8e8e93;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ad-list-more-btn {
    flex: 0 0 28px;
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: rgba(255, 255, 255, 0.56);
  }

  .ad-list-pagination {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px 8px;
  }

  .ad-page-btn {
    padding: 7px 14px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.14) !important;
    font-size: 14px;
    font-weight: 700;
    color: #ffffff;
  }

  .ad-page-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .ad-page-info {
    font-size: 14px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.72);
  }

  /* Context Popover Menu */
  .ad-episode-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 68;
    background: transparent;
    display: none;
  }

  .ad-episode-menu-backdrop.is-active {
    display: block;
  }

  .ad-episode-menu {
    position: fixed;
    z-index: 69;
    width: 224px;
    background-color: #000000;
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 16px;
    overflow: hidden;
    opacity: 0;
    transform: scale(0.85);
    pointer-events: none;
    visibility: hidden;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
    will-change: transform, opacity;
    transition:
      transform 180ms cubic-bezier(0.4, 0, 1, 1),
      opacity 180ms ease-in;
  }

  .ad-episode-menu.is-open {
    visibility: visible;
    opacity: 1;
    transform: scale(1);
    pointer-events: auto;
    transition:
      transform 250ms cubic-bezier(0.34, 1.56, 0.64, 1),
      opacity 220ms ease-out;
  }

  .ad-episode-menu.is-closing {
    visibility: visible;
    opacity: 0;
    transform: scale(0.85);
    pointer-events: none;
    transition:
      transform 180ms cubic-bezier(0.4, 0, 1, 1),
      opacity 180ms ease-in;
  }

  .ad-episode-menu-item {
    width: 100%;
    padding: 13px 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    color: #ffffff;
    font-size: 16px;
    line-height: 20px;
    font-weight: 500;
    text-align: left;
    background: transparent;
    transition: background-color 0.12s ease;
  }

  .ad-episode-menu-item + .ad-episode-menu-item {
    border-top: 0.5px solid rgba(255, 255, 255, 0.18);
  }

  .ad-episode-menu-item:active {
    background-color: rgba(255, 255, 255, 0.14);
  }

  .ad-episode-menu-item svg {
    flex-shrink: 0;
    color: #ffffff;
  }

  .ad-episode-menu--trailer {
    width: 204px;
    padding: 4px 0;
  }

  .ad-episode-menu-item--text {
    display: block;
    width: 100%;
    padding: 13px 18px;
    border-top: none !important;
    text-decoration: none;
    font-size: 16px;
    line-height: 21px;
    font-weight: 600;
    color: #ffffff;
  }

  /* Full-screen black Episode Detail Page */
  .ad-episode-page {
    position: fixed;
    inset: 0;
    width: 100%;
    z-index: 52;
    background-color: #000000;
    display: flex;
    flex-direction: column;
    transform: translateX(100%);
    visibility: hidden;
    transition:
      transform 0.32s cubic-bezier(0.22, 1, 0.36, 1),
      visibility 0s linear 0.32s;
    will-change: transform;
    pointer-events: none;
  }

  .ad-episode-page.is-open {
    transform: translateX(0);
    visibility: visible;
    transition:
      transform 0.32s cubic-bezier(0.22, 1, 0.36, 1),
      visibility 0s linear 0s;
    pointer-events: auto;
  }

  .ad-episode-page-header {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    height: calc(var(--safe-top) + 54px);
    padding-top: var(--safe-top);
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: #000000;
  }

  .ad-episode-page-header-inner {
    width: 100%;
    max-width: 430px;
    height: 100%;
    padding-left: calc(16px + var(--safe-left));
    padding-right: calc(16px + var(--safe-right));
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .ad-episode-page-icon-btn {
    width: 44px;
    height: 44px;
    margin: 0 -10px;
    background: transparent;
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.15s ease, opacity 0.15s ease;
  }

  .ad-episode-page-icon-btn:active {
    opacity: 0.55;
    transform: scale(0.92);
  }

  .ad-episode-page-scroll {
    flex: 1;
    width: 100%;
    max-width: 430px;
    margin: 0 auto;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    padding-top: calc(var(--safe-top) + 54px);
    padding-bottom: calc(36px + var(--safe-bottom));
  }

  .ad-episode-page-media {
    width: 100%;
    aspect-ratio: 16 / 9;
    background-color: #1c1c1e;
    overflow: hidden;
  }

  .ad-episode-page-media img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .ad-episode-page-media-ph {
    width: 100%;
    height: 100%;
    background: linear-gradient(155deg, #3a404c 0%, #1c1c1e 100%);
  }

  .ad-episode-page-head {
    padding: 20px 20px 0;
    text-align: center;
  }

  .ad-episode-page-show {
    margin: 0;
    font-size: 16px;
    line-height: 20px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: #ffffff;
  }

  .ad-episode-page-title {
    margin: 2px 0 0;
    font-size: 25px;
    line-height: 29px;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: #ffffff;
  }

  .ad-episode-page-genres {
    margin: 10px 0 0;
    font-size: 15px;
    line-height: 19px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: #ffffff;
  }

  .ad-episode-page-watch {
    margin: 18px 24px 0;
    width: calc(100% - 48px);
    height: 42px;
    border-radius: 8px;
    background-color: #f2f2f7 !important;
    color: #000000 !important;
    font-size: 16px;
    line-height: 20px;
    font-weight: 700;
    letter-spacing: -0.01em;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    transition: transform 0.15s ease, opacity 0.15s ease;
  }

  .ad-episode-page-watch:active {
    transform: scale(0.985);
    opacity: 0.9;
  }

  .ad-episode-page-desc {
    margin: 22px 20px 0;
    font-size: 16px;
    line-height: 22px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: rgba(255, 255, 255, 0.78);
  }

  .ad-episode-page-meta {
    margin: 16px 20px 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 15px;
    line-height: 20px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: #ffffff;
  }

  .ad-episode-page-badges {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .ad-episode-page-followers {
    margin: 20px 20px 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
</style>
