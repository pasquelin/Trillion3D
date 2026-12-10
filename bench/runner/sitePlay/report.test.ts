// A site play's report (`report.ts`) of a path's passes: at one level, their median and spread
// under their rows and the Node bench's line to paste; at different levels, no median nor spread,
// the refusal by name, each pass's levels in the JSON; the settings each pass played with. The
// play's folder is made for it and removed again where the play throws.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/index.ts'
import { benchEnvironment } from './quality.ts'
import { loadingOf } from './loading.ts'
import { inPlayFolder, writeReport } from './report.ts'

type Setup = Parameters<typeof writeReport>[1]
type Result = Parameters<typeof writeReport>[2]

const LEVELS = {
  viewDistance: 'balanced',
  edgeSmoothing: 'fine',
  imageEffects: 'fine',
  shadows: 'balanced',
  textures: 'fine',
  effects: 'balanced',
  indirectLight: 'fine',
  foliage: 'fine',
} as const

/** A quality under `auto` at `groups`, the engine's own resolution. */
const drawn = (groups: NonNullable<DrawnQuality['groups']>): DrawnQuality => ({
  preset: 'auto',
  groups,
  hardware: null,
  resolution: { mode: 'native', scale: null, dynamic: false, standard: true },
  render: { width: 1317, height: 886, scale: 0.5 },
})

/** The numbers of a pass whose interval's median is `p50`, every other figure fixed. */
const numbers = (p50: number) => ({
  images: 100,
  intervalMs: { p50, p95: 33, max: 50 },
  rate: 40,
  gpuMs: { p50: 15, p95: 18 },
  cpuMs: { p50: 2, p95: 3 },
  bounds: { gpu: 2 },
  refreshes: 3,
  waitMs: 5,
  kinds: { drawn: 100 },
  loading: loadingOf([], { fromAtMs: 0, toAtMs: 1 }), // no why window read
  beyond: { images: { numbers: {}, words: {} }, windows: { numbers: {}, words: {} } },
})

/** The page's settings as it loaded, which a `turn` plays with. */
const START = [
  { label: 'Gpu load', value: '0' },
  { label: 'Pause', value: 'false' },
]

/** Pass `k` of the path `turn`, its interval's median `p50`, drawn at `quality` all through, played
 *  with `played`. */
const read = (k: number, p50: number, quality: DrawnQuality, played = START) => ({
  pass: k,
  view: null,
  pictures: null,
  path: 'turn',
  seconds: 2,
  numbers: numbers(p50),
  report: `pass${k}-turn.json`,
  landed: true,
  quality: {
    begin: { schema: 'trillion3d-stats/3', quality },
    end: { schema: 'trillion3d-stats/3', quality },
  },
  played,
})

const SETUP = {
  options: {
    page: 'long-district',
    paths: [{ name: 'turn', kind: 'turn', seconds: 2 }],
    display: { width: 1566, height: 1054, dpr: 2 },
    ...{ lang: 'en', isolation: true, warmSeconds: 10, passes: 3, reload: false, details: false },
  },
  engine: {
    ...{ kind: 'site', root: '/engine', commit: 'abc', subject: 'a commit' },
    ...{ dirty: [], compilers: [] },
  },
  site: { dir: '/site', commit: 'def' },
  machine: { power: 'AC Power', driver: null, busy: null },
  turnHeights: 1,
  startedAt: '2026-11-13T04:40:00.000Z',
  seconds: 60,
} as unknown as Setup

/** The report of `reads` written under a folder of the test's own, removed after it: its
 *  Markdown, and its JSON read back. */
function reportOf(t: TestContext, reads: ReturnType<typeof read>[], setup = SETUP) {
  const dir = mkdtempSync(join(tmpdir(), 'trillion3d-site-play-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const result = {
    url: 'http://page',
    chrome: 'Chrome 131.0.6778.33',
    reads,
    stopped: null,
    console: [],
  }
  const text = writeReport(join(dir, 'play'), setup, result as unknown as Result)
  return { text, json: JSON.parse(readFileSync(join(dir, 'play.json'), 'utf8')) }
}

// Each pass says in one line whether it still played the world's load, read from the panel's why
// windows (`loading.ts`), so a cadence measured while fields build is not read as a steady one
// (#1606). Mutant, red: the lines left out of the report.
test('each pass says whether the world still loaded and how many fields it built', (t) => {
  const same = drawn(LEVELS)
  const loading = (fieldsBuilt: number) => ({
    windows: 1,
    images: 30,
    reasons: { fieldsBuilding: fieldsBuilt ? 30 : 0, cutPending: 0, residencyBusy: 0 },
    fieldsBuilt,
    loading: fieldsBuilt > 0,
    partial: null,
  })
  const [first, last] = [read(1, 25, same), read(2, 25, same)]
  Object.assign(first.numbers, { loading: loading(4) })
  Object.assign(last.numbers, { loading: loading(0) })
  const { text } = reportOf(t, [first, last])
  assert.ok(
    text.includes('\n- pass 1: still loading: yes, fields built: 4 (images naming one, of 30;'),
  )
  assert.ok(
    text.includes('\n- pass 2: still loading: no, fields built: 0 (images naming one, of 30;'),
  )
})

test("passes at one level are compared under their rows, the Node bench's line given", (t) => {
  const same = drawn(LEVELS)
  const { text, json } = reportOf(t, [read(1, 25, same), read(2, 25.5, same), read(3, 26, same)])
  assert.match(text, /\| median \(spread\) \| {2}\| 25\.50 \(3\.9 %\)/)
  assert.doesNotMatch(text, /REFUSED/)
  assert.match(
    text,
    /\n- Chrome 131\.0\.6778\.33, /,
    "Chrome's name said once, as chromeName gives it",
  )
  assert.ok(text.includes(`\n    ${benchEnvironment(LEVELS)}\n`), 'the line, a block to copy')
  assert.equal(json.schema, 'trillion3d-site-play/2')
  assert.equal(json.paths[0].across.figures.intervalP50.median, 25.5)
  assert.deepEqual(json.levels[0].reads, ['pass 1 turn', 'pass 2 turn', 'pass 3 turn'])
  assert.deepEqual(json.paths[0].passes[1].quality.end.quality.groups, LEVELS)
})

test('passes at different levels are refused by name: no median, no spread, no replay', (t) => {
  const finer = drawn({ ...LEVELS, shadows: 'max' })
  const reads = [read(1, 25, drawn(LEVELS)), read(2, 40, finer), read(3, 25, drawn(LEVELS))]
  const { text, json } = reportOf(t, reads)
  assert.doesNotMatch(text, /median \(spread\)/, 'never one median of two levels')
  assert.doesNotMatch(text, /REPLAY/, 'their spread is no noise')
  assert.match(text, /\*\*REFUSED\*\*: SITE_PLAY_LEVELS: pass 1, pass 3 \| pass 2 ran at /)
  assert.equal(json.paths[0].across, null)
  assert.match(json.paths[0].levels.refused, /^SITE_PLAY_LEVELS/)
  assert.equal(json.levels.length, 2, 'each level its own line for the Node bench')
})

// Mutant: the settings left out of the passes, red on the JSON and the Markdown.
test('what each pass played with is in its JSON, each set of settings said once a path', (t) => {
  const same = drawn(LEVELS)
  const loaded = [{ label: 'Gpu load', value: '64' }, START[1]!]
  const { text, json } = reportOf(t, [
    read(1, 25, same),
    read(2, 25, same, loaded),
    read(3, 25, same),
  ])
  assert.deepEqual(json.paths[0].passes[1].played, loaded)
  assert.deepEqual(json.paths[0].passes[0].played, START)
  const said = text.split('\n').filter((line) => line.startsWith('- settings played: '))
  assert.deepEqual(said, [
    '- settings played: Gpu load 0, Pause false',
    '- settings played: Gpu load 64, Pause false',
  ])
})

// Mutant: the folder kept whatever the play did, red on the refusal.
test('a play’s folder is made for it, and removed again where the play throws', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'trillion3d-site-play-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const files = join(dir, 'play')
  const refused = inPlayFolder(files, async () => {
    assert.ok(existsSync(files), 'made before the play')
    throw new Error('SITE_PLAY_TURN: the page’s camera turns by no known drag')
  })
  await assert.rejects(refused, /SITE_PLAY_TURN/)
  assert.equal(existsSync(files), false, 'no empty folder left by a refusal')
  assert.equal(await inPlayFolder(files, async () => 'read'), 'read')
  assert.ok(existsSync(files), 'kept with what the play wrote')
})

// Mutant: the compiler served, or the reason none is, left unsaid, red on the engine's line.
test('the compiler served is said on the engine’s line: where it was taken, and its hash', (t) => {
  const compiler = { name: 'trillion3d-compiler.wasm', from: "the built site's runtime" }
  const engine = { ...SETUP.engine, compilers: [{ ...compiler, hash: 'd94e46e0' }] }
  const reads = [read(1, 25, drawn(LEVELS))]
  const { text } = reportOf(t, reads, { ...SETUP, engine })
  assert.match(
    text,
    /^- engine: .*; trillion3d-compiler\.wasm d94e46e0 from the built site's runtime$/m,
  )
  assert.doesNotMatch(reportOf(t, reads).text, /trillion3d-compiler/)
  // A reason as `compilerOf` writes it — two candidates, each with its hash in parentheses, `; `
  // between them, then the command in parentheses —: held in parentheses of its own, the line's
  // `; ` outside every parenthesis separating the compilers alone.
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((digit) => digit.repeat(64))
  const why =
    'no trillion3d-compiler.wasm built from the engine at /engine: ' +
    `the engine played's (${a}): the sources hash to ${b}; ` +
    `the built site's runtime's (${c}): the sources hash to ${d}; ` +
    'build it in the engine played (pnpm run build:compiler-wasm)'
  const none = { ...SETUP.engine, compilers: [{ name: compiler.name, withheld: why }] }
  const line = reportOf(t, reads, { ...SETUP, engine: none }).text.match(/^- engine: .*$/m)![0]
  assert.equal(outsideParentheses(line, '; '), 1, 'one `; ` outside every parenthesis')
  assert.ok(line.endsWith(`, from /engine; trillion3d-compiler.wasm not served (${why})`), line)
})

/** How many times `text` holds `separator` outside every parenthesis, followed by depth. */
function outsideParentheses(text: string, separator: string) {
  let depth = 0,
    count = 0
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '(') depth++
    else if (text[at] === ')') depth--
    else if (depth === 0 && text.startsWith(separator, at)) count++
  }
  return count
}

// Mutant, red: the load's header written for a path of no pass.
test('a path of no pass reads no load: its header is left out', (t) => {
  const { text } = reportOf(t, [])
  assert.ok(!text.includes('The load each pass still played'))
})
