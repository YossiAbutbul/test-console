/**
 * The limit profiles, resolved to the plain limits each point carries.
 *
 * The backend knows no standard (backend/obw/verdict.py): it checks whatever
 * limits a point arrives with. So the standards live here, once, and a point
 * says in `limit_label` what it was judged against.
 *
 *   FCC 15.247 (902-928 MHz)
 *     125 / 250 kHz -- a frequency-hopping channel, 15.247(a)(1)(i): its
 *     20 dB bandwidth at most 500 kHz. Below 250 kHz the system needs at
 *     least 50 hopping channels; that is a property of the system, not of
 *     one point, so it is a hint rather than a check.
 *     500 kHz -- digital modulation, 15.247(a)(2): its 6 dB bandwidth at
 *     least 500 kHz.
 *     The 99 % bandwidth is reported (2.1049), not judged.
 *   ETSI EN 300 220-1 V3.1.1, 5.6.2
 *     The 99 % bandwidth must lie entirely inside the declared operating
 *     channel, Flow..Fhigh: centred on the point, as wide as the OCW (the
 *     LoRa bandwidth unless one is typed). The channel must itself be in
 *     the operational band, so where the point is in an EN 300 220-2
 *     sub-band the edges are also held inside that; a point in none (915)
 *     is judged on its channel alone.
 *   Custom: any of the widths, minimum and/or maximum, at any x dB.
 */
import { parseLimit } from '../../lib/verdict'
import type { ObwLimitSettings } from '../../store/obwPageStore'

export const BW_KHZ = [125, 250, 500]
export const BW_500 = 2

export const DEFAULT_LIMITS: ObwLimitSettings = {
  profile: 'fcc',
  fccHopMaxKhz: '500',
  fccDtsMinKhz: '500',
  etsiOcwKhz: '',
  etsiLoMhz: '',
  etsiHiMhz: '',
  customPercent: '99',
  customObwMinKhz: '',
  customObwMaxKhz: '',
  customXdb: '20',
  customXdbMinKhz: '',
  customXdbMaxKhz: '',
}

export const PROFILE_LABEL: Record<ObwLimitSettings['profile'], string> = {
  fcc: 'FCC 15.247',
  etsi: 'ETSI EN 300 220',
  custom: 'Custom',
  none: 'None (report only)',
}

/** EN 300 220-2 sub-bands for non-specific short range devices, MHz. */
export const ETSI_SUBBANDS: Array<{ lo: number; hi: number }> = [
  { lo: 863.0, hi: 865.0 },
  { lo: 865.0, hi: 868.0 },
  { lo: 868.0, hi: 868.6 },
  { lo: 868.7, hi: 869.2 },
  { lo: 869.4, hi: 869.65 },
  { lo: 869.7, hi: 870.0 },
]

/** The sub-band a centre frequency sits in, or null. A frequency on the
 *  boundary of two belongs to the one it is above: 868.0 is in 868.0-868.6. */
export function etsiSubBand(freqMhz: number): { lo: number; hi: number } | null {
  for (let i = ETSI_SUBBANDS.length - 1; i >= 0; i--) {
    const b = ETSI_SUBBANDS[i]
    if (freqMhz >= b.lo && freqMhz < b.hi) return b
  }
  return null
}

/** The limits one point is sent with (backend ObwPoint). */
export interface PointLimits {
  percent: number
  x_db: number
  obw_min_hz: number | null
  obw_max_hz: number | null
  xdb_min_hz: number | null
  xdb_max_hz: number | null
  edge_lo_mhz: number | null
  edge_hi_mhz: number | null
  limit_label: string
}

const NONE: Omit<PointLimits, 'limit_label'> = {
  percent: 99, x_db: 20, obw_min_hz: null, obw_max_hz: null, xdb_min_hz: null, xdb_max_hz: null,
  edge_lo_mhz: null, edge_hi_mhz: null,
}

const khzToHz = (raw: string): number | null => {
  const v = parseLimit(raw)
  return v == null ? null : v * 1000
}

const g = (n: number) => String(parseFloat(n.toPrecision(6)))

/** The operating channel width a point is judged on, Hz: as typed, or the
 *  LoRa bandwidth. */
export function etsiOcwHz(l: ObwLimitSettings, bw: number): number {
  return khzToHz(l.etsiOcwKhz) ?? BW_KHZ[bw] * 1000
}

/** A field holding something other than blank or a non-negative number. */
const badKhz = (raw: string) => raw.trim() !== '' && (parseLimit(raw) == null || parseLimit(raw)! < 0)

/** Why these limits cannot be applied, or null. Point-specific problems
 *  (a frequency in no ETSI sub-band) are `pointProblem`'s. */
export function limitsProblem(l: ObwLimitSettings): string | null {
  switch (l.profile) {
    case 'fcc':
      if ([l.fccHopMaxKhz, l.fccDtsMinKhz].some(badKhz)) return 'an FCC limit is not a number of kHz'
      return null
    case 'etsi': {
      if (l.etsiOcwKhz.trim() !== '' && !(parseLimit(l.etsiOcwKhz)! > 0)) {
        return 'the operating channel width must be a positive number of kHz'
      }
      const lo = l.etsiLoMhz.trim(), hi = l.etsiHiMhz.trim()
      if ((lo === '') !== (hi === '')) return 'give both ETSI sub-band edges, or neither'
      if (lo !== '') {
        const a = parseLimit(lo), b = parseLimit(hi)
        if (a == null || b == null || a <= 0 || b <= a) return 'the ETSI sub-band edges must be low < high, in MHz'
      }
      return null
    }
    case 'custom': {
      const p = parseLimit(l.customPercent)
      if (p == null || p <= 0 || p >= 100) return 'the OBW percentage must be between 0 and 100'
      const x = parseLimit(l.customXdb)
      if (x == null || x <= 0) return 'x dB must be a positive number'
      const fields = [l.customObwMinKhz, l.customObwMaxKhz, l.customXdbMinKhz, l.customXdbMaxKhz]
      if (fields.some(badKhz)) return 'a custom limit is not a number of kHz'
      const pairs: Array<[string, string]> = [[l.customObwMinKhz, l.customObwMaxKhz], [l.customXdbMinKhz, l.customXdbMaxKhz]]
      if (pairs.some(([a, b]) => parseLimit(a) != null && parseLimit(b) != null && parseLimit(a)! > parseLimit(b)!)) {
        return 'a custom minimum is above its maximum'
      }
      return null
    }
    default:
      return null
  }
}

/** Why one point cannot be judged by these limits, or null. */
export function pointProblem(l: ObwLimitSettings, freqMhz: number): string | null {
  if (l.profile === 'etsi' && l.etsiLoMhz.trim() !== '') {
    const lo = parseLimit(l.etsiLoMhz)!, hi = parseLimit(l.etsiHiMhz)!
    if (freqMhz < lo || freqMhz > hi) return `${g(freqMhz)} MHz is outside the typed sub-band ${g(lo)} to ${g(hi)} MHz`
  }
  return null
}

/** The limits for a point at `freqMhz` and LoRa bandwidth code `bw`.
 *  Call only once `limitsProblem` and `pointProblem` are clear. */
export function resolveLimits(l: ObwLimitSettings, freqMhz: number, bw: number): PointLimits {
  switch (l.profile) {
    case 'fcc': {
      if (bw === BW_500) {
        const min = khzToHz(l.fccDtsMinKhz)
        return {
          ...NONE, x_db: 6, xdb_min_hz: min,
          limit_label: min == null ? 'FCC 15.247(a)(2)' : `FCC 15.247(a)(2) · 6 dB BW ≥ ${g(min / 1000)} kHz`,
        }
      }
      const max = khzToHz(l.fccHopMaxKhz)
      return {
        ...NONE, x_db: 20, xdb_max_hz: max,
        limit_label: max == null ? 'FCC 15.247(a)(1)' : `FCC 15.247(a)(1) · 20 dB BW ≤ ${g(max / 1000)} kHz`,
      }
    }
    case 'etsi': {
      const ocw = etsiOcwHz(l, bw)
      const typed = l.etsiLoMhz.trim() !== ''
      const band = typed ? { lo: parseLimit(l.etsiLoMhz)!, hi: parseLimit(l.etsiHiMhz)! } : etsiSubBand(freqMhz)
      // Flow..Fhigh, clipped to the sub-band where the channel overhangs it.
      let lo = freqMhz - ocw / 2e6, hi = freqMhz + ocw / 2e6
      if (band) { lo = Math.max(lo, band.lo); hi = Math.min(hi, band.hi) }
      return {
        ...NONE, edge_lo_mhz: +lo.toFixed(6), edge_hi_mhz: +hi.toFixed(6),
        limit_label: `ETSI EN 300 220 · 99 % in ${g(ocw / 1000)} kHz channel`
          + (band && (lo === band.lo || hi === band.hi) ? `, ${g(band.lo)} to ${g(band.hi)} MHz` : ''),
      }
    }
    case 'custom': {
      const percent = parseLimit(l.customPercent) ?? 99
      const x = parseLimit(l.customXdb) ?? 20
      const out: PointLimits = {
        ...NONE, percent, x_db: x,
        obw_min_hz: khzToHz(l.customObwMinKhz), obw_max_hz: khzToHz(l.customObwMaxKhz),
        xdb_min_hz: khzToHz(l.customXdbMinKhz), xdb_max_hz: khzToHz(l.customXdbMaxKhz),
        limit_label: '',
      }
      const parts: string[] = []
      const range = (what: string, lo: number | null, hi: number | null) => {
        if (lo != null && hi != null) parts.push(`${what} ${g(lo / 1000)} to ${g(hi / 1000)} kHz`)
        else if (lo != null) parts.push(`${what} ≥ ${g(lo / 1000)} kHz`)
        else if (hi != null) parts.push(`${what} ≤ ${g(hi / 1000)} kHz`)
      }
      range(`${g(percent)} % OBW`, out.obw_min_hz, out.obw_max_hz)
      range(`${g(x)} dB BW`, out.xdb_min_hz, out.xdb_max_hz)
      out.limit_label = parts.length ? `Custom · ${parts.join(', ')}` : ''
      return out
    }
    default:
      return { ...NONE, limit_label: '' }
  }
}
