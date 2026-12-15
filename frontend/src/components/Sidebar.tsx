import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Box, ButtonBase, CircularProgress, Collapse, Drawer, IconButton, ListItemButton,
  ListItemText, Popover, Stack, Switch, TextField, Tooltip, Typography,
} from '@mui/material'
import { instrumentsApi } from '../api/instruments'
import { MAX_VOLTAGE_V } from '../api/dcAnalyzer'
import { onDcSupplyChanged, roundVolts, sameVolts } from '../lib/dcSupplySync'
import { useActiveRun } from '../lib/useRunStatus'
import { STORAGE_KEYS } from '../store/keys'
import { usePersistedState } from '../store/persistent'
import { DUT_SUPPLY_DEFAULT_MAX_V, DUT_SUPPLY_MIN_LIMIT_V, useDcSupplyLimit } from '../store/dcSupplyLimit'
import ChevronRightIcon from '@mui/icons-material/ChevronRightRounded'
import ScienceIcon from '@mui/icons-material/ScienceRounded'
import SettingsIcon from '@mui/icons-material/SettingsRounded'
import SearchIcon from '@mui/icons-material/SearchRounded'
import { QUICK_SWITCHER_SHORTCUT } from '../lib/pageSearch'
import CheckIcon from '@mui/icons-material/CheckRounded'
import { useInstrumentsActions, useInstrumentsState } from '../context/InstrumentsContext'
import { alpha } from '@mui/material/styles'
import PowerRoundedIcon from '@mui/icons-material/PowerRounded'
import { useThemeMode, type ThemePreference } from '../context/ThemeModeContext'
import { getAppPalette } from '../theme'
import { CONTROL_H, SIDEBAR_W, TOP_BAR_H } from '../ui/tokens'
import { useShellLayout } from '../ui/useShellLayout'
import { testRegistry } from '../tests/registry'
import { useInstrumentsUnavailableReason } from '../context/CapabilitiesContext'
import { PROTOCOLS, useProtocolTree } from './protocolTree'
import { LatchingKey, MiniAction, MONO, PRESS_SX, REDUCED_MOTION, SegmentedChoice } from '../ui'
import { appUpdateApi, reloadWhenUpdated, type UpdateCheck } from '../api/appUpdate'
import { ApiError } from '../api/client'
// The version the release script writes into package.json (with VERSION and
// backend/main.py), so the tag below never needs editing by hand. A named
// import: only the string is bundled, not the rest of the manifest.
import { version as APP_VERSION } from '../../package.json'
import { useDutLink } from '../context/dutLink'
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded'
import { selectOnFocus, useSelectOnFocusSetting } from '../lib/selectOnFocus'
import { useTabBadges } from '../context/tabBadges'
import { combine } from '../lib/tabBadges'
import { TabBadge } from './TabBadge'
import { NumberField } from '../ui/NumberField'

// Re-exported for the call sites that reach for them alongside Sidebar; the
// values themselves live with the rest of the layout tokens.
export { SIDEBAR_W, TOP_BAR_H }


interface SidebarProps {
  activeId: string
  onSelect: (id: string) => void
  /** Folded away entirely when false — the logo in the top bar toggles it. */
  open: boolean
  /** Float over the page instead of holding a column of its own. */
  floating: boolean
  /** Fold the floating sidebar away. While it floats it covers the toolbar's
   *  logo toggle that opened it, so its own logo -- in the same spot -- is
   *  the second press that closes it. */
  onClose?: () => void
  /** Open Go to page (QuickSwitcher). */
  onFind?: () => void
}


/** Fold state key for a root section. Components keeps the original 'root',
 *  so a section the operator closed stays closed across this change. */
function rootKey(group: string | undefined): string {
  return !group || group === 'Components' ? 'root' : `root:${group}`
}


/** Where the tree's trunk runs, under the heading's first letter, and how
 *  far in the pages sit from the sidebar's edge. */
const TREE_TRUNK_X = 11
const TREE_INDENT = 22

/** `a` moved `t` of the way to `b`, both #RRGGBB, as one opaque colour.
 *  The tree's lines are opaque on purpose: the elbow and the trunk overlap
 *  for half a row, and a translucent line drew that half twice as dark. */
function mixHex(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16)
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')}`
}

/** One page's branch: an elbow from the trunk to the row's middle, and the
 *  trunk carried on to the next page, except below the last. */
function branchSx(line: string) {
  return {
    position: 'relative',
    '&::before': {
      content: '""', position: 'absolute', pointerEvents: 'none',
      left: TREE_TRUNK_X - TREE_INDENT, top: 0, height: '50%',
      width: TREE_INDENT - TREE_TRUNK_X - 3,
      borderLeft: `1.5px solid ${line}`, borderBottom: `1.5px solid ${line}`,
      // A small radius: at 8 px the elbow read as a curve, not a corner.
      borderBottomLeftRadius: 4,
    },
    '&:not(:last-of-type)::after': {
      content: '""', position: 'absolute', pointerEvents: 'none',
      left: TREE_TRUNK_X - TREE_INDENT, top: 0, bottom: 0,
      borderLeft: `1.5px solid ${line}`,
    },
  } as const
}


const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'mid', label: 'Mid' },
  { value: 'light', label: 'Light' },
  // "System", not "Match system": four equal segments in the narrowed
  // Settings panel, and the row's own detail line says what it follows.
  { value: 'system', label: 'System' },
]


export function DcSupplySection() {
  const { mode } = useThemeMode()
  const p = getAppPalette(mode)
  const s = p.sidebar
  const { instruments } = useInstrumentsState()
  // The key fills what the voltage field leaves of the footer line (16 px
  // gutters, 80 px field, 8 px gap), so the two end flush at both edges.
  const { sidebarW } = useShellLayout()
  const keyW = sidebarW - 32 - 80 - 8
  const dc = instruments['dc-analyzer']
  const dcConnected = dc?.status === 'connected'
  const dcConnecting = dc?.status === 'connecting'
  const { connect, openInstrument } = useInstrumentsActions()
  const [enabled, setEnabled] = usePersistedState<boolean>(STORAGE_KEYS.dcSupplyEnabled, false)
  const [voltage, setVoltage] = usePersistedState<number>(STORAGE_KEYS.dcSupplyVoltage, 3.6)
  const [maxV] = useDcSupplyLimit()
  const [draft, setDraft] = useState<string>(String(voltage))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // Kept apart from the supply's own error and read only while disconnected,
  // so a failed connect stops marking the footer once the analyzer connects
  // by any route (here, the panel, a preflight).
  const [connectErr, setConnectErr] = useState<string | null>(null)
  useEffect(() => { setDraft(String(voltage)) }, [voltage])

  // No auto-apply on connect / menu open: the supply turns on ONLY when the
  // user flips the toggle below. Avoids surprise power-on when opening settings.
  // Since we no longer push the persisted state to the hardware, reset the
  // toggle to OFF once on mount so it matches the known-off supply — otherwise
  // a stale persisted `true` would show ON while the output is actually off,
  // making the first toggle click send *disable* and look like a no-op.
  const didInit = useRef(false)
  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    if (enabled) setEnabled(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Whether the operator is typing in the voltage field: a read-back then
  // leaves the field's text alone rather than replacing it mid-edit.
  const focusedRef = useRef(false)

  /**
   * Show what the analyzer has, not what this footer last sent: read on
   * connect, after this footer's own change, and after any other caller sets
   * the supply (a CW page's Send, the DC Analyzer page). With `expect`, a
   * read-back that differs from what was just asked for is said out loud, so
   * a change that did not go through does not pass for one that did.
   */
  const readBack = async (expect?: { enabled: boolean; volts: number }) => {
    try {
      const r = await instrumentsApi.getDcSupply()
      setEnabled(r.enabled)
      const v = r.voltage_v == null ? null : roundVolts(r.voltage_v)
      if (v != null && !focusedRef.current) setVoltage(v)
      if (expect && expect.enabled !== r.enabled) {
        setErr(`Supply ${expect.enabled ? 'on' : 'off'} asked for, but the analyzer reads it ${r.enabled ? 'on' : 'off'}.`)
      } else if (expect?.enabled && v != null && !sameVolts(v, expect.volts)) {
        setErr(`${expect.volts} V asked for, but the analyzer reads ${v} V.`)
      }
    } catch (e: unknown) {
      setErr(`Could not read the supply back: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  // The latest readBack, for the subscriptions below, which are set up once.
  const readBackRef = useRef(readBack)
  useEffect(() => { readBackRef.current = readBack })

  // On connect, by whichever route (here, the panel, a preflight): the
  // analyzer may have been left on, or at another voltage, by an earlier
  // session, and the footer would otherwise show its own stale idea of it.
  useEffect(() => {
    if (dcConnected) void readBackRef.current()
  }, [dcConnected])
  // A run sets the supply on the backend (a CW step's voltage, a Voltage
  // Sweep's steps), out of this page's sight: read it back once it ends.
  const activeRun = useActiveRun()
  const hadRun = useRef(false)
  useEffect(() => {
    if (activeRun) { hadRun.current = true; return }
    if (hadRun.current && dcConnected) void readBackRef.current()
    hadRun.current = false
  }, [activeRun, dcConnected])
  // Subscribed only while connected: there is nothing to read otherwise.
  useEffect(() => {
    if (!dcConnected) return
    return onDcSupplyChanged(() => { void readBackRef.current() })
  }, [dcConnected])

  const apply = async (en: boolean, v: number) => {
    if (!dcConnected) return
    setBusy(true); setErr(null)
    try {
      await instrumentsApi.setDcSupply(en, v)
      // Programmed only when switching on (see _apply_supply), so only then
      // is the voltage checked.
      await readBack({ enabled: en, volts: v })
    } catch (e: any) {
      setErr(`Supply command failed: ${String(e?.message ?? e)}`)
      void readBack()
    } finally {
      setBusy(false)
    }
  }

  const onToggle = (next: boolean) => {
    // The limit can be lowered in Settings below the voltage kept here; On
    // would then put the old, now-too-high value on the DUT.
    if (next && voltage > maxV) {
      setErr(`${voltage} V is above the ${maxV} V DC supply limit; set a lower voltage first.`)
      return
    }
    setEnabled(next)
    void apply(next, voltage)
  }

  // Connecting is the step before the supply can do anything, so it is offered
  // where the supply is rather than a panel away. A blank address is fine: the
  // connect scans for the N6705 and binds it. When it fails, the panel opens
  // at the DC analyzer -- the address and the explained failure are there.
  const onConnect = async () => {
    setConnectErr(null)
    const r = await connect('dc-analyzer')
    if (!r.ok) {
      setConnectErr(r.failure?.title ?? 'Could not connect')
      openInstrument('dc-analyzer')
    }
  }

  // The voltage as last committed, read by the blur that can follow a commit in
  // the same tick (Enter, then the field disabling while the command is out)
  // before `voltage` has re-rendered.
  const voltageRef = useRef(voltage)
  useEffect(() => { voltageRef.current = voltage }, [voltage])
  // A quiet line beside the label: "Enter to apply" while a change waits, and
  // what happened to it after leaving the field without applying.
  const [hint, setHint] = useState<{ text: string; warn: boolean } | null>(null)
  const hintTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(hintTimer.current), [])
  const [focused, setFocused] = useState(false)
  const draftN = draft.trim() === '' ? NaN : Number(draft)
  const differs = Number.isFinite(draftN) ? draftN !== voltage : draft.trim() !== String(voltage)
  // A change typed while the supply is on, not yet sent.
  const waiting = enabled && focused && differs

  const commitVoltage = () => {
    const n = draftN
    if (!Number.isFinite(n) || n < 0) { setDraft(String(voltageRef.current)); return }
    // This footer powers the DUT, so a slip ("36" for "3.6") went straight to
    // the DUT; the analyzer itself allows 60 V. Anything above the DUT
    // ceiling (Settings, 5 V by default) is refused here. A higher voltage,
    // for another load, is set on the DC Analyzer page.
    if (n > maxV) {
      setDraft(String(voltageRef.current))
      setErr(`${n} V is above the ${maxV} V DC supply limit; kept ${voltageRef.current} V. Raise it in Settings, or use the DC Analyzer page.`)
      return
    }
    setHint(null)
    voltageRef.current = n
    setVoltage(n)
    if (enabled) void apply(true, n)
  }

  // While the supply is on, leaving the field no longer applies it: a stray
  // click away re-programmed a live supply with whatever was half-typed. The
  // change goes on Enter or the field's Apply key; leaving puts the applied
  // value back and says so. While off nothing reaches the DUT, so leaving
  // keeps the value for the next On, as before.
  const onBlur = () => {
    setFocused(false)
    focusedRef.current = false
    const n = draft.trim() === '' ? NaN : Number(draft)
    if (Number.isFinite(n) && n === voltageRef.current) { setDraft(String(n)); return }
    if (enabled) {
      setDraft(String(voltageRef.current))
      setHint({ text: `Not applied, kept ${voltageRef.current} V`, warn: true })
      window.clearTimeout(hintTimer.current)
      hintTimer.current = window.setTimeout(() => setHint(null), 5000)
      return
    }
    commitVoltage()
  }

  // In the sidebar footer, on every page, rather than inside Settings: it
  // powers the DUT, so its state should be in view, not a menu away. Same
  // control and same behaviour as before -- a latching key in place of the
  // switch, so it reads like the Modem key and carries the hazard ring while it
  // would power the DUT. Errors and the "connect the analyzer first" reason go
  // in the tooltip, so the footer keeps one height.
  const shownConnectErr = dcConnected ? null : connectErr
  const reason = err
    ? err
    : shownConnectErr ? `DC analyzer: ${shownConnectErr}`
    : dcConnected ? (enabled ? 'DC analyzer supply is on' : 'Turn the DC analyzer supply on')
      : dcConnecting ? 'Connecting the DC analyzer…' : 'Connect the DC analyzer'
  return (
    <Box sx={{ minWidth: 0 }}>
      {/* The error mark sits on the label line, so the keys below it can take
          the full width of the footer in two even parts. */}
      <Stack direction="row" alignItems="center" sx={{ mb: 0.75, gap: 0.75 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, color: s.textDim }}>
          DC Supply
        </Typography>
        <Box sx={{ display: 'flex', color: p.data.bad, visibility: err || shownConnectErr ? 'visible' : 'hidden' }}>
          <ErrorOutlineRoundedIcon sx={{ fontSize: 15 }} />
        </Box>
        {/* One line, on the label's own line, so the footer keeps its height
            whatever it says. */}
        <Typography
          noWrap
          role="status"
          sx={{
            flexGrow: 1, minWidth: 0, textAlign: 'right', fontSize: 12, lineHeight: '18px',
            color: hint?.warn && !waiting ? p.data.warn : s.textDim,
          }}
        >
          {waiting ? 'Enter to apply' : hint?.text ?? ''}
        </Typography>
      </Stack>
      <Stack direction="row" alignItems="center" spacing={1}>
        <Tooltip title={reason} placement="top">
          <span>
            {dcConnected ? (
              <LatchingKey
                value={enabled}
                onChange={onToggle}
                offLabel="Off"
                onLabel="On"
                pending={busy}
                width={keyW}
              />
            ) : (
              // Until the analyzer is connected the slot holds the step that
              // is actually next, instead of a greyed Off that only said
              // "not yet". Same box as the power key that replaces it, so
              // nothing in the footer moves when it connects. Tinted, not
              // filled: the page's Run is the one filled key on screen. The
              // word holds while connecting; the spinner says it is working.
              <ButtonBase
                disableRipple
                onClick={() => { void onConnect() }}
                disabled={dcConnecting}
                aria-busy={dcConnecting || undefined}
                aria-label="Connect the DC analyzer"
                sx={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.75,
                  width: keyW, minWidth: keyW, height: CONTROL_H.md, px: 1.5,
                  borderRadius: '8px', overflow: 'hidden', whiteSpace: 'nowrap',
                  fontSize: 13.5, fontWeight: 600,
                  color: s.accent, bgcolor: alpha(s.accent, 0.14),
                  transition: 'background-color .15s ease, transform 120ms',
                  ...PRESS_SX,
                  '&:hover': { bgcolor: alpha(s.accent, 0.2) },
                  '&.Mui-focusVisible': { outline: `2px solid ${s.accent}`, outlineOffset: 2 },
                  '&.Mui-disabled': { color: s.accent, bgcolor: alpha(s.accent, 0.1) },
                }}
              >
                {dcConnecting
                  ? <CircularProgress size={14} color="inherit" />
                  : <PowerRoundedIcon sx={{ fontSize: 17 }} />}
                Connect
              </ButtonBase>
            )}
          </span>
        </Tooltip>
        <TextField
          size="small"
          type="number"
          value={draft}
          disabled={busy}
          onChange={(e) => { setDraft(e.target.value); setHint(null) }}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // On: applied here, and the field keeps focus, so a second
              // change can follow. Off: kept, and the field let go, as before.
              commitVoltage()
              if (!enabled) (e.target as HTMLInputElement).blur()
            } else if (e.key === 'Escape') {
              setDraft(String(voltageRef.current))
            }
          }}
          onFocus={(e) => { setFocused(true); focusedRef.current = true; selectOnFocus(e) }}
          inputProps={{ step: 0.1, min: 0, max: maxV, 'aria-label': 'DC supply voltage' }}
          InputProps={{
            // One slot, the unit's width: the unit, or while a change waits
            // on a live supply, the key that applies it. It holds focus on
            // press (mousedown would blur the field, and blur now reverts).
            endAdornment: (
              <Box sx={{ width: 18, height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                {waiting ? (
                  <Tooltip title={`Apply ${draft} V`} placement="top">
                    <IconButton
                      aria-label="Apply voltage"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={commitVoltage}
                      sx={{ p: 0, width: 18, height: 18, color: s.accent }}
                    >
                      <CheckIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                ) : (
                  <Typography sx={{ fontSize: 12, color: s.textDim }}>V</Typography>
                )}
              </Box>
            ),
          }}
          // Tight inner padding: in a 240 px sidebar the default 14 px each
          // side left room for one digit, and "3.6" read as "3".
          sx={{ width: 80, '& .MuiInputBase-root': { color: s.text, pr: 1 }, '& input': { pl: 1.25, pr: 0.5 } }}
        />
      </Stack>
    </Box>
  )
}

/**
 * One row of Settings: its name and a line on what it does at the left, its
 * control at the right, the same for every row. The settings were three
 * layouts (a heading over a field, a heading over a field and a caption, a
 * switch row), so each had to be read to find where its control was.
 *
 * A label, so a click on the words reaches the control: it focuses a field,
 * and flips a switch. Only a switch row lights on hover, since only there
 * does the click do something by itself.
 */
function SettingRow({ title, detail, control, toggles = false, inert = false, lines = 1 }: {
  title: string
  detail: ReactNode
  control: ReactNode
  toggles?: boolean
  /** Lines kept for the detail whatever it says. A detail that changes with
   *  state is given room for its longest wording, so the row never grows
   *  under the pointer. The scan time's wordings are kept to one line at
   *  this width ("Disconnect DUT to change", 143 of 154 px) instead. */
  lines?: number
  /** Not a label: for a row whose control is a button. A label hands a click
   *  on its words to the button inside it, so a stray click on "Updates"
   *  would press Install. */
  inert?: boolean
}) {
  const { mode } = useThemeMode()
  const s = getAppPalette(mode).sidebar
  return (
    <Stack
      component={inert ? 'div' : 'label'}
      direction="row"
      alignItems="center"
      sx={{
        px: 1.25, py: 0.75, gap: 1.25, minHeight: 48, borderRadius: '8px',
        cursor: toggles ? 'pointer' : 'default',
        transition: 'background-color 160ms ease',
        ...(toggles ? { '&:hover': { bgcolor: s.hover } } : null),
      }}
    >
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 13, fontWeight: 500, lineHeight: '18px', color: s.text }}>
          {title}
        </Typography>
        {/* Wrapped, not cut: the panel was narrowed, and a cut detail hid
            the very thing it was there to say. */}
        <Typography sx={{ fontSize: 12, lineHeight: '16px', minHeight: lines * 16, color: s.textDim, overflowWrap: 'anywhere' }}>
          {detail}
        </Typography>
      </Box>
      <Box sx={{ flexShrink: 0, display: 'flex' }}>{control}</Box>
    </Stack>
  )
}

/** A named group of rows, set apart from the one above by a hairline. */
function SettingsSection({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }) {
  const { mode } = useThemeMode()
  const s = getAppPalette(mode).sidebar
  return (
    <Box
      role="group"
      aria-label={title}
      className="settings-section"
      sx={first ? undefined : { mt: 0.5, pt: 0.5, borderTop: `1px solid ${s.border}` }}
    >
      <Typography sx={{ px: 1.25, pt: 0.75, pb: 0.25, fontSize: 12, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: s.textDim }}>
        {title}
      </Typography>
      {children}
    </Box>
  )
}

/** The settings' fields: one width, the unit inside, so they line up down
 *  the right edge whatever they hold. */
const SETTING_FIELD_SX = { width: 68, '& input': { pl: 1, pr: 0.5 } } as const

/**
 * How long a DUT scan listens. It sat in the top bar as an unlabelled "5 s"
 * field beside the device type, a setting chosen once and then left; here it
 * is named, and the bar keeps the controls used on every connect.
 */
function ScanTimeSetting() {
  const { mode } = useThemeMode()
  const s = getAppPalette(mode).sidebar
  const { duration, setDuration, isConnected, scanning } = useDutLink()
  const locked = isConnected || scanning
  return (
    <SettingRow
      title="Scan time"
      // Says why the field is greyed, rather than leaving it to be guessed.
      detail={scanning ? 'Scanning now' : isConnected ? 'Disconnect DUT to change' : 'How long a DUT scan listens'}
      control={
        <NumberField
          size="small"
          value={duration}
          disabled={locked}
          onChange={(e) => setDuration(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
          onFocus={selectOnFocus}
          inputProps={{ min: 1, max: 30, 'aria-label': 'DUT scan time in seconds' }}
          InputProps={{ endAdornment: <Typography sx={{ fontSize: 12, color: s.textDim }}>s</Typography> }}
          sx={{ ...SETTING_FIELD_SX, '& .MuiInputBase-root': { color: s.text, pr: 1 } }}
        />
      }
    />
  )
}

/**
 * The DC Supply footer's ceiling. 5 V by default, for this bench's 3.6 V
 * units; a DUT that needs more sets it here, up to the analyzer's own 60 V.
 * Typed, then kept on Enter or on leaving the field, not per keystroke: on
 * the way to "4.2" the field reads "4", and on the way to "12" it reads "1".
 * Lowering it never touches a supply that is on; it only refuses what comes
 * next (a new voltage, or On with a kept voltage above it).
 */
function DcLimitSetting() {
  const { mode } = useThemeMode()
  const s = getAppPalette(mode).sidebar
  const [maxV, setMaxV] = useDcSupplyLimit()
  const [draft, setDraft] = useState(String(maxV))
  // Follows a limit changed elsewhere (a reset, another tab), adjusted during
  // render rather than in an effect, so the field never shows the old value.
  const [shownMax, setShownMax] = useState(maxV)
  if (shownMax !== maxV) { setShownMax(maxV); setDraft(String(maxV)) }
  const commit = () => {
    const n = draft.trim() === '' ? NaN : Number(draft)
    if (!Number.isFinite(n)) { setDraft(String(maxV)); return }
    const v = Math.round(Math.max(DUT_SUPPLY_MIN_LIMIT_V, Math.min(MAX_VOLTAGE_V, n)) * 100) / 100
    setMaxV(v)
    setDraft(String(v))
  }
  // Above the default is a choice made for another DUT, so the row says so
  // in the warning colour rather than reading like the safe value.
  const raised = maxV > DUT_SUPPLY_DEFAULT_MAX_V
  return (
    <SettingRow
      title="DC supply limit"
      detail={
        <Box component="span" sx={{ color: raised ? getAppPalette(mode).data.warn : undefined }}>
          {raised ? `Above the ${DUT_SUPPLY_DEFAULT_MAX_V} V default` : `Highest the DC Supply sets`}
        </Box>
      }
      control={
        <NumberField
          size="small"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur() }
            else if (e.key === 'Escape') setDraft(String(maxV))
          }}
          onFocus={selectOnFocus}
          inputProps={{ step: 0.1, min: DUT_SUPPLY_MIN_LIMIT_V, max: MAX_VOLTAGE_V, 'aria-label': 'DC supply limit in volts' }}
          InputProps={{ endAdornment: <Typography sx={{ fontSize: 12, color: s.textDim }}>V</Typography> }}
          sx={{ ...SETTING_FIELD_SX, '& .MuiInputBase-root': { color: s.text, pr: 1 } }}
        />
      }
    />
  )
}

/** Whether clicking into a field selects its value. Off by default. */
function SelectOnFocusSetting() {
  const [on, setOn] = useSelectOnFocusSetting()
  return (
    // The whole row toggles, as a settings row does; the switch mirrors it.
    <SettingRow
      toggles
      title="Select text on focus"
      detail="Clicking a field selects its value"
      control={<Switch size="small" checked={on} onChange={(e) => setOn(e.target.checked)} inputProps={{ 'aria-label': 'Select text on focus' }} />}
    />
  )
}

type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'checked'; info: UpdateCheck }
  | { kind: 'confirm'; info: UpdateCheck }
  | { kind: 'installing'; info: UpdateCheck }
  | { kind: 'started'; version: string }
  | { kind: 'pulled'; version: string }
  | { kind: 'error'; message: string; info?: UpdateCheck }

const errText = (e: unknown) => (e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e))

/**
 * Check GitHub for a newer release and, on an installed copy, install it.
 *
 * Checked here only when asked: opening Settings should not reach the
 * internet. The app also checks once on its own a little after it starts
 * (UpdateWatch), and offers the install in a notice.
 * Installing takes two presses (Update, then Install) because it closes the
 * app; the detail line between them says so. The button keeps one width and
 * the detail one line whatever the state, so nothing in the panel moves.
 */
function UpdateSetting() {
  const { mode } = useThemeMode()
  const p = getAppPalette(mode)
  const [st, setSt] = useState<UpdateState>({ kind: 'idle' })

  const check = async () => {
    setSt({ kind: 'checking' })
    try {
      setSt({ kind: 'checked', info: await appUpdateApi.check(true) })
    } catch (e) {
      setSt({ kind: 'error', message: errText(e) })
    }
  }
  const install = async (info: UpdateCheck) => {
    setSt({ kind: 'installing', info })
    try {
      const { version, restart } = await appUpdateApi.install()
      if (!restart) { setSt({ kind: 'pulled', version }); return }
      setSt({ kind: 'started', version })
      void reloadWhenUpdated(version)
    } catch (e) {
      setSt({ kind: 'error', message: errText(e), info })
    }
  }

  let detail: ReactNode = `Version ${APP_VERSION}`
  let label = 'Check'
  let action: (() => void) | null = check
  let tone: string | undefined
  let tip = ''
  switch (st.kind) {
    case 'checking':
      detail = 'Checking GitHub…'; action = null; break
    case 'checked': {
      const { info } = st
      if (!info.newer) { detail = `${info.current} is the latest`; break }
      if (info.can_install) {
        detail = `${info.latest} is available`; label = 'Update'; tone = p.data.warn
        action = () => setSt({ kind: 'confirm', info })
      } else {
        // Shown, not offered: from source, or a copy in a folder it cannot
        // write to, there is nothing here the button could replace.
        detail = `${info.latest} available. ${info.reason ?? ''}`; tip = info.reason ?? ''
        label = 'View'; action = () => window.open(info.release_url, '_blank', 'noopener')
      }
      break
    }
    case 'confirm':
      detail = `Closes the app and installs ${st.info.latest}`; label = 'Install'; tone = p.data.warn
      action = () => void install(st.info); break
    case 'installing':
      detail = `Downloading ${st.info.latest}…`; label = 'Install'; action = null; break
    case 'started':
      detail = `Installing ${st.version}; the app restarts and this page reloads`; label = 'Install'; action = null; break
    case 'pulled':
      // Pulled into a checkout started without the launcher: nothing here
      // can restart it.
      detail = `Pulled ${st.version}. Restart the backend to use it`; tone = p.data.warn; label = 'Check'; action = check; break
    case 'error':
      detail = st.message; tip = st.message; tone = p.data.warn; label = 'Retry'; break
  }

  return (
    <SettingRow
      inert
      title="Updates"
      // Two lines held for every state; a longer reason (why this copy
      // cannot install) wraps on rather than being cut.
      lines={2}
      detail={<Box component="span" title={tip || undefined} sx={{ color: tone, transition: 'color 200ms ease' }}>{detail}</Box>}
      control={
        <MiniAction
          disabled={!action}
          onClick={() => action?.()}
          // One width for Check, Update, Install, View and Retry.
          sx={{ width: 64 }}
          startIcon={st.kind === 'checking' || st.kind === 'installing' ? <CircularProgress size={12} color="inherit" /> : undefined}
        >
          {st.kind === 'checking' || st.kind === 'installing' ? '' : label}
        </MiniAction>
      }
    />
  )
}

function SettingsButton() {
  const { mode } = useThemeMode()
  const s = getAppPalette(mode).sidebar
  const { preference, setPreference } = useThemeMode()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <>
      <Tooltip title="Settings" placement="bottom">
        <IconButton
          aria-label="Settings"
          onClick={(e) => setAnchor(e.currentTarget)}
          sx={{ color: s.textDim, mr: -0.75, '&:hover': { color: s.text, bgcolor: s.hover } }}
        >
          <SettingsIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Tooltip>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        keepMounted
        // Grows out of the gear that opened it, and folds back into it.
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            'aria-label': 'Settings',
            sx: {
              // One width whatever the rows say; details wrap within it.
              width: 268,
              bgcolor: getAppPalette(mode).paper,
              color: s.text,
              borderRadius: '10px',
              p: 1,
              mt: 0.5,
              // The sections arrive one after another as the panel grows out
              // of the gear. Only while open: the animation is dropped on
              // close and so runs again on the next open (the panel is kept
              // mounted, so a mount-time animation would run only once).
              '@keyframes settingsIn': {
                from: { opacity: 0, transform: 'translateY(-6px)' },
                to: { opacity: 1, transform: 'none' },
              },
              ...(anchor ? {
                '& .settings-section': { animation: 'settingsIn 280ms cubic-bezier(0.2, 0.8, 0.2, 1) both' },
                ...Object.fromEntries([1, 2, 3, 4].map((n) => [
                  `& .settings-section:nth-of-type(${n})`, { animationDelay: `${40 + (n - 1) * 45}ms` },
                ])),
              } : null),
              [REDUCED_MOTION]: { '& .settings-section': { animation: 'none' } },
            },
          },
        }}
      >
        {/* Grouped by what they act on: the device under test, how fields
            behave, how the app looks. */}
        <SettingsSection title="DUT" first>
          <ScanTimeSetting />
          <DcLimitSetting />
        </SettingsSection>
        <SettingsSection title="Editing">
          <SelectOnFocusSetting />
        </SettingsSection>
        <SettingsSection title="App">
          <UpdateSetting />
        </SettingsSection>
        <SettingsSection title="Theme">
          {/* One sliding switch rather than four rows: a quarter of the
              height, and the choice is seen beside the others. Picking one
              leaves the panel open, so the change is seen to land. */}
          <Box sx={{ px: 1, pt: 0.5, pb: 0.75 }}>
            <SegmentedChoice
              text
              fullWidth
              aria-label="Theme"
              value={preference}
              options={THEME_OPTIONS}
              onChange={setPreference}
            />
            <Typography sx={{ mt: 0.75, fontSize: 12, lineHeight: '16px', color: s.textDim }}>
              {preference === 'system' ? 'Follows Windows light or dark' : 'Used whatever Windows is set to'}
            </Typography>
          </Box>
        </SettingsSection>
      </Popover>
    </>
  )
}

function StatusFoot() {
  const { mode } = useThemeMode()
  const s = getAppPalette(mode).sidebar
  // The DC supply, in view on every page: it powers the DUT. The credit that
  // used to float over the bottom-right corner of the window lives here too,
  // where it no longer paints over the inspector.
  return (
    <Box sx={{ px: 2, pt: 1.25, pb: 1, borderTop: `1px solid ${s.border}` }}>
      <DcSupplySection />
      {/* The credit, and the version at the far end of the same line: which
          build is on this bench, when asking "is the fix in this one?". A
          quiet pill rather than more text, so it reads as a tag beside the
          name, and it opens that version's release notes. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
        <Typography noWrap sx={{ fontSize: 12, color: s.textDim, flexGrow: 1, minWidth: 0 }}>
          © {new Date().getFullYear()}{' '}
          <Box
            component="a"
            href="https://github.com/YossiAbutbul"
            target="_blank"
            rel="noopener noreferrer"
            sx={{ color: s.textDim, textDecoration: 'none', fontWeight: 600, '&:hover': { textDecoration: 'underline', color: s.text } }}
          >
            Yossi Abutbul
          </Box>
        </Typography>
        <Box
          component="a"
          href={`https://github.com/YossiAbutbul/test-console/releases/tag/v${APP_VERSION}`}
          target="_blank"
          rel="noopener noreferrer"
          title={`Version ${APP_VERSION}: release notes`}
          sx={{
            ...PRESS_SX,
            flexShrink: 0, display: 'inline-block',
            // 12, the app's floor: at 10.5 the version read as texture.
            fontFamily: MONO, fontSize: 12, fontWeight: 600,
            lineHeight: '16px', px: 0.75, borderRadius: '5px',
            color: s.textDim, bgcolor: alpha(s.textDim, 0.12), textDecoration: 'none',
            transition: 'background-color .15s, color .15s',
            '&:hover': { color: s.text, bgcolor: alpha(s.textDim, 0.2) },
          }}
        >
          v{APP_VERSION}
        </Box>
      </Box>
    </Box>
  )
}

export function Sidebar({ activeId, onSelect, open, floating, onClose, onFind }: SidebarProps) {
  const tree = useProtocolTree()
  const badges = useTabBadges()
  const { sidebarW } = useShellLayout()
  const { mode } = useThemeMode()
  const s = getAppPalette(mode).sidebar
  // Non-null in the DUT-only desktop build: the message explaining why every
  // rig page below is greyed out.
  const noInstruments = useInstrumentsUnavailableReason()
  // The page on screen at mount. After a reload that is whichever one was last
  // used, so the tree has to open around it — a selected page inside a closed
  // protocol reads as nothing being selected at all. Read once, not tracked:
  // this only seeds the initial state, and reopening a branch the operator
  // deliberately collapsed would be worse than leaving it shut.
  const [initialMod] = useState(() => testRegistry.find((m) => m.id === activeId))

  const [expandedProto, setExpandedProto] = useState<Record<string, boolean>>(() => {
    // Every section starts open: a flat list of a dozen rows fits the column,
    // and a closed section hides the page you came for. The root pages
    // (Components) fold too, under the key 'root'.
    const out: Record<string, boolean> = { root: true }
    for (const p of PROTOCOLS) out[p] = true
    if (initialMod) out[initialMod.root ? rootKey(initialMod.group) : initialMod.protocol] = true
    return out
  })
  const toggleProto = (key: string) => setExpandedProto((st) => ({ ...st, [key]: !st[key] }))
  return (
    <Drawer
      variant="persistent"
      anchor="left"
      open={open}
      // Marks the paper for the click-away in `App`. A stable hook of our own
      // rather than a `.MuiDrawer-*` class, which is an emotion implementation
      // detail and has moved between MUI majors before.
      PaperProps={{ 'data-app-nav': '' } as Record<string, string>}
      sx={{
        // The root is what reserves a column; the paper is fixed either way.
        // Zero it when the menu is folded away, and when it is floating over a
        // narrow window, so the page gets the whole width in both cases.
        width: open && !floating ? sidebarW : 0,
        flexShrink: 0,
        '& .MuiDrawer-paper': {
          width: sidebarW,
          boxSizing: 'border-box',
          bgcolor: s.bg,
          color: s.text,
          border: 0,
          borderRight: `1px solid ${s.border}`,
          ...(floating ? { boxShadow: '8px 0 24px rgba(0,0,0,0.18)' } : null),
          // Full height, as a macOS sidebar: the window toolbar starts at its
          // edge rather than running across it.
          top: 0,
          height: '100vh',
          display: 'flex', flexDirection: 'column',
          zIndex: (t) => t.zIndex.drawer + 1,
        },
      }}
    >
      <Stack direction="row" alignItems="center" sx={{ height: TOP_BAR_H, px: 2, gap: 1.25, flexShrink: 0 }}>
        {floating && onClose ? (
          // The same key, at the same place, as the toolbar's logo toggle the
          // floating sidebar now covers: pressing it again closes the menu.
          <Tooltip title="Hide menu" placement="bottom-start">
            <IconButton aria-label="Hide menu" aria-expanded onClick={onClose} sx={{ ml: -0.5, mr: -0.75 }}>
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
        ) : (
          <Box
            sx={{
              width: 26, height: 26, borderRadius: '7px', flexShrink: 0,
              bgcolor: s.text, color: s.bg,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <ScienceIcon sx={{ fontSize: 16 }} />
          </Box>
        )}
        <Typography noWrap sx={{ fontWeight: 700, fontSize: 15, letterSpacing: '-0.01em', flexGrow: 1 }}>
          Test Console
        </Typography>
        {/* Settings with the app's name, as an app's preferences sit with its
            name in macOS. In the footer it was a 28 px glyph wedged beside the
            DC supply keys, none of them the same size. */}
        {/* Go to page, beside Settings rather than a search field over the
            list: the list already scrolls at 1440 x 900, and a field would
            take another row from it. */}
        {onFind && (
          <Tooltip title={`Go to page · ${QUICK_SWITCHER_SHORTCUT}`} placement="bottom">
            <IconButton
              aria-label="Go to page"
              onClick={onFind}
              sx={{ color: s.textDim, mr: -0.75, '&:hover': { color: s.text, bgcolor: s.hover } }}
            >
              <SearchIcon sx={{ fontSize: 19 }} />
            </IconButton>
          </Tooltip>
        )}
        <SettingsButton />
      </Stack>
      <Box
        component="nav"
        aria-label="Pages"
        sx={(t) => ({
          flexGrow: 1, overflowY: 'auto', px: 1.25, pb: 0.5,
          // The bar shows only while the pointer is over the list (or a key
          // has focus in it), as a macOS sidebar's does. Its lane is kept
          // either way, so the items never shift when it appears.
          scrollbarGutter: 'stable',
          scrollbarColor: 'transparent transparent',
          '&::-webkit-scrollbar-thumb': { background: 'transparent' },
          '&:hover, &:focus-within': {
            scrollbarColor: `${getAppPalette(t.palette.mode).appBarBorder} transparent`,
          },
          '&:hover::-webkit-scrollbar-thumb, &:focus-within::-webkit-scrollbar-thumb': {
            background: getAppPalette(t.palette.mode).appBarBorder,
            backgroundClip: 'padding-box',
          },
        })}
      >
        {/* Sections, not a folder tree. The protocol is the section header;
            its groups (TX, Other) were a second level of folders that each
            held a handful of rows, and opening one was a click spent on
            finding a page rather than on using it. A protocol with no pages yet
            is not listed (BLE was, until it had its CW page): a greyed "coming
            soon" row was a control that did nothing. */}
        {tree.filter((p) => p.groups.length > 0).map(({ protocol, groups }) => {
          const isRoot = protocol == null
          const pkey = protocol ?? rootKey(groups[0]?.group)
          const protoExp = expandedProto[pkey] ?? true
          const mods = groups.flatMap((g) => g.mods)
          // A folded section carries its pages' badges, so nothing new hides
          // behind it.
          const folded = protoExp ? null : combine(badges, mods.map((m) => m.id))
          const heading = isRoot ? (groups[0]?.group ?? 'Components') : protocol
          const headerProps = {
            role: 'button' as const,
            tabIndex: 0,
            'aria-expanded': protoExp,
            // A plain toggle, not an accordion: comparing two protocols means
            // having both open.
            onClick: () => toggleProto(pkey),
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                toggleProto(pkey)
              }
            },
          }
          return (
            <Box key={pkey}>
              <Stack
                direction="row"
                alignItems="center"
                {...headerProps}
                sx={{
                  position: 'relative',
                  px: 1, height: 28, borderRadius: '6px',
                  color: s.textDim,
                  cursor: 'pointer',
                  // The chevron always shows: hover-only, as in Finder, hid
                  // that an open section folds at all. Its turn says which
                  // way it is.
                  '&:focus-visible': { outline: 'none', bgcolor: s.hover },
                }}
              >
                <Typography sx={{ flexGrow: 1, fontSize: 12, fontWeight: 600 }}>{heading}</Typography>
                <Box
                  className="sb-chev"
                  component="span"
                  sx={{ display: 'flex', transform: protoExp ? 'rotate(90deg)' : 'none', transition: 'transform .18s, opacity .15s' }}
                >
                  <ChevronRightIcon sx={{ fontSize: 16 }} />
                </Box>
                {folded && <TabBadge badge={folded} sx={{ right: 26 }} />}
              </Stack>
              <Collapse in={protoExp} unmountOnExit>
                {/* A branch from the heading to each page, as a tree: the
                    three protocols list the same page names, and as one flat
                    grey list it was hard to see where LoRa ended and LTE
                    began. The trunk runs down the left; each page leaves it
                    on a rounded elbow, and the last page's elbow ends it. */}
                <Box sx={{ pl: `${TREE_INDENT}px`, '& > *': branchSx(mixHex(s.bg, s.textDim, 0.22)) }}>
                {mods.map((m) => {
                  const sel = m.id === activeId
                  // Greyed out rather than hidden, so the sidebar reads the
                  // same on a PC without a rig and the tooltip can say what is
                  // missing.
                  const blocked = m.requiresInstruments ? noInstruments : null
                  return (
                    <Tooltip
                      key={m.id}
                      title={blocked ?? ''}
                      placement="right"
                      // A disabled button fires no pointer events, so the
                      // tooltip has to listen on the wrapper.
                      disableHoverListener={!blocked}
                    >
                      <Box>
                        <ListItemButton
                          disableRipple
                          disabled={!!blocked}
                          selected={sel}
                          aria-current={sel ? 'page' : undefined}
                          onClick={() => onSelect(m.id)}
                          sx={{
                            position: 'relative',
                            borderRadius: '6px',
                            px: 1, mx: 0, my: 0,
                            height: 28,
                            gap: 1,
                            color: s.text,
                            '&:hover': { bgcolor: sel ? s.accentSoftHover : s.hover },
                            // Quiet by colour, not opacity: at 0.38 the label fell to about
                            // 2:1, the same fix the audit made for "coming soon".
                            '&.Mui-disabled': { opacity: 1, color: 'text.disabled', '& .row-glyph': { color: 'text.disabled' } },
                          }}
                        >
                          <Box
                            component="span"
                            className="row-glyph"
                            // Accent only on the page you are on: every glyph in blue
                            // weakened the "you are here" cue the accent is for.
                            sx={{ display: 'flex', width: 18, justifyContent: 'center', color: sel ? s.accent : s.textDim, '& svg': { fontSize: 17 } }}
                          >
                            {m.icon}
                          </Box>
                          <ListItemText
                            primary={m.label}
                            // One weight whether selected or not: a bolder selected label
                            // widened and could start to truncate only when chosen. The
                            // tint and the accent glyph mark the selection.
                            primaryTypographyProps={{ fontSize: 13, fontWeight: 500, noWrap: true }}
                          />
                          {badges[m.id] && <TabBadge badge={badges[m.id]} />}
                        </ListItemButton>
                      </Box>
                    </Tooltip>
                  )
                })}
                </Box>
              </Collapse>
            </Box>
          )
        })}
      </Box>
      <StatusFoot />
    </Drawer>
  )
}
