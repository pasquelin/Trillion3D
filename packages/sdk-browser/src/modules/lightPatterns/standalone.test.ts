// The lights whose light pattern the surface atlas evaluates apart from the atlas: those the atlas holds no slot of, or whose slot the cache
// does not read.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  forgetLightPatternMaterial,
  lightPatternIdOf,
} from '../../../../sdk-core/src/world/material/lightPatternMaterial.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { standaloneLightPatterns } from './frame.ts'
import type { LightPatternPlan } from './plan.ts'

const material = { kind: 'lightPattern' } as unknown as Material
const id = lightPatternIdOf(material)

/** A runtime whose store holds the lights `wearing` (true: wears the material, false: wears none), the atlas made as `atlas` says —
 *  none, or with `entryOf` the entries of the plan — and the cache a reader of it as `bounce` says. */
function runtime(
  wearing: boolean[],
  atlas: { entryOf: number[] } | undefined,
  { bounce = true, lightPatterns = true } = {},
) {
  const ids = wearing.map((_, k) => `light${k}`)
  return {
    context: { lightPatternBounce: bounce },
    views: { active: { overrides: { lightPatterns } } },
    lights: {
      store: {
        count: ids.length,
        ids,
        lightPatternCount: wearing.filter(Boolean).length,
        light: (name: string) => ({
          id: name,
          lightPattern: wearing[ids.indexOf(name)] ? id : undefined,
        }),
      },
      lightPattern: atlas && {
        active: true,
        atlas: { view: {} },
        plan: { entryOf: atlas.entryOf } as unknown as LightPatternPlan,
      },
    },
  } as unknown as Parameters<typeof standaloneLightPatterns>[0]
}

test('with no atlas, every light that wears a light pattern is evaluated apart', () => {
  const found = standaloneLightPatterns(runtime([true, false, true], undefined))
  assert.deepEqual(
    found.map((light) => light.slot),
    [0, 2],
  )
  assert.ok(found.every((light) => light.material === material))
})

test('a light the atlas holds a slot of, and the cache reads, is not; one a limit left out is', () => {
  const found = standaloneLightPatterns(
    runtime([true, true, false, true], { entryOf: [1, 0, 0, 2] }),
  )
  assert.deepEqual(
    found.map((light) => light.slot),
    [1],
  )
})

test('the cache not among the atlas’s readers evaluates every light apart, whatever the atlas holds', () => {
  const found = standaloneLightPatterns(
    runtime([true, true], { entryOf: [1, 2] }, { bounce: false }),
  )
  assert.deepEqual(
    found.map((light) => light.slot),
    [0, 1],
  )
})

test('a view that draws no light patterns, or a scene with none, evaluates none', () => {
  assert.deepEqual(
    standaloneLightPatterns(runtime([true], undefined, { lightPatterns: false })),
    [],
  )
  assert.deepEqual(standaloneLightPatterns(runtime([false, false], undefined)), [])
})

test('a material disposed leaves the lamps apart at the next ask, though no light moved the store', () => {
  const own = { kind: 'lightPattern' } as unknown as Material
  const named = lightPatternIdOf(own)
  const rt = runtime([true], undefined)
  const { store } = (rt as unknown as { lights: { store: { light: unknown } } }).lights
  store.light = (name: string) => ({ id: name, lightPattern: named })
  assert.equal(standaloneLightPatterns(rt).length, 1)
  forgetLightPatternMaterial(own)
  assert.deepEqual(standaloneLightPatterns(rt), [], 'its lamp wears none')
})

test('an ask that throws mid-walk holds no list: the next ask walks the store again', () => {
  const rt = runtime([true, false, true], undefined)
  const { store } = (rt as unknown as { lights: { store: { light: (n: string) => unknown } } })
    .lights
  const light = store.light
  store.light = (name: string) => {
    if (name === 'light1') throw new Error('no light')
    return light(name)
  }
  assert.throws(() => standaloneLightPatterns(rt), /no light/)
  store.light = light
  assert.deepEqual(
    standaloneLightPatterns(rt).map((found) => found.slot),
    [0, 2],
  )
})

test('a walk that throws is walked again even where what it was asked under comes back', () => {
  const rt = runtime([true, true, true], { entryOf: [1, 0, 0] }, { bounce: false })
  const { context, lights } = rt as unknown as {
    context: { lightPatternBounce: boolean }
    lights: { store: { light: (n: string) => unknown } }
  }
  const slots = () => standaloneLightPatterns(rt).map((found) => found.slot)
  assert.deepEqual(slots(), [0, 1, 2], 'the cache no reader: every lamp apart')
  const light = lights.store.light
  lights.store.light = (name: string) => {
    if (name === 'light2') throw new Error('no light')
    return light(name)
  }
  context.lightPatternBounce = true
  assert.throws(slots, /no light/)
  lights.store.light = light
  context.lightPatternBounce = false
  assert.deepEqual(slots(), [0, 1, 2], 'walked again, not the list the throw left')
})
