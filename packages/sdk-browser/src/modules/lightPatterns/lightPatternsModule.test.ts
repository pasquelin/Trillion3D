// The light patterns are a module, on by default: a world that says nothing draws its lamps'
// functions as it always did. Off, every lamp shines as one that wears none, as a view that draws no
// light pattern shows them: no atlas wanted nor program asked, no lamp evaluated apart from it
// (`lightPatternsDrawn`, the one reading the fog's sun function shares). Their atlas is drawn inside
// the lights' step, so the module's life has the session follow its word
// (`Engine.followModule('lightPatterns')`, its stop proven in `release.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { LIGHT_PATTERNS_MODULE } from '../../../../sdk-core/src/modules/lightPatterns/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { lightPatternIdOf } from '../../../../sdk-core/src/world/material/lightPatternMaterial.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import {
  askLightPatternPrograms,
  encodeLightPatterns,
  followLightPatterns,
  lightPatternsDrawn,
  lightPatternsWaiting,
  markStandalonePending,
  standaloneLightPatterns,
} from './frame.ts'
import { createLightPatternsGate } from './world/engine.ts'
import { gcOf } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** A runtime whose one lamp wears a light pattern, its view drawing them, under the world's word
 *  `gate`; its atlas never made. The material is the runtime's own, held by the lamp alone, as a
 *  Light holds the one it wears (`lightPatternSettings.ts`: the Light's state keeps `material`): its record
 *  names it by an id, held weakly (`lightPatternMaterialOf`). */
function runtime(gate: { drawn: boolean }) {
  const lamp = { kind: 'lightPattern' } as unknown as Material
  const record = { id: 'lamp', lightPattern: lightPatternIdOf(lamp), wears: lamp }
  return {
    context: { lightPatternsGate: gate },
    views: { active: { overrides: { lightPatterns: true } } },
    lights: {
      store: {
        count: 1,
        ids: ['lamp'],
        lightPatternCount: 1,
        light: () => record,
      },
    },
  } as unknown as WebgpuPagesRuntime
}

test('the light patterns module is on by default, with no part; their settings are no module’s', () => {
  const { name, enabledByDefault, requires, parts } = LIGHT_PATTERNS_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['lightPatterns', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.lightPattern, undefined, 'the cache’s masks read its format')
})

test("the light patterns' word turns their world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createLightPatternsGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { lightPatterns: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('lightPatterns')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('lightPatterns', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('lightPatterns', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, no lamp wears its function: none evaluated apart from the atlas, no atlas made nor program asked', async () => {
  const gate = createLightPatternsGate()
  const rt = runtime(gate)
  // A turn of its own, the collector run in it, as a busy machine's may: the lamp finds its
  // material while what wears it holds it, never for the test's own scope.
  await new Promise((resolve) => setImmediate(resolve))
  gcOf()()
  assert.equal(lightPatternsDrawn(rt), true)
  assert.equal(standaloneLightPatterns(rt).length, 1, 'on: the lamp evaluated apart')
  gate.drawn = false
  assert.equal(lightPatternsDrawn(rt), false)
  assert.deepEqual(standaloneLightPatterns(rt), [], 'off: none')
  // Off, the frame's entry and step return before any device or camera is read.
  askLightPatternPrograms(rt, undefined as unknown as GPUDevice)
  encodeLightPatterns(
    rt,
    undefined as unknown as GPUDevice,
    undefined as unknown as GPUCommandEncoder,
    undefined as unknown as EngineCamera,
  )
  assert.equal(rt.lights.lightPattern, undefined, 'no atlas made')
})

test('the start asks an image only where a lamp wears a function', () => {
  const rt = runtime(createLightPatternsGate())
  Object.assign(rt.lights.store, { lightPatternCount: 0 })
  assert.equal(followLightPatterns(rt), false, 'nothing to wear: the image cannot change')
  Object.assign(rt.lights.store, { lightPatternCount: 1 })
  assert.equal(followLightPatterns(rt), true, 'a lamp wears one again')
})

test('the stop drops the mark of a lamp apart from the atlas left waiting: a still view is not drawn again while off', () => {
  const gate = createLightPatternsGate()
  const rt = runtime(gate)
  markStandalonePending(rt, true)
  assert.equal(lightPatternsWaiting(rt), true, 'its program compiling: drawn again')
  gate.drawn = false
  followLightPatterns(rt)
  assert.equal(lightPatternsWaiting(rt), false, 'off: nothing waits')
})

test("a world's word on the light patterns has its open session follow it, no other module's release", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  const said = told.said.length
  world.modules.set('lightPatterns', false)
  assert.deepEqual(told.said.slice(said), ['lightPatterns'], 'the stop followed, nothing else')
  const frames = told.frames
  world.modules.set('lightPatterns', true)
  assert.deepEqual(told.said.slice(said), ['lightPatterns', 'lightPatterns'], 'the start too')
  assert.equal(told.frames, frames + 1, 'an image asked')
})

test('a session opened while the light patterns are off and held nothing is asked no image', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  const said = told.said.length
  world.modules.set('lightPatterns', false)
  opened()
  // The modules off by default (the path tracing, the sampled lighting) are told as it opens too.
  const followed = told.said.slice(said).filter((name) => name === 'lightPatterns')
  assert.deepEqual([followed.length, told.frames], [1, 0])
})
