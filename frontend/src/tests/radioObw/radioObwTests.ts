/**
 * LTE and BLE Occupied BW: each radio's Modulated signals, judged on their
 * width (makeObwTest.ts).
 *
 * The limits a page opens with are the ATP's (its Limits sheet, test 3): the
 * 99 % bandwidth at least 500 kHz for BLE and at most 1.2 MHz for LTE Cat-M,
 * which the ATP itself marks provisional. The x dB bandwidth is reported
 * beside it, at the FCC's own x: 6 dB for BLE (15.247(a)(2)), 26 dB for LTE.
 */
import { DEFAULT_BANDS } from '../../lib/earfcn'
import { numOrNull } from '../../lib/csv'
import { num } from '../../lib/format'
import { STORAGE_KEYS } from '../../store/keys'
import { storage } from '../../store/persistent'
import {
  bleObwPageSnapshot, lteObwPageSnapshot, type RadioObwFields,
} from '../../store/radioObwStores'
import { DURATION_MAX_S } from '../ble/radio'
import { estimateRunMs, stepBudgetMs } from '../bleCw/plan'
import { DEFAULT_ROW as BLE_ROW } from '../bleCw/sweepTest'
import { bleModulatedTest, type BleModulatedRaw } from '../bleModulated/sweepTest'
import { parseObwRows } from '../loraObw/csv'
import type { ChannelUnit } from '../lte/channel'
import {
  DEFAULT_ROW as LTE_ROW, MODEM_RESTART_MS, STEP_OVERHEAD_TIMEOUT_MS, lteModulatedTest, type LteModulatedRaw,
} from '../lteModulated/sweepTest'
import { BW_OPTIONS, bandwidthFromLabel, bandwidthLabel } from '../lteModulated/signal'
import { makeObwTest, type RadioObwRaw } from './makeObwTest'

/** The analyzer's setup, the trace reads and the DUT commands, per point. */
const POINT_OVERHEAD_MS = 1500
/** The backend's own allowance for the analyzer (steps.py _OBW_ANALYZER_S). */
const ANALYZER_MS = 60_000

/** Settings from a page's snapshot, results left out, with the rows a fresh
 *  page opens on filled in: the radio's editor would open on its own page's. */
function pageRaw<Raw>(a: Record<string, unknown> | undefined, rows: unknown[]): Raw {
  const rest = structuredClone(a ?? {})
  delete rest.results
  if (!(rest.rows as unknown[] | undefined)?.length) rest.rows = rows
  return rest as Raw
}

// ---- LTE

const LTE_DEFAULTS: RadioObwFields = {
  percent: '99', obwMinKhz: '', obwMaxKhz: '1200', xdb: '26', xdbMinKhz: '', xdbMaxKhz: '',
  // 30 kHz is 2.8 % of Cat-M's 1.08 MHz (1 to 5 % is asked). The span holds
  // a 5 MHz channel, whose first six RBs sit at its edge, not its centre.
  spanKhz: '10000', rbwKhz: '30', vbwKhz: '100', holdS: '10',
}

/** The ATP's three channels: bands 12, 4 and 2. */
export const lteObwRows = (unit: ChannelUnit) =>
  [{ ...LTE_ROW, marginDb: '', earfcn: unit === 'mhz' ? '707.5,1732.5,1880' : '23095,20175,18900' }]

export interface LteObwSignal {
  earfcn: number
  band: number | null
  set_power_dbm: number
  bandwidth: number
  mcs: number
  rb_count: number
}

const lteSignalText = (r: LteObwSignal) => `${bandwidthLabel(r.bandwidth)} · MCS ${r.mcs} · ${r.rb_count} RB`

export const lteObwTest = makeObwTest(lteModulatedTest, {
  id: 'lte-obw',
  label: 'LTE Occupied BW',
  slug: 'lte-occupied-bandwidth',
  title: 'LTE occupied bandwidth',
  defaults: LTE_DEFAULTS,
  fromPage: () => {
    const unit = storage.get<ChannelUnit>(STORAGE_KEYS.lteChannelUnit, 'mhz')
    return {
      ...pageRaw<RadioObwRaw<LteModulatedRaw>>(lteObwPageSnapshot.automation, lteObwRows(unit)),
      unit, bands: storage.get<number[]>(STORAGE_KEYS.lteBands, DEFAULT_BANDS),
    }
  },
  signal: (p): LteObwSignal => ({
    earfcn: p.earfcn, band: p.band, set_power_dbm: p.pow, bandwidth: p.bandwidth, mcs: p.mcs, rb_count: p.rbCount,
  }),
  signalText: lteSignalText,
  signalColumns: ['EARFCN', 'Band', 'Freq [MHz]', 'Set [dBm]', 'BW', 'MCS', 'RBs'],
  signalCells: (r) => [r.earfcn, r.band ?? '', num(r.freq_mhz, 3), r.set_power_dbm, bandwidthLabel(r.bandwidth), r.mcs, r.rb_count],
  tableColumns: [
    { label: 'EARFCN', width: 72, cell: (r) => r.earfcn },
    { label: 'Freq', unit: 'MHz', width: 88, cell: (r) => r.freq_mhz.toFixed(1) },
    { label: 'Set', unit: 'dBm', width: 78, cell: (r) => r.set_power_dbm },
    { label: 'Signal', width: 170, cell: (r) => lteSignalText(r) },
  ],
  spanProblem: (plan, span) => {
    // The allocation starts at the channel's edge, so the whole channel has
    // to be in the span. No more is asked: at exactly the channel's width the
    // guard band (250 kHz a side at 5 MHz) is all the room its skirts get.
    const widest = Math.max(0, ...plan.map((p) => Number.parseFloat(BW_OPTIONS[p.bandwidth]?.label ?? '0')))
    return span < widest * 1e6 * 0.999
      ? `a ${widest} MHz channel needs a span of at least ${widest * 1000} kHz` : null
  },
  estimateMs: (settle, hold, plan) => plan.length * (settle + hold * 1000 + POINT_OVERHEAD_MS) + MODEM_RESTART_MS,
  stepTimeoutMs: (settle, hold) => settle + hold * 1000 + STEP_OVERHEAD_TIMEOUT_MS + ANALYZER_MS,
})

export const parseLteObwCsv = (text: string) => parseObwRows(text, (col, cols): LteObwSignal => ({
  earfcn: numOrNull(col.get(cols, 'EARFCN')) ?? 0,
  band: numOrNull(col.get(cols, 'Band')),
  set_power_dbm: numOrNull(col.get(cols, 'Set [dBm]')) ?? 0,
  bandwidth: bandwidthFromLabel(col.get(cols, 'BW') ?? '') ?? 0,
  mcs: numOrNull(col.get(cols, 'MCS')) ?? 0,
  rb_count: numOrNull(col.get(cols, 'RBs')) ?? 0,
}), ['EARFCN'])

// ---- BLE

/** Packets on the air past the settle and the hold; BLE_OBW_MARGIN_S in
 *  backend/sequence/steps.py, which sizes the transmission. */
const OBW_AIR_MARGIN_S = 8

const airS = (settleMs: number, holdS: number) =>
  Math.min(DURATION_MAX_S, Math.ceil(settleMs / 1000 + holdS) + OBW_AIR_MARGIN_S)

const BLE_DEFAULTS: RadioObwFields = {
  percent: '99', obwMinKhz: '500', obwMaxKhz: '', xdb: '6', xdbMinKhz: '', xdbMaxKhz: '',
  // Wide enough for a 2M PHY signal, 30 kHz being 1.5 to 3 % of it.
  spanKhz: '5000', rbwKhz: '30', vbwKhz: '100', holdS: '10',
}

/** The ATP's three channels. */
export const bleObwRows = (unit: 'channel' | 'mhz') =>
  [{ ...BLE_ROW, channel: unit === 'mhz' ? '2402,2446,2480' : '0,22,39' }]

export interface BleObwSignal {
  channel: number
  power_param: number
}

export const bleObwTest = makeObwTest(bleModulatedTest, {
  id: 'ble-obw',
  label: 'BLE Occupied BW',
  slug: 'ble-occupied-bandwidth',
  title: 'BLE occupied bandwidth',
  defaults: BLE_DEFAULTS,
  fromPage: () => {
    const unit = bleObwPageSnapshot.unit ?? 'channel'
    return { ...pageRaw<RadioObwRaw<BleModulatedRaw>>(bleObwPageSnapshot.automation, bleObwRows(unit)), unit }
  },
  signal: (p): BleObwSignal => ({ channel: p.channel, power_param: p.power }),
  signalText: (r) => `ch ${r.channel} · param ${r.power_param}`,
  signalColumns: ['Channel', 'Freq [MHz]', 'Power param'],
  signalCells: (r) => [r.channel, r.freq_mhz, r.power_param],
  tableColumns: [
    { label: 'Channel', width: 76, cell: (r) => r.channel },
    { label: 'Freq', unit: 'MHz', width: 88, cell: (r) => r.freq_mhz },
    { label: 'Power', unit: 'param', width: 102, cell: (r) => r.power_param },
  ],
  estimateMs: (settle, hold, plan) => estimateRunMs(plan, airS(settle, hold)),
  stepTimeoutMs: (settle, hold) => stepBudgetMs(airS(settle, hold)) + ANALYZER_MS,
  reportRows: (r) => [
    ['Data length', `${r.packets.dataLength} bytes`],
    ['Payload pattern', r.packets.payloadPattern],
    ['PHY type', r.packets.phyType],
  ],
})

export const parseBleObwCsv = (text: string) => parseObwRows(text, (col, cols): BleObwSignal => ({
  channel: numOrNull(col.get(cols, 'Channel')) ?? 0,
  power_param: numOrNull(col.get(cols, 'Power param')) ?? 0,
}), ['Channel'])
