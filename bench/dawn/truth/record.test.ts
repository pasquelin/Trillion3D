import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkTruth,
  loadTruths,
  readTruthRecord,
  truthStem,
  writeTruthRecord,
  type TruthRecord,
} from './record.ts'
import { TRUTH_SETTINGS, truthEnvironment } from './settings.ts'
import type { BenchOptions } from '../runs/options.ts'

const display = { width: 4112, height: 2294, ratio: 2 }
const record = (segment = 'still', more: Partial<TruthRecord> = {}): TruthRecord => ({
  page: 'a-first-world',
  scenario: 'tour',
  segments: ['walk', 'still'],
  segment,
  display,
  commit: 'base0000000000',
  samples: 16,
  settings: TRUTH_SETTINGS,
  seconds: 41.5,
  framesToHold: 70,
  image: '',
  ...more,
})
const subject = { page: 'a-first-world', scenario: 'tour', segments: ['walk', 'still'], display }
/** The options a run is judged by: only what the truths read. */
const options = {
  ...subject,
  name: subject.page,
  scenario: {
    name: 'tour',
    segments: [{ name: 'walk' }, { name: 'still', capture: true }],
  },
} as unknown as BenchOptions

/** A truth folder holding a record and an image for each of `segments`. */
function folder(...segments: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'truth-'))
  for (const segment of segments) {
    writeTruthRecord(dir, record(segment))
    writeFileSync(`${truthStem(dir, segment)}.png`, 'png')
  }
  return dir
}

test('a truth is read as it was written, its image beside it', () => {
  const dir = folder('still')
  assert.deepEqual(
    readTruthRecord(dir, 'still'),
    record('still', { image: `${truthStem(dir, 'still')}.png` }),
  )
  assert.equal(truthStem(dir, 'turn left'), join(dir, 'turn-left'))
})

test('a truth drawn for another page, scenario, segment list or display is refused by name', () => {
  assert.doesNotThrow(() => checkTruth(record(), subject))
  const refused = (key: keyof typeof subject, value: unknown, code: string) =>
    assert.throws(() => checkTruth(record(), { ...subject, [key]: value }), {
      message: new RegExp(`^${code}`),
    })
  refused('page', 'long-district', 'BENCH_TRUTH_PAGE')
  refused('scenario', 'orbit', 'BENCH_TRUTH_SCENARIO')
  refused('segments', ['walk'], 'BENCH_TRUTH_SEGMENTS')
  refused('display', { ...display, ratio: 1 }, 'BENCH_TRUTH_DISPLAY')
})

test('a truth of another commit is judged: the candidate is held to its base’s truth', () => {
  assert.doesNotThrow(() => checkTruth(record('still', { commit: 'another000000' }), subject))
})

test('a run reads the truth of every segment it captures, and none missing passes', () => {
  const truths = loadTruths(folder('still'), options)
  assert.deepEqual([...truths.keys()], ['still'])
  const empty = mkdtempSync(join(tmpdir(), 'truth-'))
  mkdirSync(empty, { recursive: true })
  assert.throws(() => loadTruths(empty, options), { message: /^BENCH_TRUTH_MISSING/ })
  const other = folder('still')
  writeTruthRecord(other, record('still', { page: 'long-district' }))
  assert.throws(() => loadTruths(other, options), { message: /^BENCH_TRUTH_PAGE/ })
})

test('a truth run draws the reference mode at the preset and the maxima, over the run’s own groups', () => {
  const env: NodeJS.ProcessEnv = {
    BENCH_WORLD: JSON.stringify({
      shadows: { shadowRayCountDirectional: 1, shadowDistanceScale: 2 },
      sky: { a: 1 },
    }),
  }
  truthEnvironment(env)
  assert.deepEqual(JSON.parse(env.BENCH_REFERENCE!), { factor: 4, holdFrames: 1200 })
  assert.equal(env.BENCH_QUALITY, 'cinematic')
  const groups = JSON.parse(env.BENCH_WORLD!)
  assert.equal(groups.shadows.shadowRayCountDirectional, 16, 'the maxima win')
  assert.equal(groups.shadows.shadowDistanceScale, 2, 'the rest is the run’s')
  assert.deepEqual(groups.sky, { a: 1 })
  assert.ok(groups.reflections.reflectionMaxFramesAccumulated > 12)
})
