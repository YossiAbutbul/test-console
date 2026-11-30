// @vitest-environment happy-dom
/**
 * Store as VNA / PCB overwrites a preset on the servo: it asks first, naming
 * the old and new angle, and says when it is done. Nothing moves the servo
 * here: the fake backend answers, and Store only records a position.
 */
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeBackend } from '../../testing/fakeBackend'
import { renderWithApp } from '../../testing/renderWithApp'
import { SwitchPage } from './SwitchPage'

const servoUp = {
  connected: true, port: 'COM7', idn: 'SERVO', last_angle: 92, last_command: '92',
  last_response: 'OK', baud: 9600, error: null,
}

describe('Switch page: Store as preset', () => {
  let backend: ReturnType<typeof installFakeBackend>
  const saves = () => backend.calls.filter((c) => c.method === 'POST' && c.path === '/servo/save').map((c) => c.body)

  beforeEach(() => {
    // The VNA preset was last stored at 88 degrees from this console.
    const stored = new Map<string, string>([['servo-preset-angles-v1', JSON.stringify({ VNA: 88 })]])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => { stored.set(k, v) },
      removeItem: (k: string) => { stored.delete(k) },
    })
    backend = installFakeBackend({
      'GET /servo/status': () => servoUp,
      'GET /servo/discover': () => ({ candidates: ['COM7'] }),
      'POST /servo/save': () => servoUp,
    })
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  const render = async () => {
    renderWithApp(<SwitchPage protocol="LoRa" active />)
    const key = await screen.findByRole('button', { name: 'Store as VNA' })
    await waitFor(() => expect((key as HTMLButtonElement).disabled).toBe(false))
    return key
  }

  it('asks, with the old and new angle, before storing; Cancel stores nothing', async () => {
    const key = await render()
    act(() => key.click())
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Store as VNA?')
    expect(dialog.textContent).toContain('88°')
    expect(dialog.textContent).toContain('92°')

    act(() => screen.getByRole('button', { name: 'Cancel' }).click())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saves()).toEqual([])
  })

  it('stores on confirm and says so', async () => {
    const key = await render()
    act(() => key.click())
    const dialog = await screen.findByRole('dialog')
    const confirm = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Store as VNA')!
    act(() => confirm.click())
    await waitFor(() => expect(saves()).toEqual([{ target: 'VNA' }]))
    await screen.findByText('Stored the VNA preset at 92°')
  })
})
