// A group the page bounds, `{ min, max }` with either left out, at creation or later: it draws the
// preset's level brought within its bounds through every preset change, written as the preset's
// into the settings the frames read, and nothing while that level stands; a level of the page's
// own replaces them, `'preset'` gives the group back unbounded, the bounds it keeps are its own
// copy, and bounds that hold no level or another shape are refused by name, those of neither end
// by the compiler too. Under `auto`, the benchmark's answer within them
// (`qualityBenchmark.test.ts`).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { QualityLevel } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import { checkQualityOptions } from './quality.ts'
import { quality, WORLD_SETTINGS } from './quality.fixture.ts'

/** `asked` as a page without types may give it, past the compiler, which refuses it. */
const untyped = (asked: unknown) => asked as never

/** The groups bounded, each with its bounds: a least level alone, a most alone, both. */
const BOUNDS = {
  viewDistance: { min: 'balanced' },
  shadows: { max: 'fine' },
  textures: { min: 'balanced', max: 'fine' },
} as const
/** A setting each of the bounded groups' levels writes, in their order. */
const WRITTEN = ['cutViewDistanceScale', 'shadowDistanceScale', 'textureMaxAnisotropy'] as const

/** What is written into `settings` from now on, a value set or cleared, by name and layer. */
function writes(settings: ReturnType<typeof quality>['settings']) {
  const written: { name: keyof typeof WORLD_SETTINGS; source: string }[] = []
  const { set, clear } = settings
  settings.set = (name, value, source) => {
    written.push({ name, source })
    set(name, value, source)
  }
  settings.clear = (name, source) => {
    written.push({ name, source })
    clear(name, source)
  }
  return written
}

test('a bounded group draws each preset brought within its bounds: min alone, max alone or both', () => {
  const { settings, quality: q } = quality({ preset: 'cinematic', groups: BOUNDS })
  // Each preset: the bounded groups' levels, what they write, and the preset read back — `custom`
  // once a bounded group draws another level than the preset's.
  const rows = {
    smooth: [['balanced', 'smooth', 'balanced'], [0.6, 0.6, 2], 'custom'],
    balanced: [['balanced', 'balanced', 'balanced'], [0.6, 0.7, 2], 'balanced'],
    fine: [['fine', 'fine', 'fine'], [0.8, 0.85, 4], 'fine'],
    max: [['max', 'fine', 'fine'], [1, 0.85, 4], 'custom'],
    cinematic: [['cinematic', 'fine', 'fine'], [10, 0.85, 4], 'custom'],
  }
  const groups = Object.keys(BOUNDS) as (keyof typeof BOUNDS)[]
  for (const [preset, [levels, values, read]] of Object.entries(rows)) {
    q.preset = preset as keyof typeof rows
    assert.deepEqual(
      groups.map((group) => q.get(group)),
      levels,
      preset,
    )
    assert.deepEqual(
      WRITTEN.map((name) => settings.get(name)),
      values,
      preset,
    )
    assert.equal(q.preset, read, preset)
  }
  assert.equal(q.get('foliage'), 'cinematic', 'a group the page leaves free: the preset')
})

test("a level of the page's own replaces the bounds; 'preset' gives the group back unbounded", () => {
  const { settings, quality: q } = quality({
    preset: 'smooth',
    groups: { viewDistance: { min: 'fine' } },
  })
  const drawn = () => [q.get('viewDistance'), settings.get('cutViewDistanceScale')]
  assert.deepEqual(q.asked('viewDistance'), { min: 'fine' }, 'the bounds given at creation')
  assert.deepEqual(drawn(), ['fine', 0.8])
  q.set('viewDistance', 'balanced')
  assert.equal(q.asked('viewDistance'), 'balanced', 'a level of its own: the bounds gone')
  q.preset = 'max'
  assert.deepEqual(drawn(), ['balanced', 0.6], 'which no preset moves')
  q.set('viewDistance', { max: 'fine' })
  assert.deepEqual(drawn(), ['fine', 0.8], "bounded again: the preset's level, within them")
  q.set('viewDistance', 'preset')
  assert.equal(q.asked('viewDistance'), 'preset')
  assert.deepEqual(drawn(), ['max', 1], "given back: the preset's level, unbounded")
  assert.equal(q.preset, 'max')
})

test('the bounds a group keeps are its own: those the page gave or read, changed after, move nothing', () => {
  const { settings, quality: q } = quality({ preset: 'cinematic' })
  const given: { max: QualityLevel } = { max: 'fine' }
  q.set('shadows', given)
  given.max = 'smooth'
  const read = q.asked('shadows')
  assert.ok(typeof read === 'object', 'bounds read back')
  read.max = 'balanced'
  assert.deepEqual(q.asked('shadows'), { max: 'fine' }, 'what the group asks')
  assert.equal(q.get('shadows'), 'fine', 'the level it draws')
  assert.equal(settings.get('shadowDistanceScale'), 0.85, 'what the frames read')
  q.preset = 'max'
  assert.equal(q.get('shadows'), 'fine', 'within the bounds it keeps, through a preset change')
})

test('a value the page set by hand holds over a bounded group, as over a preset', () => {
  const { settings, quality: q } = quality({ preset: 'smooth' })
  settings.set('cutViewDistanceScale', 3, 'page')
  q.set('viewDistance', { min: 'fine' })
  q.preset = 'balanced'
  assert.equal(q.get('viewDistance'), 'fine')
  assert.equal(settings.get('pixelError'), 1, "the group's other settings, at its level")
  assert.equal(settings.get('cutViewDistanceScale'), 3, 'the page, over the bounded level')
  assert.equal(settings.source('cutViewDistanceScale'), 'page')
})

test('bounds that hold no level, or an unknown one, are refused by name as a level is, at creation or later', () => {
  const { quality: q } = quality()
  const refused = [
    [/^Error: QUALITY_LEVEL: no level from fine to balanced$/, { min: 'fine', max: 'balanced' }],
    [/^Error: QUALITY_LEVEL: no level ultra$/, { max: 'ultra' }],
    [/^Error: QUALITY_LEVEL: no level null$/, { min: null }],
    // Bounds of neither end bound nothing: `'preset'` alone gives a group back unbounded.
    [/^Error: QUALITY_LEVEL: no level \{\}$/, {}],
    [/^Error: QUALITY_LEVEL: no level \{min\}$/, { min: undefined }],
  ] as const
  for (const [message, bounds] of refused) {
    assert.throws(() => q.set('shadows', untyped(bounds)), message)
    assert.throws(() => checkQualityOptions({ groups: { shadows: untyped(bounds) } }), message)
  }
  assert.equal(q.asked('shadows'), 'preset', 'refused, the group stands as it was')
  checkQualityOptions({
    groups: { shadows: { min: 'fine', max: 'fine' }, foliage: { max: 'smooth' } },
  })
})

test('bounds that name anything but min and max, or come as a list, are refused as an unknown level is', () => {
  const { quality: q } = quality({ preset: 'fine', groups: { shadows: { max: 'balanced' } } })
  const cycle: { self?: object } = {}
  cycle.self = cycle
  const refused = [
    [/^Error: QUALITY_LEVEL: no level \{minn\}$/, { minn: 'fine' }],
    [/^Error: QUALITY_LEVEL: no level \{min,minn\}$/, { min: 'fine', minn: 'smooth' }],
    // Named by their keys alone, one left `undefined` too: no value of theirs is read.
    [/^Error: QUALITY_LEVEL: no level \{min,step\}$/, { min: 'fine', step: undefined }],
    [/^Error: QUALITY_LEVEL: no level \{max,loop\}$/, { max: 'fine', loop: cycle }],
    [/^Error: QUALITY_LEVEL: no level \{min,count\}$/, { min: 'fine', count: 10n }],
    [/^Error: QUALITY_LEVEL: no level \[0\]$/, ['fine']],
    // A list, even one that holds a `min`.
    [/^Error: QUALITY_LEVEL: no level \[min\]$/, Object.assign([], { min: 'fine' })],
  ] as const
  for (const [message, bounds] of refused) {
    assert.throws(() => q.set('shadows', untyped(bounds)), message)
    assert.throws(() => checkQualityOptions({ groups: { shadows: untyped(bounds) } }), message)
  }
  assert.deepEqual(q.asked('shadows'), { max: 'balanced' }, 'refused before anything changes')
  assert.equal(q.get('shadows'), 'balanced')
})

test('the compiler refuses bounds of neither end and takes back what asked reads', () => {
  const { quality: q } = quality()
  const refused = /^Error: QUALITY_LEVEL: no level \{(min)?\}$/
  // @ts-expect-error -- bounds of neither end
  assert.throws(() => q.set('shadows', {}), refused)
  // @ts-expect-error -- an end left `undefined` is no end
  assert.throws(() => q.set('shadows', { min: undefined }), refused)
  // @ts-expect-error -- the same at creation
  assert.throws(() => checkQualityOptions({ groups: { shadows: {} } }), refused)
  // @ts-expect-error -- the same at creation
  assert.throws(() => checkQualityOptions({ groups: { shadows: { min: undefined } } }), refused)
  assert.equal(q.asked('shadows'), 'preset', 'refused, the group stands as it was')
  q.set('shadows', { max: 'fine' })
  q.set('shadows', q.asked('shadows'))
  assert.deepEqual(q.asked('shadows'), { max: 'fine' }, 'the bounds read, given back as they stand')
})

test('a bounded group whose level stands writes nothing; a free group given back, its release alone', () => {
  const { settings, quality: q } = quality({ preset: 'fine' })
  const written = writes(settings)
  q.set('shadows', { max: 'max' })
  q.set('shadows', { min: 'balanced', max: 'fine' })
  assert.deepEqual(written, [], 'bounds given, then changed: the level the preset gives stands')
  const shadows = () =>
    written.filter(({ name }) => (WORLD_SETTINGS[name] as { group?: string }).group === 'shadows')
  q.preset = 'cinematic'
  assert.deepEqual(shadows(), [], 'a preset that moves the free groups')
  assert.notEqual(written.length, 0, 'which take it')
  q.preset = 'smooth'
  assert.equal(q.get('shadows'), 'balanced')
  assert.notEqual(shadows().length, 0, 'a preset that moves it within its bounds writes it')
  written.length = 0
  q.set('foliage', 'preset')
  assert.deepEqual(
    new Set(written.map(({ source }) => source)),
    new Set(['page']),
    "the page's values of its settings released, nothing written into the preset's layer",
  )
})
