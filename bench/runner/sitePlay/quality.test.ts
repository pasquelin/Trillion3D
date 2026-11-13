// The quality a site play's reads ran at (`quality.ts`): the passes of a path compared only at one
// level — several levels, or levels changed while playing, refused by name; an equal level reached
// by another preset one reading; levels unread compared but said so —, and the levels a play ran at
// as the Node bench's environment, which its own reader turns back into every group's level.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/drawnQuality.ts'
import { QUALITY_GROUPS } from '../../../packages/sdk-core/src/runtime/renderSettings.ts'
import { askQuality } from '../../dawn/runs/benchQuality.ts'
import {
  benchEnvironment,
  levelsAcross,
  pathLevelLines,
  playLevelLines,
  playLevels,
  qualitySaid,
  qualityWords,
} from './quality.ts'

type Levels = NonNullable<DrawnQuality['groups']>

/** The levels a benchmark of graphics index 60 and processor index 30 gives. */
const LEVELS: Levels = {
  viewDistance: 'balanced',
  edgeSmoothing: 'fine',
  imageEffects: 'fine',
  shadows: 'balanced',
  textures: 'fine',
  effects: 'balanced',
  indirectLight: 'fine',
  foliage: 'fine',
}
const SHADOWS_MAX: Levels = { ...LEVELS, shadows: 'max' }

/** A quality as the panel's report says it: under `auto`, at `groups`, the engine's own
 *  resolution, its last image at half the display; `more` over it. */
const drawn = (groups: Levels = LEVELS, more: Partial<DrawnQuality> = {}): DrawnQuality => ({
  preset: 'auto',
  groups,
  hardware: null,
  resolution: { mode: 'native', scale: null, dynamic: false, standard: true },
  render: { width: 1317, height: 886, scale: 0.5 },
  ...more,
})

const said = (quality: DrawnQuality | null, schema = 'trillion3d-stats/3') => ({ schema, quality })

/** Pass `k` of the path `turn`, at `begin` as it began and `end` as it ended. */
const pass = (k: number, begin: DrawnQuality | null, end = begin, schema?: string) => ({
  pass: k,
  view: null,
  path: 'turn',
  quality: { begin: said(begin, schema), end: said(end, schema) },
})

test('passes at one level are compared: another preset, benchmark or last image at those levels is one reading', () => {
  const custom = drawn(LEVELS, { preset: 'custom', hardware: { gpuIndex: 60 } as never })
  const smaller = drawn(LEVELS, { render: { width: 1000, height: 673, scale: 0.38 } })
  const across = levelsAcross([pass(1, drawn()), pass(2, custom), pass(3, smaller)])
  assert.equal(across.refused, null)
  assert.deepEqual(
    across.sets.map((set) => set.reads),
    [['pass 1', 'pass 2', 'pass 3']],
  )
  assert.equal(across.unread, false)
})

test('passes at different levels are refused by name, each set of passes named', () => {
  const across = levelsAcross([pass(1, drawn()), pass(2, drawn(SHADOWS_MAX)), pass(3, drawn())])
  assert.match(
    across.refused!,
    /^SITE_PLAY_LEVELS: pass 1, pass 3 \| pass 2 ran at different levels/,
  )
  const lines = pathLevelLines(across)
  assert.equal(lines.filter((line) => line.startsWith('- levels of ')).length, 2)
  assert.ok(lines.some((line) => line.startsWith('**REFUSED**: SITE_PLAY_LEVELS')))
  const own = { mode: 'native', scale: 0.6, dynamic: false, standard: false } as const
  const scaled = levelsAcross([pass(1, drawn()), pass(2, drawn(LEVELS, { resolution: own }))])
  assert.match(scaled.refused!, /different levels/, 'a resolution asked is a level too')
})

test('a pass whose levels changed while it played is refused, alone too', () => {
  const across = levelsAcross([pass(1, drawn(), drawn(SHADOWS_MAX))])
  assert.equal(across.sets.length, 1)
  assert.equal(across.sets[0].changed, true)
  assert.match(
    across.refused!,
    /^SITE_PLAY_LEVELS: pass 1 ran at levels that changed while playing/,
  )
  assert.match(
    pathLevelLines(across)[0],
    /CHANGED while playing, from .*shadows balanced.* to .*shadows max/,
  )
})

test('levels unread are compared and said unread; unread beside read are refused', () => {
  const old = [pass(1, null, null, 'trillion3d-stats/2'), pass(2, null, null, 'trillion3d-stats/2')]
  const across = levelsAcross(old)
  assert.equal(across.refused, null)
  assert.equal(across.unread, true)
  const lines = pathLevelLines(across)
  assert.match(lines[0], /unread \(the panel's report, trillion3d-stats\/2, says none\)/)
  assert.ok(
    lines.includes('**LEVELS UNREAD**: a spread between these passes may be a change of levels.'),
  )
  assert.match(levelsAcross([...old, pass(3, drawn())]).refused!, /different levels/)
})

test("the panel's report is read for its schema and quality, either missing read as null", () => {
  const old = { schema: 'trillion3d-stats/2', time: [] }
  assert.deepEqual(qualitySaid(old), said(null, 'trillion3d-stats/2'))
  assert.deepEqual(qualitySaid(null), { schema: null, quality: null })
  const quality = drawn()
  assert.equal(qualitySaid({ schema: 'trillion3d-stats/3', quality }).quality, quality)
})

test('a quality in words: the preset, the benchmark, each group, the resolution, the last image', () => {
  const found = { cpuIndex: 30, gpuIndex: 60 } as DrawnQuality['hardware']
  assert.equal(
    qualityWords(said(drawn(LEVELS, { hardware: found }))),
    'preset auto (benchmark gpu 60, cpu 30); viewDistance balanced, edgeSmoothing fine, ' +
      'imageEffects fine, shadows balanced, textures fine, effects balanced, indirectLight fine, ' +
      "foliage fine; resolution the engine's own; last image 1317 × 886 at 0.5",
  )
  const fast = { mode: 'fast', scale: null, dynamic: true, standard: false } as const
  assert.match(
    qualityWords(said(drawn(LEVELS, { resolution: fast, render: null }))),
    /resolution fast, dynamic; last image none$/,
  )
})

/** The environment `line` sets, as the shell reads it: each `NAME=value`, a value in single quotes
 *  taken as written. */
function environmentOf(line: string) {
  const env: Record<string, string> = {}
  for (const [, name, quoted, plain] of line.matchAll(/(\w+)=(?:'([^']*)'|(\S+))/g))
    env[name] = quoted ?? plain
  return env
}

/** Each group's level the Node bench draws under `env` (`askQuality`): the level set over the
 *  preset, else the preset's. */
function nodeLevels(env: Record<string, string>) {
  const over = new Map<string, string>()
  const quality = {
    preset: undefined as unknown,
    set: (group: string, level: string) => void over.set(group, level),
  }
  askQuality(quality, env)
  return Object.fromEntries(
    QUALITY_GROUPS.map((group) => [group, over.get(group) ?? String(quality.preset)]),
  )
}

const EVERY_MAX = Object.fromEntries(QUALITY_GROUPS.map((group) => [group, 'max']))
/** Half the groups at `a`, half at `b`. */
const halves = (a: string, b: string) =>
  Object.fromEntries(QUALITY_GROUPS.map((group, k) => [group, k % 2 ? b : a]))

test("the Node bench's line: the level most groups are at as the preset, the others over it", () => {
  assert.equal(
    benchEnvironment(LEVELS),
    'BENCH_QUALITY=fine BENCH_QUALITY_GROUPS=\'{"viewDistance":"balanced",' +
      '"shadows":"balanced","effects":"balanced"}\'',
  )
  assert.equal(benchEnvironment(EVERY_MAX), 'BENCH_QUALITY=max', 'none over the preset: no groups')
  assert.match(benchEnvironment(halves('max', 'fine')), /^BENCH_QUALITY=fine /, 'the coarsest')
})

test("the Node bench's own reader turns the line back into every group's level the browser drew", () => {
  for (const groups of [LEVELS, SHADOWS_MAX, EVERY_MAX, halves('smooth', 'max')])
    assert.deepEqual(nodeLevels(environmentOf(benchEnvironment(groups))), groups)
})

test("a play's levels: every read set by set, each set's line ready to paste, none for a change", () => {
  const reads = [
    pass(1, drawn()),
    { ...pass(1, drawn()), path: 'push' },
    { ...pass(2, drawn(), drawn(SHADOWS_MAX)), path: 'push' },
    { ...pass(1, drawn()), pass: null, view: 'shadows' },
  ]
  const sets = playLevels(reads)
  assert.deepEqual(
    sets.map((set) => set.reads),
    [['pass 1 turn', 'pass 1 push', 'pictures shadows turn'], ['pass 2 push']],
  )
  assert.equal(sets[0].bench, benchEnvironment(LEVELS))
  assert.equal(sets[1].bench, null, 'levels changed while playing: no one level to give')
  const lines = playLevelLines(sets)
  assert.ok(lines.includes(`    ${benchEnvironment(LEVELS)}`), 'indented: a block to copy')
  assert.ok(lines.includes('No line: its levels are unread or changed while playing.'))
})
