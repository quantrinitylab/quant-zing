import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  type TextInputKeyPressEvent,
  View,
} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'
import Svg, {Path} from 'react-native-svg'
import {setStringAsync} from 'expo-clipboard'
import * as ImagePicker from 'expo-image-picker'
import {AtUri} from '@atproto/syntax'
import {useNavigation, useRoute} from '@react-navigation/native'

import {useOpenComposer} from '#/lib/hooks/useOpenComposer'
import {
  askQuanty,
  fetchLiveNetworkBriefing,
  getQuantZingColors,
  type LiveNetworkBriefing,
  type QuantyMode,
  type QuantyPostContext,
  type QuantySourceCitation,
  type QuantyTrendItem,
  streamQuantyChat,
  stripEmojisAndSymbols,
} from '#/lib/quantos/client'
import {
  appendQuantyThreadMessage,
  createQuantyThread,
  deleteQuantyThread,
  getActiveQuantySession,
  getQuantyThread,
  listQuantyThreads,
  QUANTY_SLASH_COMMANDS,
  type QuantyBridgeMode,
  type QuantySlashCommandHint,
  type QuantyThreadMessage,
  type QuantyThreadSummary,
  setActiveQuantySession,
  subscribeActiveQuantySession,
} from '#/lib/quantos/quantyBridge'
import {type NavigationProp} from '#/lib/routes/types'
import {useGetTrendsQuery} from '#/state/queries/trending/useGetTrendsQuery'
import {useRequireAuth, useSession} from '#/state/session'
import {atoms as a, useBreakpoints, useTheme, web} from '#/alf'
import {
  ArrowRotateClockwise_Stroke2_Corner0_Rounded as RefreshIcon,
  ArrowTop_Stroke2_Corner0_Rounded as ArrowUpIcon,
} from '#/components/icons/Arrow'
import {Atom_Stroke2_Corner0_Rounded as AtomIcon} from '#/components/icons/Atom'
import {BulletList_Stroke2_Corner0_Rounded as PollIcon} from '#/components/icons/BulletList'
import {Check_Stroke2_Corner0_Rounded as CheckIcon} from '#/components/icons/Check'
import {Clipboard_Stroke2_Corner2_Rounded as CopyIcon} from '#/components/icons/Clipboard'
import {Clock_Stroke2_Corner0_Rounded as HistoryIcon} from '#/components/icons/Clock'
import {Envelope_Stroke2_Corner0_Rounded as DmIcon} from '#/components/icons/Envelope'
import {Globe_Stroke2_Corner0_Rounded as GlobeIcon} from '#/components/icons/Globe'
import {Growth_Stroke2_Corner0_Rounded as AnalyticsIcon} from '#/components/icons/Growth'
import {Image_Stroke2_Corner2_Rounded as Image_Stroke2_Corner0_Rounded} from '#/components/icons/Image'
import {PageText_Stroke2_Corner0_Rounded as ArticleIcon} from '#/components/icons/Page'
import {PaperPlane_Stroke2_Corner0_Rounded as SendIcon} from '#/components/icons/PaperPlane'
import {PencilLine_Stroke2_Corner0_Rounded as DraftIcon} from '#/components/icons/Pencil'
import {PlusSmall_Stroke2_Corner0_Rounded as PlusIcon} from '#/components/icons/Plus'
import {Sparkle_Stroke2_Corner0_Rounded as SparkleIcon} from '#/components/icons/Sparkle'
import {TimesLarge_Stroke2_Corner0_Rounded as CloseIcon} from '#/components/icons/Times'
import {Trash_Stroke2_Corner0_Rounded as TrashIcon} from '#/components/icons/Trash'
import {Trending2_Stroke2_Corner2_Rounded as TrendingIcon} from '#/components/icons/Trending'
import {VerifiedCheck} from '#/components/icons/VerifiedCheck'
import * as Layout from '#/components/Layout'
import {QuantyActionCard} from '#/components/QuantZing/QuantyActionCard'
import {QuantyMarkdown} from '#/components/QuantZing/QuantyMarkdown'
import {QuantyToolTrace} from '#/components/QuantZing/QuantyToolTrace'
import * as Toast from '#/components/Toast'
import {Text} from '#/components/Typography'
import {IS_WEB} from '#/env'

export interface QuantyRouteParams {
  prompt?: string
  postUri?: string
  postText?: string
  authorHandle?: string
  triggerId?: number
}

interface QuickActionItem {
  id: string
  label: string
  subtitle: string
  template?: string
  autoCommand?: string
}

const QUICK_ACTIONS: QuickActionItem[] = [
  {
    id: 'zing',
    label: 'Post a Zing',
    subtitle: 'Draft and confirm a post',
    template: '/zing ',
  },
  {
    id: 'poll',
    label: 'Create Poll',
    subtitle: 'Launch an interactive poll',
    template: '/poll Question | Option 1 | Option 2',
  },
  {
    id: 'article',
    label: 'Draft Article',
    subtitle: 'Write a long-form piece',
    template: '/article Title | ',
  },
  {
    id: 'analytics',
    label: 'My Analytics',
    subtitle: 'Views and engagement',
    autoCommand: '/analytics',
  },
  {
    id: 'trends',
    label: 'Live Trends',
    subtitle: 'Top topics right now',
    autoCommand: '/trends',
  },
  {
    id: 'dm',
    label: 'Send DM',
    subtitle: 'Message an account',
    template: '/dm @handle ',
  },
]

interface StarterPillItem {
  id: string
  label: string
  prompt: string
  mode: QuantyBridgeMode
  signedInCommand?: string
}

const STARTER_PILLS: StarterPillItem[] = [
  {
    id: 'trending',
    label: "What's trending",
    prompt: "What's trending today on QuantZing? Give me a sharp briefing.",
    mode: 'pulse',
  },
  {
    id: 'draft',
    label: 'Draft a Zing',
    prompt:
      'Draft a sharp, original Zing under 260 characters about what people are talking about today.',
    mode: 'drafter',
  },
  {
    id: 'analyze',
    label: 'My analytics',
    prompt:
      'Analyze my QuantZing account engagement and suggest 3 high-impact improvements.',
    mode: 'ask',
    signedInCommand: '/analytics',
  },
]

function readWebFallbackParams(): QuantyRouteParams {
  if (!IS_WEB || typeof window === 'undefined') return {}
  try {
    const sp = new URLSearchParams(window.location.search)
    return {
      prompt: sp.get('prompt') || undefined,
      postUri: sp.get('postUri') || undefined,
      postText: sp.get('postText') || undefined,
      authorHandle: sp.get('authorHandle') || undefined,
    }
  } catch {
    return {}
  }
}

function MicIcon({
  size = 14,
  fill = '#000000',
}: {
  size?: number
  fill?: string
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"
        fill={fill}
      />
      <Path
        d="M19 10v2a7 7 0 0 1-14 0v-2a1 1 0 0 0-2 0v2a9 9 0 0 0 8 8.94V22a1 1 0 0 0 2 0v-1.06A9 9 0 0 0 21 12v-2a1 1 0 0 0-2 0Z"
        fill={fill}
      />
    </Svg>
  )
}

function ThumbsUpIcon({
  size = 14,
  fill = '#8B98A5',
}: {
  size?: number
  fill?: string
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M2 20h2c.55 0 1-.45 1-1v-9c0-.55-.45-1-1-1H2v11Zm19.83-7.12c.11-.25.17-.52.17-.8V11c0-1.1-.9-2-2-2h-5.5l.92-4.65c.05-.22.02-.46-.08-.66a1.002 1.002 0 0 0-.75-.54L13.5 3 7.88 8.62C7.32 9.18 7 9.95 7 10.75V19c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.48.14-.73v-.12Z"
        fill={fill}
      />
    </Svg>
  )
}

function ThumbsDownIcon({
  size = 14,
  fill = '#8B98A5',
}: {
  size?: number
  fill?: string
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22 4h-2c-.55 0-1 .45-1 1v9c0 .55.45 1 1 1h2V4ZM2.17 11.12c-.11.25-.17.52-.17.8V13c0 1.1.9 2 2 2h5.5l-.92 4.65c-.05.22-.02.46.08.66.1.2.3.36.54.44l1.04.25 5.62-5.62c.56-.56.88-1.33.88-2.13V5c0-1.1-.9-2-2-2H5.75c-.83 0-1.54.5-1.84 1.22l-3.02 7.05c-.09.23-.14.48-.14.73v.12Z"
        fill={fill}
      />
    </Svg>
  )
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

function toLegacyQuantyMode(mode: QuantyBridgeMode): QuantyMode {
  if (mode === 'control') return 'ask'
  return mode
}

function GrokThinkingIndicator({
  label,
  mutedColor,
  textColor,
}: {
  label: string
  mutedColor: string
  textColor: string
}) {
  const dot1 = useRef(new Animated.Value(0.25)).current
  const dot2 = useRef(new Animated.Value(0.25)).current
  const dot3 = useRef(new Animated.Value(0.25)).current

  useEffect(() => {
    const makePulse = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 420,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0.25,
            duration: 420,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.delay(Math.max(0, 360 - delay)),
        ]),
      )

    const a1 = makePulse(dot1, 0)
    const a2 = makePulse(dot2, 160)
    const a3 = makePulse(dot3, 320)
    a1.start()
    a2.start()
    a3.start()
    return () => {
      a1.stop()
      a2.stop()
      a3.stop()
    }
  }, [dot1, dot2, dot3])

  return (
    <View style={[a.gap_xs, a.py_xs]}>
      <View style={[a.flex_row, a.align_center, a.gap_xs]}>
        <SparkleIcon size="xs" fill={textColor} />
        <Text style={[a.text_xs, a.font_semi_bold, {color: textColor}]}>
          Quanty
        </Text>
      </View>
      <View style={[a.flex_row, a.align_center, a.gap_sm, {paddingTop: 2}]}>
        <View style={[a.flex_row, a.align_center, {gap: 5}]}>
          {[dot1, dot2, dot3].map((anim, idx) => (
            <Animated.View
              key={idx}
              style={{
                width: 6,
                height: 6,
                borderRadius: 99,
                backgroundColor: mutedColor,
                opacity: anim,
              }}
            />
          ))}
        </View>
        <Text style={[a.text_xs, {color: mutedColor}]}>{label}</Text>
      </View>
    </View>
  )
}

function PulsingCursor({color}: {color: string}) {
  const opacity = useRef(new Animated.Value(1)).current

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.15,
          duration: 380,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 380,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    )
    animation.start()
    return () => animation.stop()
  }, [opacity])

  return (
    <Animated.View
      accessibilityLabel="Generating response"
      accessibilityHint=""
      style={{
        width: 8,
        height: 16,
        borderRadius: 2,
        backgroundColor: color,
        opacity,
        marginLeft: 4,
        marginTop: 4,
        alignSelf: 'flex-start',
      }}
    />
  )
}

interface QuantyScreenMessage extends QuantyThreadMessage {
  imageDataUrl?: string
}

interface AttachedImage {
  uri: string
  dataUrl: string
  mime?: string
}

interface SpeechRecognitionResultLike {
  0?: {transcript: string}
}
interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultLike[]
}
interface SpeechRecognitionInstance {
  continuous?: boolean
  interimResults?: boolean
  lang?: string
  onstart?: () => void
  onresult?: (event: SpeechRecognitionEventLike) => void
  onerror?: () => void
  onend?: () => void
  start?: () => void
  stop?: () => void
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance

export function QuantyScreen() {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const {gtMobile} = useBreakpoints()
  const colors = useMemo(() => getQuantZingColors(t.name), [t.name])
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute()
  const {currentAccount, hasSession} = useSession()
  const accessJwt = currentAccount?.accessJwt
  const requireAuth = useRequireAuth()
  const {openComposer} = useOpenComposer()
  const {data: trendsData} = useGetTrendsQuery({limit: 8})

  const routeParams = useMemo<QuantyRouteParams>(() => {
    const raw = (route.params ?? {}) as QuantyRouteParams
    if (raw.prompt || raw.postText || raw.postUri || raw.authorHandle) {
      return raw
    }
    return readWebFallbackParams()
  }, [route.params])

  const trendingTopics = useMemo<QuantyTrendItem[]>(() => {
    const list = trendsData?.trends ?? []
    return list.map(item => ({
      topic: item.topic,
      displayName: item.displayName,
      description: item.description,
      link: item.link,
      category: item.category,
      postCount: item.postCount,
      status: item.status,
    }))
  }, [trendsData])

  const initialSession = useMemo(() => getActiveQuantySession(), [])

  const [mode, setMode] = useState<QuantyBridgeMode>(
    routeParams.postText ? 'deepsearch' : 'ask',
  )
  const [thinkActive, setThinkActive] = useState(false)
  const [showModeSelector, setShowModeSelector] = useState(false)
  const [selectedHeaderMode, setSelectedHeaderMode] = useState<
    'Auto' | 'Fast' | 'Think' | 'DeepSearch'
  >('Auto')
  const [isListening, setIsListening] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const [showVoiceModal, setShowVoiceModal] = useState(false)
  const [voiceInput, setVoiceInput] = useState('')
  const voicePulseAnim = useRef(new Animated.Value(1)).current

  useEffect(() => {
    if (showVoiceModal) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(voicePulseAnim, {
            toValue: 1.18,
            duration: 1000,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(voicePulseAnim, {
            toValue: 1,
            duration: 1000,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      )
      loop.start()
      return () => {
        loop.stop()
      }
    } else {
      voicePulseAnim.setValue(1)
    }
  }, [showVoiceModal, voicePulseAnim])
  const [feedbackMap, setFeedbackMap] = useState<
    Record<string, 'up' | 'down' | undefined>
  >({})
  const [input, setInput] = useState('')
  const [composerFocused, setComposerFocused] = useState(false)
  const [showActionsMenu, setShowActionsMenu] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  const [activeThreadId, setActiveThreadId] = useState<string | null>(
    () => initialSession.threadId,
  )
  const [messages, setMessages] = useState<QuantyScreenMessage[]>(
    () => initialSession.messages,
  )
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null)
  const [streamingStatusLabel, setStreamingStatusLabel] = useState<
    string | null
  >(null)
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [savedThreads, setSavedThreads] = useState<QuantyThreadSummary[]>([])
  const [showThreadsDrawer, setShowThreadsDrawer] = useState(false)
  const [historySearch, setHistorySearch] = useState('')

  const groupedThreads = useMemo(() => {
    const q = historySearch.trim().toLowerCase()
    const filtered = q
      ? savedThreads.filter(t => t.title.toLowerCase().includes(q))
      : savedThreads
    const now = new Date()
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime()
    const yesterdayStart = todayStart - 86400000

    const today: QuantyThreadSummary[] = []
    const yesterday: QuantyThreadSummary[] = []
    const earlier: QuantyThreadSummary[] = []

    for (const t of filtered) {
      const time = new Date(t.updatedAt || t.createdAt).getTime()
      if (time >= todayStart) today.push(t)
      else if (time >= yesterdayStart) yesterday.push(t)
      else earlier.push(t)
    }

    return {today, yesterday, earlier, totalCount: filtered.length}
  }, [savedThreads, historySearch])
  const [attachedPost, setAttachedPost] = useState<QuantyPostContext | null>(
    () =>
      routeParams.postText
        ? {
            uri: routeParams.postUri,
            text: routeParams.postText,
            authorHandle: routeParams.authorHandle,
          }
        : null,
  )

  const [briefing, setBriefing] = useState<LiveNetworkBriefing | null>(null)
  const [isLoadingBriefing, setIsLoadingBriefing] = useState(true)

  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null)
  const autoRunKeyRef = useRef<string | null>(null)
  const messagesRef = useRef<QuantyScreenMessage[]>(messages)
  messagesRef.current = messages
  const activeThreadIdRef = useRef<string | null>(activeThreadId)
  activeThreadIdRef.current = activeThreadId
  const isSendingRef = useRef(isSending)
  isSendingRef.current = isSending
  const briefingTrendSigRef = useRef<string>('')

  const composerBg =
    colors.mode === 'dark'
      ? '#16181C'
      : colors.mode === 'dim'
        ? '#1E2732'
        : '#F7F9F9'

  const userBubbleBg =
    colors.mode === 'dark'
      ? '#202327'
      : colors.mode === 'dim'
        ? '#273340'
        : '#EFF3F4'

  const activeToggleBg =
    colors.mode === 'dark'
      ? 'rgba(29, 155, 240, 0.16)'
      : colors.mode === 'dim'
        ? 'rgba(29, 155, 240, 0.20)'
        : 'rgba(29, 155, 240, 0.12)'

  const composerShadow = colors.isLight
    ? '0 4px 20px rgba(15, 20, 25, 0.06)'
    : '0 8px 28px rgba(0, 0, 0, 0.32)'

  // Subscribe to shared session state so Floating Dock & QuantyScreen stay synced
  useEffect(() => {
    return subscribeActiveQuantySession(snap => {
      setActiveThreadId(snap.threadId)
      setMessages(snap.messages)
    })
  }, [])

  // Load server-persisted Quanty threads for signed-in users
  const refreshThreads = useCallback(async () => {
    if (!hasSession || !accessJwt) {
      setSavedThreads([])
      return
    }
    try {
      const list = await listQuantyThreads(accessJwt, 25)
      setSavedThreads(list)
    } catch {
      // Ignore transient errors
    }
  }, [accessJwt, hasSession])

  useEffect(() => {
    void refreshThreads()
  }, [refreshThreads])

  const loadBriefing = useCallback(
    async (trendsOverride?: QuantyTrendItem[]) => {
      setIsLoadingBriefing(true)
      try {
        const next = await fetchLiveNetworkBriefing(
          trendsOverride ?? trendingTopics,
        )
        setBriefing(next)
      } catch {
        // Keep previous briefing if refresh fails
      } finally {
        setIsLoadingBriefing(false)
      }
    },
    [trendingTopics],
  )

  useEffect(() => {
    const sig = trendingTopics
      .slice(0, 5)
      .map(item => item.topic)
      .join('|')
    if (briefing && sig === briefingTrendSigRef.current) return
    if (briefing && !sig) return
    briefingTrendSigRef.current = sig
    void loadBriefing(trendingTopics)
  }, [briefing, loadBriefing, trendingTopics])

  const updateSessionMessages = useCallback(
    (
      nextMessages: QuantyScreenMessage[],
      nextThreadId: string | null = activeThreadIdRef.current,
    ) => {
      activeThreadIdRef.current = nextThreadId
      messagesRef.current = nextMessages
      setActiveThreadId(nextThreadId)
      setMessages(nextMessages)
      setActiveQuantySession({
        threadId: nextThreadId,
        messages: nextMessages,
      })
    },
    [],
  )

  const handleSelectThread = useCallback(
    async (summary: QuantyThreadSummary) => {
      if (!accessJwt) return
      setShowThreadsDrawer(false)
      setAttachedImage(null)
      try {
        const detail = await getQuantyThread(summary.id, accessJwt)
        if (detail) {
          setMode(detail.thread.mode || 'ask')
          setThinkActive(false)
          if (detail.thread.postContext) {
            setAttachedPost(detail.thread.postContext)
          }
          updateSessionMessages(detail.messages, detail.thread.id)
        }
      } catch {
        Toast.show('Could not load saved chat.', {type: 'warning'})
      }
    },
    [accessJwt, updateSessionMessages],
  )

  const handleDeleteThread = useCallback(
    async (threadIdToDelete: string) => {
      if (!accessJwt) return
      const ok = await deleteQuantyThread(threadIdToDelete, accessJwt)
      if (ok) {
        setSavedThreads(prev =>
          prev.filter(item => item.id !== threadIdToDelete),
        )
        if (activeThreadIdRef.current === threadIdToDelete) {
          updateSessionMessages([], null)
        }
        Toast.show('Deleted chat', {type: 'info'})
      }
    },
    [accessJwt, updateSessionMessages],
  )

  const handleNewChat = useCallback(() => {
    updateSessionMessages([], null)
    setAttachedPost(null)
    setAttachedImage(null)
    setInput('')
    setShowActionsMenu(false)
    setShowThreadsDrawer(false)
  }, [updateSessionMessages])

  const handlePickImage = useCallback(async () => {
    if (isSendingRef.current) return
    if (IS_WEB && typeof document !== 'undefined') {
      fileInputRef.current?.click()
      return
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.7,
        base64: true,
      })
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0]
        const mime = asset.mimeType || 'image/jpeg'
        const dataUrl = asset.base64
          ? `data:${mime};base64,${asset.base64}`
          : asset.uri
        setAttachedImage({
          uri: asset.uri,
          dataUrl,
          mime,
        })
      }
    } catch {
      Toast.show('Unable to select image. Please try again.', {
        type: 'error',
      })
    }
  }, [])

  const handleWebFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return
      if (!file.type.startsWith('image/')) {
        Toast.show('Please select an image file.', {type: 'warning'})
        return
      }
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = reader.result as string
        setAttachedImage({
          uri: dataUrl,
          dataUrl,
          mime: file.type,
        })
      }
      reader.readAsDataURL(file)
      e.target.value = ''
    },
    [],
  )

  const runQuery = useCallback(
    async (
      promptText: string,
      activeMode: QuantyBridgeMode,
      postCtx?: QuantyPostContext | null,
      options?: {
        resetThread?: boolean
        feedUri?: string
        imageDataUrl?: string
      },
    ) => {
      const currentImage = options?.imageDataUrl || attachedImage?.dataUrl
      const cleanPrompt = stripEmojisAndSymbols(
        promptText.trim() ||
          (activeMode === 'pulse'
            ? "Summarize today's top stories on QuantZing"
            : currentImage
              ? 'Analyze attached image'
              : ''),
      )
      if ((!cleanPrompt && !currentImage) || isSendingRef.current) return

      const effectiveMode: QuantyBridgeMode = cleanPrompt.startsWith('/')
        ? 'control'
        : activeMode

      const currentThreadId = options?.resetThread
        ? null
        : activeThreadIdRef.current

      const userMsgId = `u_${Date.now()}`
      const assistantMsgId = `a_${Date.now() + 1}`

      const userMsg: QuantyScreenMessage = {
        id: userMsgId,
        threadId: currentThreadId || 'local',
        role: 'user',
        content: cleanPrompt || 'Analyze attached image',
        mode: effectiveMode,
        imageDataUrl: currentImage,
        createdAt: new Date().toISOString(),
      }

      const initialAssistantMsg: QuantyScreenMessage = {
        id: assistantMsgId,
        threadId: currentThreadId || 'local',
        role: 'assistant',
        content: '',
        mode: effectiveMode,
        origin: 'quanty-knowledge',
        citations: [],
        toolTraces: [],
        proposedActions: [],
        createdAt: new Date().toISOString(),
      }

      const baseHistory = options?.resetThread
        ? []
        : messagesRef.current.slice(-6).map(m => ({
            role: m.role,
            content: m.content,
          }))

      const optimisticMessages = options?.resetThread
        ? [userMsg, initialAssistantMsg]
        : [...messagesRef.current, userMsg, initialAssistantMsg]

      updateSessionMessages(optimisticMessages, currentThreadId)
      setInput('')
      setAttachedImage(null)
      setShowActionsMenu(false)
      setIsSending(true)
      isSendingRef.current = true
      setStreamingMsgId(assistantMsgId)
      setStreamingStatusLabel('Analyzing...')

      try {
        let ensuredThreadId = currentThreadId
        if (hasSession && accessJwt && !ensuredThreadId) {
          const created = await createQuantyThread(
            {
              title: cleanPrompt.slice(0, 72) || 'Image Analysis',
              mode: effectiveMode,
              postContext: postCtx || null,
            },
            accessJwt,
          ).catch(() => null)
          if (created?.id) {
            ensuredThreadId = created.id
          }
        }

        let streamedText = ''

        try {
          const res = await streamQuantyChat(
            {
              prompt: cleanPrompt || 'Analyze attached image',
              mode: effectiveMode,
              postContext: postCtx || null,
              history: baseHistory,
              feedUri: options?.feedUri,
              threadId: ensuredThreadId || undefined,
              allowAutoReadTools: true,
              imageDataUrl: currentImage,
            },
            accessJwt,
            {
              onStatus: statusEvt => {
                if (statusEvt?.label) {
                  setStreamingStatusLabel(statusEvt.label)
                }
              },
              onDelta: delta => {
                if (delta?.text) {
                  streamedText += delta.text
                  setMessages(prev =>
                    prev.map(m =>
                      m.id === assistantMsgId
                        ? {...m, content: streamedText}
                        : m,
                    ),
                  )
                  messagesRef.current = messagesRef.current.map(m =>
                    m.id === assistantMsgId
                      ? {...m, content: streamedText}
                      : m,
                  )
                }
              },
            },
          )

          const resolvedThreadId = res.threadId || ensuredThreadId || null

          const assistantMsg: QuantyScreenMessage = {
            id: assistantMsgId,
            threadId: resolvedThreadId || 'local',
            role: 'assistant',
            content: stripEmojisAndSymbols(res.answer || streamedText),
            mode: effectiveMode,
            origin: res.origin,
            provider: res.provider,
            model: res.model,
            latencyMs: res.latencyMs,
            citations: res.citations || [],
            toolTraces: res.toolTraces || [],
            proposedActions: res.proposedActions || [],
            suggestedZingDraft: res.suggestedZingDraft
              ? stripEmojisAndSymbols(res.suggestedZingDraft)
              : undefined,
            createdAt: new Date().toISOString(),
          }

          const finalMessages = messagesRef.current.map(m =>
            m.id === assistantMsgId ? assistantMsg : m,
          )
          updateSessionMessages(finalMessages, resolvedThreadId)

          if (hasSession && accessJwt && ensuredThreadId && !res.threadId) {
            await appendQuantyThreadMessage(
              ensuredThreadId,
              {
                role: 'user',
                content: userMsg.content,
                mode: effectiveMode,
              },
              accessJwt,
            ).catch(() => null)
            await appendQuantyThreadMessage(
              ensuredThreadId,
              {
                role: 'assistant',
                content: assistantMsg.content,
                mode: effectiveMode,
                origin: assistantMsg.origin,
                provider: assistantMsg.provider,
                model: assistantMsg.model,
                latencyMs: assistantMsg.latencyMs,
                citations: assistantMsg.citations,
                toolTraces: assistantMsg.toolTraces,
                proposedActions: assistantMsg.proposedActions,
                suggestedZingDraft: assistantMsg.suggestedZingDraft,
              },
              accessJwt,
            ).catch(() => null)
          }

          if (hasSession && accessJwt) {
            void refreshThreads()
          }
        } catch (streamErr) {
          if (!streamedText) {
            const fallbackRes = await askQuanty({
              prompt: cleanPrompt || 'Analyze attached image',
              mode: toLegacyQuantyMode(effectiveMode),
              ownerId: currentAccount?.did || currentAccount?.handle || undefined,
              postContext: postCtx || undefined,
              history: baseHistory,
              trendingTopics,
              feedUri: options?.feedUri,
            })

            const assistantMsg: QuantyScreenMessage = {
              id: assistantMsgId,
              threadId: ensuredThreadId || 'local',
              role: 'assistant',
              content: stripEmojisAndSymbols(fallbackRes.answer),
              mode: effectiveMode,
              origin: fallbackRes.origin,
              provider: fallbackRes.provider,
              latencyMs: fallbackRes.latencyMs,
              citations: fallbackRes.citations || [],
              suggestedZingDraft: fallbackRes.suggestedZingDraft
                ? stripEmojisAndSymbols(fallbackRes.suggestedZingDraft)
                : undefined,
              createdAt: new Date().toISOString(),
            }

            const finalMessages = messagesRef.current.map(m =>
              m.id === assistantMsgId ? assistantMsg : m,
            )
            updateSessionMessages(finalMessages, ensuredThreadId)
          } else {
            throw streamErr
          }
        }
      } catch {
        Toast.show(
          'Quanty could not complete that request. Please try again.',
          {
            type: 'error',
          },
        )
      } finally {
        setIsSending(false)
        isSendingRef.current = false
        setStreamingMsgId(null)
        setStreamingStatusLabel(null)
      }
    },
    [
      accessJwt,
      attachedImage?.dataUrl,
      currentAccount?.did,
      currentAccount?.handle,
      hasSession,
      mode,
      refreshThreads,
      trendingTopics,
      updateSessionMessages,
    ],
  )

  const handleSubmitCurrent = useCallback(() => {
    const trimmed = input.trim()
    if (!trimmed && !attachedImage) return
    const targetMode: QuantyBridgeMode = trimmed.startsWith('/')
      ? 'control'
      : mode === 'deepsearch'
        ? 'deepsearch'
        : thinkActive
          ? 'deepsearch'
          : mode
    void runQuery(trimmed, targetMode, attachedPost)
  }, [attachedImage, attachedPost, input, mode, runQuery, thinkActive])

  // Auto-run when opened from ANY Zing card's sparkle button or deep-link prompt
  useEffect(() => {
    const key = `${routeParams.triggerId || ''}|${routeParams.postUri || ''}|${routeParams.postText || ''}|${routeParams.prompt || ''}`
    if (!routeParams.postText && !routeParams.prompt) return
    if (isSendingRef.current) return
    if (autoRunKeyRef.current === key) return
    autoRunKeyRef.current = key

    const ctx: QuantyPostContext | null = routeParams.postText
      ? {
          uri: routeParams.postUri,
          text: stripEmojisAndSymbols(routeParams.postText),
          authorHandle: routeParams.authorHandle,
        }
      : null
    setAttachedPost(ctx)

    const initialMode: QuantyBridgeMode = routeParams.prompt
      ?.trim()
      .startsWith('/')
      ? 'control'
      : ctx
        ? 'deepsearch'
        : 'ask'
    setMode(initialMode)

    const autoPrompt =
      routeParams.prompt ||
      (ctx
        ? `Explain, fact-check, and summarize the context behind @${ctx.authorHandle || 'creator'}'s Zing`
        : '')

    if (autoPrompt) {
      void runQuery(autoPrompt, initialMode, ctx, {resetThread: Boolean(ctx)})
    }
  }, [
    routeParams.authorHandle,
    routeParams.postText,
    routeParams.postUri,
    routeParams.prompt,
    runQuery,
  ])

  const handleSelectSlashCommand = useCallback(
    (hint: QuantySlashCommandHint) => {
      if (hint.autoRunOnSelect) {
        setMode('control')
        void runQuery(hint.command, 'control', attachedPost)
      } else {
        setMode('control')
        setInput(hint.template)
        requestAnimationFrame(() => inputRef.current?.focus())
      }
    },
    [attachedPost, runQuery],
  )

  const handleSelectQuickAction = useCallback(
    (action: QuickActionItem) => {
      setShowActionsMenu(false)
      if (action.autoCommand) {
        setMode('control')
        void runQuery(action.autoCommand, 'control', attachedPost)
      } else if (action.template) {
        setMode('control')
        setInput(action.template)
        requestAnimationFrame(() => inputRef.current?.focus())
      }
    },
    [attachedPost, runQuery],
  )

  // Silent power-user slash command autocomplete when input starts with '/'
  const slashMatches = useMemo<QuantySlashCommandHint[]>(() => {
    const trimmed = input.trimStart()
    if (!trimmed.startsWith('/')) return []
    const firstToken = trimmed.split(/\s+/)[0].toLowerCase()
    const hasArguments = trimmed.includes(' ')
    if (hasArguments) return []
    return QUANTY_SLASH_COMMANDS.filter(
      cmd =>
        cmd.command.toLowerCase().startsWith(firstToken) ||
        cmd.title.toLowerCase().includes(firstToken.slice(1)),
    ).slice(0, 6)
  }, [input])

  const handleCopy = useCallback(async (msgId: string, text: string) => {
    try {
      await setStringAsync(stripEmojisAndSymbols(text))
      setCopiedMsgId(msgId)
      Toast.show('Copied to clipboard', {type: 'success'})
      setTimeout(() => {
        setCopiedMsgId(prev => (prev === msgId ? null : prev))
      }, 1800)
    } catch {
      Toast.show('Unable to copy to clipboard', {type: 'warning'})
    }
  }, [])

  const handleSendAsZing = useCallback(
    (msg: QuantyThreadMessage) => {
      const draft = stripEmojisAndSymbols(
        msg.suggestedZingDraft ||
          msg.content
            .replace(/^#{1,3}\s+/gm, '')
            .replace(/\*\*/g, '')
            .trim(),
      ).slice(0, 280)

      if (!hasSession) {
        Toast.show('Sign in to post this Zing.', {type: 'info'})
        requireAuth(() => {
          openComposer({text: draft, logContext: 'Other'})
        })
        return
      }

      openComposer({text: draft, logContext: 'Other'})
    },
    [hasSession, openComposer, requireAuth],
  )

  const handleRetryAssistant = useCallback(
    (assistantIndex: number) => {
      if (isSendingRef.current) return
      for (let i = assistantIndex - 1; i >= 0; i--) {
        const candidate = messagesRef.current[i]
        if (
          candidate?.role === 'user' &&
          (candidate.content.trim() || candidate.imageDataUrl)
        ) {
          void runQuery(
            candidate.content,
            candidate.mode || mode,
            attachedPost,
            candidate.imageDataUrl
              ? {imageDataUrl: candidate.imageDataUrl}
              : undefined,
          )
          return
        }
      }
    },
    [attachedPost, mode, runQuery],
  )

  const currentModeDisplay = useMemo<
    'Auto' | 'Fast' | 'Think' | 'DeepSearch'
  >(() => {
    if (mode === 'deepsearch') return 'DeepSearch'
    if (thinkActive) return 'Think'
    if (mode === 'pulse') return 'Fast'
    return selectedHeaderMode
  }, [mode, thinkActive, selectedHeaderMode])

  const handleThinkHarder = useCallback(
    (assistantIndex: number) => {
      if (isSendingRef.current) return
      for (let i = assistantIndex - 1; i >= 0; i--) {
        const candidate = messagesRef.current[i]
        if (
          candidate?.role === 'user' &&
          (candidate.content.trim() || candidate.imageDataUrl)
        ) {
          setThinkActive(true)
          setSelectedHeaderMode('Think')
          void runQuery(
            candidate.content,
            'deepsearch',
            attachedPost,
            candidate.imageDataUrl
              ? {imageDataUrl: candidate.imageDataUrl}
              : undefined,
          )
          return
        }
      }
    },
    [attachedPost, runQuery],
  )

  const handleToggleSpeak = useCallback(() => {
    setShowVoiceModal(true)
    setVoiceInput(input)

    const win =
      IS_WEB && typeof window !== 'undefined'
        ? (window as unknown as {
            SpeechRecognition?: SpeechRecognitionConstructor
            webkitSpeechRecognition?: SpeechRecognitionConstructor
          })
        : undefined
    const SpeechRec = win?.SpeechRecognition || win?.webkitSpeechRecognition

    if (SpeechRec) {
      try {
        if (isListening) {
          recognitionRef.current?.stop?.()
          setIsListening(false)
          return
        }
        const rec = new SpeechRec()
        rec.continuous = true
        rec.interimResults = true
        rec.lang = 'en-US'
        rec.onstart = () => setIsListening(true)
        rec.onresult = (evt: SpeechRecognitionEventLike) => {
          const transcript = Array.from(evt.results)
            .map(r => r[0]?.transcript)
            .filter(Boolean)
            .join('')
          if (transcript) {
            setVoiceInput(transcript)
            setInput(transcript)
          }
        }
        rec.onerror = () => setIsListening(false)
        rec.onend = () => setIsListening(false)
        rec.start?.()
        recognitionRef.current = rec
      } catch {
        setIsListening(false)
      }
    } else {
      setIsListening(false)
    }
  }, [input, isListening])

  const handleCloseVoiceModal = useCallback(() => {
    if (isListening) {
      try {
        recognitionRef.current?.stop?.()
      } catch {
        // ignore
      }
      setIsListening(false)
    }
    setShowVoiceModal(false)
  }, [isListening])

  const handleSendFromVoiceModal = useCallback(() => {
    const textToSend = voiceInput.trim() || input.trim()
    if (!textToSend) return
    handleCloseVoiceModal()
    const targetMode: QuantyBridgeMode = textToSend.startsWith('/')
      ? 'control'
      : mode === 'deepsearch'
        ? 'deepsearch'
        : thinkActive
          ? 'deepsearch'
          : mode
    void runQuery(textToSend, targetMode, attachedPost)
  }, [
    attachedPost,
    handleCloseVoiceModal,
    input,
    mode,
    runQuery,
    thinkActive,
    voiceInput,
  ])

  const handleOpenPostUri = useCallback(
    (rawUri?: string, fallbackHandle?: string) => {
      if (!rawUri) return
      try {
        const uri = new AtUri(rawUri)
        navigation.navigate('PostThread', {
          name: fallbackHandle || uri.host,
          rkey: uri.rkey,
        })
      } catch {
        // Ignore malformed URIs
      }
    },
    [navigation],
  )

  const handleOpenCitation = useCallback(
    (citation: QuantySourceCitation) => {
      handleOpenPostUri(citation.uri, citation.handle)
    },
    [handleOpenPostUri],
  )

  const handlePressHandle = useCallback(
    (handle: string) => {
      const clean = handle.replace(/^@/, '').trim()
      if (!clean) return
      navigation.navigate('Profile', {name: clean})
    },
    [navigation],
  )

  const handlePressTag = useCallback(
    (tag: string) => {
      const clean = tag.replace(/^#/, '').trim()
      if (!clean) return
      navigation.navigate('Hashtag', {tag: clean})
    },
    [navigation],
  )

  const focusedContextLines = useMemo(() => {
    if (!attachedPost?.text) return []
    return stripEmojisAndSymbols(attachedPost.text)
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
  }, [attachedPost])

  // Max 4 deduplicated editorial news cards
  const topStories = useMemo(() => {
    const seen = new Set<string>()
    const deduped: LiveNetworkBriefing['stories'] = []
    for (const story of briefing?.stories ?? []) {
      const cleanKey =
        stripEmojisAndSymbols(story.headline || '')
          .trim()
          .toLowerCase() || story.id
      if (seen.has(cleanKey)) continue
      seen.add(cleanKey)
      deduped.push(story)
      if (deduped.length >= 4) break
    }
    return deduped
  }, [briefing])

  const renderQuickActionIcon = (id: string) => {
    switch (id) {
      case 'zing':
        return <DraftIcon size="xs" fill={colors.text} />
      case 'poll':
        return <PollIcon size="xs" fill={colors.text} />
      case 'article':
        return <ArticleIcon size="xs" fill={colors.text} />
      case 'analytics':
        return <AnalyticsIcon size="xs" fill={colors.text} />
      case 'trends':
        return <TrendingIcon size="xs" fill={colors.text} />
      case 'dm':
        return <DmIcon size="xs" fill={colors.text} />
      default:
        return <SparkleIcon size="xs" fill={colors.text} />
    }
  }

  const renderSlashAutocomplete = () => {
    if (slashMatches.length === 0) return null
    return (
      <View
        testID="quantySlashAutocomplete"
        style={[
          a.p_xs,
          a.gap_2xs,
          {
            borderRadius: 16,
            backgroundColor: composerBg,
            borderWidth: 1,
            borderColor: colors.border,
          },
          web({boxShadow: composerShadow}),
        ]}>
        {slashMatches.map(hint => (
          <Pressable
            key={hint.command}
            accessibilityRole="button"
            accessibilityLabel={`${hint.command} ${hint.title}`}
            accessibilityHint=""
            onPress={() => handleSelectSlashCommand(hint)}
            style={[
              a.flex_row,
              a.align_center,
              a.justify_between,
              a.gap_sm,
              a.px_sm,
              a.py_xs,
              {borderRadius: 10},
              web({cursor: 'pointer'}),
            ]}>
            <View style={[a.flex_row, a.align_center, a.gap_xs, a.flex_1]}>
              <Text style={[a.text_xs, a.font_semi_bold, {color: colors.text}]}>
                {hint.title}
              </Text>
              <Text
                numberOfLines={1}
                style={[a.text_xs, a.flex_1, {color: colors.muted}]}>
                {hint.description}
              </Text>
            </View>
            <Text style={[a.text_2xs, a.font_semi_bold, {color: colors.muted}]}>
              {hint.command}
            </Text>
          </Pressable>
        ))}
      </View>
    )
  }

  const renderActionsPopover = () => {
    if (!showActionsMenu) return null
    return (
      <View
        testID="quantyActionsPopover"
        style={[
          a.p_xs,
          a.gap_2xs,
          {
            borderRadius: 16,
            backgroundColor: composerBg,
            borderWidth: 1,
            borderColor: colors.border,
          },
          web({boxShadow: composerShadow}),
        ]}>
        <View
          style={[
            IS_WEB && gtMobile
              ? web({
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                  gap: 6,
                })
              : [a.gap_xs],
          ]}>
          {QUICK_ACTIONS.map(action => (
            <Pressable
              key={action.id}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityHint=""
              onPress={() => handleSelectQuickAction(action)}
              style={[
                a.flex_row,
                a.align_center,
                a.gap_sm,
                a.px_sm,
                a.py_sm,
                {
                  borderRadius: 12,
                  backgroundColor: colors.bg,
                  borderWidth: 1,
                  borderColor: colors.border,
                },
                web({cursor: 'pointer'}),
              ]}>
              <View
                style={[
                  a.align_center,
                  a.justify_center,
                  a.rounded_full,
                  {
                    width: 30,
                    height: 30,
                    backgroundColor: composerBg,
                  },
                ]}>
                {renderQuickActionIcon(action.id)}
              </View>
              <View style={[a.flex_1]}>
                <Text
                  numberOfLines={1}
                  style={[a.text_xs, a.font_bold, {color: colors.text}]}>
                  {action.label}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[a.text_2xs, {color: colors.muted}]}>
                  {action.subtitle}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>
    )
  }

  const renderGrokComposer = (variant: 'home' | 'chat') => {
    const isDeepSearch = mode === 'deepsearch'
    const hasInputOrImage = input.trim().length > 0 || Boolean(attachedImage)
    const canSend = !isSending && hasInputOrImage

    return (
      <View style={[a.w_full, a.gap_xs]}>
        {renderSlashAutocomplete()}
        {variant === 'chat' && renderActionsPopover()}

        <View
          style={[
            {
              borderRadius: 24,
              backgroundColor: composerBg,
              borderWidth: 1,
              borderColor: composerFocused ? colors.accent : colors.border,
              paddingHorizontal: 16,
              paddingTop: variant === 'home' ? 14 : 11,
              paddingBottom: 10,
              gap: variant === 'home' ? 10 : 8,
            },
            web({
              boxShadow: composerFocused
                ? `0 0 0 1px rgba(29, 155, 240, 0.25), ${composerShadow}`
                : composerShadow,
              transition: 'border-color 140ms ease, box-shadow 140ms ease',
            }),
          ]}>
          {attachedImage && (
            <View
              testID="quantyAttachedImagePreview"
              style={[
                a.flex_row,
                a.align_center,
                a.gap_xs,
                {
                  alignSelf: 'flex-start',
                  backgroundColor: userBubbleBg,
                  borderRadius: 12,
                  padding: 4,
                  paddingRight: 10,
                  borderWidth: 1,
                  borderColor: colors.border,
                  maxWidth: '100%',
                },
              ]}>
              <Image
                source={{uri: attachedImage.uri || attachedImage.dataUrl}}
                style={{width: 32, height: 32, borderRadius: 8}}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
              <Text
                numberOfLines={1}
                style={[
                  a.text_xs,
                  a.font_semi_bold,
                  {color: colors.text, maxWidth: 140},
                ]}>
                Image attached
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove image"
                accessibilityHint=""
                onPress={() => setAttachedImage(null)}
                hitSlop={8}
                style={[a.p_2xs, web({cursor: 'pointer'})]}>
                <CloseIcon size="xs" fill={colors.muted} />
              </Pressable>
            </View>
          )}
          {IS_WEB && (
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{display: 'none'}}
              onChange={handleWebFileChange}
            />
          )}

          <TextInput
            ref={inputRef}
            testID={
              variant === 'home' ? 'quantyPromptInput' : 'quantyFollowUpInput'
            }
            accessibilityLabel={
              variant === 'home' ? 'Ask anything' : 'Ask a follow-up'
            }
            accessibilityHint=""
            value={input}
            onChangeText={val => {
              setInput(val)
              if (val.startsWith('/') && showActionsMenu) {
                setShowActionsMenu(false)
              }
            }}
            onFocus={() => setComposerFocused(true)}
            onBlur={() => setComposerFocused(false)}
            placeholder={
              variant === 'home' ? 'Ask anything' : 'Ask a follow-up'
            }
            placeholderTextColor={colors.muted}
            multiline={true}
            returnKeyType="send"
            onKeyPress={(e: TextInputKeyPressEvent) => {
              if (
                IS_WEB &&
                e.nativeEvent.key === 'Enter' &&
                !(
                  'shiftKey' in e.nativeEvent &&
                  Boolean(
                    (e.nativeEvent as unknown as {shiftKey?: boolean}).shiftKey,
                  )
                )
              ) {
                if (
                  'preventDefault' in e &&
                  typeof (e as unknown as {preventDefault?: () => void})
                    .preventDefault === 'function'
                ) {
                  ;(
                    e as unknown as {preventDefault: () => void}
                  ).preventDefault()
                }
                handleSubmitCurrent()
              }
            }}
            onSubmitEditing={() => {
              if (!IS_WEB) {
                handleSubmitCurrent()
              }
            }}
            style={[
              {
                color: colors.text,
                fontSize: variant === 'home' ? 16 : 15,
                lineHeight: 22,
                minHeight: variant === 'home' ? 52 : 36,
                maxHeight: 160,
                paddingTop: 2,
                paddingBottom: 2,
                textAlignVertical: 'top',
              },
              web({outlineStyle: 'none'}),
            ]}
          />

          {/* Bottom Bar Inside Composer Card */}
          <View
            style={[
              a.flex_row,
              a.align_center,
              a.justify_between,
              {
                gap: 4,
                width: '100%',
                flexWrap: 'nowrap',
              },
            ]}>
            <View
              style={[
                a.flex_row,
                a.align_center,
                {
                  gap: 4,
                  flexShrink: 1,
                  minWidth: 0,
                },
              ]}>
              {/* DeepSearch Toggle */}
              <Pressable
                testID="quantyDeepSearchToggle"
                accessibilityRole="button"
                accessibilityLabel="Toggle DeepSearch"
                accessibilityHint=""
                accessibilityState={{selected: isDeepSearch}}
                onPress={() => {
                  setThinkActive(false)
                  setMode(prev =>
                    prev === 'deepsearch' ? 'ask' : 'deepsearch',
                  )
                }}
                style={[
                  a.flex_row,
                  a.align_center,
                  a.rounded_full,
                  {
                    gap: 4,
                    height: 32,
                    paddingHorizontal: gtMobile ? 10 : 8,
                    backgroundColor: isDeepSearch
                      ? activeToggleBg
                      : 'transparent',
                    borderWidth: 1,
                    borderColor: isDeepSearch ? colors.accent : colors.border,
                  },
                  web({cursor: 'pointer'}),
                ]}>
                <GlobeIcon
                  size="xs"
                  fill={isDeepSearch ? colors.accent : colors.muted}
                />
                <Text
                  style={[
                    a.text_xs,
                    a.font_semi_bold,
                    {color: isDeepSearch ? colors.accent : colors.text},
                  ]}>
                  DeepSearch
                </Text>
              </Pressable>

              {/* Think Toggle */}
              <Pressable
                testID="quantyThinkToggle"
                accessibilityRole="button"
                accessibilityLabel="Toggle Think"
                accessibilityHint=""
                accessibilityState={{selected: thinkActive}}
                onPress={() => {
                  setThinkActive(prev => {
                    const next = !prev
                    if (next) setMode('ask')
                    return next
                  })
                }}
                style={[
                  a.flex_row,
                  a.align_center,
                  a.rounded_full,
                  {
                    gap: 4,
                    height: 32,
                    paddingHorizontal: gtMobile ? 10 : 8,
                    backgroundColor: thinkActive
                      ? activeToggleBg
                      : 'transparent',
                    borderWidth: 1,
                    borderColor: thinkActive ? colors.accent : colors.border,
                  },
                  web({cursor: 'pointer'}),
                ]}>
                <AtomIcon
                  size="xs"
                  fill={thinkActive ? colors.accent : colors.muted}
                />
                <Text
                  style={[
                    a.text_xs,
                    a.font_semi_bold,
                    {color: thinkActive ? colors.accent : colors.text},
                  ]}>
                  Think
                </Text>
              </Pressable>

              {/* Image / Photo Upload Button */}
              <Pressable
                testID="quantyImageUploadBtn"
                accessibilityRole="button"
                accessibilityLabel="Attach image"
                accessibilityHint=""
                disabled={isSending}
                onPress={handlePickImage}
                style={[
                  a.align_center,
                  a.justify_center,
                  a.rounded_full,
                  {
                    width: 32,
                    height: 32,
                    backgroundColor: attachedImage
                      ? activeToggleBg
                      : 'transparent',
                    borderWidth: 1,
                    borderColor: attachedImage ? colors.accent : colors.border,
                    opacity: isSending ? 0.45 : 1,
                  },
                  web({cursor: 'pointer'}),
                ]}>
                <Image_Stroke2_Corner0_Rounded
                  size="xs"
                  fill={attachedImage ? colors.accent : colors.text}
                />
              </Pressable>

              {/* Subtle + Actions Popover Button */}
              <Pressable
                testID="quantyActionsToggle"
                accessibilityRole="button"
                accessibilityLabel="Actions"
                accessibilityHint=""
                accessibilityState={{expanded: showActionsMenu}}
                onPress={() => setShowActionsMenu(prev => !prev)}
                style={[
                  a.align_center,
                  a.justify_center,
                  a.rounded_full,
                  {
                    width: 32,
                    height: 32,
                    backgroundColor: showActionsMenu
                      ? activeToggleBg
                      : 'transparent',
                    borderWidth: 1,
                    borderColor: showActionsMenu
                      ? colors.accent
                      : colors.border,
                  },
                  web({cursor: 'pointer'}),
                ]}>
                <PlusIcon
                  size="xs"
                  fill={showActionsMenu ? colors.accent : colors.text}
                />
              </Pressable>
            </View>

            {/* Grok "Speak" Morphing Pill / Circular Send Button */}
            <Pressable
              testID={
                variant === 'home' ? 'quantySendBtn' : 'quantyFollowUpSendBtn'
              }
              accessibilityRole="button"
              accessibilityLabel={
                hasInputOrImage
                  ? 'Send prompt to Quanty'
                  : isListening
                    ? 'Stop listening'
                    : 'Speak'
              }
              accessibilityHint=""
              disabled={isSending || (hasInputOrImage && !canSend)}
              onPress={hasInputOrImage ? handleSubmitCurrent : handleToggleSpeak}
              style={[
                a.align_center,
                a.justify_center,
                a.rounded_full,
                hasInputOrImage
                  ? {
                      width: 36,
                      height: 36,
                      backgroundColor: colors.ctaBg,
                      opacity: canSend ? 1 : 0.35,
                    }
                  : gtMobile
                    ? {
                        height: 36,
                        paddingHorizontal: 14,
                        flexDirection: 'row',
                        gap: 6,
                        backgroundColor: colors.isLight ? '#0F1419' : '#FFFFFF',
                        opacity: 1,
                      }
                    : {
                        width: 36,
                        height: 36,
                        backgroundColor: colors.isLight ? '#0F1419' : '#FFFFFF',
                        opacity: 1,
                      },
                web({
                  cursor: 'pointer',
                  transition: 'all 160ms cubic-bezier(0.2, 0, 0, 1)',
                  boxShadow: !hasInputOrImage
                    ? colors.isLight
                      ? '0 2px 8px rgba(15, 20, 25, 0.15)'
                      : '0 2px 8px rgba(255, 255, 255, 0.15)'
                    : 'none',
                }),
              ]}>
              {hasInputOrImage ? (
                <ArrowUpIcon size="sm" fill={colors.ctaText} />
              ) : (
                <>
                  <MicIcon
                    size={14}
                    fill={colors.isLight ? '#FFFFFF' : '#0F1419'}
                  />
                  {gtMobile && (
                    <Text
                      style={[
                        a.text_xs,
                        a.font_bold,
                        {
                          color: colors.isLight ? '#FFFFFF' : '#0F1419',
                          letterSpacing: -0.1,
                        },
                      ]}>
                      {isListening ? 'Listening...' : 'Speak'}
                    </Text>
                  )}
                </>
              )}
            </Pressable>
          </View>
        </View>

        {variant === 'home' && renderActionsPopover()}
      </View>
    )
  }

  const isEmpty = messages.length === 0

  const screenContent = (
    <Layout.Screen
      testID="quantyScreen"
      style={[{flex: 1, backgroundColor: colors.bg}]}>
      {/* Minimalist 52px Grok Top Header */}
      <Layout.Header.Outer noBottomBorder={isEmpty}>
        <View style={[a.flex_row, a.align_center, {gap: 2, minWidth: 72}]}>
          {navigation.canGoBack() && <Layout.Header.BackButton />}
          {hasSession && (
            <Pressable
              testID="quantyThreadsDrawerToggle"
              accessibilityRole="button"
              accessibilityLabel="Chat history"
              accessibilityHint=""
              onPress={() => setShowThreadsDrawer(prev => !prev)}
              hitSlop={8}
              style={[
                a.align_center,
                a.justify_center,
                a.rounded_full,
                {
                  width: 34,
                  height: 34,
                  backgroundColor: showThreadsDrawer
                    ? userBubbleBg
                    : 'transparent',
                },
                web({cursor: 'pointer'}),
              ]}>
              <HistoryIcon
                size="sm"
                fill={showThreadsDrawer ? colors.text : colors.muted}
              />
            </Pressable>
          )}
        </View>

        {/* Centered Interactive Quanty 3 · Mode ▾ Selector */}
        <View style={[a.flex_1, a.align_center, a.justify_center]}>
          <Pressable
            testID="quantyModeDropdownBtn"
            accessibilityRole="button"
            accessibilityLabel={`Model selector: Quanty 3 · ${currentModeDisplay}`}
            accessibilityHint=""
            onPress={() => setShowModeSelector(prev => !prev)}
            style={[
              a.flex_row,
              a.align_center,
              a.rounded_full,
              {
                gap: 6,
                paddingHorizontal: 13,
                paddingVertical: 5,
                backgroundColor: showModeSelector ? userBubbleBg : composerBg,
                borderWidth: 1,
                borderColor: showModeSelector ? colors.accent : colors.border,
              },
              web({cursor: 'pointer'}),
            ]}>
            <SparkleIcon size="xs" fill={colors.text} />
            <Text
              style={[
                a.text_xs,
                a.font_bold,
                {color: colors.text, letterSpacing: -0.1},
              ]}>
              {`Quanty 3 · ${currentModeDisplay} ▾`}
            </Text>
          </Pressable>

          {/* Interactive Mode Dropdown Popover */}
          {showModeSelector && (
            <View
              style={[
                a.absolute,
                a.p_xs,
                a.gap_2xs,
                {
                  top: 38,
                  zIndex: 100,
                  width: 200,
                  borderRadius: 14,
                  backgroundColor: composerBg,
                  borderWidth: 1,
                  borderColor: colors.border,
                },
                web({
                  boxShadow: composerShadow,
                }),
              ]}>
              {[
                {
                  id: 'Auto',
                  label: 'Auto',
                  desc: 'Balanced reasoning & tools',
                  onSelect: () => {
                    setMode('ask')
                    setThinkActive(false)
                    setSelectedHeaderMode('Auto')
                  },
                },
                {
                  id: 'Fast',
                  label: 'Fast',
                  desc: 'Instant concise replies',
                  onSelect: () => {
                    setMode('pulse')
                    setThinkActive(false)
                    setSelectedHeaderMode('Fast')
                  },
                },
                {
                  id: 'Think',
                  label: 'Think',
                  desc: 'Deep reasoning chain',
                  onSelect: () => {
                    setMode('ask')
                    setThinkActive(true)
                    setSelectedHeaderMode('Think')
                  },
                },
                {
                  id: 'DeepSearch',
                  label: 'DeepSearch',
                  desc: 'Live web & network synthesis',
                  onSelect: () => {
                    setMode('deepsearch')
                    setThinkActive(false)
                    setSelectedHeaderMode('DeepSearch')
                  },
                },
              ].map(opt => {
                const isSelected = currentModeDisplay === opt.id
                return (
                  <Pressable
                    key={opt.id}
                    accessibilityRole="button"
                    accessibilityLabel={opt.label}
                    accessibilityHint=""
                    onPress={() => {
                      opt.onSelect()
                      setShowModeSelector(false)
                    }}
                    style={[
                      a.flex_row,
                      a.align_center,
                      a.justify_between,
                      a.px_sm,
                      a.py_xs,
                      {
                        borderRadius: 10,
                        backgroundColor: isSelected
                          ? activeToggleBg
                          : 'transparent',
                      },
                      web({cursor: 'pointer'}),
                    ]}>
                    <View style={{flex: 1}}>
                      <Text
                        style={[
                          a.text_xs,
                          a.font_bold,
                          {color: isSelected ? colors.accent : colors.text},
                        ]}>
                        {opt.label}
                      </Text>
                      <Text
                        style={[
                          {fontSize: 10, color: colors.muted, lineHeight: 14},
                        ]}>
                        {opt.desc}
                      </Text>
                    </View>
                    {isSelected && <CheckIcon size="xs" fill={colors.accent} />}
                  </Pressable>
                )
              })}
            </View>
          )}
        </View>

        {/* Right: Clean + New Chat Icon Button */}
        <View
          style={[a.flex_row, a.align_center, a.justify_end, {minWidth: 72}]}>
          <Pressable
            testID="quantyNewChatBtn"
            accessibilityRole="button"
            accessibilityLabel="New chat"
            accessibilityHint=""
            onPress={handleNewChat}
            hitSlop={8}
            style={[
              a.align_center,
              a.justify_center,
              a.rounded_full,
              {
                width: 34,
                height: 34,
                opacity: isEmpty && !attachedPost && !input ? 0.4 : 1,
              },
              web({cursor: 'pointer'}),
            ]}>
            <PlusIcon size="md" fill={colors.text} />
          </Pressable>
        </View>
      </Layout.Header.Outer>

      <Layout.Content
        style={{flex: 1, backgroundColor: colors.bg}}
        contentContainerStyle={[
          a.px_md,
          {
            paddingTop: isEmpty ? (gtMobile ? 36 : 20) : 16,
            paddingBottom: isEmpty ? 120 : 20,
          },
        ]}>
        <View
          style={[a.w_full, a.gap_lg, {maxWidth: 680, alignSelf: 'center'}]}>
          {/* Server-Persisted Chat History Drawer */}
          {showThreadsDrawer && (
            <View
              testID="quantySavedThreadsList"
              style={[
                a.p_md,
                a.gap_xs,
                {
                  borderRadius: 16,
                  backgroundColor: composerBg,
                  borderWidth: 1,
                  borderColor: colors.border,
                },
              ]}>
              <View
                style={[
                  a.flex_row,
                  a.align_center,
                  a.justify_between,
                  a.pb_2xs,
                ]}>
                <Text style={[a.text_xs, a.font_bold, {color: colors.muted}]}>
                  Recent chats
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close chat history"
                  accessibilityHint=""
                  onPress={() => setShowThreadsDrawer(false)}
                  hitSlop={8}
                  style={[web({cursor: 'pointer'})]}>
                  <CloseIcon size="xs" fill={colors.muted} />
                </Pressable>
              </View>

              <TextInput
                accessibilityLabel="Search Quanty history"
                accessibilityHint=""
                value={historySearch}
                onChangeText={setHistorySearch}
                placeholder="Search Quanty history..."
                placeholderTextColor={colors.muted}
                style={[
                  a.text_xs,
                  a.px_sm,
                  a.py_2xs,
                  a.mb_xs,
                  {
                    borderRadius: 10,
                    backgroundColor: colors.bg,
                    borderWidth: 1,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />

              {groupedThreads.totalCount === 0 ? (
                <Text style={[a.text_xs, a.py_xs, {color: colors.muted}]}>
                  {historySearch
                    ? 'No matching chats found.'
                    : 'No saved chats yet.'}
                </Text>
              ) : (
                [
                  {label: 'Today', list: groupedThreads.today},
                  {label: 'Yesterday', list: groupedThreads.yesterday},
                  {label: 'Earlier', list: groupedThreads.earlier},
                ]
                  .filter(g => g.list.length > 0)
                  .map(group => (
                    <View key={group.label} style={[a.gap_2xs, a.mb_2xs]}>
                      <Text
                        style={[
                          {
                            fontSize: 10,
                            fontWeight: '700',
                            color: colors.accent,
                            letterSpacing: 0.5,
                          },
                        ]}>
                        {group.label.toUpperCase()}
                      </Text>
                      {group.list.map(thread => {
                        const isCurrent = thread.id === activeThreadId
                        return (
                          <View
                            key={thread.id}
                            style={[
                              a.flex_row,
                              a.align_center,
                              a.justify_between,
                              a.gap_xs,
                              a.px_sm,
                              a.py_xs,
                              {
                                borderRadius: 12,
                                backgroundColor: isCurrent
                                  ? userBubbleBg
                                  : 'transparent',
                              },
                            ]}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={thread.title}
                              accessibilityHint=""
                              onPress={() => void handleSelectThread(thread)}
                              style={[
                                a.flex_1,
                                a.gap_2xs,
                                web({cursor: 'pointer'}),
                              ]}>
                              <Text
                                numberOfLines={1}
                                style={[
                                  a.text_sm,
                                  a.font_semi_bold,
                                  {color: colors.text},
                                ]}>
                                {stripEmojisAndSymbols(thread.title)}
                              </Text>
                              <Text style={[a.text_2xs, {color: colors.muted}]}>
                                {thread.messageCount}{' '}
                                {thread.messageCount === 1
                                  ? 'message'
                                  : 'messages'}
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Delete chat ${thread.title}`}
                              accessibilityHint=""
                              onPress={() => void handleDeleteThread(thread.id)}
                              hitSlop={8}
                              style={[a.p_xs, web({cursor: 'pointer'})]}>
                              <TrashIcon size="xs" fill={colors.muted} />
                            </Pressable>
                          </View>
                        )
                      })}
                    </View>
                  ))
              )}
            </View>
          )}

          {/* Attached Zing Context Card */}
          {attachedPost && (
            <View
              testID="quantyFocusedZingCard"
              style={[
                a.p_md,
                a.gap_xs,
                {
                  borderRadius: 16,
                  backgroundColor: composerBg,
                  borderWidth: 1,
                  borderColor: colors.border,
                },
              ]}>
              <View
                style={[
                  a.flex_row,
                  a.align_center,
                  a.justify_between,
                  a.gap_sm,
                ]}>
                <View style={[a.flex_row, a.align_center, a.gap_xs, a.flex_1]}>
                  <SparkleIcon size="xs" fill={colors.accent} />
                  <Text
                    numberOfLines={1}
                    style={[a.text_xs, a.font_bold, {color: colors.text}]}>
                    {attachedPost.authorHandle
                      ? `@${attachedPost.authorHandle}`
                      : 'Attached Zing'}
                  </Text>
                </View>
                <View style={[a.flex_row, a.align_center, a.gap_sm]}>
                  {attachedPost.uri && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Open original Zing"
                      accessibilityHint=""
                      onPress={() =>
                        handleOpenPostUri(
                          attachedPost.uri,
                          attachedPost.authorHandle,
                        )
                      }
                      style={[web({cursor: 'pointer'})]}>
                      <Text
                        style={[
                          a.text_xs,
                          a.font_semi_bold,
                          {color: colors.accent},
                        ]}>
                        View Zing
                      </Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove Zing context"
                    accessibilityHint=""
                    onPress={() => setAttachedPost(null)}
                    hitSlop={8}
                    style={[web({cursor: 'pointer'})]}>
                    <CloseIcon size="xs" fill={colors.muted} />
                  </Pressable>
                </View>
              </View>
              <View style={[a.gap_2xs]}>
                {focusedContextLines.slice(0, 4).map((line, idx) => {
                  const isEmbeddedMeta =
                    /^(Quoted\s+@|Link:|Image alt:|Video alt:|Feed:|List:)/i.test(
                      line,
                    )
                  return (
                    <Text
                      key={idx}
                      numberOfLines={idx === 0 ? 3 : 2}
                      style={[
                        isEmbeddedMeta ? a.text_xs : a.text_sm,
                        a.leading_snug,
                        isEmbeddedMeta
                          ? {
                              color: colors.muted,
                              paddingLeft: 8,
                              borderLeftWidth: 2,
                              borderLeftColor: colors.border,
                            }
                          : {color: colors.text},
                      ]}>
                      {line}
                    </Text>
                  )
                })}
              </View>
            </View>
          )}

          {/* Grok Signature Empty / Welcome State */}
          {isEmpty ? (
            <View style={[a.gap_xl]}>
              {/* Centered Brand Mark & Crisp Title */}
              <View
                style={[
                  a.align_center,
                  a.gap_md,
                  {paddingTop: gtMobile ? 16 : 6},
                ]}>
                <View
                  style={[
                    a.align_center,
                    a.justify_center,
                    a.rounded_full,
                    {
                      width: 44,
                      height: 44,
                      backgroundColor: composerBg,
                      borderWidth: 1,
                      borderColor: colors.border,
                    },
                  ]}>
                  <SparkleIcon size="lg" fill={colors.text} />
                </View>
                <Text
                  style={[
                    a.font_bold,
                    a.text_center,
                    {
                      fontSize: gtMobile ? 30 : 26,
                      lineHeight: gtMobile ? 36 : 32,
                      letterSpacing: -0.5,
                      color: colors.text,
                    },
                  ]}>
                  Ask anything
                </Text>
              </View>

              {/* Grok Signature Elevated Composer Card */}
              <View style={[a.gap_md]}>
                {renderGrokComposer('home')}

                {/* 3 Clean Centered Starter Pills (Fits 360px+ With Zero Clipping) */}
                <View
                  style={[
                    a.flex_row,
                    a.align_center,
                    a.justify_center,
                    {
                      flexWrap: 'wrap',
                      gap: 8,
                      paddingVertical: 2,
                    },
                  ]}>
                  {STARTER_PILLS.map(pill => (
                    <Pressable
                      key={pill.id}
                      accessibilityRole="button"
                      accessibilityLabel={pill.label}
                      accessibilityHint=""
                      onPress={() => {
                        if (pill.signedInCommand && hasSession) {
                          setMode('control')
                          void runQuery(
                            pill.signedInCommand,
                            'control',
                            attachedPost,
                          )
                        } else {
                          setMode(pill.mode)
                          void runQuery(pill.prompt, pill.mode, attachedPost)
                        }
                      }}
                      style={[
                        a.rounded_full,
                        {
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          backgroundColor: composerBg,
                          borderWidth: 1,
                          borderColor: colors.border,
                        },
                        web({cursor: 'pointer'}),
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          a.text_xs,
                          a.font_semi_bold,
                          {color: colors.text},
                        ]}>
                        {pill.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Editorial Today's News Section (Max 4 Deduplicated Cards) */}
              <View
                testID="quantyTodaysNews"
                style={[a.gap_sm, {paddingTop: gtMobile ? 12 : 4}]}>
                <View
                  style={[
                    a.flex_row,
                    a.align_center,
                    a.justify_between,
                    a.px_2xs,
                  ]}>
                  <Text
                    style={[
                      a.text_sm,
                      a.font_bold,
                      {color: colors.text, letterSpacing: -0.1},
                    ]}>
                    {"Today's News"}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Refresh Today's News"
                    accessibilityHint=""
                    onPress={() => void loadBriefing(trendingTopics)}
                    hitSlop={8}
                    style={[
                      a.align_center,
                      a.justify_center,
                      a.rounded_full,
                      {width: 28, height: 28},
                      web({cursor: 'pointer'}),
                    ]}>
                    <RefreshIcon size="xs" fill={colors.muted} />
                  </Pressable>
                </View>

                {isLoadingBriefing && !briefing ? (
                  <View
                    style={[
                      a.flex_row,
                      a.align_center,
                      a.gap_sm,
                      a.p_md,
                      {
                        borderRadius: 16,
                        backgroundColor: composerBg,
                        borderWidth: 1,
                        borderColor: colors.border,
                      },
                    ]}>
                    <ActivityIndicator size="small" color={colors.muted} />
                    <Text style={[a.text_xs, {color: colors.muted}]}>
                      {"Loading today's news..."}
                    </Text>
                  </View>
                ) : (
                  <View
                    style={[
                      IS_WEB && gtMobile
                        ? web({
                            display: 'grid',
                            gridTemplateColumns:
                              'minmax(0, 1fr) minmax(0, 1fr)',
                            gap: 10,
                          })
                        : [a.gap_sm],
                    ]}>
                    {topStories.map(story => {
                      const cleanHeadline =
                        stripEmojisAndSymbols(story.headline) ||
                        'Trending Story'
                      const cleanSummary = stripEmojisAndSymbols(story.summary)
                      const countVal = story.postCount || story.zingCount || 0
                      const countLabel =
                        countVal > 0
                          ? `${formatCompact(countVal)} ${countVal === 1 ? 'Zing' : 'Zings'}`
                          : null

                      return (
                        <Pressable
                          key={story.id}
                          accessibilityRole="button"
                          accessibilityLabel={cleanHeadline}
                          accessibilityHint=""
                          onPress={() => {
                            setMode('pulse')
                            void runQuery(story.prompt, 'pulse', null, {
                              feedUri: story.feedUri,
                            })
                          }}
                          style={[
                            a.p_md,
                            a.gap_xs,
                            {
                              borderRadius: 16,
                              backgroundColor: composerBg,
                              borderWidth: 1,
                              borderColor: colors.border,
                            },
                            web({cursor: 'pointer'}),
                          ]}>
                          <Text
                            numberOfLines={1}
                            style={[
                              a.text_sm,
                              a.font_bold,
                              {color: colors.text, lineHeight: 20},
                            ]}>
                            {cleanHeadline}
                          </Text>
                          {cleanSummary ? (
                            <Text
                              numberOfLines={1}
                              style={[
                                a.text_xs,
                                {color: colors.muted, lineHeight: 18},
                              ]}>
                              {cleanSummary}
                            </Text>
                          ) : null}
                          {countLabel ? (
                            <Text
                              style={[
                                a.text_2xs,
                                a.font_semi_bold,
                                {color: colors.muted, paddingTop: 2},
                              ]}>
                              {countLabel}
                            </Text>
                          ) : null}
                        </Pressable>
                      )
                    })}
                  </View>
                )}
              </View>
            </View>
          ) : (
            /* Grok Editorial Conversation View */
            <View style={[a.gap_xl]}>
              <View style={[a.gap_xl]}>
                {messages.map((msg, msgIdx) => {
                  if (msg.role === 'user') {
                    return (
                      <View key={msg.id} style={[a.align_end]}>
                        <View
                          style={[
                            {
                              maxWidth: '80%',
                              paddingHorizontal: 16,
                              paddingVertical: 11,
                              borderRadius: 20,
                              backgroundColor: userBubbleBg,
                            },
                          ]}>
                          {msg.imageDataUrl && (
                            <View
                              style={[
                                a.mb_xs,
                                {borderRadius: 12, overflow: 'hidden'},
                              ]}>
                              <Image
                                source={{uri: msg.imageDataUrl}}
                                style={{
                                  width: 140,
                                  height: 140,
                                  borderRadius: 12,
                                }}
                                resizeMode="cover"
                                accessibilityIgnoresInvertColors
                              />
                            </View>
                          )}
                          <Text
                            style={[
                              a.text_sm,
                              {
                                color: colors.text,
                                fontSize: 15,
                                lineHeight: 22,
                              },
                            ]}>
                            {stripEmojisAndSymbols(msg.content)}
                          </Text>
                        </View>
                      </View>
                    )
                  }

                  const isCopied = copiedMsgId === msg.id
                  const isStreamingThis = isSending && streamingMsgId === msg.id

                  return (
                    <View key={msg.id} style={[a.gap_sm]}>
                      {/* Clean Borderless Quanty Header */}
                      <View style={[a.flex_row, a.align_center, a.gap_xs]}>
                        <SparkleIcon size="xs" fill={colors.text} />
                        <Text
                          style={[
                            a.text_xs,
                            a.font_semi_bold,
                            {color: colors.text},
                          ]}>
                          Quanty
                        </Text>
                        {isStreamingThis && (
                          <Text style={[a.text_xs, {color: colors.muted}]}>
                            {streamingStatusLabel || 'Thinking...'}
                          </Text>
                        )}
                      </View>

                      {/* Whisper-quiet tool trace caption (hidden if no tools ran) */}
                      <QuantyToolTrace traces={msg.toolTraces} />

                      {/* Borderless Editorial Markdown Body or Thinking Indicator */}
                      {msg.content ? (
                        <View style={{paddingVertical: 2}}>
                          <QuantyMarkdown
                            content={msg.content}
                            citations={msg.citations}
                            onPressCitation={handleOpenCitation}
                            onPressHandle={handlePressHandle}
                            onPressTag={handlePressTag}
                          />
                          {isStreamingThis && (
                            <PulsingCursor color={colors.accent} />
                          )}
                        </View>
                      ) : isStreamingThis ? (
                        <GrokThinkingIndicator
                          label={streamingStatusLabel || 'Analyzing...'}
                          mutedColor={colors.muted}
                          textColor={colors.text}
                        />
                      ) : null}

                      {/* Native X/Grok Action Confirmation Cards */}
                      {!isStreamingThis &&
                        msg.proposedActions &&
                        msg.proposedActions.length > 0 && (
                          <View style={[a.gap_sm, a.pt_xs]}>
                            {msg.proposedActions.map(actionCard => (
                              <QuantyActionCard
                                key={actionCard.actionId}
                                actionCard={actionCard}
                              />
                            ))}
                          </View>
                        )}

                      {/* Optional Suggested Zing Preview */}
                      {!isStreamingThis && msg.suggestedZingDraft && (
                        <View
                          style={[
                            a.p_md,
                            a.gap_xs,
                            {
                              borderRadius: 16,
                              backgroundColor: composerBg,
                              borderWidth: 1,
                              borderColor: colors.border,
                            },
                          ]}>
                          <View
                            style={[
                              a.flex_row,
                              a.align_center,
                              a.justify_between,
                            ]}>
                            <Text
                              style={[
                                a.text_2xs,
                                a.font_semi_bold,
                                {color: colors.muted},
                              ]}>
                              Suggested Zing
                            </Text>
                            <Text style={[a.text_2xs, {color: colors.muted}]}>
                              {msg.suggestedZingDraft.length}/280
                            </Text>
                          </View>
                          <Text
                            style={[
                              a.text_sm,
                              {color: colors.text, lineHeight: 21},
                            ]}>
                            {stripEmojisAndSymbols(msg.suggestedZingDraft)}
                          </Text>
                        </View>
                      )}

                      {/* Sources Strip */}
                      {msg.citations && msg.citations.length > 0 && (
                        <View style={[a.gap_xs, a.pt_xs]}>
                          <Text
                            style={[
                              a.text_xs,
                              a.font_semi_bold,
                              {color: colors.muted},
                            ]}>
                            Sources
                          </Text>
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={[a.flex_row, {gap: 8}]}>
                            {msg.citations.slice(0, 5).map(cite => (
                              <Pressable
                                key={cite.uri}
                                accessibilityRole="button"
                                accessibilityLabel={`Open Zing by @${cite.handle}`}
                                accessibilityHint=""
                                onPress={() => handleOpenCitation(cite)}
                                style={[
                                  a.p_sm,
                                  a.gap_2xs,
                                  {
                                    width: 220,
                                    borderRadius: 14,
                                    backgroundColor: composerBg,
                                    borderWidth: 1,
                                    borderColor: colors.border,
                                  },
                                  web({cursor: 'pointer'}),
                                ]}>
                                <View
                                  style={[
                                    a.flex_row,
                                    a.align_center,
                                    a.gap_2xs,
                                  ]}>
                                  <Text
                                    numberOfLines={1}
                                    style={[
                                      a.text_xs,
                                      a.font_bold,
                                      a.flex_1,
                                      {color: colors.text},
                                    ]}>
                                    @{cite.handle}
                                  </Text>
                                  {cite.isVerified && (
                                    <VerifiedCheck
                                      size="xs"
                                      fill={colors.accent}
                                    />
                                  )}
                                </View>
                                <Text
                                  numberOfLines={2}
                                  style={[
                                    a.text_2xs,
                                    {color: colors.muted, lineHeight: 16},
                                  ]}>
                                  {stripEmojisAndSymbols(cite.text)}
                                </Text>
                              </Pressable>
                            ))}
                          </ScrollView>
                        </View>
                      )}

                      {/* Grok Action Row: Copy · Post as Zing · Retry · ThumbsUp/Down · Think harder */}
                      {!isStreamingThis && (
                        <View
                          style={[
                            a.flex_row,
                            a.align_center,
                            a.flex_wrap,
                            {gap: 4, paddingTop: 4},
                          ]}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Copy response"
                            accessibilityHint=""
                            onPress={() => void handleCopy(msg.id, msg.content)}
                            style={[
                              a.flex_row,
                              a.align_center,
                              a.rounded_full,
                              {
                                gap: 5,
                                paddingHorizontal: 9,
                                paddingVertical: 5,
                              },
                              web({cursor: 'pointer'}),
                            ]}>
                            {isCopied ? (
                              <CheckIcon size="xs" fill={colors.rezing} />
                            ) : (
                              <CopyIcon size="xs" fill={colors.muted} />
                            )}
                            <Text
                              style={[
                                a.text_xs,
                                a.font_semi_bold,
                                {
                                  color: isCopied ? colors.rezing : colors.muted,
                                },
                              ]}>
                              {isCopied ? 'Copied' : 'Copy'}
                            </Text>
                          </Pressable>

                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Post as Zing"
                            accessibilityHint=""
                            onPress={() => handleSendAsZing(msg)}
                            style={[
                              a.flex_row,
                              a.align_center,
                              a.rounded_full,
                              {
                                gap: 5,
                                paddingHorizontal: 9,
                                paddingVertical: 5,
                              },
                              web({cursor: 'pointer'}),
                            ]}>
                            <SendIcon size="xs" fill={colors.muted} />
                            <Text
                              style={[
                                a.text_xs,
                                a.font_semi_bold,
                                {color: colors.muted},
                              ]}>
                              Post as Zing
                            </Text>
                          </Pressable>

                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Retry response"
                            accessibilityHint=""
                            disabled={isSending}
                            onPress={() => handleRetryAssistant(msgIdx)}
                            style={[
                              a.flex_row,
                              a.align_center,
                              a.rounded_full,
                              {
                                gap: 5,
                                paddingHorizontal: 9,
                                paddingVertical: 5,
                                opacity: isSending ? 0.45 : 1,
                              },
                              web({cursor: 'pointer'}),
                            ]}>
                            <RefreshIcon size="xs" fill={colors.muted} />
                            <Text
                              style={[
                                a.text_xs,
                                a.font_semi_bold,
                                {color: colors.muted},
                              ]}>
                              Retry
                            </Text>
                          </Pressable>

                          {/* Thumbs Up feedback */}
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Good response"
                            accessibilityHint=""
                            onPress={() => {
                              setFeedbackMap(prev => ({
                                ...prev,
                                [msg.id]:
                                  prev[msg.id] === 'up' ? undefined : 'up',
                              }))
                              Toast.show('Feedback recorded')
                            }}
                            style={[
                              a.align_center,
                              a.justify_center,
                              a.rounded_full,
                              {
                                width: 28,
                                height: 28,
                                backgroundColor:
                                  feedbackMap[msg.id] === 'up'
                                    ? colors.accentSubtle
                                    : 'transparent',
                              },
                              web({cursor: 'pointer'}),
                            ]}>
                            <ThumbsUpIcon
                              size={14}
                              fill={
                                feedbackMap[msg.id] === 'up'
                                  ? colors.accent
                                  : colors.muted
                              }
                            />
                          </Pressable>

                          {/* Thumbs Down feedback */}
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Poor response"
                            accessibilityHint=""
                            onPress={() => {
                              setFeedbackMap(prev => ({
                                ...prev,
                                [msg.id]:
                                  prev[msg.id] === 'down' ? undefined : 'down',
                              }))
                              Toast.show('Feedback recorded')
                            }}
                            style={[
                              a.align_center,
                              a.justify_center,
                              a.rounded_full,
                              {
                                width: 28,
                                height: 28,
                                backgroundColor:
                                  feedbackMap[msg.id] === 'down'
                                    ? 'rgba(244, 33, 46, 0.12)'
                                    : 'transparent',
                              },
                              web({cursor: 'pointer'}),
                            ]}>
                            <ThumbsDownIcon
                              size={14}
                              fill={
                                feedbackMap[msg.id] === 'down'
                                  ? colors.danger
                                  : colors.muted
                              }
                            />
                          </Pressable>

                          {/* Grok "Think harder" Action Pill */}
                          <Pressable
                            testID="quantyThinkHarderBtn"
                            accessibilityRole="button"
                            accessibilityLabel="Think harder on this prompt"
                            accessibilityHint=""
                            disabled={isSending}
                            onPress={() => handleThinkHarder(msgIdx)}
                            style={[
                              a.flex_row,
                              a.align_center,
                              a.rounded_full,
                              {
                                gap: 5,
                                marginLeft: 4,
                                paddingHorizontal: 11,
                                paddingVertical: 5,
                                backgroundColor: userBubbleBg,
                                borderWidth: 1,
                                borderColor: colors.border,
                                opacity: isSending ? 0.45 : 1,
                              },
                              web({cursor: 'pointer'}),
                            ]}>
                            <AtomIcon size="xs" fill={colors.accent} />
                            <Text
                              style={[
                                a.text_xs,
                                a.font_bold,
                                {color: colors.accent},
                              ]}>
                              Think harder
                            </Text>
                          </Pressable>
                        </View>
                      )}

                      {/* Contextual Follow-up Suggestion Pills below latest Assistant message */}
                      {!isStreamingThis &&
                        msgIdx === messages.length - 1 &&
                        !isSending && (
                        <View
                          style={[
                            a.flex_row,
                            a.flex_wrap,
                            {gap: 6, paddingTop: 4},
                          ]}>
                          {[
                            {
                              label: 'Make it shorter',
                              prompt:
                                'Make the previous response shorter and punchier.',
                            },
                            {
                              label: 'Explain simply',
                              prompt:
                                'Explain the previous response simply so anyone can understand.',
                            },
                            {
                              label: 'Turn into a Zing thread',
                              prompt:
                                'Turn this into an engaging multi-part Zing thread with numbered posts.',
                            },
                          ].map(pill => (
                            <Pressable
                              key={pill.label}
                              accessibilityRole="button"
                              accessibilityLabel={pill.label}
                              accessibilityHint=""
                              onPress={() =>
                                void runQuery(pill.prompt, mode, attachedPost)
                              }
                              style={[
                                a.px_sm,
                                a.py_2xs,
                                a.rounded_full,
                                {
                                  backgroundColor: composerBg,
                                  borderWidth: 1,
                                  borderColor: colors.border,
                                },
                                web({cursor: 'pointer'}),
                              ]}>
                              <Text
                                style={[
                                  a.text_xs,
                                  a.font_semi_bold,
                                  {color: colors.text},
                                ]}>
                                {pill.label}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      )}
                    </View>
                  )
                })}

                {isSending && !streamingMsgId && (
                  <GrokThinkingIndicator
                    label={
                      mode === 'deepsearch'
                        ? 'Searching...'
                        : thinkActive
                          ? 'Thinking deeply...'
                          : 'Thinking...'
                    }
                    mutedColor={colors.muted}
                    textColor={colors.text}
                  />
                )}
              </View>
            </View>
          )}
        </View>
      </Layout.Content>

      {/* Fixed Bottom Docked Bar for Active Chat */}
      {!isEmpty && (
        <View
          testID="quantyFixedBottomDock"
          style={[
            a.w_full,
            a.border_t,
            {
              backgroundColor: colors.bg,
              borderColor: colors.border,
              paddingTop: 10,
              paddingBottom: Math.max(insets.bottom, 12),
              paddingHorizontal: 16,
            },
          ]}>
          <View style={[{maxWidth: 680, width: '100%', alignSelf: 'center'}]}>
            {attachedPost && (
              <View
                style={[a.flex_row, a.flex_wrap, {gap: 6, paddingBottom: 8}]}>
                {[
                  {
                    label: 'Fact-check claims',
                    p: 'Fact-check claims in this post',
                  },
                  {
                    label: '1-line summary',
                    p: 'give me a 1-line summary of this',
                  },
                  {
                    label: 'Counter-arguments',
                    p: 'What are the counter-arguments to this?',
                  },
                  {
                    label: 'Draft reply',
                    p: 'Draft a smart reply to this Zing',
                  },
                  {
                    label: 'Translate to Hindi',
                    p: 'Translate this post to Hindi',
                  },
                ].map(chip => (
                  <Pressable
                    key={chip.label}
                    accessibilityRole="button"
                    accessibilityLabel={chip.label}
                    accessibilityHint=""
                    onPress={() =>
                      void runQuery(chip.p, 'deepsearch', attachedPost)
                    }
                    style={[
                      a.px_sm,
                      a.py_2xs,
                      a.rounded_full,
                      {
                        backgroundColor: composerBg,
                        borderWidth: 1,
                        borderColor: colors.border,
                      },
                      web({cursor: 'pointer'}),
                    ]}>
                    <Text style={[a.text_xs, {color: colors.text}]}>
                      {chip.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            {renderGrokComposer('chat')}
          </View>
        </View>
      )}

      {/* Grok Voice Mode Modal with Obsidian #000000 Backdrop and Pulsing #1D9BF0 Voice Orb */}
      <Modal
        visible={showVoiceModal}
        transparent={false}
        animationType="fade"
        onRequestClose={handleCloseVoiceModal}>
        <View
          testID="quantyVoiceModal"
          style={[
            a.flex_1,
            a.justify_between,
            a.align_center,
            {
              backgroundColor: '#000000',
              paddingTop: Math.max(insets.top, 24),
              paddingBottom: Math.max(insets.bottom, 24),
              paddingHorizontal: 20,
            },
          ]}>
          {/* Top Bar with Status and Dismiss button */}
          <View
            style={[
              a.w_full,
              a.flex_row,
              a.align_center,
              a.justify_between,
              {maxWidth: 540},
            ]}>
            <View style={[a.flex_row, a.align_center, {gap: 8}]}>
              <SparkleIcon size="sm" fill="#1D9BF0" />
              <Text
                style={[
                  a.text_sm,
                  a.font_bold,
                  {color: '#FFFFFF', letterSpacing: -0.2},
                ]}>
                Quanty Voice
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Quanty Voice"
              accessibilityHint=""
              onPress={handleCloseVoiceModal}
              hitSlop={12}
              style={[
                a.align_center,
                a.justify_center,
                a.rounded_full,
                {
                  width: 36,
                  height: 36,
                  backgroundColor: '#16181C',
                },
                web({cursor: 'pointer'}),
              ]}>
              <CloseIcon size="sm" fill="#FFFFFF" />
            </Pressable>
          </View>

          {/* Center: Animated/Pulsing #1D9BF0 Voice Orb */}
          <View style={[a.align_center, a.justify_center, a.gap_xl]}>
            <View
              style={[
                a.align_center,
                a.justify_center,
                {width: 220, height: 220},
              ]}>
              {/* Outer Glow Wave */}
              <Animated.View
                style={[
                  a.absolute,
                  a.rounded_full,
                  {
                    width: 190,
                    height: 190,
                    backgroundColor: 'rgba(29, 155, 240, 0.18)',
                    transform: [{scale: voicePulseAnim}],
                  },
                ]}
              />
              {/* Middle Halo */}
              <Animated.View
                style={[
                  a.absolute,
                  a.rounded_full,
                  {
                    width: 150,
                    height: 150,
                    backgroundColor: 'rgba(29, 155, 240, 0.35)',
                    transform: [{scale: voicePulseAnim}],
                  },
                ]}
              />
              {/* Core Orb */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  isListening ? 'Stop listening' : 'Start listening'
                }
                accessibilityHint=""
                onPress={() => {
                  if (isListening) {
                    try {
                      recognitionRef.current?.stop?.()
                    } catch {
                      // ignore
                    }
                    setIsListening(false)
                  } else {
                    handleToggleSpeak()
                  }
                }}
                style={[
                  a.align_center,
                  a.justify_center,
                  a.rounded_full,
                  {
                    width: 110,
                    height: 110,
                    backgroundColor: '#1D9BF0',
                  },
                  web({
                    cursor: 'pointer',
                    boxShadow: '0 0 40px rgba(29, 155, 240, 0.75)',
                  }),
                ]}>
                <MicIcon size={40} fill="#FFFFFF" />
              </Pressable>
            </View>

            {/* Status text */}
            <View style={[a.align_center, a.gap_xs]}>
              <Text
                style={[
                  a.text_xl,
                  a.font_bold,
                  {color: '#FFFFFF', letterSpacing: -0.3},
                ]}>
                {isListening ? 'Listening...' : 'Quanty Voice'}
              </Text>
              <Text style={[a.text_sm, {color: '#71767B'}]}>
                {isListening
                  ? 'Speak naturally, Quanty is listening'
                  : 'Tap the orb or type your prompt below'}
              </Text>
            </View>
          </View>

          {/* Bottom Quick Dictate or Type Prompt Box */}
          <View style={[a.w_full, a.gap_md, {maxWidth: 540}]}>
            <View
              style={[
                a.flex_row,
                a.align_center,
                a.gap_sm,
                {
                  borderRadius: 24,
                  backgroundColor: '#16181C',
                  borderWidth: 1,
                  borderColor: '#2F3336',
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                },
              ]}>
              <TextInput
                accessibilityLabel="Dictate or type your prompt"
                accessibilityHint=""
                value={voiceInput}
                onChangeText={setVoiceInput}
                placeholder="Dictate or type your prompt"
                placeholderTextColor="#71767B"
                style={[
                  a.flex_1,
                  a.text_md,
                  {
                    color: '#FFFFFF',
                    minHeight: 28,
                  },
                  web({outlineStyle: 'none'}),
                ]}
                returnKeyType="send"
                onSubmitEditing={handleSendFromVoiceModal}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send to Quanty"
                accessibilityHint=""
                disabled={!voiceInput.trim()}
                onPress={handleSendFromVoiceModal}
                style={[
                  a.align_center,
                  a.justify_center,
                  a.rounded_full,
                  {
                    width: 38,
                    height: 38,
                    backgroundColor: voiceInput.trim() ? '#1D9BF0' : '#2F3336',
                  },
                  web({cursor: 'pointer'}),
                ]}>
                <ArrowUpIcon size="sm" fill="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Layout.Screen>
  )

  if (!IS_WEB) {
    return (
      <KeyboardAvoidingView
        style={{flex: 1}}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {screenContent}
      </KeyboardAvoidingView>
    )
  }

  return screenContent
}
