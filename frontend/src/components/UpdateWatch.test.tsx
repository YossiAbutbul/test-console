// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { appUpdateApi, type UpdateCheck } from '../api/appUpdate'
import { NotifyProvider } from '../context/NotifyContext'
import { ThemeModeProvider } from '../context/ThemeModeContext'
import { UpdateWatch } from './UpdateWatch'

const info = (patch: Partial<UpdateCheck>): UpdateCheck => ({
  current: '1.11.0', latest: '1.12.0', newer: true, release_url: 'https://example.invalid',
  notes: '', published_at: null, can_install: true, reason: null, ...patch,
})

async function start() {
  vi.useFakeTimers()
  render(<ThemeModeProvider><NotifyProvider><UpdateWatch /></NotifyProvider></ThemeModeProvider>)
  // Past the start-up delay, then let the check's promise settle.
  await act(async () => { await vi.advanceTimersByTimeAsync(9000) })
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('UpdateWatch', () => {
  it('offers a newer release this copy can install, with a key to install it', async () => {
    vi.spyOn(appUpdateApi, 'check').mockResolvedValue(info({}))
    const install = vi.spyOn(appUpdateApi, 'install').mockResolvedValue({ version: '1.12.0', restart: true })
    await start()
    expect(screen.getByText('Update available')).toBeTruthy()
    expect(install).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Install 1.12.0' })) })
    expect(install).toHaveBeenCalledOnce()
    expect(screen.getByText(/Installing 1\.12\.0/)).toBeTruthy()
  })

  it('says nothing when there is nothing to install here', async () => {
    const check = vi.spyOn(appUpdateApi, 'check')
    check.mockResolvedValueOnce(info({ newer: false }))
    await start()
    expect(screen.queryByText('Update available')).toBeNull()
  })

  it('says nothing for a copy that cannot update itself, or when GitHub does not answer', async () => {
    vi.spyOn(appUpdateApi, 'check').mockResolvedValueOnce(info({ can_install: false, reason: 'from source' }))
    await start()
    expect(screen.queryByText('Update available')).toBeNull()
    vi.useRealTimers()
    vi.spyOn(appUpdateApi, 'check').mockRejectedValueOnce(new Error('offline'))
    await start()
    expect(screen.queryByText('Update available')).toBeNull()
  })

  it('keeps a Try again key when the install is refused (a run in progress)', async () => {
    vi.spyOn(appUpdateApi, 'check').mockResolvedValue(info({}))
    vi.spyOn(appUpdateApi, 'install').mockRejectedValueOnce(new Error('Test Sequence is running. Stop it before updating.'))
    await start()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Install 1.12.0' })) })
    expect(screen.getByText(/Stop it before updating/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})

describe('UpdateWatch on a source checkout started by hand', () => {
  it('says the pull is done and the backend needs a restart, and does not wait to reload', async () => {
    vi.spyOn(appUpdateApi, 'check').mockResolvedValue(info({}))
    vi.spyOn(appUpdateApi, 'install').mockResolvedValue({ version: '1.12.0', restart: false })
    await start()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Install 1.12.0' })) })
    expect(screen.getByText(/Restart the backend to use it/)).toBeTruthy()
  })
})
