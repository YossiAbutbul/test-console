/**
 * Builds docs/user-guide/Test-Console-User-Guide-v<VERSION>.pdf from User-Guide.md,
 * then removes the previous guide and points README.md at the new one.
 *
 * Landscape A4. Every section of the guide (a ### heading) is exactly one
 * page: the full app screenshot on the left, its steps on the right, notes
 * under the picture. A test's section may add a second image whose alt text
 * starts "Test setup": its bench drawing gets a page of its own after the
 * section, full width, since it is unreadable squeezed beside the steps. Pages are fixed-size boxes, so nothing flows onto a page
 * of its own; the build measures every box and fails if any text does not
 * fit, naming the section, rather than print a page that is cut off.
 *
 * Styled like the app in its Light theme (frontend/src/theme.ts, ui/tokens.ts):
 * system UI face, #1D1D1F text, #0071E3 accent, white with #E3E3E8 hairlines,
 * rounded corners, no shadows or gradients. The circled numbers in the text
 * (①②③) become the same red marks drawn on the screenshots.
 *
 * Usage:
 *   npm i --no-save --prefix %TEMP%\pw playwright-core marked
 *   set NODE_PATH=%TEMP%\pw\node_modules
 *   node docs\user-guide\tools\build-pdf.cjs
 */
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { marked } = require('marked')
const { chromium } = require('playwright-core')

const DIR = path.join(__dirname, '..')
const REPO = path.join(DIR, '..', '..')
const VERSION = fs.readFileSync(path.join(REPO, 'VERSION'), 'utf8').trim()
// Versioned, so a copy downloaded or attached somewhere says which release it
// describes without being opened. GUIDE_RE matches every name this script has
// ever written, the unversioned one included, for retire() below.
const OUT_NAME = `Test-Console-User-Guide-v${VERSION}.pdf`
const OUT = path.join(DIR, OUT_NAME)
const GUIDE_RE = /^Test-Console-User-Guide(?:-v\d+\.\d+\.\d+)?\.pdf$/
const DATE = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
const REPO_URL = 'https://github.com/YossiAbutbul/test-console'
const fileUrl = (rel) => pathToFileURL(path.join(DIR, rel)).href

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩'
const badges = (html) => html.replace(/[①-⑩]/g, (c) => `<span class="n">${CIRCLED.indexOf(c) + 1}</span>`)
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const WARN = /^(The rig is live|This page moves|Export after|Turn the modem off|The trombone moves)/
function render(tokens) {
  const html = badges(marked.parser(tokens))
  // A quote that warns of something live or lost reads amber, as in the app.
  return html.replace(/<blockquote>\s*<p>([\s\S]*?)<\/blockquote>/g, (m, inner) =>
    `<blockquote class="${WARN.test(inner.replace(/<[^>]+>/g, '')) ? 'warn' : ''}"><p>${inner}</blockquote>`)
}

// ---- parse: intro, then chapters (##) of sections (###) ---------------------
// LF only: a checkout with core.autocrlf gives CRLF, and the headings below
// are matched line by line, which a trailing \r fails.
// The credit line under the title is skipped: the cover shows it in its facts table.
const src = fs.readFileSync(path.join(DIR, 'User-Guide.md'), 'utf8').replace(/\r\n/g, '\n').replace(/^# .*\n/, '')
  .replace(/^\s*Created by .*\n/, '')
const parts = src.split(/^## /m)
const intro = parts.shift().replace(/\n---\s*$/, '')
const chapters = parts.map((p) => {
  const [head, ...secs] = p.replace(/\n---\s*$/, '').split(/^### /m)
  const [, num, title] = head.split('\n')[0].match(/^(\d+)\.\s+(.*)$/)
  return {
    num, title,
    sections: secs.map((s) => {
      const nl = s.indexOf('\n')
      const [, snum, stitle] = s.slice(0, nl).match(/^([\d.]+)\s+(.*)$/)
      const tokens = marked.lexer(s.slice(nl + 1))
      let where = '', shot = null, alt = '', setup = null, afterList = false
      const side = [], below = []
      for (const t of tokens) {
        if (t.type === 'space') continue
        const only = t.type === 'paragraph' && t.tokens?.length === 1 ? t.tokens[0] : null
        if (only?.type === 'em' && !where) { where = only.text; continue }
        if (only?.type === 'image' && /^Test setup/.test(only.text)) { setup = only.href; continue }
        if (only?.type === 'image' && !shot) { shot = only.href; alt = only.text; continue }
        // Lead and steps beside the picture; what follows the steps under it.
        if (t.type === 'list') { side.push(t); afterList = true; continue }
        ;((afterList || t.type === 'table') && shot ? below : side).push(t)
      }
      side.links = below.links = tokens.links
      return { num: snum, title: stitle, where, shot, alt, setup, side, below }
    }),
  }
})

// ---- pages -------------------------------------------------------------------
let pageNo = 2 // 1 cover, 2 contents
for (const c of chapters) {
  // Each chapter opens on a page of its own: a clear break between, say,
  // the LoRa tests and the LTE ones, which otherwise run on page to page.
  c.page = ++pageNo
  for (const s of c.sections) {
    s.page = ++pageNo
    if (s.setup) s.setupPage = ++pageNo
  }
}
const TOTAL = pageNo
const foot = (n) => `<div class="foot"><span>Test Console User Guide · v${VERSION}</span><span>${n} / ${TOTAL}</span></div>`

function sectionPage(c, s) {
  const top = `<div class="top"><span>${c.num} · ${esc(c.title)}</span>${s.where ? `<span class="where">${esc(s.where)}</span>` : ''}</div>
    <h3 id="s${s.num}"><span class="num">${s.num}</span>${esc(s.title)}</h3>`
  if (!s.shot) return `<section class="page text" data-sec="${s.num}">${top}<div class="full">${render(s.side)}</div>${foot(s.page)}</section>`
  return `<section class="page" data-sec="${s.num}">${top}
    <div class="grid">
      <div class="left"><img class="shot" src="${fileUrl(s.shot)}" alt="${esc(s.alt)}"><div class="below">${render(s.below)}</div></div>
      <div class="side">${render(s.side)}</div>
    </div>${foot(s.page)}</section>`
}

/** A test's bench drawing, on the page after its section. */
function setupPage(c, s) {
  return `<section class="page setup" data-sec="${s.num} setup">
    <div class="top"><span>${c.num} · ${esc(c.title)}</span><span class="where">Test setup</span></div>
    <h3><span class="num">${s.num}</span>${esc(s.title)} · test setup</h3>
    <img class="setupshot" src="${fileUrl(s.setup)}" alt="Test setup for ${esc(s.title)}">
    <p class="cap">In the app: <strong>Test setup</strong> in the top bar. It draws the instrument picked in
      <strong>Measure power from</strong>; point at a step to light its cable.</p>
    ${foot(s.setupPage)}</section>`
}

function chapterPage(c) {
  return `<section class="page chapter" data-sec="ch${c.num}" id="c${c.num}">
    <div class="cnum">${c.num}</div>
    <h2>${esc(c.title)}</h2>
    <div class="csecs">${c.sections.map((s) => `<a href="#s${s.num}"><span class="num">${s.num}</span><span class="t">${esc(s.title)}</span><span class="p">${s.page}</span></a>`).join('')}</div>
    ${foot(c.page)}</section>`
}

const contents = chapters.map((c) => `<div class="tc">
  <a class="tch" href="#c${c.num}"><span class="num">${c.num}</span><span class="t">${esc(c.title)}</span></a>
  ${c.sections.map((s) => `<a class="tsec" href="#s${s.num}"><span class="num">${s.num}</span><span class="t">${esc(s.title)}</span><span class="dots"></span><span class="p">${s.page}</span></a>`).join('')}
</div>`).join('')

const CSS = `
@page { size: 297mm 210mm; margin: 0; }
:root { --text:#1D1D1F; --dim:#5E5E63; --faint:#86868B; --line:#E3E3E8; --bg:#F5F5F7;
  --accent:#0071E3; --warn:#A04900; --mark:#E11D48; --mono: ui-monospace, "Cascadia Mono", Consolas, monospace; }
* { box-sizing: border-box; }
html { font: 10pt/1.5 system-ui, "Segoe UI Variable Text", "Segoe UI", sans-serif; color: var(--text);
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; }
a { color: inherit; text-decoration: none; }
p { margin: 0 0 2mm; }
strong { font-weight: 600; }
em { font-style: normal; color: var(--dim); }
code { font: 8.5pt var(--mono); background: var(--bg); border-radius: 4px; padding: .2mm 1.2mm; }

.page { width: 297mm; height: 210mm; padding: 11mm 14mm 0; position: relative; overflow: hidden; break-after: page; }
.page:last-child { break-after: auto; }
.foot { position: absolute; left: 14mm; right: 14mm; bottom: 7mm; display: flex; justify-content: space-between; font-size: 7.5pt; color: var(--faint); }

.top { display: flex; justify-content: space-between; align-items: center; height: 6mm; font-size: 8.5pt; color: var(--faint); font-weight: 600; margin-bottom: 1mm; }
.top > span:first-child { color: var(--accent); }
.top .where { font-weight: 500; color: var(--dim); background: var(--bg); border-radius: 6px; padding: .4mm 2.4mm; }
h3 { font-size: 17pt; line-height: 1.25; font-weight: 600; letter-spacing: -.015em; margin: 0 0 5mm; padding-bottom: 2.5mm; border-bottom: 1px solid var(--line); }
.num { color: var(--faint); margin-right: 3mm; font-variant-numeric: tabular-nums; }
h3 .num { color: var(--accent); }

/* picture left, steps right */
.grid { display: grid; grid-template-columns: 186mm 1fr; gap: 8mm; height: 152mm; }
.left { display: flex; flex-direction: column; min-height: 0; }
.shot { display: block; width: 186mm; height: 116.25mm; border: 1px solid var(--line); border-radius: 10px; flex: none; }
.below { flex: 1; min-height: 0; overflow: hidden; margin-top: 4mm; font-size: 9.5pt; }
.side { overflow: hidden; min-height: 0; }

ol { list-style: none; margin: 0 0 3mm; padding: 0; counter-reset: s; }
ol > li { counter-increment: s; position: relative; padding-left: 6.5mm; margin: 0 0 2.4mm; }
ol > li::before { content: counter(s); position: absolute; left: 0; width: 3.8mm; text-align: right; color: var(--faint); font-weight: 600; font-variant-numeric: tabular-nums; }
ul { margin: 0 0 3mm; padding-left: 4.5mm; }
.n { display: inline-grid; place-items: center; width: 4.6mm; height: 4.6mm; border-radius: 50%; background: var(--mark); color: #fff;
  font-weight: 700; font-size: 7.5pt; line-height: 1; margin-right: .8mm;
  /* An inline grid's baseline is its own digit's, so a length here moved it
     off the line. Middle centres it on the lowercase letters; the nudge
     lifts it to the capitals the steps start with. */
  vertical-align: middle; position: relative; top: -.2mm; }

table { border-collapse: collapse; margin: 0 0 3mm; font-size: 9pt; }
th { text-align: left; font-weight: 600; color: var(--dim); font-size: 8pt; padding: 1.1mm 5mm 1.1mm 0; border-bottom: 1px solid #C7C7CC; }
td { padding: 1.2mm 5mm 1.2mm 0; border-bottom: 1px solid var(--line); vertical-align: top; }

blockquote { margin: 0 0 3mm; padding: 2.2mm 3.5mm; border-radius: 8px; background: var(--bg); }
blockquote p { margin: 0; }
blockquote.warn { background: #FBF3EC; }
blockquote.warn strong:first-child { color: var(--warn); }

/* a page with no picture */
.text .full { height: 158mm; overflow: hidden; display: grid; grid-template-columns: 1.6fr 1fr; column-gap: 12mm; row-gap: 0; align-content: start; }
.text .full table { width: 100%; grid-column: 1; grid-row: 1 / span 20; }
.text .full { grid-auto-rows: min-content; }
.text .full > :not(table) { grid-column: 2; }

/* a test's setup drawing */
.setupshot { display: block; max-width: 100%; max-height: 147mm; margin: 0 auto; border: 1px solid var(--line); border-radius: 10px; }
.setup .cap { text-align: center; color: var(--dim); font-size: 9pt; margin-top: 3mm; }

/* cover */
.cover { padding: 15mm 16mm 0; }
.brand { display: flex; align-items: center; gap: 3mm; font-weight: 600; font-size: 11pt; }
.brand img { width: 7mm; height: 7mm; display: block; }
.cover .cols { display: grid; grid-template-columns: 88mm 1fr; gap: 12mm; margin-top: 20mm; }
.cover h1 { font-size: 30pt; line-height: 1.08; font-weight: 600; letter-spacing: -.02em; margin: 0 0 3mm; }
.cover .sub { color: var(--dim); font-size: 11.5pt; margin-bottom: 7mm; }
.facts { border: 1px solid var(--line); border-radius: 10px; font-size: 9pt; margin-bottom: 7mm; }
.facts div { display: flex; justify-content: space-between; gap: 4mm; padding: 1.8mm 3.5mm; }
.facts div + div { border-top: 1px solid var(--line); }
.facts span:first-child { color: var(--dim); }
.facts .repo { color: var(--accent); }
.cover .intro { font-size: 9.5pt; }
.cover .intro > p:first-child { color: var(--dim); }
.cover .art { width: 100%; border: 1px solid var(--line); border-radius: 10px; display: block; }

/* contents */
.toc { columns: 3; column-gap: 11mm; height: 160mm; overflow: hidden; }
.tc { break-inside: avoid; margin-bottom: 4.5mm; }
.tc a { display: flex; align-items: baseline; }
.tch { font-weight: 600; font-size: 10.5pt; padding-bottom: 1.2mm; margin-bottom: 1mm; border-bottom: 1px solid var(--line); }
.tch .num { min-width: 6mm; margin-right: 0; }
.tsec { font-size: 9.5pt; padding: .25mm 0 .25mm 6mm; }
.tsec .num { min-width: 9mm; margin-right: 0; }
.tsec .dots { flex: 1; border-bottom: 1px dotted #C7C7CC; margin: 0 2mm; transform: translateY(-1mm); }
.tsec .p { font-variant-numeric: tabular-nums; color: var(--dim); }

/* chapter opener */
.chapter { padding-top: 34mm; }
.chapter .cnum { font-size: 64pt; line-height: 1; font-weight: 600; letter-spacing: -.03em; color: var(--accent); }
.chapter h2 { font-size: 30pt; line-height: 1.1; font-weight: 600; letter-spacing: -.02em; margin: 3mm 0 9mm; }
.chapter .csecs { width: 150mm; border-top: 2px solid var(--text); }
.chapter .csecs a { display: flex; align-items: baseline; padding: 2.4mm 0; border-bottom: 1px solid var(--line); font-size: 11pt; }
.chapter .csecs .num { min-width: 12mm; margin-right: 0; }
.chapter .csecs .t { flex: 1; }
.chapter .csecs .p { color: var(--dim); font-variant-numeric: tabular-nums; }
`

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Test Console User Guide</title><style>${CSS}</style></head><body>
<section class="page cover">
  <div class="brand"><img src="${pathToFileURL(path.join(REPO, 'frontend', 'public', 'favicon.svg')).href}" alt="">Test Console</div>
  <div class="cols">
    <div>
      <h1>User Guide</h1>
      <div class="sub">Daily setup and how to run every test, one page per task.</div>
      <div class="facts">
        <div><span>Version</span><span>v${VERSION}</span></div>
        <div><span>Date</span><span>${DATE}</span></div>
        <div><span>Covers</span><span>LoRa, LTE, BLE, Sequence, Reports, Instruments</span></div>
        <div><span>Created by</span><span>Yossi Abutbul</span></div>
        <div><span>Source</span><a class="repo" href="${REPO_URL}">${REPO_URL.replace(/^https:\/\//, '')}</a></div>
      </div>
      <div class="intro">${render(marked.lexer(intro))}</div>
    </div>
    <div><img class="art" src="${fileUrl('img/overview-clean.png')}"></div>
  </div>
  ${foot(1)}
</section>
<section class="page contents" data-sec="contents">
  <div class="top"><span>Test Console User Guide</span></div>
  <h3>Contents</h3>
  <div class="toc">${contents}</div>
  ${foot(2)}
</section>
${chapters.map((c) => chapterPage(c) + c.sections.map((s) => sectionPage(c, s) + (s.setup ? setupPage(c, s) : '')).join('')).join('')}
</body></html>`

;(async () => {
  const tmp = path.join(DIR, 'tools', '.guide.html')
  fs.writeFileSync(tmp, html)
  const browser = await chromium.launch({ channel: 'chrome' })
  const tab = await browser.newPage()
  await tab.emulateMedia({ media: 'print' })
  await tab.setViewportSize({ width: 1123, height: 794 })
  await tab.goto(pathToFileURL(tmp).href, { waitUntil: 'load' })
  // Every box must hold its content: a page that spills would print cut off.
  const over = await tab.evaluate(() => [...document.querySelectorAll('.side, .below, .full, .toc, .cover .cols')]
    // Sideways too: the contents are in columns, and a chapter that finds no
    // room goes to a fourth one, off the page.
    .filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
    .map((el) => `${el.closest('.page').dataset.sec || 'cover'} .${el.className}: ${Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth)}px over`))
  await tab.pdf({ path: OUT, width: '297mm', height: '210mm', printBackground: true, preferCSSPageSize: true })
  await browser.close()
  fs.unlinkSync(tmp)
  console.log(`wrote ${OUT} (${TOTAL} pages)`)
  if (over.length) { console.log('DOES NOT FIT:\n  ' + over.join('\n  ')); process.exitCode = 1; return }
  retire()
})()

// The name carries the version, so each rebuild is a new file. Left alone,
// the folder would collect one 9 MB guide per release and the README would
// keep linking to whichever one it was last edited for. Only after a build
// that fits: a failed one leaves the previous guide and its link as they were.
function retire() {
  for (const f of fs.readdirSync(DIR)) {
    if (GUIDE_RE.test(f) && f !== OUT_NAME) {
      fs.unlinkSync(path.join(DIR, f))
      console.log(`removed ${f}`)
    }
  }
  const readme = path.join(REPO, 'README.md')
  const text = fs.readFileSync(readme, 'utf8')
  const next = text.replace(new RegExp(GUIDE_RE.source.slice(1, -1), 'g'), OUT_NAME)
  if (next !== text) {
    fs.writeFileSync(readme, next)
    console.log(`README.md now links ${OUT_NAME}`)
  }
}
