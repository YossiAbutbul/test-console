/**
 * The bench drawings are data; these catch the slips a drawing hides -- a
 * cable to a port that is not there, a test page with no setup, a checklist
 * step lighting a cable that does not exist.
 */
import { describe, expect, it } from 'vitest'
import { testRegistry } from '../../tests/registry'
import { BENCH_SETUPS, FRAME, benchView, pageSetup, roundedPath, route } from './benchSetups'

describe('bench setups', () => {
  it('gives every page but Reports and Compare Units a setup', () => {
    // Both read results already taken; neither is cabled to anything.
    const benchless = new Set(['reports', 'compare'])
    const missing = testRegistry.map((m) => m.id).filter((id) => !benchless.has(id) && !pageSetup(id))
    expect(missing).toEqual([])
    expect(pageSetup('reports')).toBeNull()
    expect(pageSetup('compare')).toBeNull()
  })

  it('only names parts, ports and cables that exist, inside the frame', () => {
    for (const s of Object.values(BENCH_SETUPS)) {
      const parts = new Map(s.parts.map((p) => [p.id, p]))
      for (const w of s.wires) {
        for (const [part, port] of [w.from, w.to]) {
          expect(parts.get(part)?.ports[port], `${s.id} ${w.id} ${part}.${port}`).toBeDefined()
        }
      }
      const wires = new Set(s.wires.map((w) => w.id))
      for (const step of s.steps) for (const w of step.wires) expect(wires.has(w), `${s.id} step ${w}`).toBe(true)
      expect(s.viewBox.w).toBeLessThanOrEqual(FRAME.w)
      expect(s.viewBox.h).toBeLessThanOrEqual(FRAME.h)
    }
  })

  it('names each page\'s parts on the setups it shows', () => {
    for (const m of testRegistry) {
      const page = pageSetup(m.id)
      if (!page || page.uses === 'all') continue
      const onSome = (id: string) => page.setups.some((s) => BENCH_SETUPS[s].parts.some((p) => p.id === id))
      expect(page.uses.filter((u) => !onSome(u)), m.id).toEqual([])
    }
  })

  it('leaves the tap step out for a part the page does not use', () => {
    const tap = BENCH_SETUPS.main.steps.find((s) => s.wires.includes('att-sensor'))!
    expect(tap.text((p) => p === 'spectrum')).toBe('Attenuator → Spectrum analyzer')
    expect(tap.text(() => true)).toMatch(/Sensor or analyzer/)
    expect(tap.text(() => false)).toBeNull()
  })

  it('routes with square turns and rounds them', () => {
    const pts = route({ x: 0, y: 0, side: 'r' }, { x: 100, y: 40, side: 'l' }, 50)
    expect(pts).toEqual([{ x: 0, y: 0, side: 'r' }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 40, side: 'l' }])
    expect(roundedPath(pts)).toMatch(/^M0 0 L38 0 Q50 0 50 12/)
  })

  it('draws only the instrument the page measures with', () => {
    const ids = (v: ReturnType<typeof benchView>) => v.parts.map((p) => p.id)
    const cw = pageSetup('power')!
    const spec = benchView(BENCH_SETUPS.main, cw, 'spectrum')
    expect(ids(spec)).toContain('spectrum')
    expect(ids(spec)).not.toContain('sensor')
    expect(spec.wires.some((w) => w.to[0] === 'sensor')).toBe(false)
    expect(spec.fork).toBeUndefined()
    // Not known yet: both, with the "or" between them.
    expect(benchView(BENCH_SETUPS.main, cw, null).fork).toBeDefined()
    // OBW reads the analyzer only, whatever was last chosen.
    expect(ids(benchView(BENCH_SETUPS.main, pageSetup('lora-obw')!, 'sensor'))).not.toContain('sensor')
  })
})
