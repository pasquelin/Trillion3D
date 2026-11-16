// The light functions are a module, on by default: a world that says nothing draws its lamps'
// functions as it always did. Off, every lamp shines as one that wears none, as a view that draws no
// light function shows them: no atlas wanted nor program asked, no lamp evaluated apart from it
// (`lightFunctionsDrawn`, the one reading the fog's sun function shares). Their atlas is drawn inside
// the lights' step, so the module's life has the session follow its word
// (`Engine.followModule('lightFunctions')`, its stop proven in `release.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { LIGHT_FUNCTIONS_MODULE } from '../../../../sdk-core/src/modules/lightFunctions/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { lightFunctionIdOf } from '../../../../sdk-core/src/world/material/lightFunctionMaterial.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import {
  askLightFunctionPrograms,
  encodeLightFunctions,
  followLightFunctions,
  lightFunctionsDrawn,
  lightFunctionsWaiting,
  markStandalonePending,
  standaloneLightFunctions,
} from './frame.ts'
import { createLightFunctionsGate } from './world/engine.ts'

const id = lightFunctionIdOf({ kind: 'lightFunction' } as unknown as Material)

/** A runtime whose one lamp wears a light function, its view drawing them, under the world's word
 *  `gate`; its atlas never made. */
const runtime = (gate: { drawn: boolean }) =>
  ({
    context: { lightFunctionsGate: gate },
    views: { active: { overrides: { lightFunctions: true } } },
    lights: {
      store: {
        count: 1,
        ids: ['lamp'],
        lightFunctionCount: 1,
        light: () => ({ id: 'lamp', lightFunction: id }),
      },
    },
  }) as unknown as WebgpuPagesRuntime

test('the light functions module is on by default, with no part; their settings are no module’s', () => {
  const { name, enabledByDefault, requires, parts } = LIGHT_FUNCTIONS_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['lightFunctions', true, [], []])
  assert.equal(
    MODULE_SETTING_FAMILIES.lightFunction,
    undefined,
    'the cache’s masks read its format',
  )
})

test("the light functions' word turns their world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createLightFunctionsGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { lightFunctions: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('lightFunctions')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('lightFunctions', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('lightFunctions', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, no lamp wears its function: none evaluated apart from the atlas, no atlas made nor program asked', () => {
  const gate = createLightFunctionsGate()
  const rt = runtime(gate)
  assert.equal(lightFunctionsDrawn(rt), true)
  assert.equal(standaloneLightFunctions(rt).length, 1, 'on: the lamp evaluated apart')
  gate.drawn = false
  assert.equal(lightFunctionsDrawn(rt), false)
  assert.deepEqual(standaloneLightFunctions(rt), [], 'off: none')
  // Off, the frame's entry and step return before any device or camera is read.
  askLightFunctionPrograms(rt, undefined as unknown as GPUDevice)
  encodeLightFunctions(
    rt,
    undefined as unknown as GPUDevice,
    undefined as unknown as GPUCommandEncoder,
    undefined as unknown as EngineCamera,
  )
  assert.equal(rt.lights.lightFunction, undefined, 'no atlas made')
})

test('the start asks an image only where a lamp wears a function', () => {
  const rt = runtime(createLightFunctionsGate())
  Object.assign(rt.lights.store, { lightFunctionCount: 0 })
  assert.equal(followLightFunctions(rt), false, 'nothing to wear: the image cannot change')
  Object.assign(rt.lights.store, { lightFunctionCount: 1 })
  assert.equal(followLightFunctions(rt), true, 'a lamp wears one again')
})

test('the stop drops the mark of a lamp apart from the atlas left waiting: a still view is not drawn again while off', () => {
  const gate = createLightFunctionsGate()
  const rt = runtime(gate)
  markStandalonePending(rt, true)
  assert.equal(lightFunctionsWaiting(rt), true, 'its program compiling: drawn again')
  gate.drawn = false
  followLightFunctions(rt)
  assert.equal(lightFunctionsWaiting(rt), false, 'off: nothing waits')
})

test("a world's word on the light functions has its open session follow it, no other module's release", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  const said = told.said.length
  world.modules.set('lightFunctions', false)
  assert.deepEqual(told.said.slice(said), ['lightFunctions'], 'the stop followed, nothing else')
  const frames = told.frames
  world.modules.set('lightFunctions', true)
  assert.deepEqual(told.said.slice(said), ['lightFunctions', 'lightFunctions'], 'the start too')
  assert.equal(told.frames, frames + 1, 'an image asked')
})

test('a session opened while the light functions are off and held nothing is asked no image', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  const said = told.said.length
  world.modules.set('lightFunctions', false)
  opened()
  // The modules off by default (the path tracing, the sampled lighting) are told as it opens too.
  const followed = told.said.slice(said).filter((name) => name === 'lightFunctions')
  assert.deepEqual([followed.length, told.frames], [1, 0])
})
