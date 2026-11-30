/**
 * The 12 px floor (see TEXT in tokens.ts), checked over the source rather
 * than left to review.
 *
 * The floor was declared once and broken in about a dozen places afterwards,
 * each a one-off 10.5 or 11 for a unit, a chip or a column heading -- the
 * labels that say what a number means. A literal size under 12 anywhere in
 * `src` fails here, with the file and line.
 *
 * Only absolute sizes are read: `fontSize: 11`, `fontSize={11}`,
 * `fontSize="11"`, `'11px'`, `font-size: 11px`. A relative size (`0.8em` on a
 * sub- or superscript) depends on what it sits in, so it is not judged here.
 */
import { describe, expect, it } from 'vitest'

const FLOOR = 12

/**
 * Files allowed to sit under the floor for now, and why. Take a file out once
 * it is fixed; nothing fails on an entry that no longer matches.
 */
const KNOWN: Record<string, string> = {
  // SVG text in viewBox units: the drawing is scaled as a whole, and its
  // labels are placed against shapes of the same units. Raising them to 12
  // means redrawing the scene.
  'components/pathLossGuide/scenes.tsx': 'SVG viewBox units',
  // Listed in docs/design/review-2026-11-29/1-visual-design.md 2.1 and owned
  // by other work in flight; each comes off this list when it is raised.
  'tests/fullRun/TestLibrary.tsx': 'review 2.1',
  'tests/loadPull/SmithGrid.tsx': 'review 2.1 / 6.3',
  'tests/loadPull/AreaFigure.tsx': 'SVG figure, not yet raised',
  'tests/powerSweep/RemeasureSheet.tsx': 'review 2.1',
}

// Every source file, as text. Test files are left out: a fixture may well
// spell a small size on purpose.
const SOURCES = import.meta.glob<string>(
  ['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)

const PATTERNS = [
  // sx / style objects: fontSize: 11, fontSize: 11.5, fontSize: '11px'
  /fontSize:\s*['"]?(\d+(?:\.\d+)?)(?:px)?['"]?\s*(?:[,}]|$)/g,
  // JSX / SVG attributes: fontSize={11}, fontSize="11", fontSize={'11px'}
  /fontSize=\{?\s*['"]?(\d+(?:\.\d+)?)(?:px)?['"]?\s*\}?/g,
  // CSS in a string
  /font-size:\s*(\d+(?:\.\d+)?)px/g,
]

/** Glob keys are relative to this file: "./tokens.ts", "../App.tsx". */
const fromSrc = (key: string) => key.replace(/^\.\//, 'ui/').replace(/^\.\.\//, '')

/** Each size under the floor in `text`, as "line: match". */
function smallSizes(text: string): string[] {
  const out: string[] = []
  text.split('\n').forEach((line, i) => {
    for (const re of PATTERNS) {
      for (const m of line.matchAll(re)) {
        if (Number(m[1]) < FLOOR) out.push(`${i + 1}: ${m[0].trim()}`)
      }
    }
  })
  return out
}

function offenders(): string[] {
  return Object.entries(SOURCES)
    .map(([key, text]) => [fromSrc(key), text] as const)
    .filter(([rel]) => !(rel in KNOWN))
    .flatMap(([rel, text]) => smallSizes(text).map((hit) => `${rel}:${hit}`))
}

describe('font size floor', () => {
  it('reads the source tree', () => {
    // A glob that silently matched nothing would pass every file.
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100)
    expect(Object.keys(SOURCES).map(fromSrc)).toContain('ui/tokens.ts')
  })

  it('catches each way a size is spelled', () => {
    const bad = [
      "sx={{ fontSize: 11 }}", "sx={{ fontSize: 10.5, fontWeight: 600 }}", "{ fontSize: '11px' }",
      '<text fontSize="10.5">', '<text fontSize={11}>', "'font-size: 9px'",
      '        fontSize: 10',
    ]
    for (const b of bad) expect(smallSizes(b), b).toHaveLength(1)
    const fine = ["sx={{ fontSize: 12 }}", "sx={{ fontSize: 13.5 }}", "{ fontSize: '0.8em' }", '<text fontSize="14">']
    for (const f of fine) expect(smallSizes(f), f).toEqual([])
  })

  it(`sets nothing below ${FLOOR} px`, () => {
    expect(offenders()).toEqual([])
  })
})
