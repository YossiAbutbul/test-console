// @vitest-environment happy-dom
/** The OBW page's run, handed to the backend; see modulated/AutomationPanel.test. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeModeProvider } from '../../context/ThemeModeContext'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeBackend, rigTrace } from '../../testing/fakeBackend'
import { fakeSequence } from '../../testing/fakeSequence'
import { renderWithApp } from '../../testing/renderWithApp'
import { runAnyway } from '../../testing/preflight'
import { obwPageSnapshot } from '../../store/obwPageStore'
import { ObwPanel, type AutomationControls } from './ObwPanel'
import { ObwTraceChart } from './ObwTraceChart'

/** A flat 125 kHz top at -10 dBm over a -90 dBm floor, 375 kHz span. */
function trace(centerHz: number) {
  const n = 301
  const start = centerHz - 187_500
  const vals = Array.from({ length: n }, (_, i) => (Math.abs(start + i * 1250 - centerHz) <= 62_500 ? -10 : -90))
  return { trace_dbm: vals, trace_start_hz: start, trace_stop_hz: start + 375_000 }
}

/** The analyzer is what this test needs; the sensor is not. */
const ANALYZER_UP = {
  'GET /instruments/status': () => ({
    power_sensor: { connected: false, idn: null }, dc_analyzer: { connected: false, idn: null },
    spectrum: { connected: true, idn: 'Rohde&Schwarz,FSC3,1,2.22' },
    network_analyzer: { connected: false, idn: null }, signal_generator: { connected: false, idn: null },
  }),
}

describe('LoRa OBW panel', () => {
  beforeEach(() => {
    for (const k of Object.keys(obwPageSnapshot)) delete (obwPageSnapshot as Record<string, unknown>)[k]
    obwPageSnapshot.rows = [
      { freq: '915', power: '14', bandwidth: 0, datarate: 7 },
      { freq: '903', power: '14', bandwidth: 2, datarate: 8 },
    ]
    obwPageSnapshot.settleMs = 400
    obwPageSnapshot.limits = { profile: 'fcc' }
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('hands the backend the points with their capture and FCC limits, and shows the judged rows', async () => {
    const seq = fakeSequence({
      measure: (_s, p) => {
        const c = (p.freq_mhz as number) * 1e6
        return {
          ...p, set_power_dbm: p.power_dbm, rbw_set_hz: p.rbw_hz, ...trace(c),
          obw_hz: 123_750, obw_low_hz: c - 61_875, obw_high_hz: c + 61_875, center_offset_hz: 0,
          xdb_hz: 126_000, xdb_low_hz: c - 63_000, xdb_high_hz: c + 63_000, peak_dbm: -10, rbw_hz: p.rbw_hz,
          note: '', ok: true, status: 0, error: null, verdict: p.bandwidth === 2 ? 'fail' : 'pass',
        }
      },
    })
    const backend = installFakeBackend({ ...seq.routes, ...ANALYZER_UP })
    let controls: AutomationControls | null = null
    renderWithApp(<ObwPanel onControlsChange={(c) => { controls = c }} />)
    await waitFor(() => expect(controls?.canRun).toBe(true))
    expect(controls!.totalPoints).toBe(2)

    act(() => controls!.onRun())
    await runAnyway()
    await waitFor(() => expect(seq.bodies).toHaveLength(1))
    expect(seq.bodies[0]).toMatchSnapshot()
    await waitFor(() => expect(obwPageSnapshot.results?.map((r) => r.verdict)).toEqual(['pass', 'fail']),
      { timeout: 8000 })
    expect(rigTrace(backend.calls)).toEqual([])
    expect(document.querySelectorAll('table tbody tr')).toHaveLength(2)
    // The newest row's trace is on the chart.
    await waitFor(() => expect(document.body.textContent).toContain('903.000 MHz · 500 kHz · SF8'))
  }, 15000)

  it('sends ETSI points with the RMS detector and their channel edges', async () => {
    obwPageSnapshot.limits = { profile: 'etsi' }
    const seq = fakeSequence()
    installFakeBackend({ ...seq.routes, ...ANALYZER_UP })
    let controls: AutomationControls | null = null
    renderWithApp(<ObwPanel onControlsChange={(c) => { controls = c }} />)
    await waitFor(() => expect(controls?.canRun).toBe(true))
    act(() => controls!.onRun())
    await runAnyway()
    await waitFor(() => expect(seq.bodies).toHaveLength(1))
    const step = (seq.bodies[0] as { steps: Array<{ obw: unknown; points: Array<Record<string, unknown>> }> }).steps[0]
    expect(step.obw).toEqual({ hold_s: 10, detector: 'RMS' })
    expect(step.points[0]).toMatchObject({ freq_mhz: 915, rbw_hz: 3000, edge_lo_mhz: 914.9375, edge_hi_mhz: 915.0625 })
  })
})

describe('OBW analyzer settings', () => {
  beforeEach(() => {
    for (const k of Object.keys(obwPageSnapshot)) delete (obwPageSnapshot as Record<string, unknown>)[k]
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('edits a draft, and only Save hands it to the run', async () => {
    installFakeBackend({ ...fakeSequence().routes, ...ANALYZER_UP })
    renderWithApp(<ObwPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Analyzer settings' }))
    const span = await screen.findByLabelText('125 kHz Span')
    fireEvent.change(span, { target: { value: '600' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByLabelText('125 kHz Span')).toBeNull())
    expect(obwPageSnapshot.capture?.byBw?.[0].spanKhz ?? '500').toBe('500')

    fireEvent.click(screen.getByRole('button', { name: 'Analyzer settings' }))
    const again = await screen.findByLabelText('125 kHz Span')
    expect((again as HTMLInputElement).value).toBe('500')
    fireEvent.change(again, { target: { value: '600' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(obwPageSnapshot.capture?.byBw?.[0].spanKhz).toBe('600'))
  })
})

describe('OBW trace chart', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('says why there is nothing to draw', () => {
    // The theme alone: the app's providers poll the backend, which a chart
    // has no use for.
    const { container, unmount } = render(<ThemeModeProvider><ObwTraceChart row={null} /></ThemeModeProvider>)
    expect(container.textContent).toContain('Run a point to see its trace here.')
    unmount()
    const imported = { freq_mhz: 915, bandwidth: 0, datarate: 7, percent: 99, x_db: 20, obw_hz: 124_000,
      xdb_hz: 140_000, trace_dbm: null, error: null, verdict: 'pass', limit_label: '' } as never
    const again = render(<ThemeModeProvider><ObwTraceChart row={imported} /></ThemeModeProvider>)
    expect(again.container.textContent).toContain('No trace for this row')
    expect(again.container.textContent).toContain('99 % OBW 124.0 kHz')
    again.unmount()
    // While a point holds, the hold's progress stands where the verdict will.
    const held = render(<ThemeModeProvider><ObwTraceChart row={imported} live="Live · 1.0 / 2.0 s" /></ThemeModeProvider>)
    expect(held.container.textContent).toContain('Live · 1.0 / 2.0 s')
    expect(held.container.textContent).not.toContain('PASS')
  })
})
