import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_CONTROLS } from './ragdollSpec.ts'
import {
  defaultTuning,
  patchTuning,
  RAGDOLL_REFERENCE_BODY,
  RAGDOLL_TUNING_NAMES,
  scaledTuning,
  tuningSpec,
  type RagdollTuningPatch,
} from './ragdollTuning.ts'

test('a patch naming what every object has, a behaviour or a value, sets nothing, neither in the tuning nor in the world', () => {
  const tuning = defaultTuning()
  const keys = Object.keys
  // As a file read with JSON holds it: `__proto__` an own name too.
  const patch = JSON.parse(
    '{"constructor":{"keys":1},"__proto__":{"toString":2},"teeter":{"constructor":3,"drop":0.5}}',
  ) as RagdollTuningPatch
  assert.equal(patchTuning(tuning, patch), true, 'its own value set')
  assert.equal(Object.keys, keys, "Object's own left alone")
  assert.equal(typeof Object.prototype.toString, 'function')
  assert.deepEqual(tuning.teeter, { ...defaultTuning().teeter, drop: 0.5 })
})

/** The rank of the tuning value `name` in the module's order; -1 for none. */
const rankOf = (name: string) => RAGDOLL_TUNING_NAMES.indexOf(name)

test("the get-up, the writhe, the stagger and the fall's landing fit the body: together in the module's order before the acts' groups, each value at its group's end, a speed in legs a second", () => {
  const first = rankOf('getUp.wait'),
    acts = rankOf('muscle.frequency')
  // The four groups in this order, the acts' groups after them; each group's first values those it
  // was made with, in their order — a value added since at its group's end.
  const between = RAGDOLL_TUNING_NAMES.slice(first, acts)
  const made = {
    getUp: ['wait', 'blend'],
    writhe: ['time', 'angle', 'period', 'tone'],
    stagger: ['time', 'speed', 'struck'],
    fall: ['landStill', 'land'],
  }
  assert.deepEqual([...new Set(between.map((name) => name.split('.')[0]))], Object.keys(made))
  for (const [group, names] of Object.entries(made)) {
    const own = between.filter((name) => name.startsWith(`${group}.`))
    assert.deepEqual(
      own.slice(0, names.length),
      names.map((name) => `${group}.${name}`),
      group,
    )
  }
  const defaults = [tuningSpec('getUp.wait').default, tuningSpec('getUp.blend').default]
  assert.deepEqual(defaults, [2, RAGDOLL_CONTROLS.recover.default], "2 s at rest, recover's blend")
  const reference = scaledTuning(defaultTuning(), RAGDOLL_REFERENCE_BODY)
  const child = scaledTuning(defaultTuning(), { height: 0.875, leg: 0.465, arm: 0.385 })
  const [speed, time] = [rankOf('stagger.speed'), rankOf('stagger.time')]
  const [adult, small] = [reference[speed], child[speed]]
  assert.ok(Math.abs(adult - 2) < 1e-6, `2 m/s on the reference body: ${adult}`)
  assert.ok(Math.abs(small - 1) < 1e-6, `1 m/s on one half as tall: ${small}`)
  assert.equal(child[time], reference[time], 'a time is a time')
})

test("the look's, the aim's, the shot's, the writhe's and the stagger's own numbers are values of their groups, each within its bounds, no length and so unscaled, none the module divides by ever 0", () => {
  const names = [
    'look.pitch',
    'look.behind',
    'aim.rise',
    'shot.turnBack',
    'writhe.angle',
    'writhe.period',
    'writhe.tone',
    'stagger.struck',
  ]
  const reference = scaledTuning(defaultTuning(), RAGDOLL_REFERENCE_BODY)
  for (const name of names) {
    assert.ok(rankOf(name) >= 0, `${name} is a tuning value`)
    const spec = tuningSpec(name)
    const value = spec.default
    assert.ok(spec.minimum <= value && value <= spec.maximum, `${name} within its bounds`)
    assert.equal(reference[rankOf(name)], Math.fround(value), `${name} is no length: unscaled`)
  }
  // The module divides by the writhe's period and the aim's rise; a stance a shot turned that
  // never turns back holds the shot on for good.
  for (const name of ['writhe.period', 'aim.rise', 'shot.turnBack'])
    assert.ok(tuningSpec(name).minimum > 0, `${name} is never 0`)
})
