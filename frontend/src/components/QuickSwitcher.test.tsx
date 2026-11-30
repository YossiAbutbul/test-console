// @vitest-environment happy-dom
/**
 * Go to page: typing narrows the sidebar's pages, the arrows move, Enter goes
 * and closes, and the page you are on is where the highlight starts.
 */
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeBackend } from '../testing/fakeBackend'
import { renderWithApp } from '../testing/renderWithApp'
import { QuickSwitcher } from './QuickSwitcher'

describe('QuickSwitcher', () => {
  beforeEach(() => { installFakeBackend({}) })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  const open = (activeId = 'power') => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    renderWithApp(<QuickSwitcher open onClose={onClose} activeId={activeId} onSelect={onSelect} />)
    const box = screen.getByRole('combobox', { name: 'Go to page' })
    const rows = () => screen.getAllByRole('option').map((o) => o.textContent)
    return { onSelect, onClose, box, rows }
  }

  it('narrows by section and name, keeping the sidebar order', () => {
    const { box, rows } = open()
    fireEvent.change(box, { target: { value: 'cw' } })
    expect(rows().map((r) => r?.startsWith('CW'))).toEqual([true, true, true])
    // Each under its own section heading, in sidebar order.
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['LoRa', 'LTE', 'BLE'])
    fireEvent.change(box, { target: { value: 'lte cw' } })
    expect(rows()).toHaveLength(1)
  })

  it('goes to the highlighted page on Enter, and closes', () => {
    const { box, onSelect, onClose } = open()
    fireEvent.change(box, { target: { value: 'cw' } })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('lte-cw')
    expect(onClose).toHaveBeenCalled()
  })

  it('starts on the page you are on', () => {
    open('lte-cw')
    const on = screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')
    expect(on?.textContent).toContain('This page')
    expect(on?.closest('[role=group]')?.getAttribute('aria-label')).toBe('LTE')
  })

  it('says so when nothing matches', () => {
    const { box, onSelect } = open()
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(screen.getByText(/No page matches/)).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSelect).not.toHaveBeenCalled()
  })
})
