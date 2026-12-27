import { Suspense, memo, startTransition, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { alpha } from '@mui/material/styles'
import {
  Box, Button, Drawer, IconButton, Stack, Tooltip, Typography, type Theme,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/CloseRounded'
import ScienceIcon from '@mui/icons-material/ScienceRounded'
import MenuOpenIcon from '@mui/icons-material/MenuOpenRounded'
import SetupIcon from '@mui/icons-material/CableRounded'
import { BenchPane } from './components/BenchInspector'
import { DutLinkProvider } from './context/DutLinkContext'
import { LogPanel } from './components/LogPanel'
import { RigStatus } from './components/RigStatus'
import { GlobalEStop } from './components/GlobalEStop'
import { BackendWatch } from './components/BackendWatch'
import { UpdateWatch } from './components/UpdateWatch'
import { StorageWatch } from './components/StorageWatch'
import { ChatPanel } from './components/ChatPanel'
import { useChat } from './context/ChatContext'
import { InstrumentsModal } from './components/InstrumentsModal'
import { useConnection } from './context/ConnectionContext'
import {
  useCapabilities, useInstrumentsUnavailableReason,
} from './context/CapabilitiesContext'
import { useThemeMode } from './context/ThemeModeContext'
import { getAppPalette } from './theme'
import { testRegistry } from './tests/registry'
import { Sidebar, TOP_BAR_H } from './components/Sidebar'
import { QuickSwitcher } from './components/QuickSwitcher'
import { SetupModal } from './components/setupDiagram/SetupModal'
import { pageSetup } from './components/setupDiagram/benchSetups'
import { useLiveOutputs } from './context/liveOutput'
import { isQuickSwitcherKey } from './lib/pageSearch'
import { TabBadgesProvider } from './context/TabBadgesContext'
import { PageIdContext } from './context/tabBadges'
import { SHELL_NARROW_W } from './ui/tokens'
import {
  DutGateContext, ICON_ONLY_KEYS_SX, KEY_WORDS_CLASS, PageActiveContext, PageExpandContext, SegmentedChoice, ToolbarSlotContext, useShellLayout,
} from './ui'
import { STORAGE_KEYS, usePersistedState } from './store'

/** The inspector's width range. Its floor is the bench's: the DUT's MAC field
 *  and its two keys need 280 px to sit on their lines without clipping. */
const LOG_MIN_W = 280
const LOG_MAX_W = 720
const LOG_DEFAULT_W = 320

/** How much of a narrow window the floating dock may cover. It overlays the
 *  page rather than sharing the row with it, so it can afford to be wider
 *  than the docked default -- but not so wide the page behind it is gone. */
const LOG_OVERLAY_MAX_FRAC = 0.62

/** Shown in place of a rig page on a build that has no instrument support. */
/** "LoRa CW", as the page's own title reads (PageHeader): rig pages carry
 *  no protocol. */
function setupLabel(m: { label: string; protocol: string; group?: string }): string {
  return m.group === 'Components' || m.group === 'Runs & Reports' ? m.label : `${m.protocol} ${m.label}`
}

function NoInstrumentsNotice({ label, reason }: { label: string; reason: string }) {
  return (
    <Stack
      alignItems="center"
      justifyContent="center"
      spacing={1.5}
      sx={{ flexGrow: 1, minHeight: 0, p: 4, textAlign: 'center' }}
    >
      <ScienceIcon sx={{ fontSize: 40, opacity: 0.35 }} />
      <Typography sx={{ fontSize: 18, fontWeight: 600 }}>
        {label} needs an instrument
      </Typography>
      <Typography sx={{ fontSize: 14, opacity: 0.7, maxWidth: 440 }}>
        {reason} The pages that talk to the DUT still work; this one drives rig
        hardware and has nothing to do without it.
      </Typography>
    </Stack>
  )
}

function TestArea({ activeId }: { activeId: string }) {
  const { status } = useConnection()
  const noInstruments = useInstrumentsUnavailableReason()
  const { known } = useCapabilities()
  const activeMod = testRegistry.find((m) => m.id === activeId) ?? testRegistry[0]
  // The page whose `active` prop is set lags the one on screen by a render
  // (see PageSlot): re-rendering two page trees is kept off the click.
  const deferredId = useDeferredValue(activeId)
  const deferredMod = testRegistry.find((m) => m.id === deferredId) ?? testRegistry[0]
  // A page waiting for the DUT stays fully usable: fields can be filled in
  // and the instruments read before the board is up. Only what would reach
  // the DUT -- Send, Run and their Stop -- reads this (ui/gate.ts) and says
  // "Needs DUT". It used to dim the whole page and turn off its pointer,
  // which blocked setting up a test, and the Measurement card's Read, which
  // needs no DUT, for the sake of the one key that does.
  const gated = activeMod.requiresConnection && !(status?.connected && status?.transport_ready)
  // The sidebar will not navigate here, but the last-used page is restored
  // from storage on load -- so a bundle opened on a PC with no rig can land on
  // a rig page that was left selected the last time the same browser profile
  // ran the rig build.
  const unavailable = activeMod.requiresInstruments ? noInstruments : null
  const waiting = !!activeMod.requiresInstruments && !known
  // Rig pages are not mounted at all on a build without instruments, rather
  // than mounted and unreachable. Every page mounts at startup (see below) and
  // these ones go looking for their hardware as they do, so leaving them in
  // means a DUT-only build greets its user with a log full of red 501s from
  // scans that were never going to find anything.
  //
  // They also wait for `known`, which is the same problem one step earlier:
  // capabilities arrive a round trip after first paint, and a rig page mounted
  // in the meantime has already sent its discover. Holding them back costs one
  // localhost round trip on the rig, where it is invisible, and is the
  // difference between a clean start and a wall of errors everywhere else.
  const pages = useMemo(
    () => (known && !noInstruments
      ? testRegistry
      : testRegistry.filter((m) => !m.requiresInstruments)),
    [known, noInstruments],
  )

  // All pages mount once on app start and we toggle visibility via `display`.
  // This trades a slightly slower first paint for instant sidebar navigation —
  // no remount, no useQuery refetch storm. Pages keep their internal state
  // (form inputs, results tables) across switches automatically. The page on
  // screen mounts first and the rest follow one at a time when the browser
  // is idle (see PageSlot), so the first paint waits for one page, not ~16.
  return (
    <Box
      sx={{
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        flexGrow: 1,
        minHeight: 0,
      }}
    >
      {unavailable && (
        <NoInstrumentsNotice label={activeMod.label} reason={unavailable} />
      )}
      {waiting && (
        // Rig pages are held back until the backend has said what it can
        // drive (see `pages`). Without this the page area is simply empty
        // while it is down, which looks exactly like a broken page.
        <Stack alignItems="center" justifyContent="center" sx={{ flexGrow: 1, minHeight: 0, p: 4 }}>
          <Typography sx={{ fontSize: 14, opacity: 0.7 }}>
            Waiting for the backend…
          </Typography>
        </Stack>
      )}
      {pages.map((mod) => {
        const isShown = mod.id === activeMod.id && !unavailable && !waiting
        const isActive = mod.id === deferredMod.id && !unavailable && !waiting
        return (
          <PageSlot key={mod.id} mod={mod} shown={isShown} active={isActive} gated={isShown && gated} />
        )
      })}
    </Box>
  )
}

/**
 * One mounted page, hidden with `display` when it is not the one on screen.
 *
 * A sidebar switch used to wait 150-400 ms for React to re-render whole page
 * trees before anything changed on screen: first all ~16 mounted pages (their
 * elements were rebuilt every time TestArea rendered), then, once memoised,
 * still the page leaving and the page arriving, because both took a new
 * `active` prop. So the switch is two updates:
 *
 *  - `shown` (urgent) flips `display` and the page-active context. Only the
 *    toolbar title and progress bar read that context, so this commit is
 *    small and the new page, its title and the sidebar change at once.
 *  - `active` (deferred, see TestArea) is the prop pages start and stop their
 *    polls and chat sources on. Nothing drawn depends on it, so the page-tree
 *    re-render it costs runs just after, interruptibly, off the click.
 */
const PageSlot = memo(function PageSlot({ mod, shown, active, gated }: {
  mod: (typeof testRegistry)[number]
  shown: boolean
  active: boolean
  gated: boolean
}) {
  const { Page, protocol, group } = mod
  // Mounted at once if it is the page on screen, else when its turn in the
  // idle queue comes -- and from then on kept, like every page. Mounting
  // all ~16 together held the first paint until the last had rendered.
  const [mounted, setMounted] = useState(shown)
  // Shown before its turn came (a click during start-up): mount now. State
  // derived from a prop, set while rendering, as React documents for it.
  if (shown && !mounted) setMounted(true)
  useEffect(() => {
    if (mounted) return
    // As a transition, so React renders the page in slices and yields to
    // the operator between them: mounted outright, each page held the main
    // thread for its whole render -- 300-570 ms apiece in development.
    return queueMount(() => startTransition(() => setMounted(true)))
  }, [mounted])
  // Held as an element so a change of `shown` alone leaves the page tree be:
  // React skips an element that is the same object as last render.
  const page = useMemo(
    () => (mounted ? <Page protocol={protocol} group={group} active={active} /> : null),
    [Page, protocol, group, active, mounted],
  )
  return (
    <Box
      sx={{
        flexGrow: 1, minHeight: 0, minWidth: 0,
        display: shown ? 'flex' : 'none',
        flexDirection: 'column',
        // Switching pages: the new one settles in, a short fade with a 4 px
        // rise, and the old one is simply gone. Nothing waits on it: there is
        // no exit to sit through, input is never held, and a quick run of
        // clicks just restarts it on each page, since a box going from
        // display:none to shown starts its animation over. A curve with no
        // overshoot, as for anything that did not arrive with momentum. Short
        // enough to read as smoothness rather than as an animation.
        // `both` would leave a transform on the page after it ends, making it
        // the containing block for any position:fixed inside; `backwards`
        // holds only the first frame, before it starts.
        animation: `page-in 200ms cubic-bezier(0.32, 0.72, 0, 1) backwards`,
        '@keyframes page-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        // Reduced motion: no movement, a quicker fade only.
        '@media (prefers-reduced-motion: reduce)': {
          animationName: 'page-fade',
          animationDuration: '120ms',
          '@keyframes page-fade': { from: { opacity: 0 }, to: { opacity: 1 } },
        },
      }}
    >
      {/* Send and Run read the gate to say what they are waiting for
          (see ui/gate.ts). Only the page on screen can be gated. */}
      <DutGateContext.Provider value={gated}>
        <PageActiveContext.Provider value={shown}>
          {/* Its own id, so what it reports badges its tab (TabBadgesContext). */}
          <PageIdContext.Provider value={mod.id}>
            {/* For the pages loaded on demand (lib/lazyNamed). Their chunk is
                fetched when the idle queue mounts them, so it is usually in
                before anyone opens the page; until then the slot is empty. */}
            <Suspense fallback={null}>{page}</Suspense>
          </PageIdContext.Provider>
        </PageActiveContext.Provider>
      </DutGateContext.Provider>
    </Box>
  )
})

/**
 * Hidden pages waiting to mount, run one per idle slot in order, so start-up
 * never renders two at once. Returns a cancel for a slot that unmounts (or
 * mounts on its own) before its turn.
 */
const mountQueue: Array<{ run: () => void; live: boolean }> = []
let mountDraining = false
function queueMount(run: () => void): () => void {
  const job = { run, live: true }
  mountQueue.push(job)
  if (!mountDraining) {
    mountDraining = true
    nextMount()
  }
  return () => { job.live = false }
}
function nextMount() {
  const step = () => {
    let job = mountQueue.shift()
    while (job && !job.live) job = mountQueue.shift()
    job?.run()
    if (mountQueue.length) nextMount()
    else mountDraining = false
  }
  // Idle time where there is any; a page's mount must not land on top of the
  // operator's first click. `timeout` so a busy start still gets there.
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(step, { timeout: 600 })
  else setTimeout(step, 30)
}

const NARROW_QUERY = `(max-width:${SHELL_NARROW_W - 1}px)`

/** Whether the window is currently too narrow to dock both side panels. */
function isNarrowWindow() {
  return window.matchMedia(NARROW_QUERY).matches
}

/** Which pane the inspector is showing. */
type DockTab = 'bench' | 'log' | 'chat'

export default function App() {
  const { narrow } = useShellLayout()
  // Read the query directly for the initial value rather than leaning on
  // `narrow` plus an effect: an effect runs after the first paint, so these
  // would flash open and shove the page sideways on every reload at half
  // width. Both open by default on a window wide enough to hold them, as
  // before.
  const [paneOpen, setPaneOpen] = useState(() => !isNarrowWindow())
  const [navOpen, setNavOpen] = useState(() => !isNarrowWindow())
  /**
   * The menu only folds away on a window too narrow to carry it.
   *
   * Derived rather than stored, so widening the window brings the menu back
   * on its own: a collapsed state that survived into a full-screen window
   * would leave the app with no visible navigation and a logo that gives no
   * sign it is hiding any.
   */
  // Set while a page is expanded over both side panels (Product Reports):
  // which page, and whether the inspector was open, to put it back after.
  const [expandedPage, setExpandedPage] = useState<{ id: string; pane: boolean } | null>(null)
  const navVisible = narrow ? navOpen : !expandedPage

  /**
   * Dismiss the floating menu on a click anywhere else, and on Escape.
   *
   * It covers the page it is sitting on, so reaching for something underneath
   * it is already the gesture for "done with the menu" -- without this the
   * first click was spent closing it and the second did the work. Only while
   * it floats: docked it costs the page nothing and closing it on a stray
   * click would be a nuisance.
   *
   * `mousedown`, not `click`: a click on a control under the panel would
   * otherwise land on an element that had already moved by the time the click
   * completed. The toggle is excluded, or its own click would close the menu
   * here and reopen it in the handler.
   *
   * Clicks inside what the menu opens are not "elsewhere" either, as for the
   * inspector below: Settings is a popover in a portal outside the menu, and
   * a click on one of its fields folded the menu away under it. Escape goes
   * to an open popover first for the same reason.
   */
  useEffect(() => {
    if (!narrow || !navOpen) return
    const PORTALS = '.MuiModal-root, .MuiPopover-root, .MuiPopper-root, .MuiAutocomplete-popper'
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null
      if (el?.closest(`[data-app-nav],[data-nav-toggle],${PORTALS}`)) return
      setNavOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.MuiModal-root:not(.MuiModal-hidden), .MuiPopper-root')) return
      setNavOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [narrow, navOpen])
  /**
   * The same for the inspector while it floats: a click anywhere else, or
   * Escape, puts it away. Docked it has its own column and stays put.
   *
   * Clicks inside what the inspector opens are not "elsewhere": the
   * Instruments dialog, the path-loss table, a select's menu and the MAC
   * list all render in portals outside the panel, and closing the inspector
   * under them would pull the bench out from under the operator. Escape is
   * left to an open dialog or menu first, for the same reason.
   */
  useEffect(() => {
    if (!narrow || !paneOpen) return
    const PORTALS = '.MuiModal-root, .MuiPopover-root, .MuiPopper-root, .MuiAutocomplete-popper'
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null
      if (el?.closest(`[data-app-inspector],[data-inspector-toggle],${PORTALS}`)) return
      setPaneOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.MuiModal-root:not(.MuiModal-hidden), .MuiPopper-root')) return
      setPaneOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [narrow, paneOpen])
  /**
   * One-shot nudge after the menu folds itself away.
   *
   * The fold happens as a side effect of dragging the window narrower, not of
   * anything the operator clicked, so without this the menu simply vanishes
   * and the toggle gives no sign it has taken it. Shown only on that crossing,
   * and only until it is acknowledged or times out -- a tooltip that reappears
   * every time the pointer nears the corner is worse than no hint at all.
   */
  const [navHint, setNavHint] = useState(false)
  /** Go to page (QuickSwitcher): Ctrl+Shift+K on every page, or the sidebar's key. */
  const [findOpen, setFindOpen] = useState(false)
  /** Test setup: the bench cabling for the page on screen. */
  const [setupOpen, setSetupOpen] = useState(false)
  // Below the toolbar while any run is on, so E-STOP and Stop stay in reach.
  const runOn = useLiveOutputs().some((o) => o.kind === 'run')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isQuickSwitcherKey(e)) return
      e.preventDefault()
      setFindOpen((v) => !v)
    }
    // Capture, so a focused field or an open menu cannot keep it.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const [toggleHover, setToggleHover] = useState(false)
  // Always opens on Bench, not on whichever tab was last left up: Bench is
  // where a session starts (DUT, path loss, instruments), and coming back to
  // the Log after a reload hid the DUT connection behind a tab.
  const [dockTab, setDockTab] = useState<DockTab>('bench')
  const [logW, setLogW] = usePersistedState<number>(STORAGE_KEYS.logWidth, LOG_DEFAULT_W)
  /**
   * The test page on screen, remembered across reloads.
   *
   * Read back through the registry rather than used directly: pages get
   * renamed and refiled between releases, and a stored id that no longer
   * resolves would leave the sidebar with nothing highlighted and the content
   * area falling back on its own. Resolving here keeps the two agreeing. The
   * stale value stays in storage until the next selection overwrites it, which
   * costs nothing.
   */
  const [storedId, setActiveId] = usePersistedState<string>(
    STORAGE_KEYS.activePage, testRegistry[0]?.id ?? '',
  )
  const activeId = testRegistry.some((m) => m.id === storedId)
    ? storedId
    : (testRegistry[0]?.id ?? '')
  const shrinkPage = () => {
    if (expandedPage?.pane && !narrow) setPaneOpen(true)
    setExpandedPage(null)
  }
  // Another page opened (Go to page, a run's pill): its side panels come back,
  // or it would have no menu and no key of its own to bring one.
  if (expandedPage && expandedPage.id !== activeId) shrinkPage()
  const pageExpand = {
    expanded: !!expandedPage,
    setExpanded: (on: boolean) => {
      if (!on) return shrinkPage()
      // Closed rather than hidden, so its toolbar key can still open it here.
      setExpandedPage({ id: activeId, pane: paneOpen })
      setPaneOpen(false)
    },
  }
  // Dragging the window down to half the screen with both panels open used to
  // leave ~300px for the page. Folding them away on the way in is the whole
  // point of the breakpoint; neither is reopened on the way back out, since by
  // then the operator has been working without it.
  //
  // A media-query subscription rather than an effect on `narrow`: this has to
  // fire on the *crossing*, not on every render where the window happens to be
  // narrow, or reopening either panel by hand would immediately undo itself.
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY)
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) {
        setNavHint(false)
        return
      }
      setPaneOpen(false)
      setNavOpen(false)
      setNavHint(true)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Long enough to be read mid-drag, short enough not to sit over the page
  // while the operator gets on with something else.
  useEffect(() => {
    if (!navHint) return
    const t = window.setTimeout(() => setNavHint(false), 5000)
    return () => window.clearTimeout(t)
  }, [navHint])

  const { mode } = useThemeMode()
  // Off unless the backend says otherwise, so the dock is exactly what it was
  // before the assistant existed.
  const { available: chatOn } = useChat()
  const p = getAppPalette(mode)
  const s = p.sidebar
  // The toolbar is the page's to fill (see ui/toolbarSlot.ts); a callback ref
  // in state, so pages re-render into it once it exists.
  const [barEl, setBarEl] = useState<HTMLElement | null>(null)
  const [titleEl, setTitleEl] = useState<HTMLElement | null>(null)
  const [actionsEl, setActionsEl] = useState<HTMLElement | null>(null)
  const toolbarSlots = useMemo(
    () => ({ bar: barEl, title: titleEl, actions: actionsEl }),
    [barEl, titleEl, actionsEl],
  )
  // A stored "chat" tab from a session that had the assistant on falls back to
  // the bench rather than leaving the inspector showing nothing.
  const tab: DockTab = dockTab === 'chat' && !chatOn ? 'bench' : dockTab
  const activeMod = testRegistry.find((m) => m.id === activeId)
  const gatedHere = !!activeMod?.requiresConnection
  // Always open, DUT or not, run or not: the cabling is wanted most while
  // setting up and while a run is on.
  const hasSetup = !!activeMod && pageSetup(activeMod.id) != null

  // Resizing the inspector. It felt slow for three reasons, each fixed here:
  // the column's open/close width transition stayed on, so the page eased
  // after the pointer instead of tracking it; every mousemove set App state,
  // re-rendering every page and writing localStorage per event; and the width
  // was `innerWidth - clientX`, so the edge jumped by where the 6 px handle
  // was grabbed. Now the drag writes the width straight onto the two drawer
  // elements, once a frame, with the transition off and the grab offset kept,
  // and React state (and storage) take the result once, on release. Pointer
  // capture keeps it tracking when the pointer leaves the window.
  const onDragStart = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const handle = e.currentTarget
    const paper = handle.parentElement
    const root = paper?.parentElement
    if (!paper || !root) return
    handle.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startW = paper.getBoundingClientRect().width
    let w = startW
    let frame = 0
    const paint = () => {
      frame = 0
      paper.style.width = narrow
        ? `min(${w}px, ${Math.round(LOG_OVERLAY_MAX_FRAC * 100)}vw)`
        : `${w}px`
      if (!narrow) root.style.width = `${w}px`
    }
    root.style.transition = 'none'
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (ev: PointerEvent) => {
      w = Math.round(Math.max(LOG_MIN_W, Math.min(LOG_MAX_W, startW + startX - ev.clientX)))
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const onEnd = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onEnd)
      handle.removeEventListener('pointercancel', onEnd)
      if (frame) cancelAnimationFrame(frame)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      // Commit synchronously, then drop the inline styles: React's width is
      // already the dragged one, so the edge does not flick back for a frame.
      flushSync(() => setLogW(w))
      paper.style.width = ''
      root.style.width = ''
      root.style.transition = ''
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onEnd)
    handle.addEventListener('pointercancel', onEnd)
  }, [narrow, setLogW])

  const tabs = [
    // Labelled "Connection": DUT link, path loss and instruments are what it
    // holds. The value stays 'bench' so a stored tab still opens it.
    { value: 'bench' as const, label: 'Connection' },
    { value: 'log' as const, label: 'Log' },
    ...(chatOn ? [{ value: 'chat' as const, label: 'Assistant' }] : []),
  ]

  return (
    <DutLinkProvider>
    <TabBadgesProvider activePage={activeId}>
    <BackendWatch />
    <UpdateWatch />
    <StorageWatch />
    <ToolbarSlotContext.Provider value={toolbarSlots}>
    <Box sx={{ display: 'flex', height: '100vh', overflow: 'hidden', bgcolor: 'background.default' }}>
      <Sidebar
        open={navVisible}
        floating={narrow}
        onClose={() => setNavOpen(false)}
        activeId={activeId}
        onSelect={(id) => {
          setActiveId(id)
          // A floating menu covers the page it just navigated to, so getting
          // out of the way is part of the selection.
          if (narrow) setNavOpen(false)
        }}
        onFind={() => setFindOpen(true)}
      />
      {activeMod && (
        <SetupModal
          open={setupOpen}
          onClose={() => setSetupOpen(false)}
          pageId={activeMod.id}
          pageLabel={setupLabel(activeMod)}
          keepToolbar={runOn}
        />
      )}
      <QuickSwitcher
        open={findOpen}
        onClose={() => setFindOpen(false)}
        activeId={activeId}
        onSelect={(id) => {
          setActiveId(id)
          if (narrow) setNavOpen(false)
        }}
      />

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          // Pages that own the remaining height still scroll inside
          // themselves; this is for the case they cannot cover -- a window
          // short enough that the page header alone overflows it. That used to
          // be clipped with no way to reach it.
          //
          // No scrollbar: it would appear and disappear with the window
          // height, and a gutter opening and closing down the side of the page
          // shifts every control under it. The wheel, trackpad, keyboard and
          // focus scrolling all still work.
          overflowX: 'hidden',
          overflowY: 'auto',
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        }}
      >
        {/* The window toolbar: the page's title and header keys (portalled in
            by PageHeader), the live-output pills, and the inspector toggle. A
            material rather than a slab: the page scrolls under it, and a light
            blur keeps it a layer above the content instead of a strip cut out
            of it. Solid again for people who ask for less transparency. */}
        <Box
          component="header"
          ref={setBarEl}
          sx={{
            position: 'sticky',
            top: 0,
            zIndex: (t) => t.zIndex.appBar,
            flexShrink: 0,
            height: TOP_BAR_H,
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            px: 2,
            [`@media (min-width:${SHELL_NARROW_W}px)`]: { px: 3 },
            bgcolor: alpha(p.contentBg, 0.8),
            backdropFilter: 'blur(20px) saturate(180%)',
            borderBottom: `1px solid ${alpha(p.appBarBorder, 0.8)}`,
            '@media (prefers-reduced-transparency: reduce)': {
              bgcolor: p.contentBg,
              backdropFilter: 'none',
            },
          }}
        >
          {narrow && (
            <Tooltip
              placement="bottom-start"
              // Controlled, because the hint has to appear without the pointer
              // going anywhere near the toggle. Hover and focus still drive it
              // through `onOpen`/`onClose`, which MUI fires either way.
              open={navHint || toggleHover}
              onOpen={() => setToggleHover(true)}
              onClose={() => { setToggleHover(false); setNavHint(false) }}
              title={navHint ? 'Menu hidden. Click to show' : (navOpen ? 'Hide menu' : 'Show menu')}
              slotProps={{ tooltip: { sx: { whiteSpace: 'nowrap', maxWidth: 'none' } } }}
            >
              <IconButton
                data-nav-toggle=""
                aria-label={navOpen ? 'Hide menu' : 'Show menu'}
                aria-expanded={navOpen}
                onClick={() => { setNavHint(false); setNavOpen((v) => !v) }}
                aria-pressed={navOpen}
                sx={{ ml: -0.5 }}
              >
                {/* The app's logo, the same mark the sidebar opens with: on a
                    narrow window it is what the folded sidebar leaves behind,
                    and clicking it brings the sidebar back. */}
                <Box
                  sx={{
                    width: 26, height: 26, borderRadius: '7px',
                    bgcolor: s.text, color: s.bg,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <ScienceIcon sx={{ fontSize: 16 }} />
                </Box>
              </IconButton>
            </Tooltip>
          )}
          {/* Clipped: whatever a page puts here (its title and status) stays in
              its own slot on a narrow window, never over the pills and keys. */}
          <Box ref={setTitleEl} sx={{ flex: '1 1 0', minWidth: 0, overflow: 'hidden', display: 'flex', alignItems: 'center' }} />
          {/* No live-output pills: the operator removed them. The badge
              ("DC ON 3.60 V") read as a key with no clear purpose, and each
              page already shows its own output's state. This slot sits between
              the title and the keys, so what it holds takes its room from the
              title and never moves a key (see ToolbarSlots). */}
          <Box sx={{ flex: '0 1 auto', minWidth: 0, maxWidth: '55%', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {/* The two exceptions to "no pills": the DUT on air after a
                manual Send, and a run going on another page (RigStatus). */}
            <RigStatus activeId={activeId} onGo={setActiveId} />
            {/* With the inspector closed (the default below 1200 px) a page
                waiting for the DUT had its only Connect control out of sight
                behind an unlabelled glyph. This names the missing step and
                opens the bench. */}
            {gatedHere && !paneOpen && (
              <Button
                size="small"
                variant="outlined"
                data-inspector-toggle=""
                onClick={() => { setDockTab('bench'); setPaneOpen(true) }}
                sx={{ flexShrink: 0, whiteSpace: 'nowrap', borderRadius: 999, px: 1.5 }}
              >
                Connect DUT
              </Button>
            )}
          </Box>
          {/* On every page, left of the page's own keys as Load Pull has it.
              Load Pull draws its own (it also clears its jog), so the key is
              left out there; the Shift+Esc shortcut works on every page. */}
          <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', ml: 1 }}>
            <GlobalEStop showKey={activeId !== 'load-pull' && activeId !== 'lte-load-pull'} />
          </Box>
          <Box ref={setActionsEl} sx={{ flexShrink: 0, display: 'flex', alignItems: 'center' }} />
          {/* On every page, so it never comes and goes as pages change and
              moves the keys beside it; disabled where a page has no cabling
              of its own (Reports). */}
          <Tooltip title={hasSetup ? 'Test setup' : 'No bench setup for this page'} placement="bottom-end">
            <span>
              {/* Worded, not a bare icon: the diagram glyph alone was too faint
                  and too abstract to find. */}
              <Button
                disabled={!hasSetup}
                onClick={() => setSetupOpen(true)}
                startIcon={<SetupIcon sx={{ fontSize: '18px !important' }} />}
                sx={{
                  ml: 0.5, mr: 0.5, height: 32, px: 1.5, borderRadius: '9px',
                  textTransform: 'none', fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap',
                  color: s.accent, bgcolor: s.accentSoft,
                  '&:hover': { bgcolor: s.accentSoftHover },
                  '&.Mui-disabled': { color: s.textDim, bgcolor: 'transparent', opacity: 0.6 },
                  // The glyph alone on a narrow window (its tooltip names it):
                  // the words cost the title slot, and with it a page's live
                  // status ("On air · 148 s"), the room it needed.
                  '@media (max-width: 1000px)': { ...ICON_ONLY_KEYS_SX, minWidth: 0, px: 1 },
                }}
              >
                <span className={KEY_WORDS_CLASS}>Test setup</span>
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={paneOpen ? 'Hide Connection panel' : 'Show Connection panel'} placement="bottom-end">
            <IconButton
              data-inspector-toggle=""
              aria-label={paneOpen ? 'Hide Connection panel' : 'Show Connection panel'}
              aria-pressed={paneOpen}
              onClick={() => setPaneOpen((v) => !v)}
              sx={{ color: paneOpen ? s.text : s.textDim, mr: -0.5 }}
            >
              {/* Its own glyph: the same sidebar mark as the menu toggle, only
                  mirrored, made the two corners of the toolbar look alike. The
                  arrow points the way the panel will go: in from the right
                  while closed, back out while open. */}
              <MenuOpenIcon sx={{ fontSize: 20, transform: paneOpen ? 'scaleX(-1)' : 'none' }} />
            </IconButton>
          </Tooltip>
        </Box>
        <Box
          sx={{
            flexGrow: 1,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            // 32px of side gutter is a luxury on a half-width window -- it is
            // two number fields' worth of room taken from the page to leave
            // white space at the edges.
            px: 2,
            [`@media (min-width:${SHELL_NARROW_W}px)`]: { px: 3 },
            pt: 2.5,
            pb: 3,
          }}
        >
          <PageExpandContext.Provider value={pageExpand}>
            <TestArea activeId={activeId} />
          </PageExpandContext.Provider>
        </Box>
      </Box>

      <InstrumentsModal />

      {/* The inspector: the bench on every page, with the log and the
          assistant as its other panes. It took over the top bar's DUT row,
          its Instruments lamp and the log dock, which said the same things in
          three places. */}
      <Drawer
        anchor="right"
        // Marks the paper for the click-away above.
        PaperProps={{ 'data-app-inspector': '' } as Record<string, string>}
        open={paneOpen}
        onClose={() => setPaneOpen(false)}
        variant="persistent"
        sx={{
          // Zero while floating: `persistent` reserves its width by sizing the
          // root, and the whole point on a narrow window is that the dock
          // costs the page nothing. The paper is `position: fixed` either way,
          // so dropping the root's width is all it takes to turn a column into
          // an overlay -- no modal, no backdrop, and the page underneath stays
          // clickable, which a `temporary` drawer would have taken away.
          width: paneOpen && !narrow ? logW : 0,
          flexShrink: 0,
          // The column eases on the paper's own curve, so page and panel move
          // as one. It used to flip in a single frame while the paper slid:
          // the page snapped 320 px and painted over the panel on its way out.
          transition: (t: Theme) => t.transitions.create('width', {
            easing: t.transitions.easing.sharp,
            duration: paneOpen ? t.transitions.duration.enteringScreen : t.transitions.duration.leavingScreen,
          }),
          '& .MuiDrawer-paper': {
            width: narrow
              ? `min(${logW}px, ${Math.round(LOG_OVERLAY_MAX_FRAC * 100)}vw)`
              : logW,
            boxSizing: 'border-box',
            bgcolor: p.logBg,
            border: 0,
            borderLeft: `1px solid ${p.appBarBorder}`,
            // Floating over the page rather than beside it, so it needs a
            // shadow of its own; docked, the hairline is enough. The paper is
            // fixed, but the docked root that carries MUI's own z-index is
            // statically positioned, so the rule never applies and the page
            // painted straight over the top of the panel. Docked that never
            // showed, because the panel had its own column to sit in.
            ...(narrow
              ? {
                  zIndex: (t: Theme) => t.zIndex.drawer + 1,
                  boxShadow: '-8px 0 24px rgba(0,0,0,0.18)',
                }
              : null),
            // Floating, it starts below the toolbar: from the top it covered
            // the right-hand 320 px of the toolbar, which is where Run, Stop
            // and E-Stop sit, so opening the Log mid-run hid the way out.
            top: narrow ? TOP_BAR_H : 0,
            height: narrow ? `calc(100vh - ${TOP_BAR_H}px)` : '100vh',
          },
        }}
      >
        <Box
          onPointerDown={onDragStart}
          sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: 6,
            height: '100%',
            cursor: 'col-resize',
            // No touch panning or scrolling while the handle is held.
            touchAction: 'none',
            zIndex: 1,
            '&:hover': { bgcolor: p.appBarBorder },
            '&:active': { bgcolor: s.accent },
            transition: 'background-color 0.15s',
          }}
        />
        {/* `flex: 1` rather than `height: 100%`: the drawer paper is a column
            flex container whose height comes from its own sx, and a percentage
            height on a child of it resolves against nothing -- the panel
            collapsed to zero and its chips and input row overflowed on top of
            each other rather than the transcript giving up the space. */}
        <Stack sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <Stack direction="row" alignItems="center" sx={{ height: TOP_BAR_H, px: 2, gap: 1, flexShrink: 0 }}>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <SegmentedChoice
                text
                fullWidth
                size="md"
                aria-label="Connection panel tabs"
                value={tab}
                options={tabs}
                onChange={setDockTab}
              />
            </Box>
            {narrow && (
              <IconButton size="small" onClick={() => setPaneOpen(false)} aria-label="Close panel">
                <CloseIcon sx={{ fontSize: 16 }} />
              </IconButton>
            )}
          </Stack>
          {/* All stay mounted: switching panes must not lose the log's scroll
              position or a half-typed question. */}
          <Box sx={{ display: tab === 'bench' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            <BenchPane />
          </Box>
          <Box sx={{ display: tab === 'log' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0, px: 2, pb: 2 }}>
            <LogPanel embedded />
          </Box>
          <Box sx={{ display: tab === 'chat' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0, px: 2, pb: 2 }}>
            {chatOn && <ChatPanel embedded />}
          </Box>
        </Stack>
      </Drawer>
    </Box>
    </ToolbarSlotContext.Provider>
    </TabBadgesProvider>
    </DutLinkProvider>
  )
}
