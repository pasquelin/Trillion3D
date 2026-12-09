// A count is a whole number from its least up, refused in those words; a non-negative number is a
// finite one of at least zero: the two a family's rules write through one constructor each; two
// readings of a family differ where one of its settings does (`shadowOptions.test.ts` reads the
// shadow rules).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CUT_RULES } from './cutOptions.ts'
import { temperatureColour } from '../scene/light/temperatureColour.ts'
import { temperatureFactor } from '../scene/light/blackBody.ts'
import { defineModule, mergeModuleParts, resolveModuleOption } from '../modules/descriptor.ts'
import {
  choiceSetting,
  countSetting,
  distanceSetting,
  nonNegativeSetting,
  nonZeroSetting,
  resolveSetting,
  resolveSettings,
  rulesOf,
  settingsDiffer,
  vectorSetting,
  settingsWatch,
  resolveSettingsStamped,
  settingsWritten,
  trackSettings,
  settingsRevision,
} from './settingRules.ts'
import { TESSELLATION_RULES } from './tessellationOptions.ts'
import { collectUntil } from '../runtime/collect.fixture.ts'
import { VOLUMETRIC_FOG_RULES } from './volumetricFogOptions.ts'
import { near } from '../../../math/src/float/near.fixture.ts'

test('a count takes whole numbers from its least up and refuses the rest in words', () => {
  const frames = countSetting('frames', 5, 0),
    cells = countSetting('cells', 4, 1)
  assert.equal(resolveSetting(frames, 0), 0)
  assert.equal(resolveSetting(cells, null), 4)
  assert.throws(() => resolveSetting(cells, 0), /a whole number of at least 1, got 0/)
  assert.throws(() => resolveSetting(frames, 1.5), /a whole number of at least 0, got 1.5/)
  assert.throws(() => resolveSetting(frames, -1), /at least 0/)
})

test('a non-negative setting takes any finite number of at least zero', () => {
  const scale = nonNegativeSetting('scale', 1)
  assert.equal(resolveSetting(scale, 0), 0)
  assert.equal(resolveSetting(scale, 2.5), 2.5)
  assert.throws(() => resolveSetting(scale, -0.1), /a finite number of at least 0/)
  assert.throws(() => resolveSetting(scale, Infinity), /a finite number of at least 0/)
})

test('a non-negative setting refuses in the words its rule is given, the number’s range kept', () => {
  const bias = nonNegativeSetting('bias', 0.1, 'a finite number of centimetres of at least 0')
  assert.equal(resolveSetting(bias, 0), 0)
  assert.equal(resolveSetting(bias, undefined), 0.1)
  assert.throws(
    () => resolveSetting(bias, -1),
    /a finite number of centimetres of at least 0, got -1/,
  )
  assert.throws(() => resolveSetting(bias, NaN), /a finite number of centimetres of at least 0/)
})

test('a distance takes metres, true for its default and false for none, and refuses the rest in words', () => {
  const reach = distanceSetting('reach', 400)
  assert.deepEqual(
    [undefined, null, true, false, 0, 90.5].map((option) => resolveSetting(reach, option)),
    [400, 400, 400, 0, 0, 90.5],
  )
  for (const bad of [-1, NaN, Infinity, '400', {}, [1]])
    assert.throws(
      () => resolveSetting(reach, bad as never),
      /reach: must be a finite number of metres of at least 0, true or false/,
      String(bad),
    )
  // The switch is the distance's alone: a number rule takes no boolean.
  assert.throws(
    () => resolveSetting(nonNegativeSetting('scale', 1), true as never),
    /scale: must be/,
  )
  const rules = rulesOf({ reach })
  assert.deepEqual(resolveSettings(rules, { reach: false }), { reach: 0 })
})

test('two readings of a family differ where one of its settings does', () => {
  const rules = rulesOf({
    frames: countSetting('frames', 5, 0),
    scale: nonNegativeSetting('scale', 1),
  })
  const used = resolveSettings(rules, { scale: 2 })
  assert.equal(settingsDiffer(rules, used, resolveSettings(rules, { scale: 2 })), false)
  assert.equal(settingsDiffer(rules, used, resolveSettings(rules, { scale: 3 })), true)
  assert.equal(settingsDiffer(rules, used, resolveSettings(rules, { scale: 2, frames: 6 })), true)
})

// A module's option is read by one resolver, and the sources' parts merge field by field.
test('a module option is true, false, silent or an object of its parts, and nothing else', () => {
  const sky = defineModule({
    name: 'sky',
    summary: 'A sky of a test.',
    enabledByDefault: false,
    requires: [],
    parts: ['clouds'],
  })
  assert.deepEqual(resolveModuleOption(sky, true), { parts: {} })
  assert.equal(resolveModuleOption(sky, false), false)
  assert.equal(resolveModuleOption(sky, null), undefined)
  assert.throws(() => resolveModuleOption(sky, { fog: true }), /unknown part "fog"/)
  assert.throws(() => resolveModuleOption(sky, { clouds: 3 as never }), /neither a boolean/)
  const stronger = { parts: { clouds: { a: 1 } } },
    weaker = { parts: { clouds: { a: 2, b: 3 } } }
  assert.deepEqual(mergeModuleParts(sky, [stronger, weaker]), { clouds: { a: 1, b: 3 } })
  assert.deepEqual(mergeModuleParts(sky, [{ parts: { clouds: false } }, weaker]), { clouds: false })
})

test('a vector takes finite numbers of its default length, and two readings compare by parts', () => {
  const colour = vectorSetting('colour', [0.1, 0.2, 0.3])
  assert.deepEqual(resolveSetting(colour, null), [0.1, 0.2, 0.3])
  assert.deepEqual(resolveSetting(colour, [1, 0, 0]), [1, 0, 0])
  assert.throws(() => resolveSetting(colour, [1, 0]), /an array of 3 finite numbers, got 1,0/)
  assert.throws(() => resolveSetting(colour, [1, 0, Infinity]), /an array of 3 finite numbers/)
  const rules = rulesOf({ colour })
  const used = resolveSettings(rules, { colour: [1, 0, 0] })
  assert.equal(settingsDiffer(rules, used, resolveSettings(rules, { colour: [1, 0, 0] })), false)
  assert.equal(settingsDiffer(rules, used, resolveSettings(rules, { colour: [1, 0, 1] })), true)
})

test('the temperature colour is white off, and a black body clamped to 1000..15000 K on', () => {
  const close = (got: readonly number[], want: readonly number[]) =>
    near(got, want, 'the temperature colour', 1e-4)
  const off = { useTemperature: false, temperatureKelvin: 6500 }
  assert.deepEqual(temperatureColour([0.5, 0.6, 0.7], off), [0.5, 0.6, 0.7])
  close(temperatureFactor(1000), [4.60024713, 0.0397531, 0])
  close(temperatureFactor(6500), [1.04415519, 0.98326854, 1.03569215])
  close(temperatureFactor(15000), [0.78461866, 0.99252683, 1.70842794])
  assert.deepEqual(temperatureFactor(10), temperatureFactor(1000))
  assert.deepEqual(temperatureFactor(1e6), temperatureFactor(15000))
  const on = { useTemperature: true, temperatureKelvin: 6500 }
  assert.deepEqual(temperatureColour([1, 1, 1], on), temperatureFactor(6500))
})

test('a level rule — a choice whose first name is off — also takes true for its default and false for off', () => {
  const quality = choiceSetting('quality', 'high', ['off', 'low', 'high'] as const)
  assert.deepEqual(
    ([undefined, null, true, false, 'low', 'off'] as const).map((option) =>
      resolveSetting(quality, option),
    ),
    ['high', 'high', 'high', 'off', 'low', 'off'],
  )
  assert.throws(
    () => resolveSetting(quality, 'ultra' as never),
    /one of 'off', 'low', 'high', true or false/,
  )
  // Any other choice, and a number, take no switch: a boolean is refused as it was.
  const mode = choiceSetting('mode', 'auto', ['auto', 'manual'] as const)
  assert.throws(() => resolveSetting(mode, true as never), /one of 'auto', 'manual', got true/)
  assert.throws(
    () => resolveSetting(CUT_RULES.cutViewDistanceScale, true as never),
    /a finite number/,
  )
})

test('a watch of a family reads it into one object and says whether any setting moved since the last reading that moved', () => {
  const rules = rulesOf({
    frames: countSetting('frames', 5, 0),
    scale: nonNegativeSetting('scale', 1),
  })
  const watch = settingsWatch(rules)
  const first = watch.read({})
  assert.deepEqual([watch.moved, first.frames, first.scale], [true, 5, 1])
  assert.deepEqual(
    [watch.read({ scale: 1 }) === first, watch.moved],
    [true, false],
    'the same object, nothing moved',
  )
  watch.read({ scale: 2 })
  assert.deepEqual([watch.moved, first.scale], [true, 2])
  watch.read({ scale: 2, frames: 5 })
  assert.equal(watch.moved, false)
  watch.read({ frames: 6 })
  assert.deepEqual([watch.moved, first.frames, first.scale], [true, 6, 1])
})

test('the tessellation rules have their defaults and refuse what they do not take', () => {
  assert.deepEqual(resolveSettings(TESSELLATION_RULES, {}), {
    tessellation: true,
    tessellationDicingRate: 2,
    tessellationMaxPatchesPerGroup: 5,
    tessellationMaxCandidatePatches: 2 * 1048576,
    tessellationMaxVisiblePatches: 2 * 1048576,
    tessellationShadowsDirectional: true,
    tessellationShadowsLocal: true,
  })
  const rate = TESSELLATION_RULES.tessellationDicingRate
  assert.equal(resolveSetting(rate, 0.5), 0.5)
  assert.throws(() => resolveSetting(rate, 0), /a finite number of pixels above zero, got 0/)
  assert.throws(
    () => resolveSetting(TESSELLATION_RULES.tessellationMaxPatchesPerGroup, 0),
    /a whole number of at least 1, got 0/,
  )
  assert.throws(
    () => resolveSetting(TESSELLATION_RULES.tessellationMaxVisiblePatches, 134217728),
    /a whole number from 1 to 134217727/,
  )
  assert.throws(
    () => resolveSetting(TESSELLATION_RULES.tessellation, 'yes' as never),
    /true or false/,
  )
})

test('a non-zero setting takes any finite number but zero', () => {
  const spread = nonZeroSetting('spread', 32, 'any number but 0')
  assert.equal(resolveSetting(spread, -4), -4)
  assert.equal(resolveSetting(spread, 1e6), 1e6)
  assert.throws(() => resolveSetting(spread, 0), /any number but 0, got 0/)
  assert.throws(() => resolveSetting(spread, NaN), /any number but 0/)
})

test('the fog volume’s numbers take what the engines that fixed them let them take', () => {
  const rules = VOLUMETRIC_FOG_RULES
  // A history share past 1 or below 0 extrapolates the history; a lamp softening, a sample scatter, a
  // surface lift and its range are any number — a negative lift puts none.
  for (const name of [
    'volumetricFogHistoryShare',
    'volumetricFogLampSoftening',
    'volumetricFogSampleScatter',
    'volumetricFogSurfaceLift',
    'volumetricFogLiftRange',
    'volumetricFogEdgeFade',
    'volumetricFogReadJitter',
  ] as const)
    for (const value of [-3, 0, 1.5, 40])
      assert.equal(resolveSetting(rules[name], value), value, `${name} ${value}`)
  // The slice spread of 0 is a grid of NaN: refused, any other number taken.
  assert.equal(resolveSetting(rules.volumetricFogSliceSpread, -8), -8)
  assert.throws(
    () => resolveSetting(rules.volumetricFogSliceSpread, 0),
    /volumetricFogSliceSpread: must be a finite number but 0, which the slices divide by, got 0/,
  )
})

test('a stamped reading reads a tracked context once until a write, and an untracked one every time', () => {
  const rules = rulesOf({ scale: nonNegativeSetting('scale', 1) })
  const into = { scale: 0 }
  const mine = trackSettings({ scale: 2 } as { scale?: number })
  resolveSettingsStamped(rules, mine, into)
  assert.equal(into.scale, 2)
  mine.scale = 3 // in place, no write named: the reading stands
  resolveSettingsStamped(rules, mine, into)
  assert.equal(into.scale, 2)
  const revision = settingsRevision(mine)
  const other = trackSettings({ scale: 2 } as { scale?: number })
  settingsWritten(other)
  assert.equal(
    settingsRevision(mine),
    revision,
    'another context’s write: its revision alone moves',
  )
  settingsWritten(mine)
  assert.notEqual(settingsRevision(mine), revision)
  resolveSettingsStamped(rules, mine, into)
  assert.equal(into.scale, 3)
  assert.ok(Number.isNaN(settingsRevision({})), 'an untracked context has no revision')
  const loose = { scale: 5 }
  resolveSettingsStamped(rules, loose, into)
  loose.scale = 6
  resolveSettingsStamped(rules, loose, into)
  assert.equal(into.scale, 6)
})

test("a stamped reading, a module's for good, holds the context it was last read from weakly", async () => {
  const rules = rulesOf({ scale: nonNegativeSetting('scale', 1) })
  const into = { scale: 0 }
  const context = (() => {
    const session = trackSettings({ scale: 4 } as { scale?: number })
    resolveSettingsStamped(rules, session, into)
    return new WeakRef(session)
  })()
  assert.equal(into.scale, 4)
  assert.ok(await collectUntil(() => !context.deref()), 'the closed session’s context let go')
  const next = trackSettings({ scale: 7 } as { scale?: number })
  resolveSettingsStamped(rules, next, into)
  assert.equal(into.scale, 7, 'the next one read anew')
})

test('two contexts sharing one reading object are each read right when they alternate, tracked or not', () => {
  const rules = rulesOf({ scale: nonNegativeSetting('scale', 1) })
  const into = { scale: 0 }
  const one = trackSettings({ scale: 1 } as { scale?: number }),
    two = trackSettings({ scale: 2 } as { scale?: number }),
    loose = { scale: 9 }
  for (const [context, want] of [
    [one, 1],
    [two, 2],
    [one, 1],
    [loose, 9],
    [one, 1], // the loose reading overwrote `into`: the stamp of `one` no longer vouches for it
  ] as const) {
    resolveSettingsStamped(rules, context, into)
    assert.equal(into.scale, want)
  }
})
