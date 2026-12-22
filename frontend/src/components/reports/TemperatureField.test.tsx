// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { TemperatureField } from './TemperatureField'
import { parseTemperature } from './temperature'

function Harness({ initial = '25' }: { initial?: string }) {
  const [v, setV] = useState(initial)
  return <><TemperatureField value={v} onChange={setV} /><output data-testid="v">{v}</output></>
}

describe('parseTemperature', () => {
  it.each([
    ['25', 25], ['-20', -20], ['+70', 70], [' 45.5 ', 45.5], ['70 °C', 70], ['-5,5', -5.5],
  ])('%s is %s °C', (text, n) => expect(parseTemperature(text)).toBe(n))

  it.each(['', 'hot', '500'])('"%s" is none', (text) => expect(parseTemperature(text)).toBeNull())
})

describe('TemperatureField', () => {
  afterEach(cleanup)

  it('offers the three presets and Custom', () => {
    render(<Harness />)
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Temperature' }))
    const options = screen.getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['-20 °C', '+25 °C', '+70 °C', 'Custom…'])
  })

  it('takes a preset, and Custom clears the field for typing', () => {
    render(<Harness />)
    const input = screen.getByRole('combobox', { name: 'Temperature' })
    fireEvent.mouseDown(input)
    fireEvent.click(screen.getByText('-20 °C'))
    expect(screen.getByTestId('v').textContent).toBe('-20')
    fireEvent.mouseDown(input)
    fireEvent.click(screen.getByText('Custom…'))
    expect(screen.getByTestId('v').textContent).toBe('')
    fireEvent.change(input, { target: { value: '45' } })
    expect(screen.getByTestId('v').textContent).toBe('45')
  })

  it('flags a value that is not a temperature', () => {
    render(<Harness initial="hot" />)
    expect(screen.getByText('a number of °C, -100 to 200')).toBeTruthy()
  })
})
