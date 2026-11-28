import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {Pressable, useWindowDimensions, View} from 'react-native'
import {type AtIdentifierString, AtUri, type AtUriString} from '@atproto/syntax'
import {useNavigation, useRoute} from '@react-navigation/native'
import {useQueryClient} from '@tanstack/react-query'
import type Hls from 'hls.js'

import {VIDEO_FEED_URI} from '#/lib/constants'
import {useOpenComposer} from '#/lib/hooks/useOpenComposer'
import {
  type CommonNavigatorParams,
  type NavigationProp,
} from '#/lib/routes/types'
import {updatePostShadow} from '#/state/cache/post-shadow'
import {useAppviewClient, useRequireAuth, useSession} from '#/state/session'
import {UserAvatar} from '#/view/com/util/UserAvatar'
import {atoms as a, useBreakpoints, web} from '#/alf'
import {ArrowLeft_Stroke2_Corner0_Rounded as ArrowLeftIcon} from '#/components/icons/Arrow'
import {ArrowOutOfBox_Stroke2_Corner0_Rounded as ShareIcon} from '#/components/icons/ArrowOutOfBox'
import {
  Bookmark_Filled_Corner0_Rounded as BookmarkFilledIcon,
  Bookmark_Stroke2_Corner0_Rounded as BookmarkIcon,
} from '#/components/icons/Bookmark'
import {VerifiedCheck as VerifiedIcon} from '#/components/icons/brands/VerifiedCheck'
import {
  ChevronBottom_Stroke2_Corner0_Rounded as ChevronDownIcon,
  ChevronTop_Stroke2_Corner0_Rounded as ChevronUpIcon,
} from '#/components/icons/Chevron'
import {
  Heart2_Filled_Stroke2_Corner0_Rounded as HeartFilledIcon,
  Heart2_Stroke2_Corner0_Rounded as HeartIcon,
} from '#/components/icons/Heart2'
import {Mute_Stroke2_Corner0_Rounded as MuteIcon} from '#/components/icons/Mute'
import {Pause_Filled_Corner0_Rounded as PauseIcon} from '#/components/icons/Pause'
import {Play_Filled_Corner0_Rounded as PlayIcon} from '#/components/icons/Play'
import {PlusLarge_Stroke2_Corner0_Rounded as PlusIcon} from '#/components/icons/Plus'
import {Reply_Stroke2_Corner0_Rounded as ReplyIcon} from '#/components/icons/Reply'
import {Repost_Stroke2_Corner0_Rounded as RepostIcon} from '#/components/icons/Repost'
import {SpeakerVolumeFull_Stroke2_Corner0_Rounded as VolumeIcon} from '#/components/icons/SpeakerVolumeFull'
import {VideoClip_Stroke2_Corner0_Rounded as VideoClipIcon} from '#/components/icons/VideoClip'
import {Loader} from '#/components/Loader'
import {loadHls} from '#/components/Post/Embed/VideoEmbed/VideoEmbedInner/loadHls'
import * as Toast from '#/components/Toast'
import {Text} from '#/components/Typography'
import {app, com} from '#/lexicons'
import {type VideoFeedSourceContext} from './types'

type ReelItem = {
  post: app.bsky.feed.defs.PostView
  playlist: string
  thumbnail?: string
  alt?: string
  aspectRatio?: {width: number; height: number}
}

type VideoEmbedLike = {
  $type?: string
  playlist?: string
  thumbnail?: string
  alt?: string
  aspectRatio?: {width: number; height: number}
  media?: {
    $type?: string
    playlist?: string
    thumbnail?: string
    alt?: string
    aspectRatio?: {width: number; height: number}
  }
}

function extractVideoFromPost(
  post: app.bsky.feed.defs.PostView,
): ReelItem | null {
  const embed = post.embed as VideoEmbedLike | undefined
  if (!embed) return null
  if (embed.$type === 'app.bsky.embed.video#view' && embed.playlist) {
    return {
      post,
      playlist: embed.playlist,
      thumbnail: embed.thumbnail,
      alt: embed.alt,
      aspectRatio: embed.aspectRatio,
    }
  }
  if (
    embed.$type === 'app.bsky.embed.recordWithMedia#view' &&
    embed.media?.$type === 'app.bsky.embed.video#view' &&
    embed.media.playlist
  ) {
    return {
      post,
      playlist: embed.media.playlist,
      thumbnail: embed.media.thumbnail,
      alt: embed.media.alt,
      aspectRatio: embed.media.aspectRatio,
    }
  }
  return null
}

function formatCompact(n: number): string {
  if (!n || n <= 0) return '0'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

export function VideoFeed() {
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute()
  const params = route.params as VideoFeedSourceContext | undefined
  const client = useAppviewClient()
  const {currentAccount} = useSession()
  const requireAuth = useRequireAuth()
  const {openComposer} = useOpenComposer()
  const {gtMobile} = useBreakpoints()
  const {height: viewportHeight} = useWindowDimensions()
  const isCompactHeight = viewportHeight > 0 && viewportHeight < 700

  const [reels, setReels] = useState<ReelItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [muted, setMuted] = useState(false)
  const [controlsHidden, setControlsHidden] = useState(false)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const slideRefs = useRef<Array<HTMLDivElement | null>>([])
  const cursorRef = useRef<string | undefined>(undefined)
  const hasMoreRef = useRef(true)
  const isFetchingMoreRef = useRef(false)

  const fetchFeedPage = useCallback(
    async (cursor?: string) => {
      if (params?.type === 'author' && params.did) {
        const res = await client.call(app.bsky.feed.getAuthorFeed, {
          actor: params.did as AtIdentifierString,
          filter: 'posts_with_video',
          limit: 15,
          ...(cursor ? {cursor} : {}),
        })
        return {
          posts: res.feed.map(f => f.post),
          cursor: res.cursor,
        }
      }
      const feedUri = (
        params?.type === 'feedgen' && params.uri ? params.uri : VIDEO_FEED_URI
      ) as AtUriString
      const res = await client.call(app.bsky.feed.getFeed, {
        feed: feedUri,
        limit: 15,
        ...(cursor ? {cursor} : {}),
      })
      return {
        posts: res.feed.map(f => f.post),
        cursor: res.cursor,
      }
    },
    [
      client,
      params?.type,
      (params as {did?: string; uri?: string} | undefined)?.did,
      (params as {did?: string; uri?: string} | undefined)?.uri,
    ],
  )

  const loadReels = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    cursorRef.current = undefined
    hasMoreRef.current = true
    isFetchingMoreRef.current = false
    try {
      const page = await fetchFeedPage()
      cursorRef.current = page.cursor
      hasMoreRef.current = Boolean(page.cursor)
      let feedPosts = page.posts

      const initialUri = params?.initialPostUri
      if (initialUri && !feedPosts.some(p => p.uri === initialUri)) {
        try {
          const single = await client.call(app.bsky.feed.getPosts, {
            uris: [initialUri as AtUriString],
          })
          if (single.posts?.[0]) {
            feedPosts = [single.posts[0], ...feedPosts]
          }
        } catch {}
      }

      const extracted: ReelItem[] = []
      const seen = new Set<string>()
      for (const p of feedPosts) {
        if (!p?.uri || seen.has(p.uri)) continue
        const item = extractVideoFromPost(p)
        if (item) {
          seen.add(p.uri)
          extracted.push(item)
        }
      }

      if (initialUri) {
        const idx = extracted.findIndex(r => r.post.uri === initialUri)
        if (idx > 0) {
          const [picked] = extracted.splice(idx, 1)
          extracted.unshift(picked)
        }
      }

      setReels(extracted)
      setActiveIndex(0)
    } catch (err: unknown) {
      setReels([])
      setLoadError(
        (err instanceof Error ? err.message : '') ||
          'Unable to load Reels right now. Please check your connection and try again.',
      )
    } finally {
      setLoading(false)
    }
  }, [client, fetchFeedPage, params?.initialPostUri])

  const loadMoreReels = useCallback(async () => {
    if (
      isFetchingMoreRef.current ||
      !hasMoreRef.current ||
      !cursorRef.current
    ) {
      return
    }
    isFetchingMoreRef.current = true
    try {
      const nextPage = await fetchFeedPage(cursorRef.current)
      cursorRef.current = nextPage.cursor
      hasMoreRef.current = Boolean(nextPage.cursor)
      const incoming: ReelItem[] = []
      for (const p of nextPage.posts) {
        if (!p?.uri) continue
        const item = extractVideoFromPost(p)
        if (item) {
          incoming.push(item)
        }
      }
      if (incoming.length > 0) {
        setReels(prev => {
          const existing = new Set(prev.map(r => r.post.uri))
          const additions = incoming.filter(
            item => !existing.has(item.post.uri),
          )
          return additions.length > 0 ? [...prev, ...additions] : prev
        })
      }
    } catch {
      // Silently ignore background pagination errors so active playback continues uninterrupted
    } finally {
      isFetchingMoreRef.current = false
    }
  }, [fetchFeedPage])

  useEffect(() => {
    void loadReels()
  }, [loadReels])

  // Automatic background pagination when approaching the end of loaded Reels
  useEffect(() => {
    if (
      !loading &&
      reels.length > 0 &&
      hasMoreRef.current &&
      activeIndex >= reels.length - 4
    ) {
      void loadMoreReels()
    }
  }, [activeIndex, loadMoreReels, loading, reels.length])

  const scrollToIndex = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(reels.length - 1, nextIdx))
      const target = slideRefs.current[clamped]
      if (target) {
        target.scrollIntoView({behavior: 'smooth', block: 'start'})
        setActiveIndex(clamped)
      }
    },
    [reels.length],
  )

  const onClose = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack()
    } else {
      ;(navigation as unknown as {navigate: (screen: string) => void}).navigate(
        'Home',
      )
    }
  }, [navigation])

  const onUploadReel = useCallback(() => {
    requireAuth(() => {
      openComposer({
        openGallery: true,
        logContext: 'Fab',
        onPost: () => {
          setTimeout(() => {
            void loadReels()
          }, 1200)
        },
      })
    })
  }, [loadReels, openComposer, requireAuth])

  // Keyboard navigation (ArrowDown/Up, j/k, m mute, Escape exit)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        (e.target as HTMLElement | null)?.isContentEditable
      ) {
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault()
        scrollToIndex(activeIndex + 1)
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault()
        scrollToIndex(activeIndex - 1)
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault()
        setMuted(prev => !prev)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeIndex, onClose, scrollToIndex])

  // On unmount of VideoFeed, pause and clear src on all video elements inside scrollerRef.current
  useEffect(() => {
    return () => {
      if (scrollerRef.current) {
        scrollerRef.current.querySelectorAll('video').forEach(v => {
          try {
            v.pause()
            v.muted = true
            v.removeAttribute('src')
            v.load()
          } catch {}
        })
      }
    }
  }, [])

  // Track which vertical reel slide is currently snapped in view
  useEffect(() => {
    const root = scrollerRef.current
    if (!root || reels.length === 0) return
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number(
              (entry.target as HTMLElement).dataset.reelIndex ?? '0',
            )
            if (Number.isFinite(idx)) {
              setActiveIndex(idx)
            }
          }
        }
      },
      {root, threshold: [0.6, 0.85]},
    )
    for (const el of slideRefs.current) {
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [reels])

  // Lightweight onScroll listener (rAF) in addition to IntersectionObserver
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || reels.length === 0) return

    let rafId: number | null = null
    const handleScroll = () => {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        if (!scroller) return
        const h = scroller.clientHeight || window.innerHeight
        if (h > 0) {
          const rawIdx = Math.round(scroller.scrollTop / h)
          const clamped = Math.max(0, Math.min(reels.length - 1, rawIdx))
          setActiveIndex(clamped)
          const videos = scroller.querySelectorAll('video')
          videos.forEach(v => {
            const slide = v.closest('[data-reel-index]')
            const reelIdx = slide
              ? Number(slide.getAttribute('data-reel-index'))
              : null
            if (reelIdx !== null && reelIdx !== clamped) {
              try {
                v.pause()
                v.muted = true
              } catch {}
            }
          })
        }
      })
    }

    scroller.addEventListener('scroll', handleScroll, {passive: true})
    return () => {
      scroller.removeEventListener('scroll', handleScroll)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [reels.length])

  // Pause and mute all video elements in scrollerRef that don't match activeIndex
  useEffect(() => {
    if (!scrollerRef.current) return
    const videos = scrollerRef.current.querySelectorAll('video')
    videos.forEach(v => {
      const slide = v.closest('[data-reel-index]')
      const reelIdx = slide
        ? Number(slide.getAttribute('data-reel-index'))
        : null
      if (reelIdx !== null && reelIdx !== activeIndex) {
        try {
          v.pause()
          v.muted = true
        } catch {}
      }
    })
  }, [activeIndex])

  return (
    <div
      data-testid="quantzingReelsViewer"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        backgroundColor: '#000000',
        color: '#E7E9EA',
        display: 'flex',
        flexDirection: 'column',
        height: '100dvh',
        width: '100%',
        overflow: 'hidden',
      }}>
      <style
        dangerouslySetInnerHTML={{
          __html:
            '@keyframes qzReelHeartPop{0%{opacity:0;transform:translate(-50%,-50%) scale(0.5);}25%{opacity:1;transform:translate(-50%,-50%) scale(1.15);}65%{opacity:0.95;transform:translate(-50%,-50%) scale(1);}100%{opacity:0;transform:translate(-50%,-68%) scale(1.25);}}',
        }}
      />
      {/* Top Overlay Header */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: gtMobile ? '16px 24px' : '12px 14px',
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0) 100%)',
          pointerEvents: controlsHidden ? 'none' : 'auto',
          opacity: controlsHidden ? 0 : 1,
          transition: 'opacity 200ms ease-in-out',
        }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            pointerEvents: controlsHidden ? 'none' : 'auto',
          }}>
          <Pressable
            testID="reelsBackBtn"
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close Reels"
            accessibilityHint=""
            style={({pressed}) => [
              a.align_center,
              a.justify_center,
              a.rounded_full,
              {
                width: 40,
                height: 40,
                backgroundColor: 'rgba(15, 20, 25, 0.72)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.16)',
                opacity: pressed ? 0.75 : 1,
              },
              web({cursor: 'pointer', backdropFilter: 'blur(10px)'}),
            ]}>
            <ArrowLeftIcon width={20} fill="#FFFFFF" />
          </Pressable>
        </div>

        <div style={{pointerEvents: controlsHidden ? 'none' : 'auto'}}>
          <Pressable
            testID="reelsUploadBtn"
            onPress={onUploadReel}
            accessibilityRole="button"
            accessibilityLabel="Post Reel"
            accessibilityHint=""
            style={({pressed}) => [
              a.align_center,
              a.justify_center,
              a.rounded_full,
              {
                width: 40,
                height: 40,
                backgroundColor: 'rgba(15, 20, 25, 0.72)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.16)',
                opacity: pressed ? 0.75 : 1,
              },
              web({cursor: 'pointer', backdropFilter: 'blur(10px)'}),
            ]}>
            <PlusIcon width={18} fill="#FFFFFF" />
          </Pressable>
        </div>
      </div>

      {/* Desktop Up/Down Reel Switch Arrows */}
      {gtMobile && reels.length > 1 && (
        <div
          style={{
            position: 'absolute',
            right: 24,
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            pointerEvents: controlsHidden ? 'none' : 'auto',
            opacity: controlsHidden ? 0 : 1,
            transition: 'opacity 200ms ease-in-out',
          }}>
          <Pressable
            testID="reelsPrevBtn"
            onPress={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex === 0}
            accessibilityRole="button"
            accessibilityLabel="Previous Reel"
            accessibilityHint=""
            style={({pressed}) => [
              a.align_center,
              a.justify_center,
              a.rounded_full,
              {
                width: 44,
                height: 44,
                backgroundColor: 'rgba(22, 24, 28, 0.8)',
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.16)',
                opacity: activeIndex === 0 ? 0.35 : pressed ? 0.75 : 1,
              },
              web({cursor: activeIndex === 0 ? 'default' : 'pointer'}),
            ]}>
            <ChevronUpIcon width={20} fill="#FFFFFF" />
          </Pressable>
          <Pressable
            testID="reelsNextBtn"
            onPress={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex >= reels.length - 1}
            accessibilityRole="button"
            accessibilityLabel="Next Reel"
            accessibilityHint=""
            style={({pressed}) => [
              a.align_center,
              a.justify_center,
              a.rounded_full,
              {
                width: 44,
                height: 44,
                backgroundColor: 'rgba(22, 24, 28, 0.8)',
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.16)',
                opacity:
                  activeIndex >= reels.length - 1 ? 0.35 : pressed ? 0.75 : 1,
              },
              web({
                cursor: activeIndex >= reels.length - 1 ? 'default' : 'pointer',
              }),
            ]}>
            <ChevronDownIcon width={20} fill="#FFFFFF" />
          </Pressable>
        </div>
      )}

      {/* Body: Loading / Error / Empty / Vertical Snap Feed */}
      {loading ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            flexDirection: 'column',
          }}>
          <Loader size="xl" fill="#1D9BF0" />
          <Text style={[a.text_sm, {color: '#94A3B8'}]}>
            Loading QuantZing Reels...
          </Text>
        </div>
      ) : loadError ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}>
          <View
            testID="reelsErrorState"
            style={{
              maxWidth: 360,
              width: '100%',
              padding: 28,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: '#2F3336',
              backgroundColor: '#16181C',
              alignItems: 'center',
              gap: 14,
            }}>
            <VideoClipIcon width={42} fill="#F4212E" />
            <Text
              style={[
                a.text_xl,
                a.font_bold,
                a.text_center,
                {color: '#E7E9EA'},
              ]}>
              Could not load Reels
            </Text>
            <Text
              style={[
                a.text_sm,
                a.text_center,
                {color: '#94A3B8', lineHeight: 20},
              ]}>
              {loadError}
            </Text>
            <Pressable
              testID="reelsRetryBtn"
              onPress={() => void loadReels()}
              accessibilityRole="button"
              accessibilityLabel="Retry loading Reels"
              accessibilityHint=""
              style={({pressed}) => [
                a.rounded_full,
                a.align_center,
                a.justify_center,
                {
                  height: 44,
                  paddingHorizontal: 24,
                  backgroundColor: '#EFF3F4',
                  opacity: pressed ? 0.85 : 1,
                },
                web({cursor: 'pointer'}),
              ]}>
              <Text style={[a.text_md, a.font_bold, {color: '#0F1419'}]}>
                Retry
              </Text>
            </Pressable>
          </View>
        </div>
      ) : reels.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}>
          <View
            style={{
              maxWidth: 360,
              width: '100%',
              padding: 28,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: '#2F3336',
              backgroundColor: '#16181C',
              alignItems: 'center',
              gap: 14,
            }}>
            <VideoClipIcon width={42} fill="#1D9BF0" />
            <Text
              style={[
                a.text_xl,
                a.font_bold,
                a.text_center,
                {color: '#E7E9EA'},
              ]}>
              No Reels yet
            </Text>
            <Text
              style={[
                a.text_sm,
                a.text_center,
                {color: '#94A3B8', lineHeight: 20},
              ]}>
              Upload your first video Zing and it will appear right here in
              full-screen vertical Reels.
            </Text>
            <Pressable
              onPress={onUploadReel}
              accessibilityRole="button"
              accessibilityLabel="Upload first Reel"
              accessibilityHint=""
              style={({pressed}) => [
                a.rounded_full,
                a.align_center,
                a.justify_center,
                {
                  height: 44,
                  paddingHorizontal: 24,
                  backgroundColor: '#EFF3F4',
                  opacity: pressed ? 0.85 : 1,
                },
                web({cursor: 'pointer'}),
              ]}>
              <Text style={[a.text_md, a.font_bold, {color: '#0F1419'}]}>
                Upload a Reel
              </Text>
            </Pressable>
          </View>
        </div>
      ) : (
        <div
          ref={scrollerRef}
          data-testid="reelsScrollContainer"
          style={{
            flex: 1,
            height: '100dvh',
            overflowY: 'auto',
            scrollSnapType: 'y mandatory',
            WebkitOverflowScrolling: 'touch',
            scrollbarWidth: 'none',
          }}>
          {reels.map((item, idx) => (
            <div
              key={item.post.uri}
              data-reel-index={idx}
              ref={el => {
                slideRefs.current[idx] = el
              }}
              style={{
                height: '100dvh',
                width: '100%',
                scrollSnapAlign: 'start',
                scrollSnapStop: 'always',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                backgroundColor: '#000000',
              }}>
              <ReelSlide
                item={item}
                isActive={idx === activeIndex}
                shouldMountVideo={Math.abs(idx - activeIndex) <= 1}
                muted={muted}
                onToggleMute={() => setMuted(m => !m)}
                currentUserDid={currentAccount?.did}
                gtMobile={gtMobile}
                isCompactHeight={isCompactHeight}
                controlsHidden={controlsHidden}
                onToggleControls={() => setControlsHidden(h => !h)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ReelSlide({
  item,
  isActive,
  shouldMountVideo,
  muted,
  onToggleMute,
  currentUserDid,
  gtMobile,
  isCompactHeight: _isCompactHeight,
  controlsHidden,
  onToggleControls,
}: {
  item: ReelItem
  isActive: boolean
  shouldMountVideo: boolean
  muted: boolean
  onToggleMute: () => void
  currentUserDid?: string
  gtMobile: boolean
  isCompactHeight: boolean
  controlsHidden: boolean
  onToggleControls: () => void
}) {
  const {post} = item
  const queryClient = useQueryClient()
  const client = useAppviewClient()
  const requireAuth = useRequireAuth()
  const {openComposer} = useOpenComposer()
  const navigation = useNavigation<NavigationProp>()

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const hlsRef = useRef<Hls | null>(null)
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive
  const isHlsPlaylist = useMemo(
    () => /\.m3u8(?:$|\?)/i.test(item.playlist),
    [item.playlist],
  )
  const [mediaReady, setMediaReady] = useState(!isHlsPlaylist)
  const [paused, setPaused] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [playbackFailed, setPlaybackFailed] = useState(false)
  const [retrySeq, setRetrySeq] = useState(0)
  const [progress, setProgress] = useState(0)
  const [heartBurst, setHeartBurst] = useState<{
    id: number
    x: number
    y: number
  } | null>(null)

  const [likeUri, setLikeUri] = useState<string | undefined>(post.viewer?.like)
  const [likeCount, setLikeCount] = useState<number>(post.likeCount ?? 0)
  const [repostUri, setRepostUri] = useState<string | undefined>(
    post.viewer?.repost,
  )
  const [repostCount, setRepostCount] = useState<number>(post.repostCount ?? 0)
  const [bookmarked, setBookmarked] = useState<boolean>(
    Boolean(post.viewer?.bookmarked),
  )
  const [followUri, setFollowUri] = useState<string | undefined>(
    post.author.viewer?.following,
  )

  const likePendingRef = useRef(false)
  const repostPendingRef = useRef(false)
  const bookmarkPendingRef = useRef(false)
  const followPendingRef = useRef(false)
  const lastTapTimeRef = useRef(0)
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const heartBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isOwnPost = currentUserDid === post.author.did
  const recordText = String(
    (post.record as {text?: string} | undefined)?.text || '',
  )
  const rkey = useMemo(() => {
    try {
      return new AtUri(post.uri).rkey
    } catch {
      return ''
    }
  }, [post.uri])

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current)
      if (heartBurstTimerRef.current) clearTimeout(heartBurstTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!shouldMountVideo) {
      setMediaReady(!isHlsPlaylist)
      setIsBuffering(false)
      return
    }
    const video = videoRef.current
    if (!video) return
    if (!isHlsPlaylist) {
      video.src = item.playlist
      setMediaReady(true)
      return () => {
        video.removeAttribute('src')
        video.load()
      }
    }

    let cancelled = false
    let instance: Hls | null = null
    setMediaReady(false)
    setPlaybackFailed(false)

    void loadHls()
      .then(HlsClass => {
        if (cancelled || !videoRef.current) return
        if (HlsClass.isSupported()) {
          instance = new HlsClass({
            maxMaxBufferLength: 10,
          })
          hlsRef.current = instance
          instance.attachMedia(videoRef.current)
          instance.loadSource(item.playlist)
          instance.on(HlsClass.Events.MANIFEST_PARSED, () => {
            if (!cancelled) {
              setMediaReady(true)
              setPlaybackFailed(false)
            }
          })
          instance.on(HlsClass.Events.ERROR, (_event, data) => {
            if (data.fatal && instance) {
              if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR) {
                instance.startLoad()
              } else if (data.type === HlsClass.ErrorTypes.MEDIA_ERROR) {
                instance.recoverMediaError()
              } else {
                setPlaybackFailed(true)
                setIsBuffering(false)
              }
            }
          })
        } else if (
          videoRef.current.canPlayType('application/vnd.apple.mpegurl')
        ) {
          videoRef.current.src = item.playlist
          setMediaReady(true)
        }
      })
      .catch(() => {
        if (!cancelled && videoRef.current) {
          videoRef.current.src = item.playlist
          setMediaReady(true)
        }
      })

    return () => {
      cancelled = true
      if (instance) {
        instance.detachMedia()
        instance.destroy()
        hlsRef.current = null
      } else if (video) {
        video.removeAttribute('src')
        video.load()
      }
    }
  }, [isHlsPlaylist, item.playlist, retrySeq, shouldMountVideo])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = muted || !isActive
  }, [muted, isActive, shouldMountVideo])

  useEffect(() => {
    if (!isActive || typeof window === 'undefined') return
    void fetch('/api/quantzing/views/record', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({uris: [post.uri]}),
    }).catch(() => {})
  }, [isActive, post.uri])

  useEffect(() => {
    if (!shouldMountVideo) return
    const v = videoRef.current
    if (!v) return
    if (isActive && !paused) {
      if (!mediaReady || v.readyState < 3) {
        setIsBuffering(true)
      }
      if (mediaReady) {
        void v
          .play()
          .then(() => {
            if (!isActiveRef.current) {
              v.pause()
              v.muted = true
            }
          })
          .catch(() => {
            // Browser autoplay policy fallback: retry muted
            if (!isActiveRef.current) {
              v.pause()
              v.muted = true
              return
            }
            v.muted = true
            v.play()
              .then(() => {
                if (!isActiveRef.current) {
                  v.pause()
                  v.muted = true
                }
              })
              .catch(() => {})
          })
      }
    } else if (!isActive || paused) {
      v.pause()
      v.muted = true
      setIsBuffering(false)
      if (!isActive) {
        v.currentTime = 0
        setPaused(false)
      }
    }
  }, [isActive, mediaReady, paused, shouldMountVideo])

  const onTogglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      setPaused(false)
      v.play()
        .then(() => {
          if (!isActiveRef.current) {
            v.pause()
            v.muted = true
          }
        })
        .catch(() => {})
    } else {
      setPaused(true)
      v.pause()
    }
  }, [])

  const onToggleLike = useCallback(() => {
    requireAuth(async () => {
      if (!currentUserDid || likePendingRef.current) return
      likePendingRef.current = true
      const prevUri = likeUri
      const prevCount = likeCount
      try {
        if (prevUri) {
          setLikeUri(undefined)
          setLikeCount(Math.max(0, prevCount - 1))
          const parsed = new AtUri(prevUri)
          await client.call(com.atproto.repo.deleteRecord, {
            repo: currentUserDid as AtIdentifierString,
            collection: 'app.bsky.feed.like',
            rkey: parsed.rkey,
          })
          updatePostShadow(queryClient, post.uri, {likeUri: undefined})
          void queryClient.invalidateQueries({queryKey: ['liked-by', post.uri]})
        } else {
          setLikeCount(prevCount + 1)
          const res = await client.call(com.atproto.repo.createRecord, {
            repo: currentUserDid as AtIdentifierString,
            collection: 'app.bsky.feed.like',
            record: {
              $type: 'app.bsky.feed.like',
              subject: {uri: post.uri, cid: post.cid},
              createdAt: new Date().toISOString(),
            },
          })
          setLikeUri(res.uri)
          updatePostShadow(queryClient, post.uri, {likeUri: res.uri})
          void queryClient.invalidateQueries({queryKey: ['liked-by', post.uri]})
        }
      } catch {
        setLikeUri(prevUri)
        setLikeCount(prevCount)
        Toast.show('Could not update like', {type: 'error'})
      } finally {
        likePendingRef.current = false
      }
    })
  }, [
    client,
    currentUserDid,
    likeCount,
    likeUri,
    post.cid,
    post.uri,
    queryClient,
    requireAuth,
  ])

  const onToggleRepost = useCallback(() => {
    requireAuth(async () => {
      if (!currentUserDid || repostPendingRef.current) return
      repostPendingRef.current = true
      const prevUri = repostUri
      const prevCount = repostCount
      try {
        if (prevUri) {
          setRepostUri(undefined)
          setRepostCount(Math.max(0, prevCount - 1))
          const parsed = new AtUri(prevUri)
          await client.call(com.atproto.repo.deleteRecord, {
            repo: currentUserDid as AtIdentifierString,
            collection: 'app.bsky.feed.repost',
            rkey: parsed.rkey,
          })
          updatePostShadow(queryClient, post.uri, {repostUri: undefined})
          void queryClient.invalidateQueries({
            queryKey: ['post-reposted-by', post.uri],
          })
        } else {
          setRepostCount(prevCount + 1)
          const res = await client.call(com.atproto.repo.createRecord, {
            repo: currentUserDid as AtIdentifierString,
            collection: 'app.bsky.feed.repost',
            record: {
              $type: 'app.bsky.feed.repost',
              subject: {uri: post.uri, cid: post.cid},
              createdAt: new Date().toISOString(),
            },
          })
          setRepostUri(res.uri)
          updatePostShadow(queryClient, post.uri, {repostUri: res.uri})
          void queryClient.invalidateQueries({
            queryKey: ['post-reposted-by', post.uri],
          })
        }
      } catch {
        setRepostUri(prevUri)
        setRepostCount(prevCount)
        Toast.show('Could not update Rezing', {type: 'error'})
      } finally {
        repostPendingRef.current = false
      }
    })
  }, [
    client,
    currentUserDid,
    post.cid,
    post.uri,
    queryClient,
    repostCount,
    repostUri,
    requireAuth,
  ])

  const onToggleBookmark = useCallback(() => {
    requireAuth(async () => {
      if (bookmarkPendingRef.current) return
      bookmarkPendingRef.current = true
      const prevBookmarked = bookmarked
      try {
        if (prevBookmarked) {
          setBookmarked(false)
          await client.call(app.bsky.bookmark.deleteBookmark, {uri: post.uri})
          updatePostShadow(queryClient, post.uri, {bookmarked: false})
        } else {
          setBookmarked(true)
          await client.call(app.bsky.bookmark.createBookmark, {
            uri: post.uri,
            cid: post.cid,
          })
          updatePostShadow(queryClient, post.uri, {bookmarked: true})
          Toast.show('Saved to Bookmarks', {type: 'success'})
        }
      } catch {
        setBookmarked(prevBookmarked)
        Toast.show('Could not update bookmark', {type: 'error'})
      } finally {
        bookmarkPendingRef.current = false
      }
    })
  }, [bookmarked, client, post.cid, post.uri, queryClient, requireAuth])

  const onToggleFollow = useCallback(() => {
    requireAuth(async () => {
      if (!currentUserDid || isOwnPost || followPendingRef.current) return
      followPendingRef.current = true
      const prevFollowUri = followUri
      try {
        if (prevFollowUri) {
          setFollowUri(undefined)
          const parsed = new AtUri(prevFollowUri)
          await client.call(com.atproto.repo.deleteRecord, {
            repo: currentUserDid as AtIdentifierString,
            collection: 'app.bsky.graph.follow',
            rkey: parsed.rkey,
          })
        } else {
          const res = await client.call(com.atproto.repo.createRecord, {
            repo: currentUserDid as AtIdentifierString,
            collection: 'app.bsky.graph.follow',
            record: {
              $type: 'app.bsky.graph.follow',
              subject: post.author.did,
              createdAt: new Date().toISOString(),
            },
          })
          setFollowUri(res.uri)
        }
      } catch {
        setFollowUri(prevFollowUri)
        Toast.show('Could not update follow', {type: 'error'})
      } finally {
        followPendingRef.current = false
      }
    })
  }, [
    client,
    currentUserDid,
    followUri,
    isOwnPost,
    post.author.did,
    requireAuth,
  ])

  const onReply = useCallback(() => {
    requireAuth(() => {
      openComposer({
        replyTo: {
          uri: post.uri,
          cid: post.cid,
          text: recordText,
          author: post.author,
          embed: post.embed,
        },
        logContext: 'PostReply',
      })
    })
  }, [openComposer, post, recordText, requireAuth])

  const onShare = useCallback(async () => {
    if (typeof window === 'undefined') return
    const url = `${window.location.origin}/profile/${post.author.handle}/post/${rkey}`
    try {
      await navigator.clipboard.writeText(url)
      Toast.show('Reel link copied', {type: 'success'})
    } catch {
      Toast.show(url, {type: 'info'})
    }
  }, [post.author.handle, rkey])

  const onOpenProfile = useCallback(() => {
    navigation.navigate('Profile', {name: post.author.handle})
  }, [navigation, post.author.handle])

  const onOpenThread = useCallback(() => {
    if (!rkey) return
    navigation.navigate('PostThread', {
      name: post.author.handle,
      rkey,
    } as CommonNavigatorParams['PostThread'])
  }, [navigation, post.author.handle, rkey])

  const onStageClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const now = Date.now()
      const rect = e.currentTarget.getBoundingClientRect()
      const tapX = e.clientX - rect.left
      const tapY = e.clientY - rect.top
      if (now - lastTapTimeRef.current < 280) {
        lastTapTimeRef.current = 0
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current)
          singleTapTimerRef.current = null
        }
        setHeartBurst({id: now, x: tapX, y: tapY})
        if (heartBurstTimerRef.current) {
          clearTimeout(heartBurstTimerRef.current)
        }
        heartBurstTimerRef.current = setTimeout(() => {
          setHeartBurst(null)
        }, 650)
        if (!likeUri) {
          onToggleLike()
        }
      } else {
        lastTapTimeRef.current = now
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current)
        }
        singleTapTimerRef.current = setTimeout(() => {
          singleTapTimerRef.current = null
          onToggleControls()
        }, 240)
      }
    },
    [likeUri, onToggleControls, onToggleLike],
  )

  const frameStyle: React.CSSProperties = gtMobile
    ? {
        position: 'relative',
        height: 'calc(100dvh - 24px)',
        maxHeight: 920,
        width: 'min(520px, calc(100% - 140px))',
        borderRadius: 18,
        overflow: 'hidden',
        backgroundColor: '#0A0A0A',
        border: '1px solid #2F3336',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }
    : {
        position: 'relative',
        height: '100dvh',
        width: '100%',
        overflow: 'hidden',
        backgroundColor: '#000000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }

  const isVerified = post.author.verification?.verifiedStatus === 'valid'

  return (
    <div style={frameStyle}>
      {shouldMountVideo ? (
        <video
          ref={videoRef}
          poster={item.thumbnail}
          playsInline
          loop
          muted={muted || !isActive}
          preload={isActive ? 'auto' : 'metadata'}
          onLoadStart={() => {
            if (isActive) setIsBuffering(true)
          }}
          onWaiting={() => {
            if (isActive) setIsBuffering(true)
          }}
          onCanPlay={() => {
            const v = videoRef.current
            if (!isActiveRef.current && v) {
              v.pause()
              v.muted = true
            }
            setIsBuffering(false)
            setPlaybackFailed(false)
          }}
          onPlaying={() => {
            const v = videoRef.current
            if (!isActiveRef.current && v) {
              v.pause()
              v.muted = true
            }
            setIsBuffering(false)
            setPlaybackFailed(false)
          }}
          onLoadedData={() => {
            setIsBuffering(false)
            setPlaybackFailed(false)
          }}
          onError={() => {
            setIsBuffering(false)
            setPlaybackFailed(true)
          }}
          onEnded={e => {
            const el = e.currentTarget
            if (!isActiveRef.current) {
              el.pause()
              el.muted = true
              return
            }
            el.currentTime = 0
            if (hlsRef.current) {
              hlsRef.current.startLoad(0)
            }
            el.play()
              .then(() => {
                if (!isActiveRef.current) {
                  el.pause()
                  el.muted = true
                }
              })
              .catch(() => {})
          }}
          onClick={onStageClick}
          onTimeUpdate={e => {
            const el = e.currentTarget
            if (el.duration > 0) {
              setProgress(Math.min(1, el.currentTime / el.duration))
            }
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            cursor: 'pointer',
            backgroundColor: '#000000',
          }}
        />
      ) : (
        <div
          data-testid="reelPosterPlaceholder"
          style={{
            width: '100%',
            height: '100%',
            backgroundColor: '#000000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          {item.thumbnail ? (
            <img
              src={item.thumbnail}
              alt={item.alt || 'Reel preview'}
              loading="lazy"
              decoding="async"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                backgroundColor: '#000000',
              }}
            />
          ) : null}
        </div>
      )}

      {isActive && playbackFailed && (
        <div
          data-testid="reelErrorOverlay"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.55)',
            zIndex: 5,
          }}>
          <Pressable
            onPress={() => {
              setPlaybackFailed(false)
              setIsBuffering(true)
              setRetrySeq(n => n + 1)
              const v = videoRef.current
              if (v && !isHlsPlaylist) {
                v.load()
                v.play()
                  .then(() => {
                    if (!isActiveRef.current) {
                      v.pause()
                      v.muted = true
                    }
                  })
                  .catch(() => {})
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Retry Video"
            accessibilityHint=""
            style={({pressed}) => [
              a.rounded_full,
              a.px_lg,
              a.py_sm,
              {
                backgroundColor: 'rgba(15, 20, 25, 0.85)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.25)',
                opacity: pressed ? 0.75 : 1,
              },
              web({cursor: 'pointer', backdropFilter: 'blur(8px)'}),
            ]}>
            <Text style={[a.text_sm, a.font_bold, {color: '#FFFFFF'}]}>
              Video unavailable · Tap to retry
            </Text>
          </Pressable>
        </div>
      )}

      {isActive && isBuffering && !paused && !playbackFailed && (
        <div
          data-testid="reelBufferingSpinner"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 3,
          }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              backgroundColor: 'rgba(15, 20, 25, 0.56)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backdropFilter: 'blur(6px)',
            }}>
            <Loader size="lg" fill="#1D9BF0" />
          </div>
        </div>
      )}

      {heartBurst && (
        <div
          key={heartBurst.id}
          data-testid="reelDoubleTapHeart"
          style={{
            position: 'absolute',
            left: heartBurst.x > 0 ? heartBurst.x : '50%',
            top: heartBurst.y > 0 ? heartBurst.y : '50%',
            transform: 'translate(-50%, -50%) scale(1)',
            pointerEvents: 'none',
            zIndex: 6,
            filter: 'drop-shadow(0 6px 20px rgba(249, 24, 128, 0.55))',
            animation:
              'qzReelHeartPop 650ms cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}>
          <HeartFilledIcon width={84} fill="#F91880" />
        </div>
      )}

      {shouldMountVideo && paused && (
        <div
          onClick={onTogglePlay}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.22)',
            cursor: 'pointer',
            zIndex: 4,
          }}>
          <div
            style={{
              width: 68,
              height: 68,
              borderRadius: '50%',
              backgroundColor: 'rgba(15,20,25,0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid rgba(255,255,255,0.2)',
            }}>
            <PlayIcon width={28} fill="#FFFFFF" />
          </div>
        </div>
      )}

      {/* Sleek X-Style Bottom Overlay */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 8,
          padding: '48px 16px 14px 16px',
          background:
            'linear-gradient(0deg, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.6) 65%, rgba(0,0,0,0) 100%)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          pointerEvents: controlsHidden ? 'none' : 'auto',
          opacity: controlsHidden ? 0 : 1,
          transition: 'opacity 200ms ease-in-out',
        }}>
        {/* Row 1: Creator Avatar + Display Name + Verified badge + @handle + Follow pill */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}>
          <Pressable
            onPress={onOpenProfile}
            accessibilityRole="button"
            accessibilityLabel={post.author.handle}
            accessibilityHint=""
            style={[
              a.flex_row,
              a.align_center,
              a.gap_sm,
              a.flex_1,
              {minWidth: 0},
            ]}>
            <UserAvatar avatar={post.author.avatar} size={32} type="user" />
            <View
              style={[
                a.flex_row,
                a.align_center,
                a.gap_xs,
                a.flex_shrink,
                {minWidth: 0},
              ]}>
              <Text
                numberOfLines={1}
                style={[a.text_sm, a.font_bold, {color: '#FFFFFF'}]}>
                {post.author.displayName || post.author.handle}
              </Text>
              {isVerified && <VerifiedIcon width={14} fill="#1D9BF0" />}
              <Text
                numberOfLines={1}
                style={[a.text_xs, {color: 'rgba(231,233,234,0.75)'}]}>
                @{post.author.handle}
              </Text>
            </View>
          </Pressable>

          {!isOwnPost && (
            <Pressable
              testID="reelFollowBtn"
              onPress={onToggleFollow}
              accessibilityRole="button"
              accessibilityLabel={followUri ? 'Unfollow' : 'Follow'}
              accessibilityHint=""
              style={({pressed}) => [
                a.rounded_full,
                {
                  paddingHorizontal: 14,
                  paddingVertical: 5,
                  backgroundColor: followUri
                    ? 'rgba(255,255,255,0.16)'
                    : '#EFF3F4',
                  borderWidth: followUri ? 1 : 0,
                  borderColor: 'rgba(255,255,255,0.35)',
                  opacity: pressed ? 0.8 : 1,
                },
                web({cursor: 'pointer'}),
              ]}>
              <Text
                style={[
                  a.text_xs,
                  a.font_bold,
                  {color: followUri ? '#FFFFFF' : '#0F1419'},
                ]}>
                {followUri ? 'Following' : 'Follow'}
              </Text>
            </Pressable>
          )}
        </div>

        {/* Row 2: Caption text (max 2 lines, tap to open thread) */}
        {recordText.length > 0 && (
          <Pressable onPress={onOpenThread} accessibilityRole="button">
            <Text
              numberOfLines={2}
              style={[a.text_sm, {color: '#E7E9EA', lineHeight: 19}]}>
              {recordText}
            </Text>
          </Pressable>
        )}

        {/* Row 3: X-Style Bottom Horizontal Action Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: 4,
          }}>
          {/* Play/Pause control */}
          <Pressable
            testID="reelPlayPauseBtn"
            onPress={onTogglePlay}
            accessibilityRole="button"
            accessibilityLabel={paused ? 'Play' : 'Pause'}
            accessibilityHint=""
            style={({pressed}) => [
              a.flex_row,
              a.align_center,
              a.gap_2xs,
              {opacity: pressed ? 0.65 : 1, padding: 4},
              web({cursor: 'pointer'}),
            ]}>
            {paused ? (
              <PlayIcon width={20} fill="#FFFFFF" />
            ) : (
              <PauseIcon width={20} fill="#FFFFFF" />
            )}
          </Pressable>

          {/* Reply */}
          <Pressable
            testID="reelReplyBtn"
            onPress={onReply}
            accessibilityRole="button"
            accessibilityLabel="Reply"
            accessibilityHint=""
            style={({pressed}) => [
              a.flex_row,
              a.align_center,
              a.gap_2xs,
              {opacity: pressed ? 0.65 : 1, padding: 4},
              web({cursor: 'pointer'}),
            ]}>
            <ReplyIcon width={19} fill="#FFFFFF" />
            <Text style={[a.text_xs, a.font_semi_bold, {color: '#FFFFFF'}]}>
              {formatCompact(post.replyCount ?? 0)}
            </Text>
          </Pressable>

          {/* Rezing / Repost */}
          <Pressable
            testID="reelRezingBtn"
            onPress={onToggleRepost}
            accessibilityRole="button"
            accessibilityLabel="Rezing"
            accessibilityHint=""
            style={({pressed}) => [
              a.flex_row,
              a.align_center,
              a.gap_2xs,
              {opacity: pressed ? 0.65 : 1, padding: 4},
              web({cursor: 'pointer'}),
            ]}>
            <RepostIcon width={19} fill={repostUri ? '#00BA7C' : '#FFFFFF'} />
            <Text
              style={[
                a.text_xs,
                a.font_semi_bold,
                {color: repostUri ? '#00BA7C' : '#FFFFFF'},
              ]}>
              {formatCompact(repostCount)}
            </Text>
          </Pressable>

          {/* Like */}
          <Pressable
            testID="reelLikeBtn"
            onPress={onToggleLike}
            accessibilityRole="button"
            accessibilityLabel="Like"
            accessibilityHint=""
            style={({pressed}) => [
              a.flex_row,
              a.align_center,
              a.gap_2xs,
              {opacity: pressed ? 0.65 : 1, padding: 4},
              web({cursor: 'pointer'}),
            ]}>
            {likeUri ? (
              <HeartFilledIcon width={19} fill="#F91880" />
            ) : (
              <HeartIcon width={19} fill="#FFFFFF" />
            )}
            <Text
              style={[
                a.text_xs,
                a.font_semi_bold,
                {color: likeUri ? '#F91880' : '#FFFFFF'},
              ]}>
              {formatCompact(likeCount)}
            </Text>
          </Pressable>

          {/* Bookmark */}
          <Pressable
            testID="reelBookmarkBtn"
            onPress={onToggleBookmark}
            accessibilityRole="button"
            accessibilityLabel="Bookmark"
            accessibilityHint=""
            style={({pressed}) => [
              a.flex_row,
              a.align_center,
              a.gap_2xs,
              {opacity: pressed ? 0.65 : 1, padding: 4},
              web({cursor: 'pointer'}),
            ]}>
            {bookmarked ? (
              <BookmarkFilledIcon width={19} fill="#1D9BF0" />
            ) : (
              <BookmarkIcon width={19} fill="#FFFFFF" />
            )}
          </Pressable>

          {/* Share */}
          <Pressable
            testID="reelShareBtn"
            onPress={() => void onShare()}
            accessibilityRole="button"
            accessibilityLabel="Share"
            accessibilityHint=""
            style={({pressed}) => [
              a.flex_row,
              a.align_center,
              a.gap_2xs,
              {opacity: pressed ? 0.65 : 1, padding: 4},
              web({cursor: 'pointer'}),
            ]}>
            <ShareIcon width={19} fill="#FFFFFF" />
          </Pressable>

          {/* Mute/Sound toggle */}
          <Pressable
            testID="reelMuteBtn"
            onPress={onToggleMute}
            accessibilityRole="button"
            accessibilityLabel={muted ? 'Unmute' : 'Mute'}
            accessibilityHint=""
            style={({pressed}) => [
              a.flex_row,
              a.align_center,
              a.gap_2xs,
              {opacity: pressed ? 0.65 : 1, padding: 4},
              web({cursor: 'pointer'}),
            ]}>
            {muted ? (
              <MuteIcon width={19} fill="#FFFFFF" />
            ) : (
              <VolumeIcon width={19} fill="#FFFFFF" />
            )}
          </Pressable>
        </div>
      </div>

      {/* Bottom Scrubber Bar */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 3,
          backgroundColor: 'rgba(255,255,255,0.2)',
          zIndex: 9,
          opacity: controlsHidden ? 0 : 1,
          transition: 'opacity 200ms ease-in-out',
        }}>
        <div
          style={{
            height: '100%',
            width: `${Math.round(progress * 100)}%`,
            backgroundColor: '#1D9BF0',
            transition: 'width 120ms linear',
          }}
        />
      </div>
    </div>
  )
}
