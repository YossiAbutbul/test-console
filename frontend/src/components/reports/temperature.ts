/** The ATP template's three chamber temperatures (its Overview's "Test
 *  conditions"), in °C. backend/reports/atp.py matches a run to the
 *  template's rows by this number. */
export const TEMPERATURE_PRESETS = ['-20', '25', '70'] as const

/** "-20", "+25", "70.5" -- a temperature in °C, or null. Blank is allowed:
 *  a run need not say what temperature it was taken at. */
export function parseTemperature(text: string): number | null {
  const t = text.trim().replace(/\s*°?\s*C$/i, '').replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) && n >= -100 && n <= 200 ? n : null
}
