// @vitest-environment happy-dom
/** The LTE CW sweep page's run, handed to the backend; see power/AutomationPanel.test. */
import { useEffect, useState } from 'react'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeBackend, rigTrace } from '../../testing/fakeBackend'
import { fakeSequence } from '../../testing/fakeSequence'
import { renderWithApp } from '../../testing/renderWithApp'
import { runAnyway } from '../../testing/preflight'
import { lteCwPageSnapshot } from '../../store/lteCwPageStore'
import { useLteModem } from '../lte/useLteModem'
import { LteAutomationPanel, type AutomationControls } from './LteAutomationPanel'
import type { ChannelUnit } from '../lte/channel'

let controls: AutomationControls | null = null

function Harness() {
  const modem = useLteModem({ pageId: 'lte-cw' })
  return (
    <LteAutomationPanel
      modem={modem} unit="earfcn" bands={[2]}
      onUnitChange={() => {}} onEditBands={() => {}}
      onControlsChange={(c) => { controls = c }}
    />
  )
}

describe('LTE CW automation panel', () => {
  beforeEach(() => {
    controls = null
    lteCwPageSnapshot.automation = {
      rows: [{ earfcn: '18900,19000', power: '20', marginDb: '1' }],
      settleMs: 400,
      results: [],
    }
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('hands the backend its channels and takes the judged rows back', async () => {
    const seq = fakeSequence({
      measure: (_s, p) => {
        const m = p.earfcn === 18900 ? 19.6 : 17
        return {
          ...p, set_power_dbm: p.power_dbm, measured_dbm: m, measured_dbm_raw: m, current_a: 0.1, voltage_v: 3.6,
          ok: true, status: 0, error: null,
          verdict: Math.abs(m - (p.power_dbm as number)) <= (p.margin_db as number) ? 'pass' : 'fail',
        }
      },
    })
    const backend = installFakeBackend(seq.routes)
    renderWithApp(<Harness />)
    await waitFor(() => expect(controls?.canRun).toBe(true))
    expect(controls!.totalPoints).toBe(2)

    act(() => controls!.onRun())
    await runAnyway()
    await waitFor(() => expect(seq.bodies).toHaveLength(1))
    expect(seq.bodies[0]).toMatchSnapshot()
    await waitFor(() => expect(controls?.running).toBe(false), { timeout: 8000 })
    await waitFor(() => expect(lteCwPageSnapshot.automation?.results).toHaveLength(2))
    // The modem is the backend's for the run.
    expect(rigTrace(backend.calls)).toEqual([])
    expect(lteCwPageSnapshot.automation?.results?.map((r) => [r.earfcn, r.measured_dbm, r.verdict]))
      .toEqual([[18900, 19.6, 'pass'], [19000, 17, 'fail']])
  }, 15000)
})

describe('LTE CW channel unit during a run', () => {
  let setUnit: ((u: ChannelUnit) => void) | null = null
  function UnitHarness() {
    const modem = useLteModem({ pageId: 'lte-cw' })
    const [unit, set] = useState<ChannelUnit>('earfcn')
    // Handed out from an effect: a test reaches the rig-wide unit through it.
    useEffect(() => { setUnit = set }, [set])
    return (
      <LteAutomationPanel
        modem={modem} unit={unit} bands={[2]}
        onUnitChange={set} onEditBands={() => {}}
        onControlsChange={(c) => { controls = c }}
      />
    )
  }

  beforeEach(() => {
    controls = null
    lteCwPageSnapshot.automation = {
      rows: [{ earfcn: '18900,19000', power: '20', marginDb: '1' }],
      settleMs: 400,
      results: [],
    }
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('holds the toggle and defers converting the rows until the run ends', async () => {
    // A unit change made on another LTE page while a run has the rig.
    let active: string | null = 'Load Pull'
    installFakeBackend({ ...fakeSequence().routes, 'GET /runs/active': () => ({ run: active }) })
    renderWithApp(<UnitHarness />)

    // The unit and Bands sit in the Sweep settings menu.
    act(() => screen.getByRole('button', { name: 'Sweep settings' }).click())
    const mhz = await screen.findByRole('button', { name: 'MHz' })
    await waitFor(() => expect((mhz as HTMLButtonElement).disabled).toBe(true))
    expect((screen.getByRole('button', { name: 'Bands in use' }) as HTMLButtonElement).disabled).toBe(true)

    act(() => setUnit!('mhz'))
    await new Promise((r) => setTimeout(r, 100))
    expect(lteCwPageSnapshot.automation?.rows?.[0].earfcn).toBe('18900,19000')

    // The run ends: the change is taken, and the rows follow it.
    active = null
    await waitFor(() => expect(lteCwPageSnapshot.automation?.rows?.[0].earfcn).toBe('1880,1890'), { timeout: 8000 })
    expect((screen.getByRole('button', { name: 'MHz' }) as HTMLButtonElement).disabled).toBe(false)
  }, 15000)
})
