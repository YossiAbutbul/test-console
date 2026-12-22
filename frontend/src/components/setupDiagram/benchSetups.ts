/**
 * How the bench is cabled, as data: the parts on it, where each sits in the
 * drawing, the cables between them, and which page uses which part.
 *
 * Load Pull's setup used to be a PNG, the only picture of the rig in the app.
 * It could not say which parts a given test leaves idle, did not follow the
 * theme, and every other test had nothing at all. Drawn from this file,
 * a page's setup is the shared drawing with what that page does not use
 * faded, so all the drawings agree about the rig.
 *
 * Load Pull follows its old drawing (coupler before the trombone, power read
 * on the coupler's tap). Main and BLE are as the bench is cabled for most
 * tests: DUT -> attenuator -> power sensor or spectrum analyzer, no coupler;
 * BLE from the DUT's other output. A changed bench is a change here: the
 * drawing and the checklist beside it both come from it.
 *
 * Coordinates are viewBox units; one drawing is scaled as a whole.
 */

export type PartKind =
  | 'dut' | 'dc' | 'sensor' | 'spectrum' | 'vna' | 'switch'
  | 'coupler' | 'trombone' | 'attenuator' | 'siggen' | 'cable' | 'term'

/** Which edge of the body a port sits on, and how far along it (px). */
export interface PortDef { side: 'l' | 'r' | 't' | 'b'; at: number; label?: string }

export interface PartDef {
  id: string
  kind: PartKind
  name: string
  model: string
  x: number
  y: number
  /** Name and model above the body rather than below: for a part whose
   *  cable leaves from its bottom edge. */
  labelAbove?: boolean
  ports: Record<string, PortDef>
}

export type WireKind = 'rf' | 'dc'

export interface WireDef {
  id: string
  kind: WireKind
  from: [part: string, port: string]
  to: [part: string, port: string]
  /** Where a side-to-side cable turns (x), or a top/bottom one (y). */
  mid?: number
}

/** A step of the cabling checklist: the words, given which parts are in
 *  use on this page, and the cable it lights when pointed at. A step whose
 *  text comes back null is left out (a part the page does not use). */
export interface StepDef {
  wires: string[]
  text: (on: (part: string) => boolean) => string | null
}

export type BenchSetupId = 'main' | 'ble' | 'load-pull' | 'path-loss'

export interface BenchSetup {
  id: BenchSetupId
  name: string
  /** One line under the drawing: what sets this setup apart. */
  note: string
  viewBox: { w: number; h: number }
  parts: PartDef[]
  wires: WireDef[]
  /** A junction drawn where one port feeds either of two parts: only one
   *  is cabled at a time, the one chosen at Run. */
  fork?: { x: number; y: number; between: [string, string] }
  steps: StepDef[]
}

/** The frame every setup is drawn in, centred: the largest setup's size. */
export const FRAME = { w: 1000, h: 610 }

// ---------------------------------------------------------------- parts

/** Size of each kind's body, so ports and labels can be placed off it. */
export const BODY: Record<PartKind, { w: number; h: number }> = {
  vna: { w: 168, h: 92 },
  spectrum: { w: 168, h: 92 },
  dc: { w: 168, h: 92 },
  siggen: { w: 168, h: 92 },
  attenuator: { w: 168, h: 72 },
  sensor: { w: 120, h: 56 },
  dut: { w: 156, h: 76 },
  switch: { w: 132, h: 84 },
  coupler: { w: 120, h: 52 },
  trombone: { w: 210, h: 60 },
  cable: { w: 150, h: 52 },
  term: { w: 44, h: 22 },
}

const dut = (x: number, y: number): PartDef => ({
  id: 'dut', kind: 'dut', name: 'Device under test', model: 'LoRa / LTE meter', x, y, labelAbove: true,
  ports: {
    rf: { side: 'r', at: 26, label: 'RF' },
    ble: { side: 'r', at: 54, label: 'BLE' },
    dc: { side: 'b', at: 78, label: 'DC' },
  },
})

const dc = (x: number, y: number): PartDef => ({
  id: 'dc', kind: 'dc', name: 'DC analyzer', model: 'N6705B · ch 3', x, y,
  ports: { out: { side: 't', at: 84 } },
})

const sensor = (x: number, y: number, side: PortDef['side'] = 'b'): PartDef => ({
  id: 'sensor', kind: 'sensor', name: 'Power sensor', model: 'Mini-Circuits', x, y, labelAbove: side === 'b',
  ports: { in: side === 'b' ? { side: 'b', at: 60 } : { side, at: 28 } },
})

const spectrum = (x: number, y: number, side: PortDef['side'] = 'b'): PartDef => ({
  id: 'spectrum', kind: 'spectrum', name: 'Spectrum analyzer', model: 'R&S FSC3', x, y, labelAbove: side === 'b',
  ports: { in: side === 'b' ? { side: 'b', at: 84 } : { side, at: 46 } },
})

const coupler = (x: number, y: number): PartDef => ({
  id: 'coupler', kind: 'coupler', name: 'Bi-dir coupler', model: 'passive', x, y,
  ports: {
    in: { side: 'l', at: 26, label: 'IN' },
    out: { side: 'r', at: 26, label: 'OUT' },
    // Bi-directional: two coupled ports, tagged CPL IN and CPL OUT on the
    // part. Power is read on CPL IN; CPL OUT is terminated in 50 ohm.
    cpl: { side: 't', at: 20, label: 'CPL IN' },
    rev: { side: 't', at: 100, label: 'CPL OUT' },
  },
})

/** Main and BLE differ only in which DUT output feeds the attenuator. */
function mainLike(id: 'main' | 'ble'): BenchSetup {
  const port = id === 'ble' ? 'ble' : 'rf'
  return {
    id,
    name: id === 'ble' ? 'BLE' : 'Main',
    note: id === 'ble'
      ? "As Main, from the DUT's BLE output."
      : "LoRa and LTE, from the DUT's main RF output.",
    viewBox: { w: 760, h: 452 },
    parts: [
      dut(40, 180),
      {
        // Whatever pad is on the bench: ~20 dB is usual, not a fixed part.
        // Its loss is what the path-loss table corrects for.
        id: 'att', kind: 'attenuator', name: 'Attenuator', model: '~20 dB typical',
        x: 290, y: 170,
        ports: { in: { side: 'l', at: 36 }, out: { side: 'r', at: 36 } },
      },
      spectrum(570, 70, 'l'),
      sensor(590, 282, 'l'),
      dc(34, 318),
    ],
    wires: [
      { id: 'dut-att', kind: 'rf', from: ['dut', port], to: ['att', 'in'], mid: 243 },
      { id: 'att-sensor', kind: 'rf', from: ['att', 'out'], to: ['sensor', 'in'], mid: 514 },
      { id: 'att-spectrum', kind: 'rf', from: ['att', 'out'], to: ['spectrum', 'in'], mid: 514 },
      { id: 'dc-dut', kind: 'dc', from: ['dc', 'out'], to: ['dut', 'dc'] },
    ],
    fork: { x: 514, y: 206, between: ['sensor', 'spectrum'] },
    steps: [
      {
        wires: ['dut-att'],
        text: () => id === 'ble'
          ? 'DUT BLE → Attenuator'
          : 'DUT RF → Attenuator',
      },
      measureStep('Attenuator', ['att-sensor', 'att-spectrum']),
      { wires: ['dc-dut'], text: () => 'DC analyzer ch 3 → DUT DC' },
    ],
  }
}

/** The cable into whichever of the two reads power on this page: the
 *  coupler's tap on Load Pull, the attenuator's far end on Main and BLE. */
function measureStep(from: string, wires: string[]): StepDef {
  return {
    wires,
    text: (on) => {
      const s = on('sensor'), a = on('spectrum')
      if (s && a) return `${from} → Sensor or analyzer`
      if (s) return `${from} → Power sensor`
      if (a) return `${from} → Spectrum analyzer`
      return null
    },
  }
}

const LOAD_PULL: BenchSetup = {
  id: 'load-pull',
  name: 'Load Pull',
  note: 'Switch on VNA measures the load; on PCB the DUT transmits.',
  viewBox: { w: 1000, h: 606 },
  parts: [
    {
      id: 'vna', kind: 'vna', name: 'Network analyzer', model: 'E5061B', x: 40, y: 150,
      ports: { p1: { side: 'r', at: 46, label: 'PORT 1' } },
    },
    dut(46, 346),
    dc(40, 462),
    {
      id: 'switch', kind: 'switch', name: 'RF switch', model: 'Arduino servo', x: 300, y: 240,
      ports: {
        vna: { side: 'l', at: 22, label: 'VNA' },
        pcb: { side: 'l', at: 62, label: 'PCB' },
        out: { side: 'r', at: 42 },
      },
    },
    coupler(500, 256),
    sensor(420, 112),
    spectrum(600, 80),
    {
      // Drawn as a cap with its value on it, no name under it: a label
      // there sat on the coupler's port tags.
      id: 'term', kind: 'term', name: '50 Ω load', model: 'termination', x: 640, y: 204,
      ports: { in: { side: 'l', at: 11 } },
    },
    {
      id: 'trombone', kind: 'trombone', name: 'RF trombone', model: 'Arcus DMX-J-SA', x: 690, y: 252,
      ports: { in: { side: 'l', at: 30 }, out: { side: 'b', at: 190 } },
    },
    {
      id: 'att', kind: 'attenuator', name: 'Configurable attenuator', model: '50PA-847 · set by hand',
      x: 796, y: 380,
      ports: { in: { side: 't', at: 84 } },
    },
  ],
  wires: [
    { id: 'vna-switch', kind: 'rf', from: ['vna', 'p1'], to: ['switch', 'vna'], mid: 254 },
    { id: 'dut-switch', kind: 'rf', from: ['dut', 'rf'], to: ['switch', 'pcb'], mid: 270 },
    { id: 'switch-coupler', kind: 'rf', from: ['switch', 'out'], to: ['coupler', 'in'] },
    { id: 'coupler-trombone', kind: 'rf', from: ['coupler', 'out'], to: ['trombone', 'in'] },
    { id: 'trombone-att', kind: 'rf', from: ['trombone', 'out'], to: ['att', 'in'] },
    { id: 'tap-sensor', kind: 'rf', from: ['coupler', 'cpl'], to: ['sensor', 'in'], mid: 190 },
    { id: 'tap-spectrum', kind: 'rf', from: ['coupler', 'cpl'], to: ['spectrum', 'in'], mid: 190 },
    { id: 'cpl-term', kind: 'rf', from: ['coupler', 'rev'], to: ['term', 'in'] },
    { id: 'dc-dut', kind: 'dc', from: ['dc', 'out'], to: ['dut', 'dc'] },
  ],
  fork: { x: 520, y: 190, between: ['sensor', 'spectrum'] },
  steps: [
    { wires: ['vna-switch'], text: () => 'VNA port 1 → Switch VNA' },
    { wires: ['dut-switch'], text: () => 'DUT RF → Switch PCB' },
    { wires: ['switch-coupler'], text: () => 'Switch → Coupler IN' },
    { wires: ['coupler-trombone'], text: () => 'Coupler OUT → Trombone' },
    { wires: ['trombone-att'], text: () => 'Trombone → Attenuator' },
    measureStep('Coupler CPL IN', ['tap-sensor', 'tap-spectrum']),
    { wires: ['cpl-term'], text: () => 'Coupler CPL OUT → 50 Ω' },
    { wires: ['dc-dut'], text: () => 'DC analyzer ch 3 → DUT DC' },
  ],
}

const PATH_LOSS: BenchSetup = {
  id: 'path-loss',
  name: 'Bench check',
  note: "The drop at the sensor is the cable's loss.",
  viewBox: { w: 720, h: 210 },
  parts: [
    {
      id: 'siggen', kind: 'siggen', name: 'Signal generator', model: 'R&S SML03', x: 40, y: 50,
      ports: { out: { side: 'r', at: 46, label: 'RF' } },
    },
    {
      id: 'cable', kind: 'cable', name: 'Cable or attenuator', model: 'under test', x: 290, y: 70,
      ports: { in: { side: 'l', at: 26 }, out: { side: 'r', at: 26 } },
    },
    sensor(560, 68, 'l'),
  ],
  wires: [
    { id: 'sg-cable', kind: 'rf', from: ['siggen', 'out'], to: ['cable', 'in'] },
    { id: 'cable-sensor', kind: 'rf', from: ['cable', 'out'], to: ['sensor', 'in'] },
  ],
  steps: [
    { wires: ['sg-cable'], text: () => 'Generator RF → Cable under test' },
    { wires: ['cable-sensor'], text: () => 'Cable → Power sensor' },
  ],
}

export const BENCH_SETUPS: Record<BenchSetupId, BenchSetup> = {
  main: mainLike('main'),
  ble: mainLike('ble'),
  'load-pull': LOAD_PULL,
  'path-loss': PATH_LOSS,
}

/** Parts with no instrument behind them: always in the path when cabled. */
const PASSIVE = new Set<PartKind>(['coupler', 'attenuator', 'cable', 'dut', 'term'])

// ---------------------------------------------------------------- pages

export interface PageSetup {
  /** The setups this page can show; the first is the one it opens on. */
  setups: BenchSetupId[]
  /** The instruments this page reads or drives. Everything else on the
   *  drawing is faded: cabled, but idle for this page. */
  uses: string[] | 'all'
}

/** Every TX test that reads power, from either instrument, and the DUT's
 *  supply. Which of the two is picked at Run, so both stay lit. */
const POWER = ['sensor', 'spectrum', 'dc']

const PAGES: Record<string, PageSetup> = {
  // LoRa
  power: { setups: ['main'], uses: POWER },
  modulated: { setups: ['main'], uses: POWER },
  'lora-obw': { setups: ['main'], uses: ['spectrum', 'dc'] },
  'freq-accuracy': { setups: ['main'], uses: ['spectrum', 'dc'] },
  'supply-cw': { setups: ['main'], uses: POWER },
  'power-sweep': { setups: ['main'], uses: POWER },
  'cw-debug': { setups: ['main'], uses: POWER },
  'load-pull': { setups: ['load-pull'], uses: 'all' },
  // LTE
  'lte-cw': { setups: ['main'], uses: POWER },
  'lte-modulated': { setups: ['main'], uses: POWER },
  'lte-freq-accuracy': { setups: ['main'], uses: ['spectrum', 'dc'] },
  'lte-obw': { setups: ['main'], uses: ['spectrum', 'dc'] },
  'lte-supply-cw': { setups: ['main'], uses: POWER },
  'lte-load-pull': { setups: ['load-pull'], uses: 'all' },
  // BLE
  'ble-cw': { setups: ['ble'], uses: POWER },
  'ble-modulated': { setups: ['ble'], uses: POWER },
  'ble-obw': { setups: ['ble'], uses: ['spectrum', 'dc'] },
  'ble-supply-cw': { setups: ['ble'], uses: POWER },
  // A sequence moves between the two; it opens on Main. Load Pull is not a
  // sequence step, so its setup is not one of a sequence's.
  'full-run': { setups: ['main', 'ble'], uses: POWER },
  // Components: the one instrument, where it sits on the bench.
  trombone: { setups: ['load-pull'], uses: ['trombone', 'vna', 'switch'] },
  switch: { setups: ['load-pull'], uses: ['switch'] },
  'network-analyzer': { setups: ['load-pull'], uses: ['vna', 'switch', 'trombone'] },
  'dc-analyzer': { setups: ['main'], uses: ['dc'] },
  spectrum: { setups: ['main'], uses: ['spectrum'] },
  'power-meter': { setups: ['main', 'path-loss'], uses: ['sensor', 'siggen'] },
  'signal-generator': { setups: ['path-loss'], uses: ['siggen', 'sensor'] },
}

/** The setup a page shows, or null for a page with no cabling of its own
 *  (Reports). */
export function pageSetup(pageId: string): PageSetup | null {
  return PAGES[pageId] ?? null
}

/** Whether a part is lit on this page: in use, or passive. */
export function partOn(page: PageSetup, part: PartDef): boolean {
  return page.uses === 'all' || PASSIVE.has(part.kind) || page.uses.includes(part.id)
}

/**
 * The setup as cabled for this page: the power sensor and the spectrum
 * analyzer take the same cable, so the one the page does not measure with is
 * not on the bench and is left out of the drawing, not faded. `power` is the
 * page's "Measure power from" choice; null (not known yet) keeps both, with
 * the "or" between them.
 */
export function benchView(setup: BenchSetup, page: PageSetup, power: 'sensor' | 'spectrum' | null): BenchSetup {
  if (!setup.fork) return setup
  const [a, b] = setup.fork.between
  const part = (id: string) => setup.parts.find((p) => p.id === id)!
  const used = [a, b].filter((id) => partOn(page, part(id)))
  // A choice the page cannot make (OBW reads the analyzer only) is ignored.
  const keep = power && used.includes(power) ? [power] : used
  const hide = new Set([a, b].filter((id) => !keep.includes(id)))
  if (hide.size === 0) return setup
  // The one left moves onto the line of its cable, so the run to it is
  // straight rather than bending to where the pair was drawn side by side.
  const fork = setup.fork
  const line = (p: PartDef): PartDef => {
    if (keep.length !== 1 || p.id !== keep[0]) return p
    const port = Object.values(p.ports)[0]
    return port.side === 'l' || port.side === 'r'
      ? { ...p, y: fork.y - port.at }
      : { ...p, x: fork.x - port.at }
  }
  return {
    ...setup,
    parts: setup.parts.filter((p) => !hide.has(p.id)).map(line),
    wires: setup.wires.filter((w) => !hide.has(w.from[0]) && !hide.has(w.to[0])),
    fork: undefined,
  }
}

// ---------------------------------------------------------------- geometry

export interface Pt { x: number; y: number }

export function portPoint(part: PartDef, port: string): Pt & { side: PortDef['side'] } {
  const p = part.ports[port]
  const { w, h } = BODY[part.kind]
  switch (p.side) {
    case 'l': return { x: part.x, y: part.y + p.at, side: 'l' }
    case 'r': return { x: part.x + w, y: part.y + p.at, side: 'r' }
    case 't': return { x: part.x + p.at, y: part.y, side: 't' }
    case 'b': return { x: part.x + p.at, y: part.y + h, side: 'b' }
  }
}

/**
 * The corners a cable makes from one port to another: square turns, as a
 * bench drawing has them. Side ports leave sideways and turn at `mid` (x);
 * top and bottom ports leave vertically and turn at `mid` (y). A cable from
 * a vertical port to a side port makes one turn.
 */
export function route(a: Pt & { side: string }, b: Pt & { side: string }, mid?: number): Pt[] {
  const vA = a.side === 't' || a.side === 'b'
  const vB = b.side === 't' || b.side === 'b'
  if (a.x === b.x || a.y === b.y) {
    if (!vA && a.y === b.y) return [a, b]
    if (vA && a.x === b.x) return [a, b]
  }
  if (!vA && !vB) {
    const m = mid ?? (a.x + b.x) / 2
    return [a, { x: m, y: a.y }, { x: m, y: b.y }, b]
  }
  if (vA && vB) {
    const m = mid ?? (a.y + b.y) / 2
    return [a, { x: a.x, y: m }, { x: b.x, y: m }, b]
  }
  return vA ? [a, { x: a.x, y: b.y }, b] : [a, { x: b.x, y: a.y }, b]
}

/** A polyline as a path with its corners rounded to `r` (less where a leg
 *  is too short to take it). */
export function roundedPath(pts: Pt[], r = 12): string {
  if (pts.length < 2) return ''
  let d = `M${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], c = pts[i], n = pts[i + 1]
    const l1 = Math.hypot(c.x - p.x, c.y - p.y)
    const l2 = Math.hypot(n.x - c.x, n.y - c.y)
    const k = Math.min(r, l1 / 2, l2 / 2)
    const ax = c.x - ((c.x - p.x) / (l1 || 1)) * k
    const ay = c.y - ((c.y - p.y) / (l1 || 1)) * k
    const bx = c.x + ((n.x - c.x) / (l2 || 1)) * k
    const by = c.y + ((n.y - c.y) / (l2 || 1)) * k
    d += ` L${ax} ${ay} Q${c.x} ${c.y} ${bx} ${by}`
  }
  const last = pts[pts.length - 1]
  return `${d} L${last.x} ${last.y}`
}
