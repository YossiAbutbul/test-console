// @vitest-environment happy-dom
/**
 * The preflight's path-loss question: a run at frequencies with no calibrated
 * point is asked about before it starts, with the frequencies and the default
 * figure named, and only for a run whose readings path loss corrects.
 */
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeBackend } from '../../testing/fakeBackend'
import { renderWithApp } from '../../testing/renderWithApp'
import { STORAGE_KEYS } from '../../store/keys'
import { useInstrumentsState, type InstrumentId } from '../../context/InstrumentsContext'
import { useInstrumentPreflight } from './useInstrumentPreflight'

let answer: Promise<boolean> | null = null

function Harness({ required, freqsMhz }: { required: InstrumentId[]; freqsMhz?: number[] }) {
  const preflight = useInstrumentPreflight(required)
  const { instruments } = useInstrumentsState()
  const up = required.every((id) => instruments[id].status === 'connected')
  return (
    <>
      {up && <span>rig up</span>}
      <button type="button" onClick={() => { answer = preflight.run({ freqsMhz }) }}>Go</button>
      {preflight.dialog}
    </>
  )
}

/** Pressed once the status poll has the rig up, as it has long before an
 *  operator presses Run: the preflight reads the state it last rendered. */
const press = async () => {
  await screen.findByText('rig up')
  act(() => screen.getByRole('button', { name: 'Go' }).click())
}

describe('preflight path-loss check', () => {
  beforeEach(() => {
    answer = null
    // A table calibrated at 902.3 only, with a 20 dB default. Stubbed rather
    // than written to the environment's own storage, which this runner does
    // not reliably provide.
    const stored = new Map<string, string>([
      [STORAGE_KEYS.pathLossDb, JSON.stringify(20)],
      [STORAGE_KEYS.pathLossTable, JSON.stringify([{ freqMhz: 902.3, db: 18.4 }])],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => { stored.set(k, v) },
      removeItem: (k: string) => { stored.delete(k) },
    })
    installFakeBackend()
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('names the uncalibrated frequencies and the default before the run, and Cancel stops it', async () => {
    renderWithApp(<Harness required={['power-sensor']} freqsMhz={[902.3, 927.5, 915, 915]} />)
    await press()
    const note = await screen.findByTestId('preflight-path-loss')
    // Each once, in order; the calibrated 902.3 is not among them.
    expect(note.textContent).toContain('Path loss not calibrated at 915, 927.5 MHz')
    expect(note.textContent).toContain('default 20 dB')
    expect(screen.getByText('Path loss not calibrated')).toBeTruthy()
    // Instruments are all up, so there is nothing to open.
    expect(screen.queryByRole('button', { name: 'Open instruments' })).toBeNull()

    act(() => screen.getByRole('button', { name: 'Cancel' }).click())
    await expect(answer).resolves.toBe(false)
  })

  it('Run anyway lets the run start', async () => {
    renderWithApp(<Harness required={['power-sensor']} freqsMhz={[915]} />)
    await press()
    const key = await screen.findByRole('button', { name: /run anyway/i })
    act(() => key.click())
    await expect(answer).resolves.toBe(true)
  })

  it('asks nothing when every frequency is calibrated', async () => {
    renderWithApp(<Harness required={['power-sensor']} freqsMhz={[902.3]} />)
    await press()
    await expect(answer).resolves.toBe(true)
    expect(screen.queryByTestId('preflight-path-loss')).toBeNull()
  })

  it('asks nothing of a run that applies no path loss', async () => {
    // Current only: the DC analyzer's reading is not corrected for the RF path.
    renderWithApp(<Harness required={['dc-analyzer']} freqsMhz={[915]} />)
    await press()
    await expect(answer).resolves.toBe(true)
    expect(screen.queryByTestId('preflight-path-loss')).toBeNull()
  })

  it('asks nothing when the caller gives no frequencies (a manual Send)', async () => {
    renderWithApp(<Harness required={['power-sensor']} />)
    await press()
    await waitFor(() => expect(answer).not.toBeNull())
    await expect(answer).resolves.toBe(true)
  })
})
