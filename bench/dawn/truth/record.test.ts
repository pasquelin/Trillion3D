import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  capturedShots,
  checkTruth,
  defaultTruthDir,
  loadTruths,
  readTruthRecord,
  shotName,
  truthStem,
  truthSubject,
  writeTruthRecord,
  type TruthRecord,
} from './record.ts'
import { GHOST_SETTINGS, referenceEnvironment, TRUTH_SETTINGS, truthTimeoutS } from './settings.ts'
import { SHADOW_RULES } from '../../../packages/sdk-core/src/contracts/shadowOptions.ts'
import { REFLECTION_RULES } from '../../../packages/sdk-core/src/contracts/reflectionOptions.ts'
import { settingFits } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import type { BenchOptions } from '../runs/options.ts'

const display = { width: 4112, height: 2294, ratio: 2 }
/** The options a run is judged by: what the truths read, a track segment among them. */
const options = {
  name: 'a-first-world',
  display,
  featuresOff: ['atomic-vec2u-min-max'],
  profileName: 'desktop',
  switches: ['trillion3dX=1'],
  search: '?trillion3dX=1',
  scenario: {
    name: 'tour',
    segments: [
      { name: 'walk', frames: 60 },
      { name: 'still', frames: 30, capture: true },
      { name: 'path', capture: true, track: { shots: [12, 3, 12] } },
    ],
  },
} as unknown as BenchOptions
const subject = truthSubject(options)
const record = (shot = 'still', more: Partial<TruthRecord> = {}): TruthRecord => ({
  ...subject,
  segment: shot,
  shot,
  commit: 'base0000000000',
  samples: 16,
  settings: TRUTH_SETTINGS,
  seconds: 41.5,
  framesToHold: 70,
  secondsToHold: 12,
  image: '',
  ...more,
})

/** A truth folder holding a record and an image for each of `shots`. */
function folder(...shots: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'truth-'))
  for (const shot of shots) {
    writeTruthRecord(dir, record(shot))
    writeFileSync(`${truthStem(dir, shot)}.png`, 'png')
  }
  return dir
}

test('a camera is a segment’s last frame or a shot of its path, named as its canvas capture is', () => {
  assert.equal(shotName('turn left'), 'turn-left')
  assert.equal(shotName('variant:still', 7), 'variant-still-f00007')
  assert.deepEqual(capturedShots(options.scenario), ['still', 'path-f00012', 'path-f00003'])
})

test('a truth is read as it was written, its image beside it', () => {
  const dir = folder('still')
  assert.deepEqual(
    readTruthRecord(dir, 'still'),
    record('still', { image: `${truthStem(dir, 'still')}.png` }),
  )
})

test('a truth drawn for another subject is refused by name: page, scenario or its content, display, features, profile, switches', () => {
  assert.doesNotThrow(() => checkTruth(record(), subject))
  const refused = (key: keyof typeof subject, value: unknown) =>
    assert.throws(() => checkTruth(record(), { ...subject, [key]: value }), {
      message: new RegExp(`^BENCH_TRUTH_${key.toUpperCase()}`),
    })
  refused('page', 'long-district')
  refused('scenario', 'orbit')
  refused('display', { ...display, ratio: 1 })
  refused('featuresOff', [])
  refused('profile', 'mobile')
  refused('switches', [])
  refused('search', '')
  // The scenario's file edited under the same name: another digest.
  const edited = structuredClone(options.scenario)
  edited.segments[1]!.frames = 31
  refused('digest', truthSubject({ ...options, scenario: edited }).digest)
})

test('a truth of another commit is judged: the candidate is held to its base’s truth', () => {
  assert.doesNotThrow(() => checkTruth(record('still', { commit: 'another000000' }), subject))
})

test('a run reads the truth of every camera it captures, each shot of a path its own; none missing passes', () => {
  const truths = loadTruths(folder('still', 'path-f00003', 'path-f00012'), options)
  assert.deepEqual([...truths.keys()], ['still', 'path-f00012', 'path-f00003'])
  assert.throws(() => loadTruths(folder('still', 'path-f00012'), options), {
    message: /^BENCH_TRUTH_MISSING: no truth of path-f00003/,
  })
  const other = folder('still', 'path-f00003', 'path-f00012')
  writeTruthRecord(other, record('still', { page: 'long-district' }))
  assert.throws(() => loadTruths(other, options), { message: /^BENCH_TRUTH_PAGE/ })
})

test('the default truth folder is kept out of the outputs, one a page, scenario and commit', () => {
  const at = defaultTruthDir('a-first-world', 'tour', '0123456789abcdef', false)
  assert.match(at, /\.mesure\/truth\/a-first-world-tour\/0123456789$/)
  assert.doesNotMatch(at, /\.mesure\/out/)
  assert.notEqual(at, defaultTruthDir('a-first-world', 'tour', 'fedcba9876543210', false))
  assert.match(defaultTruthDir('a-first-world', 'tour', '0123456789abcdef', true), /-dirty$/)
})

test('a truth run draws the reference mode at the preset and the maxima, over the run’s own groups', () => {
  const env: NodeJS.ProcessEnv = {
    BENCH_WORLD: JSON.stringify({
      shadows: { shadowRayCountDirectional: 1, shadowDistanceScale: 2 },
      sky: { a: 1 },
    }),
  }
  referenceEnvironment(env, TRUTH_SETTINGS)
  assert.deepEqual(JSON.parse(env.BENCH_REFERENCE!), {
    factor: 4,
    holdFrames: TRUTH_SETTINGS.holdFrames,
    holdSeconds: TRUTH_SETTINGS.holdSeconds,
    samplesSeconds: TRUTH_SETTINGS.samplesSeconds,
  })
  assert.equal(env.BENCH_QUALITY, 'cinematic')
  const groups = JSON.parse(env.BENCH_WORLD!)
  assert.equal(groups.shadows.shadowRayCountDirectional, 16, 'the maxima win')
  assert.ok(groups.shadows.shadowMaxPoolPages > 8192, 'a pool past the presets’ largest')
  assert.ok(
    groups.shadows.shadowMarchRayLengthScaleDirectional * 8 > 21,
    'a sun’s ray reaches an occluder 21 m over what the eye sees from 8 m',
  )
  assert.equal(groups.shadows.shadowDistanceScale, 2, 'the rest is the run’s')
  assert.deepEqual(groups.sky, { a: 1 })
  assert.ok(groups.reflections.reflectionMaxFramesAccumulated > 12)
})

test('each maximum is a setting of its group, within the range it takes', () => {
  const groups = { shadows: SHADOW_RULES, reflections: REFLECTION_RULES } as const
  for (const [group, maxima] of Object.entries(TRUTH_SETTINGS.maxima)) {
    const rules = groups[group as keyof typeof groups] as Record<
      string,
      Parameters<typeof settingFits>[0]
    >
    for (const [name, value] of Object.entries(maxima)) {
      assert.ok(rules[name], `${group}.${name} is a setting`)
      assert.ok(settingFits(rules[name]!, value), `${group}.${name} takes ${value}`)
    }
  }
})

test('a truth play’s timeout covers each camera’s hold and samples past the run’s own', () => {
  assert.equal(truthTimeoutS(600, 0), 600)
  assert.ok(truthTimeoutS(600, 3) - truthTimeoutS(600, 2) > TRUTH_SETTINGS.holdSeconds)
})

test('a ghost’s reference is drawn at the play’s own quality and settings, 64 samples, and held to them', () => {
  const world = '{"shadows":{"shadowMaxPoolPages":16384}}'
  const env: NodeJS.ProcessEnv = { BENCH_QUALITY: 'fine', BENCH_WORLD: world }
  referenceEnvironment(env, GHOST_SETTINGS)
  assert.equal(JSON.parse(env.BENCH_REFERENCE!).factor, 8, '64 samples a pixel')
  assert.deepEqual([env.BENCH_QUALITY, env.BENCH_WORLD], ['fine', world], 'the play’s own')
  const ghost = { ...options, ghost: 'reference' } as BenchOptions
  const held = truthSubject(ghost, env)
  assert.deepEqual([held.quality, held.world], ['fine', world])
  const drawn = record('still', { ...held, settings: GHOST_SETTINGS })
  assert.doesNotThrow(() => checkTruth(drawn, held))
  assert.throws(() => checkTruth(drawn, truthSubject(ghost, { ...env, BENCH_QUALITY: 'max' })), {
    message: /^BENCH_GHOST_QUALITY: the reference of still was drawn for quality "fine"/,
  })
  assert.throws(() => checkTruth(drawn, truthSubject(ghost, { ...env, BENCH_WORLD: '{}' })), {
    message: /^BENCH_GHOST_WORLD/,
  })
  // A browser's levels set over the preset are part of the quality: a play at others is refused.
  const groups = { ...env, BENCH_QUALITY_GROUPS: '{"shadows":"max"}' }
  assert.throws(() => checkTruth(drawn, truthSubject(ghost, groups)), {
    message: /^BENCH_GHOST_QUALITY: .* this run plays "fine \{\\"shadows\\":\\"max\\"\}"/,
  })
  assert.equal(truthSubject(options, env).quality, undefined, 'a truth is held at any quality')
})
