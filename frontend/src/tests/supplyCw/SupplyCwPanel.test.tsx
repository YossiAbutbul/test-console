// @vitest-environment happy-dom
/**
 * The LoRa Voltage Sweep page against a fake backend: Run hands the backend
 * the CW points at each supply voltage, and the table shows the voltage each
 * row ran at. Run is held off while a voltage is above the DC supply limit.
 * What the backend does with the supply is pinned in
 * backend/tests/test_sequence_supply.py.
 */
import { act, cleanup, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeBackend, rigTrace } from '../../testing/fakeBackend'
import { fakeSequence } from '../../testing/fakeSequence'
import { renderWithApp } from '../../testing/renderWithApp'
import { runAnyway } from '../../testing/preflight'
import { supplyCwPageSnapshot } from '../../store/supplyCwPageStore'
import type { AutomationControls } from '../engine/useAutomationRun'
import { SupplyCwPanel } from './SupplyCwPanel'

const measure = (_s: unknown, p: Record<string, unknown>) => ({
  supply_v: p.supply_v, freq_mhz: p.freq_mhz, set_power_dbm: p.power_dbm, pa_mode: p.pa_mode,
  measured_dbm: 13.8, measured_dbm_raw: -6.2, current_a: 0.1, voltage_v: p.supply_v, margin_db: p.margin_db,
  verdict: 'pass', ok: true, status: 0, error: null,
})

describe('LoRa Voltage Sweep panel', () => {
  let controls: AutomationControls | null = null
  const render = () => renderWithApp(<SupplyCwPanel onControlsChange={(c) => { controls = c }} />)

  beforeEach(() => {
    controls = null
    supplyCwPageSnapshot.automation = {
      rows: [{ freq: '915', power: '14', paMode: 2, marginDb: '1' }],
      settleMs: 400,
      supply: { nominalV: '3.6', percent: '10', supplySettleMs: 500 },
      results: [],
    }
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('runs the CW point at each voltage and shows the voltage per row', async () => {
    const seq = fakeSequence({ measure })
    const backend = installFakeBackend(seq.routes)
    render()
    await waitFor(() => expect(controls?.canRun).toBe(true))
    expect(controls!.totalPoints).toBe(3)

    act(() => controls!.onRun())
    await runAnyway()
    await waitFor(() => expect(seq.bodies).toHaveLength(1))
    const step = seq.bodies[0].steps[0]
    expect(step.test).toBe('supply-cw')
    expect(step.points.map((p) => p.supply_v)).toEqual([3.24, 3.6, 3.96])
    expect(step.supply).toEqual({ settle_ms: 500, max_v: 5, nominal_v: 3.6 })

    await waitFor(() => expect(supplyCwPageSnapshot.automation?.results).toHaveLength(3), { timeout: 8000 })
    await waitFor(() => expect(controls?.running).toBe(false), { timeout: 8000 })
    expect(rigTrace(backend.calls)).toEqual([])
    const rows = [...document.querySelectorAll('table tbody tr')]
    expect(rows.map((r) => r.children[1].textContent)).toEqual(['3.24', '3.60', '3.96'])
  }, 15000)

  it('holds Run while a voltage is above the DC supply limit', async () => {
    supplyCwPageSnapshot.automation!.supply = { nominalV: '4.8', percent: '10', supplySettleMs: 500 }
    installFakeBackend(fakeSequence({ measure }).routes)
    render()
    await waitFor(() => expect(controls).not.toBeNull())
    expect(controls!.canRun).toBe(false)
    expect(document.body.textContent).toContain('above the 5 V DC supply limit (Settings)')
  })
})
