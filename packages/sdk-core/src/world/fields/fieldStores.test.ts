// An animation of a checked field — a clip's track, a sequence's — checks its keys once, when it is
// bound, as a write of the field checks them, with its very TypeError; each frame then writes the
// field's unchecked store (`storeOf`), as Unreal's animation graph and sequence player set a property without
// its editor's metadata: a hundred frames run no check. Counted by the reads of the field's rule.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { animation } from '../animation/engine.ts'
import { light } from '../light/light.ts'
import { object } from '../object/index.ts'
import { material } from '../material/index.ts'
import { effect } from '../effect/index.ts'
import { sequenceOf } from '../sequence/kit.fixture.ts'
import { FIELD_RANGES } from './fieldRanges.ts'

/** The rule of a spot's outer cone (`LIGHT_OWN`, the first of a light's tables), whose bounds every
 *  check of the field reads once (`settingFits`): each read counted. */
const rule = FIELD_RANGES.Light[0]!.outerConeAngle! as { range: readonly [number, number] }
const range = rule.range
let reads = 0
beforeEach(() => {
  reads = 0
  Object.defineProperty(rule, 'range', {
    configurable: true,
    enumerable: true,
    get: () => (reads++, range),
  })
})
afterEach(() => {
  Object.defineProperty(rule, 'range', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: range,
  })
})

/** The reads of `held`'s bounds while `run` runs: each check of its field reads them once. */
function readsOf(held: object, run: () => void) {
  const ruled = held as { range: readonly [number, number] }
  const bounds = ruled.range
  let count = 0
  Object.defineProperty(ruled, 'range', {
    configurable: true,
    enumerable: true,
    get: () => (count++, bounds),
  })
  try {
    run()
  } finally {
    Object.defineProperty(ruled, 'range', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: bounds,
    })
  }
  return count
}

/** A spot named `lamp` under a root. */
function lit() {
  const root = object.group()
  const lamp = light.spot()
  lamp.name = 'lamp'
  root.add(lamp)
  return { root, lamp }
}

test('an animated light number is checked once, when bound, then written unchecked each frame', () => {
  const { root, lamp } = lit()
  const clip = animation.clip('open', 1, [
    animation.numberTrack('lamp.outerConeAngle', [0, 1], [0.4, 0.8]),
  ])
  const mixer = animation.createMixer(root)
  mixer.clipAction(clip).play()
  mixer.update(0.004)
  const bound = reads
  assert.ok(bound >= 2, `each key checked when bound: ${bound} reads`)
  for (let frame = 0; frame < 100; frame++) mixer.update(0.004)
  assert.equal(reads, bound, 'a hundred frames ran no check')
  assert.ok(Math.abs(lamp.outerConeAngle - 0.4 - 0.4 * 0.404) < 1e-6, 'the frames wrote it')
})

test('a clip keying a value the field refuses is refused when bound, with the write’s TypeError', () => {
  const { root, lamp } = lit()
  const typed = (() => {
    try {
      lamp.outerConeAngle = 0
    } catch (error) {
      return String(error)
    }
  })()
  assert.match(String(typed), /^TypeError: light\.outerConeAngle: /)
  const clip = animation.clip('shut', 1, [
    animation.numberTrack('lamp.outerConeAngle', [0, 1], [0.4, 0]),
  ])
  const mixer = animation.createMixer(root)
  mixer.clipAction(clip).play()
  assert.throws(
    () => mixer.update(0.004),
    (error) => String(error) === typed,
  )
})

test('a sequence track over a hundred frames is checked once, when made, then written unchecked', () => {
  const { lamp } = lit()
  const sequence = sequenceOf(1, [
    {
      kind: 'number',
      target: lamp,
      property: 'outerConeAngle',
      channel: {
        keys: [
          { time: 0, value: 0.4 },
          { time: 1, value: 0.8 },
        ],
      },
    },
  ])
  const made = reads
  assert.ok(made >= 2, `each key checked when made: ${made} reads`)
  sequence.play()
  for (let frame = 0; frame < 100; frame++) sequence.update(0.005)
  assert.equal(reads, made, 'a hundred frames ran no check')
  assert.ok(lamp.outerConeAngle > 0.4 && lamp.outerConeAngle < 0.8, 'the frames wrote it')
  assert.throws(
    () =>
      sequenceOf(1, [
        {
          kind: 'number',
          target: lamp,
          property: 'outerConeAngle',
          channel: { keys: [{ time: 0, value: -1 }] },
        },
      ]),
    /^TypeError: light\.outerConeAngle: /,
  )
})

test('a sequence over a pass’s or a material’s field is checked when made, then writes its store', () => {
  const bloom = effect.bloom()
  const glass = material.meshStandard({ transparent: true })
  const cases = [
    [FIELD_RANGES.Bloom[0]!.intensity!, bloom, 'intensity'],
    [
      FIELD_RANGES.Material[0]!.translucentShadowDensityScale!,
      glass,
      'translucentShadowDensityScale',
    ],
  ] as const
  for (const [held, target, property] of cases) {
    let sequence: ReturnType<typeof sequenceOf> | undefined
    const made = readsOf(held, () => {
      sequence = sequenceOf(1, [
        {
          kind: 'number',
          target,
          property,
          channel: {
            keys: [
              { time: 0, value: 0.5 },
              { time: 1, value: 1.5 },
            ],
          },
        },
      ])
    })
    assert.ok(made >= 2, `${property}: each key checked when made, ${made} reads`)
    sequence!.play()
    const frames = readsOf(held, () => {
      for (let frame = 0; frame < 100; frame++) sequence!.update(0.005)
    })
    assert.equal(frames, 0, `${property}: a hundred frames ran no check`)
    const written = (target as unknown as Record<string, number>)[property]!
    assert.ok(written > 0.5 && written < 1.5, `${property}: the frames wrote it, ${written}`)
  }
})
