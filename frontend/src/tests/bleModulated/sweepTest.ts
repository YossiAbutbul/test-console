/**
 * The BLE Modulated sweep: BLE CW's, with modulated test packets sent in
 * place of each tone (backend/sequence/steps.py BleModulated). Plan, timing,
 * auto duration, rows and results are all BLE CW's; only the packets'
 * run-wide fields and the names are its own.
 */
import { bleCwTest, type BleCwRaw, type BleCwSettings } from '../bleCw/sweepTest'
import type { SweepTest } from '../engine/sweepTest'
import type { PlanPoint } from '../bleCw/plan'
import type { BleAutomationResultRow } from '../../store/bleCwPageStore'
import {
  bleModulatedPageSnapshot, type BlePacketFields,
} from '../../store/bleModulatedPageStore'
import { isByte, isDataLength } from '../ble/radio'

export type BleModulatedRaw = BleCwRaw & BlePacketFields

/** As typed, so a field can be shown invalid rather than coerced. */
export interface BlePackets {
  dataLength: string
  payloadPattern: string
  phyType: string
}

export type BleModulatedSettings = BleCwSettings & { packets: BlePackets }

/** The first supplied frame's (12 21 06 00 16 01 01 02 14 00). */
export const DEFAULT_PACKETS: BlePackets = { dataLength: '1', payloadPattern: '1', phyType: '2' }

const asNum = (s: string) => (s.trim() === '' ? NaN : Number(s))

/** Which packet fields are wrong, by name. */
export function packetIssues(p: BlePackets) {
  return {
    dataLength: !isDataLength(asNum(p.dataLength)),
    payloadPattern: !isByte(asNum(p.payloadPattern)),
    phyType: !isByte(asNum(p.phyType)),
  }
}

const packetsValid = (p: BlePackets) => !Object.values(packetIssues(p)).some(Boolean)

const packetsOf = (raw: BlePacketFields): BlePackets => ({
  dataLength: raw.dataLength ?? DEFAULT_PACKETS.dataLength,
  payloadPattern: raw.payloadPattern ?? DEFAULT_PACKETS.payloadPattern,
  phyType: raw.phyType ?? DEFAULT_PACKETS.phyType,
})

type ResultRow = BleAutomationResultRow

export const bleModulatedTest: SweepTest<BleModulatedRaw, BleModulatedSettings, PlanPoint, ResultRow> = {
  ...bleCwTest,
  id: 'ble-modulated',
  label: 'BLE Modulated',
  fromPage: () => {
    const a = bleModulatedPageSnapshot.automation ?? {}
    return structuredClone({
      rows: a.rows, settleMs: a.settleMs, powerSource: a.powerSource,
      toneFixedSeconds: a.toneFixedSeconds, unit: bleModulatedPageSnapshot.unit ?? 'channel',
      dataLength: a.dataLength, payloadPattern: a.payloadPattern, phyType: a.phyType,
    })
  },
  resolve: (raw) => ({ ...bleCwTest.resolve(raw), packets: packetsOf(raw) }),
  problem: (s) => {
    if (!packetsValid(s.packets)) return 'the packets need a data length of 0 to 37 and a pattern and PHY of 0 to 255'
    return bleCwTest.problem(s)
  },
  wire: (s, plan) => ({
    ...bleCwTest.wire(s, plan),
    ble_packets: {
      data_length: asNum(s.packets.dataLength),
      payload_pattern: asNum(s.packets.payloadPattern),
      phy_type: asNum(s.packets.phyType),
    },
  }),
  report: (s, rows) => {
    const base = bleCwTest.report(s, rows)
    return {
      ...base,
      test: 'ble-modulated-automation',
      title: 'BLE Modulated automation',
      settings: [
        ...(base.settings ?? []).map(([k, v]) => [k === 'Tone' ? 'Duration' : k, v] as [string, string]),
        ['Data length', `${s.packets.dataLength} bytes`],
        ['Payload pattern', s.packets.payloadPattern],
        ['PHY type', s.packets.phyType],
      ],
    }
  },
}
