// @vitest-environment happy-dom
/** The LTE and BLE Occupied BW pages, from Run to the judged table. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bleObwPageSnapshot, lteObwPageSnapshot } from '../../store/radioObwStores'
import { installFakeBackend, rigTrace } from '../../testing/fakeBackend'
import { fakeSequence } from '../../testing/fakeSequence'
import { runAnyway } from '../../testing/preflight'
import { renderWithApp } from '../../testing/renderWithApp'
import { PageActiveContext, ToolbarSlotContext } from '../../ui'
import { BleObwPage, LteObwPage } from './RadioObwPages'

const ANALYZER_UP = {
  'GET /instruments/status': () => ({
    power_sensor: { connected: false, idn: null }, dc_analyzer: { connected: false, idn: null },
    spectrum: { connected: true, idn: 'Rohde&Schwarz,FSC3,1,2.22' },
    network_analyzer: { connected: false, idn: null }, signal_generator: { connected: false, idn: null },
  }),
}

function page(Page: typeof LteObwPage, protocol: 'LTE' | 'BLE') {
  const actions = document.createElement('div')
  document.body.appendChild(actions)
  renderWithApp(
    <ToolbarSlotContext.Provider value={{ bar: null, title: null, actions }}>
      <PageActiveContext.Provider value><Page protocol={protocol} group="TX" active /></PageActiveContext.Provider>
    </ToolbarSlotContext.Provider>,
  )
}
const runKey = () => [...document.querySelectorAll('button')].find((b) => /^Run\b/.test(b.textContent ?? '')) as HTMLButtonElement

describe('LTE and BLE Occupied BW pages', () => {
  beforeEach(() => {
    for (const s of [lteObwPageSnapshot, bleObwPageSnapshot]) {
      for (const k of Object.keys(s)) delete (s as Record<string, unknown>)[k]
    }
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.innerHTML = '' })

  it.each([
    ['LTE', LteObwPage, 'lte-obw', lteObwPageSnapshot, 'OBW max', '1000'],
    ['BLE', BleObwPage, 'ble-obw', bleObwPageSnapshot, 'OBW min', '600'],
  ] as const)('%s: runs the points with the limits typed, and shows the judged rows', async (protocol, Page, id, snap, field, limit) => {
    const seq = fakeSequence({
      measure: (_s, p) => ({
        ...p, set_power_dbm: p.power_dbm, power_param: p.power, rbw_set_hz: p.rbw_hz, obw_hz: 1_050_000,
        xdb_hz: 1_200_000, peak_dbm: -10, note: '', ok: true, status: 0, error: null,
        verdict: p.freq_mhz === 1880 || p.freq_mhz === 2480 ? 'fail' : 'pass',
      }),
    })
    const backend = installFakeBackend({ ...seq.routes, ...ANALYZER_UP })
    page(Page, protocol)
    fireEvent.change(await screen.findByLabelText(new RegExp(`^${field}`)), { target: { value: limit } })
    // The level is not judged here, so its columns are not offered.
    expect(screen.queryByText('Tolerance')).toBeNull()
    expect(screen.queryByText('Duration')).toBeNull()
    await waitFor(() => expect(runKey().disabled).toBe(false))
    act(() => { fireEvent.click(runKey()) })
    await runAnyway()
    await waitFor(() => expect(seq.bodies).toHaveLength(1))
    const step = seq.bodies[0].steps[0]
    expect(step).toMatchObject({ test: id, uid: `run:${id}` })
    expect(step.points).toHaveLength(3)
    expect(step.points[0][field === 'OBW max' ? 'obw_max_hz' : 'obw_min_hz']).toBe(Number(limit) * 1000)
    await waitFor(() => expect((snap.automation?.results as Array<{ verdict: string }>)?.map((r) => r.verdict))
      .toEqual(['pass', 'pass', 'fail']), { timeout: 8000 })
    expect(document.querySelectorAll('table tbody tr')).toHaveLength(3)
    expect(rigTrace(backend.calls)).toEqual([])
  }, 20000)
})
