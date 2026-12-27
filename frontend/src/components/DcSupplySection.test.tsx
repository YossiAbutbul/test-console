// @vitest-environment happy-dom
/**
 * The sidebar's DC supply voltage while the supply is on: a change goes to the
 * analyzer on Enter or the field's Apply key, never on leaving the field, and
 * leaving with a change unapplied puts the applied value back and says so.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { command, installFakeBackend } from '../testing/fakeBackend'
import { renderWithApp } from '../testing/renderWithApp'
import { DcSupplySection } from './Sidebar'

describe('DC supply voltage', () => {
  let backend: ReturnType<typeof installFakeBackend>
  const supply = () => backend.calls
    .filter((c) => c.method === 'POST' && c.path === '/instruments/dc-analyzer/supply')
    .map((c) => c.body as { enabled: boolean; voltage_v: number })

  beforeEach(() => {
    backend = installFakeBackend({
      'POST /instruments/dc-analyzer/supply': () => ({ ...command(), enabled: true }),
    })
  })
  // The applied voltage is kept in storage: left there, the next test
  // switched on at the last one's 4.2 V.
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

  /** Rendered, with the analyzer up and the supply switched on at 3.6 V. */
  const renderOn = async () => {
    renderWithApp(<DcSupplySection />)
    const key = await screen.findByRole('button', { name: 'Off' })
    act(() => key.click())
    await waitFor(() => expect(supply()).toEqual([{ enabled: true, voltage_v: 3.6, channel: null }]))
    await waitFor(() => expect((screen.getByLabelText('DC supply voltage') as HTMLInputElement).disabled).toBe(false))
    return screen.getByLabelText('DC supply voltage') as HTMLInputElement
  }

  it('does not apply on blur while on: it reverts, with a hint', async () => {
    const field = await renderOn()
    act(() => { field.focus(); fireEvent.focus(field) })
    fireEvent.change(field, { target: { value: '4.2' } })
    expect(screen.getByRole('status').textContent).toBe('Enter to apply')
    fireEvent.blur(field)

    expect(field.value).toBe('3.6')
    expect(screen.getByRole('status').textContent).toBe('Not applied, kept 3.6 V')
    // Nothing more went to the analyzer than the switch-on.
    await new Promise((r) => setTimeout(r, 50))
    expect(supply()).toHaveLength(1)
  })

  it('applies on Enter while on', async () => {
    const field = await renderOn()
    act(() => { field.focus(); fireEvent.focus(field) })
    fireEvent.change(field, { target: { value: '4.2' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(supply().at(-1)).toEqual({ enabled: true, voltage_v: 4.2, channel: null }))
    expect(supply()).toHaveLength(2)
  })

  it('applies from the Apply key, and still refuses more than the DUT limit', async () => {
    const field = await renderOn()
    act(() => { field.focus(); fireEvent.focus(field) })
    fireEvent.change(field, { target: { value: '3.3' } })
    act(() => screen.getByRole('button', { name: 'Apply voltage' }).click())
    await waitFor(() => expect(supply().at(-1)).toEqual({ enabled: true, voltage_v: 3.3, channel: null }))

    await waitFor(() => expect(field.disabled).toBe(false))
    act(() => { field.focus(); fireEvent.focus(field) })
    fireEvent.change(field, { target: { value: '36' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('3.3')
    await new Promise((r) => setTimeout(r, 50))
    expect(supply()).toHaveLength(2)
  })

  it('takes its ceiling from the Settings limit', async () => {
    // A 12 V DUT: its limit raised in Settings.
    const stored = new Map<string, string>([['dc-supply-max-v-v1', '12']])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => { stored.set(k, v) },
      removeItem: (k: string) => { stored.delete(k) },
    })
    const field = await renderOn()
    act(() => { field.focus(); fireEvent.focus(field) })
    fireEvent.change(field, { target: { value: '9' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(supply().at(-1)).toEqual({ enabled: true, voltage_v: 9, channel: null }))
  })
})
