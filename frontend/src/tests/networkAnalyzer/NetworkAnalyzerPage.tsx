import { useEffect, useMemo, useState } from 'react'
import {
  Autocomplete, Box, Button, IconButton, Stack, Table, TableBody,
  Tab, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/AddRounded'
import DeleteIcon from '@mui/icons-material/DeleteRounded'
import PlayArrowIcon from '@mui/icons-material/PlayArrowRounded'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '../../components/PageHeader'
import { LabeledField } from '../../components/LabeledField'
import { ValidationAdornment, shouldShowValidation } from '../../components/ValidationAdornment'
import {
  vna, type VnaMeasureResponse, type VnaMeasureS21Response,
} from '../../api/networkAnalyzer'
import { useLog } from '../../context/LogContext'
import { usePathLoss } from '../../context/PathLossContext'
import { PathLossModal } from '../../components/PathLossModal'
import { PathLossReplaceDialog } from './PathLossReplaceDialog'
import { pathLossFromS21 } from '../../lib/pathLoss'
import { DASH, fmt, fmtHz, fmtMhz } from '../../lib/format'
import {
  ACTION_W, CONTROL_H, DenseTabs, InstrumentBar, KeySpinner, MiniAction, MONO, PageBody, Section,
  StatRow, StatTile, TEXT, TwoCol,
  HeadCell, NUM_CELL_SX, actionSx,
} from '../../ui'
import type { TestPageProps } from '../types'
import { pickCandidate } from '../../context/InstrumentsContext'
import { filterCandidates } from '../../lib/instrumentCandidates'
import { useActionReporter } from '../engine/useRunReporter'
import { selectOnFocus } from '../../lib/selectOnFocus'

const MHZ = 1e6

const MAX_MARKERS = 9



export function NetworkAnalyzerPage({ group, active }: TestPageProps) {
  const { log } = useLog()
  const qc = useQueryClient()
  const reporter = useActionReporter('VNA sweep', 'VNA')

  const [resource, setResource] = useState<string>('')
  const [resources, setResources] = useState<string[]>([])
  const [startMHz, setStartMHz] = useState<string>('800')
  const [stopMHz, setStopMHz] = useState<string>('1000')
  const [markersMHz, setMarkersMHz] = useState<string[]>(['915'])
  // Which S-parameter's results are on screen. They are separate reads on the
  // same markers, so each keeps its own last result -- switching tabs shows
  // what that parameter last measured rather than blanking it.
  const [sTab, setSTab] = useState<'s11' | 's21'>('s11')
  const [lastS21, setLastS21] = useState<VnaMeasureS21Response | null>(null)
  const [lastMeas, setLastMeas] = useState<VnaMeasureResponse | null>(null)

  const configQ = useQuery({
    queryKey: ['vna', 'config'],
    queryFn: vna.config,
    // Slower while disconnected, but never off: a connection made from the
    // Instruments modal has to reach this page without a second Connect.
    // Only while the page is on screen: every page stays mounted, and hidden
    // ones polling kept the instrument's bus busy and re-rendered pages no
    // one was looking at. Showing the page polls again at once.
    refetchInterval: (q) => (!active ? false : q.state.data?.connected ? 5000 : 2000),
    refetchOnWindowFocus: false,
  })

  const cfg = configQ.data
  const connected = !!cfg?.connected

  // Hydrate form from backend on first connected fetch.
  useEffect(() => {
    if (!cfg?.connected) return
    if (cfg.start_hz != null) setStartMHz(String(cfg.start_hz / MHZ))
    if (cfg.stop_hz != null) setStopMHz(String(cfg.stop_hz / MHZ))
    if (cfg.markers?.length) setMarkersMHz(cfg.markers.map((h) => String(h / MHZ)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg?.connected])

  const refresh = () => qc.invalidateQueries({ queryKey: ['vna', 'config'] })
  const onErr = (label: string) => (e: Error) => log('VNA', `${label} failed: ${e.message}`, 'error')

  const discoverM = useMutation({
    mutationFn: vna.discover,
    onSuccess: (r) => {
      // The DC analyzer shares the VISA bus. Offered unfiltered, the first
      // resource found -- often the N6705 -- became the preselected "VNA".
      const found = r.details
        ? filterCandidates('network-analyzer', r.details)
        : r.candidates.map((resource) => ({ resource, idn: null }))
      setResources(found.map((c) => c.resource))
      if (!resource) {
        const pick = pickCandidate('network-analyzer', found)
        if (pick) setResource(pick.resource)
      }
    },
    onError: onErr('discover'),
  })
  useEffect(() => { discoverM.mutate() }, [])

  const connectM = useMutation({
    mutationFn: () => vna.connect(resource),
    onSuccess: () => { log('VNA', 'connect ok'); refresh() },
    onError: onErr('connect'),
  })
  const disconnectM = useMutation({
    mutationFn: vna.disconnect,
    onSuccess: () => { log('VNA', 'disconnect ok'); refresh() },
    onError: onErr('disconnect'),
  })

  const startHz = Number(startMHz) * MHZ
  const stopHz = Number(stopMHz) * MHZ
  const freqValid = Number.isFinite(startHz) && Number.isFinite(stopHz) && stopHz > startHz && startHz > 0
  const [freqFocus, setFreqFocus] = useState<string | null>(null)
  const freqFocusBind = (key: string) => ({
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => { selectOnFocus(e); setFreqFocus(key) },
    onBlur: () => setFreqFocus((k) => (k === key ? null : k)),
  })

  const setFreqM = useMutation({
    mutationFn: () => vna.setFreq(startHz, stopHz),
    onSuccess: () => { log('VNA', `set freq ${fmtHz(startHz)} → ${fmtHz(stopHz)}`); refresh() },
    onError: onErr('set freq'),
  })

  const markerHzList = useMemo(() => {
    return markersMHz
      .map((s) => Number(s) * MHZ)
      .filter((v) => Number.isFinite(v) && v > 0)
  }, [markersMHz])

  const setMarkersM = useMutation({
    mutationFn: () => vna.setMarkers(markerHzList),
    onSuccess: () => { log('VNA', `markers set (${markerHzList.length})`); refresh() },
    onError: onErr('set markers'),
  })

  // The sweep is this page's test run, so it reports start/finish like the
  // other test pages rather than writing a bare log line.
  const measureM = useMutation({
    mutationFn: () => vna.measure(markerHzList),
    onMutate: () => reporter.started(),
    onSuccess: (r) => {
      setLastMeas(r)
      reporter.succeeded(`${r.markers.length} markers read`)
      refresh()
    },
    onError: (e: Error) => reporter.failed(e.message),
  })

  const measureS21M = useMutation({
    mutationFn: () => vna.measureS21(markerHzList),
    onMutate: () => reporter.started(),
    onSuccess: (r) => {
      setLastS21(r)
      reporter.succeeded(`${r.markers.length} S21 markers read`)
      refresh()
    },
    onError: (e: Error) => reporter.failed(e.message),
  })

  const shown = sTab === 's11' ? lastMeas : lastS21

  // S21 markers into the path loss table. It replaces the table, so a table
  // that already holds points asks first; either way the table opens after,
  // to show what went in (and to edit it).
  const { points: lossPoints, setPoints: setLossPoints, defaultDb: lossDefaultDb } = usePathLoss()
  const [confirmLoss, setConfirmLoss] = useState(false)
  const [lossTableOpen, setLossTableOpen] = useState(false)
  const s21Loss = useMemo(() => (lastS21 ? pathLossFromS21(lastS21.markers) : []), [lastS21])
  const writeLoss = () => {
    setConfirmLoss(false)
    setLossPoints(s21Loss)
    log('VNA', `path loss table set from S21: ${s21Loss.length} point${s21Loss.length === 1 ? '' : 's'}`)
    setLossTableOpen(true)
  }
  const exportLoss = () => (lossPoints.length ? setConfirmLoss(true) : writeLoss())
  const exportLossWhy = sTab !== 's21'
    ? 'Switch to S21 to send its markers to the path loss table'
    : s21Loss.length === 0
      ? 'Sweep S21 first'
      : `Write the ${s21Loss.length} S21 marker${s21Loss.length === 1 ? '' : 's'} into the path loss table`

  const busy =
    connectM.isPending || disconnectM.isPending || setFreqM.isPending ||
    setMarkersM.isPending || measureM.isPending || measureS21M.isPending

  const addMarker = () => {
    if (markersMHz.length >= MAX_MARKERS) return
    setMarkersMHz((arr) => [...arr, ''])
  }
  const removeMarker = (i: number) => {
    setMarkersMHz((arr) => arr.filter((_, j) => j !== i))
  }
  const updateMarker = (i: number, v: string) => {
    setMarkersMHz((arr) => arr.map((x, j) => (j === i ? v : x)))
  }

  // The form holds what you have typed; the strip shows what the instrument is
  // actually set to. They differ until Apply, which is worth saying — a sweep
  // reads at the instrument's range, not the one on screen.
  //
  // Compared with a tolerance rather than exactly, because the instrument gets
  // the last word: the E5061B snaps a requested edge to its own frequency
  // resolution, so what it reports back is not always the number sent. On `!==`
  // a range would read as unapplied forever after applying it.
  const differs = (a: number | null | undefined, b: number) =>
    a == null || Math.abs(a - b) > 1
  const pendingFreq = connected && freqValid
    && (differs(cfg?.start_hz, startHz) || differs(cfg?.stop_hz, stopHz))

  // One name for the run, in the header and on the readings panel: they do
  // the same thing, and "Sweep + Read S11" beside "Read S11" read as two.
  const sName = sTab === 's11' ? 'S11' : 'S21'
  const sweeping = measureM.isPending || measureS21M.isPending

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        group={group}
        label="Network Analyzer"
        actions={
          <Stack direction="row" spacing={1}>
            {/* Follows the open tab. Reading S11 from a button sitting above
                an S21 table would be the wrong parameter under the right
                heading, which is worse than having no button here. */}
            {/* A fixed width with a spinner in the icon slot: the key grew
                for "Sweep + Read S11" and shrank for "Sweeping…". The span
                carries the tooltip, since a disabled button fires no hover. */}
            <Tooltip title={connected ? '' : 'Connect the analyzer first'}>
              <span>
                <Button
                  variant="contained"
                  startIcon={sweeping ? <KeySpinner /> : <PlayArrowIcon />}
                  onClick={() => (sTab === 's11' ? measureM.mutate() : measureS21M.mutate())}
                  disabled={!connected || busy || markerHzList.length === 0}
                  sx={actionSx(ACTION_W.run)}
                >
                  {connected ? `Sweep ${sName}` : 'Needs analyzer'}
                </Button>
              </span>
            </Tooltip>
          </Stack>
        }
      />

      <PageBody width="fluid">
        <InstrumentBar
          name="Network analyzer"
          model="Agilent E5061B · USBTMC / VISA"
          status={connectM.isPending ? 'connecting' : connected ? 'connected' : 'disconnected'}
          detail={cfg?.idn ?? null}
          summary={resource || null}
          configReady={!!resource}
          pending={disconnectM.isPending}
          disabled={busy && !connectM.isPending}
          onConnect={() => connectM.mutate()}
          onDisconnect={() => disconnectM.mutate()}
          config={
            <Box>
              {/* Set like LabeledField's label, so this dialog reads like the
                  forms on the pages. */}
              <Typography sx={{ ...TEXT.label, color: 'text.primary', mb: 0.5 }}>VISA resource</Typography>
              <Autocomplete
                size="small"
                freeSolo
                disabled={connected}
                options={resources}
                value={resource}
                onChange={(_e, v) => setResource(typeof v === 'string' ? v : (v ?? ''))}
                onInputChange={(_e, v) => setResource(v ?? '')}
                onOpen={() => discoverM.mutate()}
                loading={discoverM.isPending}
                renderInput={(p) => (
                  <TextField {...p} placeholder="USB0::0x0957::…" sx={{ '& input': { fontFamily: MONO, fontSize: 12 } }} />
                )}
              />
            </Box>
          }
        />

        <Box>
          {/* Read back from the instrument, not echoed from the form. No
              "not connected" under each tile: the status chip above says it
              once, and the greyed values already show it. */}
          <StatRow>
            <StatTile
              label="Start"
              value={cfg?.start_hz == null ? DASH : fmtMhz(cfg.start_hz, 3)}
              unit={cfg?.start_hz == null ? undefined : 'MHz'}
              off={!connected}
            />
            <StatTile
              label="Stop"
              value={cfg?.stop_hz == null ? DASH : fmtMhz(cfg.stop_hz, 3)}
              unit={cfg?.stop_hz == null ? undefined : 'MHz'}
              off={!connected}
            />
            <StatTile
              label="Points"
              value={cfg?.points == null ? DASH : String(cfg.points)}
              off={!connected}
            />
            <StatTile
              label="IF bandwidth"
              value={cfg?.if_bandwidth_hz == null ? DASH : fmt(cfg.if_bandwidth_hz / 1e3, 1)}
              unit={cfg?.if_bandwidth_hz == null ? undefined : 'kHz'}
              off={!connected}
            />
            {/* Its own tile rather than a caption under Points: it is a
                setting in its own right, not a property of the point count. */}
            <StatTile
              label="Source"
              value={cfg?.source_power_dbm == null ? DASH : fmt(cfg.source_power_dbm, 1)}
              unit="dBm"
              off={!connected}
            />
          </StatRow>
        </Box>

        <TwoCol stretch>
          <Section
            title="Sweep range"
            panel
            // Says which of the two ranges a sweep would actually use. Always
            // a line, so typing a value does not mount one and push the
            // fields down under the cursor.
            hint={!connected || !freqValid
              ? 'Sent to the instrument on Apply.'
              : pendingFreq
                ? 'Not applied. The instrument still has the range above.'
                : 'Applied to the instrument.'}
          >
            {/* Bottom-aligned: Apply belongs to the inputs' row, not their labels'. */}
            <Stack direction="row" spacing={1} alignItems="flex-end">
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <LabeledField
                label="Start"
                hint="MHz"
                type="number"
                value={startMHz}
                onChange={(e) => setStartMHz(e.target.value)}
                {...freqFocusBind('start')}
                inputProps={{ step: 1, min: 0 }}
                disabled={!connected || busy}
                error={startMHz.trim() !== '' && !freqValid}
                InputProps={{ endAdornment: <ValidationAdornment show={shouldShowValidation(startMHz, freqValid, freqFocus === 'start')} message={startMHz.trim() === '' ? 'Enter a value' : 'Stop must be greater than Start, both > 0'} /> }}
              />
              </Box>
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <LabeledField
                label="Stop"
                hint="MHz"
                type="number"
                value={stopMHz}
                onChange={(e) => setStopMHz(e.target.value)}
                {...freqFocusBind('stop')}
                inputProps={{ step: 1, min: 0 }}
                disabled={!connected || busy}
                error={stopMHz.trim() !== '' && !freqValid}
                InputProps={{ endAdornment: <ValidationAdornment show={shouldShowValidation(stopMHz, freqValid, freqFocus === 'stop')} message={stopMHz.trim() === '' ? 'Enter a value' : 'Stop must be greater than Start, both > 0'} /> }}
              />
              </Box>
              <Button
                variant={pendingFreq ? 'contained' : 'outlined'}
                onClick={() => setFreqM.mutate()}
                disabled={!connected || busy || !freqValid}
                sx={{ minWidth: ACTION_W.compact, height: CONTROL_H.md, flexShrink: 0 }}
              >
                Apply
              </Button>
            </Stack>
          </Section>

          <Section
            title="Markers"
            panel
            hint={`Up to ${MAX_MARKERS}, in MHz. Read on the next sweep.`}
            action={
              <Stack direction="row" alignItems="center" spacing={0.5}>
                <Typography sx={{ fontSize: 12, color: 'text.secondary', mr: 0.5, fontVariantNumeric: 'tabular-nums' }}>
                  {markerHzList.length}/{MAX_MARKERS}
                </Typography>
                <MiniAction
                  startIcon={<AddIcon sx={{ fontSize: 15 }} />}
                  onClick={addMarker}
                  disabled={markersMHz.length >= MAX_MARKERS || busy}
                >
                  Add
                </MiniAction>
                <MiniAction
                  onClick={() => setMarkersM.mutate()}
                  disabled={!connected || busy}
                >
                  Apply
                </MiniAction>
              </Stack>
            }
          >
            <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
              {/* Keyed by position, not by value: the rows are positional
                  (M1, M2…) and a value can be typed twice. Removing one
                  re-keys the rest, which only matters for focus. */}
              {markersMHz.map((v, i) => (
                <LabeledField
                  key={i}
                  label={`M${i + 1}`}
                  type="number"
                  value={v}
                  onChange={(e) => updateMarker(i, e.target.value)}
                  inputProps={{ step: 1, min: 0 }}
                  width={148}
                  sx={{ '& input': { fontFamily: MONO } }}
                  disabled={busy}
                  // Through the kit's slot, so the button is centred on the
                  // input rather than on the label and input together.
                  action={
                    <IconButton
                      size="medium"
                      onClick={() => removeMarker(i)}
                      disabled={busy}
                      aria-label={`remove marker ${i + 1}`}
                    >
                      <DeleteIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                  }
                />
              ))}
            </Stack>
          </Section>
        </TwoCol>

        <Section
          title="Marker readings"
          panel
          action={
            <Stack direction="row" alignItems="center" spacing={1.5}>
              {/* The same order as the Markers card beside it: what is
                  there, then the keys against the edge. The keys sat between
                  the tabs and this 232 px summary, so they floated mid-heading
                  with an empty run to their right.

                  Always there, at one width, showing a dash until the first
                  result: mounting it on that result shoved the tabs and the
                  keys along the heading. */}
              <Typography
                noWrap
                title={shown ? undefined : 'No sweep yet'}
                sx={{
                  width: 232, flexShrink: 0, textAlign: 'right',
                  fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums',
                }}
              >
                {shown
                  ? `${fmtHz(shown.start_hz)} → ${fmtHz(shown.stop_hz)} · ${shown.points} pts`
                  : DASH}
              </Typography>
              {/* Both parameters are read at the same markers, so the tabs
                  switch the view rather than the setup. Each keeps its own
                  last result: switching should show what that parameter
                  measured, not blank it. */}
              <DenseTabs size="sm" value={sTab} onChange={(_, v) => setSTab(v)}>
                <Tab value="s11" label="S11" />
                <Tab value="s21" label="S21" />
              </DenseTabs>
              {/* The two keys as one pair, spaced as Add and Apply are. */}
              <Stack direction="row" alignItems="center" spacing={0.5}>
                <MiniAction
                  disabled={!connected || busy || markerHzList.length === 0}
                  onClick={() => (sTab === 's11' ? measureM.mutate() : measureS21M.mutate())}
                  // One width for "Sweep S11" and "Sweep S21": switching tab
                  // must not shift the keys around it.
                  sx={{ width: 84 }}
                >
                  Sweep {sName}
                </MiniAction>
                {/* There on both tabs, so switching tab moves nothing; only
                    S21 has a loss to give. Text only, as Sweep beside it:
                    with an icon it was the one key in the row wearing one,
                    and a rows glyph read as a menu. The wrapper (the tooltip
                    needs one on a disabled key) is inline-flex, not a block
                    span, which sat the key half a pixel below Sweep. */}
                <Tooltip title={exportLossWhy}>
                  <Box component="span" sx={{ display: 'inline-flex' }}>
                    <MiniAction
                      disabled={sTab !== 's21' || s21Loss.length === 0 || busy}
                      onClick={exportLoss}
                    >
                      To path loss
                    </MiniAction>
                  </Box>
                </Tooltip>
              </Stack>
            </Stack>
          }
        >
          {/* Before the first result: the table itself, header and an empty
              body, rather than a sentence where the table will be. */}
          {!shown ? (
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small" sx={{ width: '100%' }}>
                <TableHead>
                  {sTab === 's11' ? (
                    <TableRow>
                      <HeadCell label="Mk" />
                      <HeadCell label="Freq" unit="MHz" numeric />
                      <HeadCell label="R" unit="Ω" numeric />
                      <HeadCell label="jX" unit="Ω" numeric />
                      <HeadCell label="|S11|" unit="dB" numeric />
                      <HeadCell label="S11 real" numeric />
                      <HeadCell label="S11 imag" numeric />
                    </TableRow>
                  ) : (
                    <TableRow>
                      <HeadCell label="Mk" />
                      <HeadCell label="Freq" unit="MHz" numeric />
                      <HeadCell label="|S21|" unit="dB" numeric />
                      <HeadCell label="Phase" unit="°" numeric />
                      <HeadCell label="S21 real" numeric />
                      <HeadCell label="S21 imag" numeric />
                    </TableRow>
                  )}
                </TableHead>
                <TableBody />
              </Table>
            </Box>
          ) : sTab === 's11' && lastMeas ? (
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small" sx={{ width: '100%' }}>
                <TableHead>
                  <TableRow>
                    <HeadCell label="Mk" />
                    {/* The frequency as configured. The reading itself comes
                        from the nearest point the sweep actually visited, which
                        on a coarse span is not the same frequency. */}
                    <HeadCell label="Freq" unit="MHz" numeric />
                    <HeadCell label="R" unit="Ω" numeric />
                    <HeadCell label="jX" unit="Ω" numeric />
                    <HeadCell label="|S11|" unit="dB" numeric />
                    <HeadCell label="S11 real" numeric />
                    <HeadCell label="S11 imag" numeric />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {lastMeas.markers.map((m) => {
                    return (
                    <TableRow key={m.index}>
                      <TableCell>M{m.index}</TableCell>
                      <TableCell sx={NUM_CELL_SX}>{fmtMhz(m.requested_hz)}</TableCell>
                      <TableCell sx={NUM_CELL_SX}>{fmt(m.r_ohm, 2)}</TableCell>
                      <TableCell sx={NUM_CELL_SX}>{fmt(m.x_ohm, 2)}</TableCell>
                      <TableCell sx={{ ...NUM_CELL_SX, fontWeight: 700 }}>{fmt(m.s11_mag_db, 2)}</TableCell>
                      <TableCell sx={{ ...NUM_CELL_SX, color: 'text.secondary' }}>{fmt(m.s11_real, 4)}</TableCell>
                      <TableCell sx={{ ...NUM_CELL_SX, color: 'text.secondary' }}>{fmt(m.s11_imag, 4)}</TableCell>
                    </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </Box>
          ) : lastS21 ? (
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small" sx={{ width: '100%' }}>
                <TableHead>
                  <TableRow>
                    <HeadCell label="Mk" />
                    <HeadCell label="Freq" unit="MHz" numeric />
                    <HeadCell label="|S21|" unit="dB" numeric />
                    <HeadCell label="Phase" unit="°" numeric />
                    <HeadCell label="S21 real" numeric />
                    <HeadCell label="S21 imag" numeric />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {lastS21.markers.map((m) => {
                    return (
                      <TableRow key={m.index}>
                        <TableCell>M{m.index}</TableCell>
                        <TableCell sx={NUM_CELL_SX}>{fmtMhz(m.requested_hz)}</TableCell>
                        <TableCell sx={{ ...NUM_CELL_SX, fontWeight: 700 }}>
                          {fmt(m.mag_db, 2)}
                        </TableCell>
                        <TableCell sx={NUM_CELL_SX}>{fmt(m.phase_deg, 1)}</TableCell>
                        <TableCell sx={{ ...NUM_CELL_SX, color: 'text.secondary' }}>{fmt(m.real, 4)}</TableCell>
                        <TableCell sx={{ ...NUM_CELL_SX, color: 'text.secondary' }}>{fmt(m.imag, 4)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </Box>
          ) : null}
        </Section>
      </PageBody>

      <PathLossReplaceDialog
        open={confirmLoss}
        current={lossPoints}
        next={s21Loss}
        defaultDb={lossDefaultDb}
        onCancel={() => setConfirmLoss(false)}
        onConfirm={writeLoss}
      />
      <PathLossModal open={lossTableOpen} onClose={() => setLossTableOpen(false)} />
    </Box>
  )
}
