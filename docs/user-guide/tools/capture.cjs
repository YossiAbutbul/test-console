/**
 * Takes the annotated screenshots for docs/user-guide/ from the running app.
 * Every shot is the whole app window at 1440 x 900, as on the bench PC, in the
 * Light theme, with the buttons to press boxed and numbered in red.
 *
 * SAFETY: the rig is live. Every request the page makes other than a GET is
 * aborted in the browser, so nothing this script clicks can transmit, move
 * the trombone, switch the RF path or power anything. GETs are status reads.
 * The DUT link is faked (GET /ble/status answered here) so test pages show
 * Send / Run as they look with a unit connected. Instrument support is faked
 * too (GET /capabilities), so the pictures can be taken off the rig, against a
 * second backend started with INSTRUMENTS_ENABLED=0 on sample reports.
 *
 * Usage (backend on :8000 and `npm run dev` on :5173 already running):
 *
 *   npm i --no-save --prefix %TEMP%\pw playwright-core
 *   set NODE_PATH=%TEMP%\pw\node_modules
 *   node docs\user-guide\tools\capture.cjs [shot names...]
 *
 * GUIDE_APP and GUIDE_API point it at another dev server and its backend.
 * The Product Reports shots need a report with runs from two or more units
 * and an ATP template uploaded; "test-sequence-results" needs a dev server
 * (it imports the app's own modules to lay sample results in its store).
 */
const path = require('path')
const { chromium } = require('playwright-core')

const BASE = process.env.GUIDE_APP || 'http://localhost:5173'
const API = process.env.GUIDE_API || 'http://localhost:8000'
const OUT = path.join(__dirname, '..', 'img')
const W = 1440
const H = 900

const DUT = { connected: true, address: 'D4:A1:B2:C3:E4:F5', name: 'Sonata2IL', transport_ready: true, transport_error: null }

// Target forms: { aria }, { text | anyText | starts, sel?, i? }, { heading }
// (the card holding that title), { rect: [x, y, w, h] }, { css }, { primary }
// (the page's main key: Send / Run / Measure). maxY, minX, maxX and inDialog
// narrow the match; up / card widen it to an ancestor.
const MAIN_KEY = { primary: true }
const STOP = { text: 'Stop', maxY: 60 }
const ESTOP = { aria: 'E-Stop: emergency stop' }
const CONNECT = { text: 'Connect', minX: 300, maxX: 1120 }

// A sequence with steps, as one is used: an empty one lays the page out
// differently (the library across the top), which is not the page operators
// see. Adding a step only changes the page's own list.
const SEQ_STEPS = ['LoRa CW', 'LoRa Frequency Accuracy', 'LTE CW', 'LTE Voltage Sweep'].map((t) => ({ aria: `Add ${t}` }))

const SHOTS = [
  { name: 'overview', page: 'power', marks: [
    { rect: [6, 46, 228, 752] }, { rect: [612, 6, 325, 40] }, { rect: [1133, 4, 296, 720] },
    { rect: [8, 808, 224, 64] }, { aria: 'Settings' }, { text: 'Test setup', maxY: 60, badge: 'right' }] },
  // The cover's picture: the same screen with nothing drawn on it.
  { name: 'overview-clean', page: 'power', marks: [] },
  { name: 'instruments', page: 'power', clicks: [{ aria: 'Manage all instruments' }], marks: [
    { text: 'Connect', inDialog: true }, { starts: 'Connect all' }] },
  { name: 'dc-supply', page: 'power', marks: [{ aria: 'DC supply voltage', up: '.MuiInputBase-root' }, { aria: 'Connect the DC analyzer' }] },
  { name: 'dut-connect', page: 'power', marks: [
    { css: '[role=combobox]', minX: 1100 }, { text: 'Scan' }, { css: 'input[placeholder^="Pick from scan"]', up: '.MuiInputBase-root' },
    { text: 'Connect', minX: 1100 }] },
  { name: 'path-loss', page: 'power', clicks: [{ aria: 'Edit path loss per frequency' }], marks: [
    { css: 'input', inDialog: true, up: '.MuiInputBase-root' }, { text: 'Add row' }, { text: 'Save' }] },

  { name: 'lora-cw-manual', page: 'power', dut: true, marks: [{ heading: 'Transmit' }, { heading: 'Measure' }, MAIN_KEY, { text: 'Read' }, STOP, ESTOP] },
  { name: 'lora-cw-auto', page: 'power', dut: true, tab: 'Automation', marks: [
    { heading: 'Sweep' }, { aria: 'Sweep settings' }, MAIN_KEY, { text: 'Graph' }, { text: 'Export' }, { text: 'Add to report' }] },
  { name: 'power-source', page: 'power', dut: true, tab: 'Automation', clicks: [MAIN_KEY], marks: [
    { css: '[role=radiogroup][aria-label="Measure power from"]' }, { starts: 'Edit analyzer settings', badge: 'right' }, { text: 'Start Run' }] },
  { name: 'lora-modulated', page: 'modulated', dut: true, marks: [{ heading: 'Transmit' }, { heading: 'Measure' }, MAIN_KEY, STOP] },
  { name: 'lora-obw', page: 'lora-obw', dut: true, marks: [{ heading: 'Sweep' }, { heading: 'Measure' }, MAIN_KEY, { heading: 'Trace' }] },
  { name: 'lte-obw', page: 'lte-obw', dut: true, marks: [{ heading: 'Sweep' }, { heading: 'Measure' }, MAIN_KEY, { heading: 'Trace' }] },
  { name: 'ble-modulated', page: 'ble-modulated', dut: true, marks: [{ text: 'Channel', maxY: 200 }, { heading: 'Transmit' }, { heading: 'Measure' }, MAIN_KEY] },
  { name: 'ble-obw', page: 'ble-obw', dut: true, marks: [{ heading: 'Sweep' }, { heading: 'Measure' }, MAIN_KEY, { heading: 'Trace' }] },
  { name: 'freq-accuracy', page: 'freq-accuracy', dut: true, marks: [{ heading: 'Transmit' }, { heading: 'Measure' }, MAIN_KEY, { heading: 'Measurement' }] },
  { name: 'voltage-sweep', page: 'supply-cw', dut: true, marks: [{ heading: 'Sweep' }, { heading: 'Supply' }, MAIN_KEY] },
  { name: 'mode-sweep', page: 'power-sweep', dut: true, marks: [{ heading: 'Sweep ranges' }, { heading: 'Common settings' }, MAIN_KEY, { text: 'Graph' }, { text: 'Export' }] },
  { name: 'load-pull-setup', page: 'load-pull', dut: true, marks: [
    { aria: 'Instruments: Blocking', card: true }, { heading: 'Connections' }, { text: 'Confirm path' }, { heading: 'Test point', i: 1 }, ESTOP] },
  { name: 'load-pull-trombone', page: 'load-pull', dut: true, scrollTo: 'Move trombone', marks: [
    { heading: 'Move trombone' }, { heading: 'Controls' }, { text: 'Set…' }, MAIN_KEY, ESTOP] },
  { name: 'lora-debug', page: 'cw-debug', dut: true, marks: [{ heading: 'Transmit' }, MAIN_KEY, STOP] },

  { name: 'lte-cw-manual', page: 'lte-cw', dut: true, marks: [
    { anyText: ['Modem off', 'Modem on'], maxY: 60 }, { text: 'EARFCN', maxY: 200 }, { aria: 'Bands in use' }, { heading: 'Transmit' }, MAIN_KEY] },
  { name: 'lte-cw-auto', page: 'lte-cw', dut: true, tab: 'Automation', marks: [{ heading: 'Sweep' }, MAIN_KEY, { anyText: ['Modem off', 'Modem on'], maxY: 60 }] },
  { name: 'lte-modulated', page: 'lte-modulated', dut: true, marks: [{ heading: 'Transmit' }, { heading: 'Measure' }, MAIN_KEY, STOP] },
  { name: 'lte-freq-accuracy', page: 'lte-freq-accuracy', dut: true, marks: [{ heading: 'Transmit' }, { heading: 'Measure' }, MAIN_KEY, { anyText: ['Modem off', 'Modem on'], maxY: 60 }] },
  { name: 'lte-voltage-sweep', page: 'lte-supply-cw', dut: true, marks: [{ heading: 'Sweep' }, { heading: 'Supply' }, MAIN_KEY] },
  { name: 'lte-load-pull', page: 'lte-load-pull', dut: true, marks: [{ heading: 'Test point', i: 1 }, { text: 'EARFCN', minX: 300 }, MAIN_KEY] },

  { name: 'ble-cw-manual', page: 'ble-cw', dut: true, marks: [{ text: 'Channel', maxY: 200 }, { heading: 'Transmit' }, MAIN_KEY] },
  { name: 'ble-cw-auto', page: 'ble-cw', dut: true, tab: 'Automation', marks: [{ heading: 'Sweep' }, MAIN_KEY] },
  { name: 'ble-voltage-sweep', page: 'ble-supply-cw', dut: true, marks: [{ heading: 'Sweep' }, { heading: 'Supply' }, MAIN_KEY] },

  // Wider, as on the operators' screens: at 1440 the page stacks the library
  // above the sequence, a layout they never see. Same 16:10 shape.
  { name: 'test-sequence', page: 'full-run', dut: true, w: 1920, h: 1200, clicks: SEQ_STEPS, marks: [
    { heading: 'Tests' }, { aria: 'Add LoRa CW' }, { text: 'Open steps' }, { text: 'Save steps' }, MAIN_KEY, { text: 'Remove all' }] },
  { name: 'sequence-setups', page: 'full-run', dut: true, w: 1920, h: 1200, clicks: [...SEQ_STEPS, { text: 'Setups' }], marks: [] },
  { name: 'test-sequence-results', page: 'full-run', dut: true, w: 1920, h: 1200, seedSequence: true,
    clicks: [{ aria: 'Open step 1' }, { text: 'Results', sel: '[role=tab]' }], marks: [
      { text: 'Rerun' }, { ariaStarts: 'Rerun point' }, { text: 'Add to report', badge: 'right' }] },
  { name: 'add-to-report', page: 'full-run', dut: true, w: 1920, h: 1200, seedSequence: true, clicks: [{ text: 'Add to report' }], marks: [
    { css: '[role=combobox]', inDialog: true }, { aria: 'Temperature', up: '.MuiInputBase-root' },
    { aria: "Each test's unit and temperature" }, { text: 'Add', inDialog: true }] },
  // The app's own sheets: without the template the ATP shot below needs.
  { name: 'reports', page: 'reports', wait: 5000, answers: { '/reports/atp-template': null }, marks: [
    { aria: 'Switch report' }, { text: 'Compare runs' }, { text: 'Average spectrum' }, { anyText: ['Export Excel'] },
    { aria: 'Expand report', badge: 'right' }] },
  { name: 'reports-atp', page: 'reports', wait: 7000, marks: [
    { aria: 'Switch report' }, { ariaStarts: 'Placement:' }, { anyText: ['Export ATP'] }] },
  { name: 'reports-spectrum', page: 'reports', wait: 5000, clicks: [{ text: 'Average spectrum' }], marks: [
    { css: '[role=combobox]', inDialog: true }, { css: '[aria-label="Lines shown"]' }] },
  // Wide for the same reason as the sequence: narrower, the runs list stacks
  // above the comparison. Seeded with sample units (compareSeed below).
  { name: 'compare', page: 'compare', w: 1920, h: 1200, seedCompare: true, marks: [
    { text: 'Report', minX: 200 }, { text: 'File', minX: 200, badge: 'right' }, { heading: 'Overview' },
    { text: 'Difference', sel: 'button,[role=radio],[role=tab],label' }, { text: 'Export CSV' }, { anyText: ['Export Excel'], maxY: 60 }] },

  // The Test setup drawing, one per distinct bench: the dialog alone, no
  // marks. Pages with the same cabling share an image.
  { name: 'setup-main', page: 'power', setup: true },
  { name: 'setup-main-spectrum', page: 'lora-obw', setup: true },
  { name: 'setup-ble', page: 'ble-cw', setup: true },
  { name: 'setup-ble-spectrum', page: 'ble-obw', setup: true },
  { name: 'setup-load-pull', page: 'load-pull', setup: true },
  { name: 'setup-sequence', page: 'full-run', setup: true },

  { name: 'trombone', page: 'trombone', marks: [CONNECT, { heading: 'Move to' }, { heading: 'Step' }, STOP] },
  { name: 'switch', page: 'switch', marks: [CONNECT, { text: 'Go VNA' }, { text: 'Go PCB' }, { heading: 'Manual angle' }] },
  { name: 'network-analyzer', page: 'network-analyzer', marks: [CONNECT, { heading: 'Sweep range' }, { heading: 'Markers' }, { text: 'Sweep S11' }, { text: 'To path loss' }] },
  { name: 'signal-generator', page: 'signal-generator', marks: [{ text: 'Config', minX: 300 }, CONNECT, { heading: 'Output' }, { anyText: ['RF off', 'RF on'], maxY: 60 }] },
  { name: 'power-meter', page: 'power-meter', marks: [CONNECT, { text: 'Read', sel: '[role=tab]' }, { text: 'Continuous' }, { text: 'Read', maxY: 60 }] },
  { name: 'dc-analyzer', page: 'dc-analyzer', marks: [CONNECT, { heading: 'Output' }, { anyText: ['Output off', 'Output on'], maxY: 60 }] },
  { name: 'spectrum', page: 'spectrum', marks: [CONNECT, { heading: 'Frequency' }, { text: 'Sweep once' }, { text: 'Go live' }, { text: 'Peak search' }] },
]

/** In the page: find a visible element for a target and return its rect. */
function locate(t) {
  const vis = (el) => {
    if (!el.getClientRects().length) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const ok = (el) => {
    if (!vis(el)) return false
    const r = el.getBoundingClientRect()
    if (t.maxY != null && r.y > t.maxY) return false
    if (t.minX != null && r.x < t.minX) return false
    if (t.maxX != null && r.x > t.maxX) return false
    if (t.inDialog && !el.closest('[role=dialog]')) return false
    return true
  }
  const border = (a) => { const cs = getComputedStyle(a); return parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' }
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
  if (t.rect) { const [x, y, w, h] = t.rect; return { x, y, width: w, height: h } }
  if (t.primary) {
    const hide = [...document.querySelectorAll('[aria-label="Hide Connection panel"],[aria-label="Show Connection panel"]')].find(vis)
    const lim = hide ? hide.getBoundingClientRect().x : 1100
    const bs = [...document.querySelectorAll('button')].filter((b) => vis(b) && b.getBoundingClientRect().y >= 0 && b.getBoundingClientRect().y < 60
      && b.getBoundingClientRect().x < lim && b.getBoundingClientRect().x > 300
      // Test setup sits right of the main key; it is not the one to press.
      && !b.innerText.includes('Test setup'))
    bs.sort((a, b) => b.getBoundingClientRect().x - a.getBoundingClientRect().x)
    return bs[0] ? box(bs[0]) : null
  }
  let list = []
  if (t.aria) list = [...document.querySelectorAll(`[aria-label="${t.aria}"]`)]
  else if (t.ariaStarts) list = [...document.querySelectorAll(`[aria-label^="${t.ariaStarts}"]`)]
  else if (t.css) list = [...document.querySelectorAll(t.css)]
  else if (t.text || t.anyText || t.starts) {
    const want = t.anyText || [t.text]
    list = [...document.querySelectorAll(t.sel || 'button,[role=tab],[role=button],a')]
      .filter((el) => { const x = el.innerText.trim().replace(/\s+/g, ' '); return want.includes(x) || (t.starts && x.startsWith(t.starts)) })
  } else if (t.heading) {
    list = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,div')]
      .filter((el) => ownText(el) === t.heading)
      .map((el) => {
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          if (border(a) && a.getBoundingClientRect().height > 60) return a // the card
        }
        return el
      })
  }
  list = list.filter(ok)
  let el = list[t.i || 0]
  if (!el) return null
  if (t.up) el = el.closest(t.up) || el
  if (t.card) for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (border(a)) { el = a; break }
  return box(el)
}

function drawMarks(rects) {
  const RED = '#E11D48'
  for (const [n, r] of rects.entries()) {
    if (!r) continue
    const frame = document.createElement('div')
    Object.assign(frame.style, {
      position: 'fixed', left: `${r.x - 4}px`, top: `${r.y - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px`,
      border: `3px solid ${RED}`, borderRadius: '9px', zIndex: 2147483646, pointerEvents: 'none', boxSizing: 'border-box',
    })
    const b = document.createElement('div')
    b.textContent = String(n + 1)
    Object.assign(b.style, {
      position: 'fixed', left: `${r.right ? r.x + r.width - 8 : Math.max(2, r.x - 18)}px`, top: `${Math.max(2, r.y - 18)}px`, width: '30px', height: '30px', borderRadius: '50%',
      background: RED, color: '#fff', font: '700 16px/30px Segoe UI, sans-serif', textAlign: 'center',
      border: '2px solid #fff', boxSizing: 'content-box', zIndex: 2147483647, pointerEvents: 'none',
    })
    document.body.append(frame, b)
  }
}

async function click(page, t) {
  const r = await page.evaluate(locate, t)
  if (!r) throw new Error(`no element to click for ${JSON.stringify(t)}`)
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)
  await page.waitForTimeout(900)
}

/**
 * Sample runs for the Compare Units shot: the page shows its overview, graph
 * and table only once a test has runs from two units, and the bench usually
 * has one unit's report. Each run of the first report with runs is copied as
 * three units, its measured columns nudged by a fixed small offset each, so
 * the lines sit apart. Put straight into the page's own store; nothing is
 * sent anywhere.
 */
async function compareSeed() {
  const list = await (await fetch(`${API}/reports`)).json()
  for (const p of list) {
    const rep = await (await fetch(`${API}/reports/${p.id}`)).json()
    if (!rep.entries?.length) continue
    const units = [['D4A1B2C3E401', 'Unit 1', 0], ['D4A1B2C3E402', 'Unit 2', 0.35], ['D4A1B2C3E403', 'Unit 3', -0.4]]
    const runs = []
    for (const e of rep.entries) {
      const nudge = e.columns.map((c) => /Measured|Raw|CC|Error|Offset/.test(c))
      for (const [mac, nickname, d] of units) {
        runs.push({
          ...e, id: `${e.id}-${mac}`, source: `Report: ${rep.name}`, dut: { mac, name: e.dut?.name ?? '', nickname },
          rows: e.rows.map((r, j) => r.map((v, i) => {
            const n = Number(v)
            if (!nudge[i] || v === '' || v == null || Number.isNaN(n)) return v
            return (n + d * (1 + (j % 3) * 0.3)).toFixed(2)
          })),
        })
      }
    }
    return runs
  }
  throw new Error('no report with runs to build the comparison from')
}

/**
 * A sequence that has run, for the results and Add to report shots. Laid in
 * the page's own store through the app's modules, so each result carries the
 * settings key the page checks before it offers a rerun. Nothing is sent.
 */
async function seedSequence(mac) {
  const { suiteTest } = await import('/src/tests/fullRun/catalog.ts')
  const { fullRunSnapshot, flushFullRun } = await import('/src/store/fullRunStore.ts')
  const cw = (freq_mhz, measured, verdict) => ({
    freq_mhz, set_power_dbm: 14, pa_mode: 2, measured_dbm: measured, measured_dbm_raw: measured - 20,
    current_a: 0.0502, voltage_v: 3.6, margin_db: 1, verdict, ok: true, status: 0, error: null,
  })
  const lte = (earfcn, band, freq_mhz, measured) => ({
    earfcn, band, freq_mhz, set_power_dbm: 23, measured_dbm: measured, measured_dbm_raw: measured - 20,
    current_a: 0.231, voltage_v: 3.6, margin_db: 1, verdict: 'pass', ok: true, status: 0, error: null,
  })
  const plan = [
    ['power', [cw(902.3, 13.69, 'pass'), cw(915, 13.55, 'pass'), cw(927.5, 12.71, 'fail')]],
    ['lte-cw', [lte(18900, 2, 1880, 22.64)]],
  ]
  fullRunSnapshot.steps = []
  fullRunSnapshot.results = {}
  for (const [testId, rows] of plan) {
    const t = suiteTest(testId)
    const step = { uid: `guide-${testId}`, testId, settings: t.fromPage() }
    fullRunSnapshot.steps.push(step)
    const fail = rows.filter((x) => x.verdict === 'fail').length
    fullRunSnapshot.results[step.uid] = {
      outcome: { verdict: fail ? 'fail' : 'pass', pass: rows.length - fail, fail, measured: rows.length, planned: rows.length, errors: 0, ms: 9000 },
      rows, dut: { mac, name: 'Sonata2IL' }, planKey: `${testId}:${JSON.stringify(t.resolve(step.settings))}`,
    }
  }
  flushFullRun()
}

;(async () => {
  const only = process.argv.slice(2)
  const browser = await chromium.launch({ channel: 'chrome' })
  for (const s of SHOTS) {
    if (only.length && !only.includes(s.name)) continue
    const ctx = await browser.newContext({ viewport: { width: s.w ?? W, height: s.h ?? H }, deviceScaleFactor: s.w ? 1.125 : 1.5, colorScheme: 'light' })
    await ctx.addInitScript((id) => {
      localStorage.setItem('app-theme-pref', JSON.stringify('light'))
      localStorage.setItem('active-page-v1', JSON.stringify(id))
    }, s.page)
    if (s.seedCompare) {
      await ctx.addInitScript((runs) => localStorage.setItem('comparison-v1', JSON.stringify({ runs })), await compareSeed())
    }
    const page = await ctx.newPage()
    await page.route('**/*', (route) => {
      const req = route.request()
      if (req.method() !== 'GET') return route.abort()
      const at = new URL(req.url()).pathname
      if (at === '/capabilities') return route.fulfill({ json: { instruments: true, missing: [] } })
      if (s.answers && at in s.answers) return route.fulfill({ json: s.answers[at] })
      if (s.dut && at === '/ble/status') return route.fulfill({ json: DUT })
      return route.continue()
    })
    try {
      await page.goto(BASE)
      await page.waitForLoadState('networkidle').catch(() => {})
      if (s.seedSequence) {
        await page.evaluate(seedSequence, DUT.address)
        await page.waitForTimeout(800) // the results' write to IndexedDB
        await page.reload()
        await page.waitForLoadState('networkidle').catch(() => {})
      }
      await page.waitForTimeout(s.wait ?? 1500)
      if (s.tab) await click(page, { text: s.tab, sel: '[role=tab]' })
      if (s.scrollTo) {
        await page.evaluate((h) => {
          const el = [...document.querySelectorAll('*')].find((e) => e.getClientRects().length
            && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() === h))
          el?.scrollIntoView({ block: 'start' })
          // Leave a little of the card above in view, under the page header.
          let sc = el?.parentElement
          while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement
          if (sc) sc.scrollTop -= 90
        }, s.scrollTo)
        await page.waitForTimeout(500)
      }
      for (const c of s.clicks || []) await click(page, c)
      // Off everything, so the tooltip of the last key pressed is not in the shot.
      if (s.clicks) { await page.mouse.move(2, (s.h ?? H) - 2); await page.waitForTimeout(400) }
      if (s.setup) {
        await click(page, { text: 'Test setup', maxY: 60 })
        await page.locator('.MuiDialog-paper').screenshot({ path: path.join(OUT, `${s.name}.png`) })
        console.log('ok  ', s.name)
        await ctx.close()
        continue
      }
      const rects = []
      for (const m of s.marks) {
        const r = await page.evaluate(locate, m)
        if (!r) console.log('  miss', s.name, JSON.stringify(m))
        // A badge on the left edge would cover the start of a text link.
        rects.push(r && m.badge === 'right' ? { ...r, right: true } : r)
      }
      await page.evaluate(drawMarks, rects)
      await page.screenshot({ path: path.join(OUT, `${s.name}.png`) })
      console.log('ok  ', s.name)
    } catch (e) {
      console.log('FAIL', s.name, '-', e.message.split('\n')[0])
    }
    await ctx.close()
  }
  await browser.close()
})()
