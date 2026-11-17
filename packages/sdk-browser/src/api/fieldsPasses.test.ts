// An effect pass's fields by name — a bloom's, a depth of field's, a motion blur's, an outline's,
// or a pass `world.effects` holds of no class known — are the writes its members make: the same
// values, the chain told the same, a value refused at the call by the rule the member reads
// (`FIELD_RANGES`), none refused alike, and nothing written then.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { effect, EffectChain, type EffectPass } from '../../../sdk-core/src/world/effect/index.ts'
import { createWorldEffects } from '../../../sdk-core/src/world/effect/defaultChain.ts'
import { FIELD_KINDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import { fieldPasses } from '../../../sdk-core/src/world/fields/fieldOwners.ts'
import type {
  FieldOwners,
  FieldTarget,
  PassOwner,
} from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import { fields, type Fields } from './fieldsFamily.ts'

/** The fields by name, loaded once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** Each effect pass the fields by name take, by its type, made of no option. */
const PASSES = fieldPasses()
type PassType = PassOwner

/** A fresh pass of `type` in a chain of its own, and the changes the chain heard. */
function chained<T extends PassType>(type: T) {
  const pass = PASSES[type]() as FieldOwners[T]
  const told = { changes: 0 }
  new EffectChain(() => void told.changes++, [pass as EffectPass])
  return { pass, told }
}

/** `type` as a refusal names it: `depthOfField`. */
const nameOf = (type: PassType) => type[0]!.toLowerCase() + type.slice(1)

/** Every field of `pass` by name, as `get` reads it. */
const valuesOf = (type: PassType, pass: FieldTarget) =>
  Object.keys(FIELD_KINDS[type]).map((field) => [field, byName.get(pass, field)])

test('a pass field written by name is the write its member makes: the same values, the chain told the same', () => {
  const writes: [PassType, string, unknown][] = [
    ['Bloom', 'intensity', 1.2],
    ['Bloom', 'threshold', 0.5],
    ['Bloom', 'method', 'gaussian'],
    ['DepthOfField', 'focusDistance', 4],
    ['DepthOfField', 'bladeCount', 8],
    ['DepthOfField', 'petzvalExclusionBox', [0.25, 0.5]],
    ['DepthOfField', 'enabled', false],
    ['MotionBlur', 'amount', 0.5],
    ['MotionBlur', 'motionBlurTargetFrameRate', 60],
    ['MotionBlur', 'cameraMotion', false],
    ['Outline', 'thickness', 4],
  ]
  for (const [type, field, value] of writes) {
    const [typed, named] = [chained(type), chained(type)]
    Object.assign(typed.pass, { [field]: value })
    byName.set(named.pass, field, value)
    assert.deepEqual(valuesOf(type, named.pass), valuesOf(type, typed.pass), `${type}.${field}`)
    assert.deepEqual([named.told.changes, typed.told.changes], [1, 1], `${type}.${field} told`)
  }
  // An outline's colour, held by its member, is set in place, as a page's code sets it.
  const [typed, named] = [chained('Outline'), chained('Outline')]
  const held = named.pass.color
  typed.pass.color.set('#00ff00')
  byName.set(named.pass, 'color', '#00ff00')
  assert.deepEqual(byName.get(named.pass, 'color'), [0, 1, 0])
  assert.equal(named.pass.color, held, 'set in place')
  assert.equal(named.told.changes, typed.told.changes)
})

/** What each pass refuses by name, the refusal naming its field and what it takes. */
const REFUSED: [PassType, string, unknown, RegExp][] = [
  [
    'Bloom',
    'intensity',
    -1,
    /^TypeError: bloom\.intensity: must be a finite number of at least 0, got -1$/,
  ],
  [
    'Bloom',
    'threshold',
    -2,
    /^TypeError: bloom\.threshold: must be a finite number of at least -1/,
  ],
  [
    'Bloom',
    'method',
    'fft',
    /^TypeError: bloom\.method: must be one of 'gaussian', 'convolution', got fft$/,
  ],
  ['Bloom', 'sizeScale', '4', /^TypeError: bloom\.sizeScale: must be a finite number, got 4$/],
  ['Bloom', 'intensty', 1, /^TypeError: bloom: no field intensty: one of method, intensity, /],
  ['Bloom', 'intensity', null, /^TypeError: bloom\.intensity: is never unset/],
  ['Bloom', 'idle', true, /^TypeError: bloom: no field idle/],
  [
    'DepthOfField',
    'aperture',
    0.5,
    /^TypeError: depthOfField\.aperture: must be a number from 1 to 32/,
  ],
  [
    'DepthOfField',
    'bladeCount',
    4.5,
    /depthOfField\.bladeCount: must be a whole number from 4 to 16/,
  ],
  ['DepthOfField', 'enabled', 1, /^TypeError: depthOfField\.enabled: must be a boolean, got 1$/],
  [
    'DepthOfField',
    'petzvalExclusionBox',
    [0.5, 2],
    /^TypeError: depthOfField\.petzvalExclusionBox: must be an array of 2 finite numbers, each from 0 to 1, got 0\.5,2$/,
  ],
  [
    'DepthOfField',
    'petzvalExclusionBox',
    [0.5],
    /petzvalExclusionBox: must be 2 finite numbers, got 0\.5$/,
  ],
  [
    'DepthOfField',
    'petzvalExclusionBox',
    new Float32Array([0.5, 2]),
    /petzvalExclusionBox: must be 2 finite numbers, got 0\.5,2$/,
  ],
  [
    'MotionBlur',
    'amount',
    2,
    /^TypeError: motionBlur\.amount: must be a number from 0 to 1, got 2$/,
  ],
  [
    'MotionBlur',
    'motionBlurTargetFrameRate',
    30.5,
    /motionBlur\.motionBlurTargetFrameRate: must be a whole number from 0 to 120/,
  ],
  [
    'Outline',
    'thickness',
    0,
    /^TypeError: outline\.thickness: must be a number above 0, at most 32, got 0$/,
  ],
  ['Outline', 'thickness', 33, /outline\.thickness: must be a number above 0, at most 32, got 33$/],
  ['Outline', 'color', [1, -1, 0], /^TypeError: outline\.color: must be a colour/],
]

test('a value a pass does not take is refused at the call, by the rule its member reads, nothing written', () => {
  for (const [type, field, value, refusal] of REFUSED) {
    const { pass, told } = chained(type)
    const values = valuesOf(type, pass)
    assert.throws(
      () => byName.set(pass, field, value),
      refusal,
      `${type}.${field} ${String(value)}`,
    )
    assert.deepEqual([valuesOf(type, pass), told.changes], [values, 0], `${type}.${field}: kept`)
  }
  // One rule, both paths: the member refuses each number past its bounds as well.
  for (const [type, field, value] of REFUSED) {
    const kinds: Readonly<Record<string, unknown>> = FIELD_KINDS[type]
    if (kinds[field] === 'number' && typeof value === 'number')
      assert.throws(() => Object.assign(PASSES[type](), { [field]: value }), TypeError, field)
  }
})

test('every field a fresh pass holds, read by name, is one set takes back', () => {
  for (const type of Object.keys(PASSES) as PassType[]) {
    const { pass } = chained(type)
    for (const field of Object.keys(FIELD_KINDS[type]))
      byName.set(pass, field, byName.get(pass, field))
    assert.deepEqual(valuesOf(type, pass), valuesOf(type, PASSES[type]()), type)
  }
})

test('the last write on a pass wins, typed or by name, in either order', () => {
  const bloom = effect.bloom()
  const lens = effect.depthOfField()
  byName.set(bloom, 'intensity', 2)
  bloom.intensity = 3
  lens.petzvalExclusionBox = [0.1, 0.2]
  byName.set(lens, 'petzvalExclusionBox', [0.3, 0.4])
  assert.deepEqual([bloom.intensity, lens.petzvalExclusionBox], [3, [0.3, 0.4]])
  const box = [0.5, 0.5]
  byName.set(lens, 'petzvalExclusionBox', box)
  box[0] = 0.9
  assert.deepEqual(lens.petzvalExclusionBox, [0.5, 0.5], 'the caller’s list is no longer read')
})

test('a literal name and its value on a pass are checked by TypeScript', () => {
  const bloom = effect.bloom()
  const strength: number = byName.get(bloom, 'intensity')
  const method: 'gaussian' | 'convolution' = byName.get(bloom, 'method')
  const box: readonly number[] = byName.get(effect.depthOfField(), 'petzvalExclusionBox')
  assert.deepEqual([strength, method, box], [0.675, 'gaussian', [0, 0]])
  // @ts-expect-error -- a bloom has no aperture
  assert.throws(() => byName.set(bloom, 'aperture', 4))
  // @ts-expect-error -- a word takes its names alone
  assert.throws(() => byName.set(bloom, 'method', 'fft'))
  // @ts-expect-error -- a switch takes no number
  assert.throws(() => byName.set(effect.motionBlur(), 'cameraMotion', 1))
})

test('a pass the chain holds, of no class known, takes its fields by name: any pass’s names, its own checked at run time', () => {
  const chain = createWorldEffects()
  const passes: readonly EffectPass[] = chain.passes
  for (const pass of passes) {
    const field = pass.kind === 'bloom' ? 'intensity' : 'amount'
    byName.set(pass, field, 0.5)
    assert.equal(byName.get(pass, field), 0.5, `${pass.kind}.${field}`)
  }
  const blur = passes.find((pass) => pass.kind === 'motionBlur')!
  assert.throws(
    () => byName.set(blur, 'intensity', 1),
    /^TypeError: motionBlur: no field intensity/,
  )
  // @ts-expect-error -- no pass has a roughness
  assert.throws(() => byName.set(blur, 'roughness', 1))
  assert.equal(chain.revision, 2, 'each write by name told the chain')
})

test('every pass the effect family makes takes its fields by name', () => {
  assert.deepEqual(
    Object.values(effect)
      .map((make) => make().constructor.name)
      .sort(),
    Object.keys(PASSES).sort(),
  )
})

test('a pass field written none is refused, typed as by name, nothing written; left out of its options, it is its default', () => {
  const unset: [PassType, string][] = [
    ['Bloom', 'intensity'],
    ['DepthOfField', 'petzvalExclusionBox'],
    ['MotionBlur', 'amount'],
    ['Outline', 'thickness'],
  ]
  for (const [type, field] of unset)
    for (const none of [null, undefined]) {
      const { pass, told } = chained(type)
      const values = valuesOf(type, pass)
      const refusal = new RegExp(`^TypeError: ${nameOf(type)}\\.${field}: is never unset`)
      assert.throws(() => byName.set(pass, field, none), refusal, `${type}.${field} by name`)
      assert.throws(() => Object.assign(pass, { [field]: none }), refusal, `${type}.${field}`)
      assert.deepEqual([valuesOf(type, pass), told.changes], [values, 0], `${type}.${field}: kept`)
    }
  assert.deepEqual(
    [
      effect.outline({ thickness: undefined }).thickness,
      effect.bloom({ intensity: undefined }).intensity,
    ],
    [2, 0.675],
  )
})
