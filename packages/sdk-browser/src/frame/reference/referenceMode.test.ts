import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { REFERENCE_DEFAULTS } from '../../../../sdk-core/src/contracts/referenceDefaults.ts'
import { EXPLORER_OPTIONS_SCHEMA } from '../../../../sdk-core/src/llm/explorerOptionsSchema.ts'
import { referenceOptions } from './referenceMode.ts'
import { REFERENCE_APPROXIMATIONS } from './referenceApproximations.ts'
import { sessionOptions } from '../../session/world/options.ts'

const BOSS = { manifestUrl: 'm.json', width: 1728, height: 1117, pixelRatio: 2 }

test('outside reference mode, the options are the page’s own, untouched', () => {
  const options = { ...BOSS, renderScale: 'auto' as const }
  const opened = referenceOptions(options)
  assert.equal(opened.options, options)
  assert.equal(opened.reference, null)
})

test('reference mode switches off every approximation it names, whatever the page asked', () => {
  const asked = { ...BOSS, reference: true, renderScale: 0.5, temporalAntialiasing: true }
  const { options, reference } = referenceOptions(asked)
  assert.deepEqual(reference?.mode.approximations, REFERENCE_APPROXIMATIONS)
  assert.deepEqual(
    [...REFERENCE_APPROXIMATIONS],
    ['renderScale', 'temporalReuse', 'shadowResolution', 'supersampling', 'wallClock'],
  )
  assert.equal(options.renderScale, 1, 'renderScale: the display itself')
  assert.equal(options.temporalAntialiasing, false, 'temporalReuse: no temporal resolve')
  assert.equal(options.pixelRatio, 2, 'the canvas keeps the display’s pixels')
})

test('the defaults are one number each for the engine, its documentation and its schema', () => {
  const { mode } = referenceOptions({ ...BOSS, reference: true }).reference!
  assert.deepEqual(
    [mode.factor, mode.samples, mode.holdFrames, mode.holdSeconds, mode.samplesSeconds],
    [
      REFERENCE_DEFAULTS.factor,
      REFERENCE_DEFAULTS.factor ** 2,
      REFERENCE_DEFAULTS.holdFrames,
      REFERENCE_DEFAULTS.holdSeconds,
      REFERENCE_DEFAULTS.samplesSeconds,
    ],
  )
  const schema = JSON.stringify(EXPLORER_OPTIONS_SCHEMA.properties?.reference)
  for (const [name, value] of Object.entries(REFERENCE_DEFAULTS))
    assert.ok(schema.includes(`${name} ${value}`), `the schema says ${name} ${value}`)
  // The `@defaultValue` of each option, read from the source the API pages are made from.
  const source = readFileSync(new URL('./referenceMode.ts', import.meta.url), 'utf8')
  for (const [name, value] of Object.entries(REFERENCE_DEFAULTS))
    assert.match(source, new RegExp(`@defaultValue ${value} \\*/\\s*${name}\\?`))
})

test('the page asks another factor or hold; a value the mode cannot draw is refused by name', () => {
  const { mode } = referenceOptions({
    ...BOSS,
    reference: { factor: 4, holdFrames: 90, holdSeconds: 12.5, samplesSeconds: 30 },
  }).reference!
  assert.deepEqual(
    [mode.factor, mode.samples, mode.holdFrames, mode.holdSeconds, mode.samplesSeconds, mode.last],
    [4, 16, 90, 12.5, 30, null],
  )
  for (const asked of [
    { factor: 0 },
    { factor: 2.5 },
    { factor: 3 },
    { factor: 12 },
    { holdFrames: -1 },
    { holdFrames: 1 },
    { factor: NaN },
    { holdSeconds: 0 },
    { holdSeconds: Infinity },
    { samplesSeconds: 0 },
  ])
    assert.throws(() => referenceOptions({ ...BOSS, reference: asked }), {
      code: 'INVALID_REFERENCE',
    })
})

test('the mode is read only: what it draws cannot be written, and only a capture records what it drew', () => {
  const { mode, keep } = referenceOptions({ ...BOSS, reference: { factor: 2 } }).reference!
  assert.throws(() => Object.assign(mode, { factor: 8 }), TypeError)
  assert.throws(() => Object.assign(mode, { last: null }), TypeError)
  assert.equal(mode.samples, 4)
  keep({ holdFrames: 7, holdSeconds: 0.5, width: 2, height: 1 })
  assert.deepEqual(mode.last, { holdFrames: 7, holdSeconds: 0.5, width: 2, height: 1 })
  assert.throws(() => Object.assign(mode.last!, { holdFrames: 1 }), TypeError)
})

test('a world hands its sessions the reference mode the page asked (`sessionOptions`)', () => {
  const reference = { factor: 4, holdSeconds: 30 }
  assert.deepEqual(sessionOptions({ reference }, {}).reference, reference)
  assert.equal(sessionOptions({}, {}).reference, undefined)
})
