// The virtual textures' streaming is a module, on by default: a world that says nothing streams its
// textures as it always did. Off, a session streams nothing — its programs those of a scene that
// wears no texture, no feedback read back, no tile served nor warm-up asked, no pool grown — and
// draws every texture from what its pages hold (`texturesStream`, the one reading of the world's
// gate). Its streaming draws no pass of the slots, so the module's life has the session follow its
// word (`Engine.followModule('virtualTextures')`); the seat's proof is `virtualTexturesSeat.test.ts`, the
// session's `virtualTexturesSession.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VIRTUAL_TEXTURES_MODULE } from '../../../../sdk-core/src/modules/virtualTextures/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsFeedback } from '../../frame/prepare/feedbackVariant.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { followVirtualTextures } from './follow/engine.ts'
import { texturesStream } from './session/engine.ts'
import { createVirtualTexturesGate } from './world/engine.ts'

/** A runtime under the world's word `gate` whose scene wears one colour texture, its seat letting go
 *  of what it asked (`held`) and its programs writing the feedback or not (`writes`). */
const runtime = (gate: { drawn: boolean } | undefined, held = false, writes = false) =>
  ({
    context: { virtualTexturesGate: gate },
    gpu: {},
    vis: {
      mapLayer: { size: 1 },
      dataLayer: { size: 0 },
      writesFeedback: writes,
      textures: { rest: () => held },
    },
  }) as unknown as WebgpuPagesRuntime

test('the virtual textures module is on by default, with no part; the texture filtering is no module’s', () => {
  const { name, enabledByDefault, requires, parts } = VIRTUAL_TEXTURES_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['virtualTextures', true, [], []])
  assert.equal(
    MODULE_SETTING_FAMILIES.textureFiltering,
    undefined,
    'the headers every textured program reads by',
  )
})

test("the virtual textures' word turns their world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createVirtualTexturesGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { virtualTextures: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('virtualTextures')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('virtualTextures', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('virtualTextures', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, a textured scene asks the programs of a scene that wears none; on or with no world, those that write the feedback', () => {
  const gate = createVirtualTexturesGate()
  assert.deepEqual(
    [texturesStream(runtime(undefined)), wantsFeedback(runtime(undefined))],
    [true, true],
  )
  assert.deepEqual([texturesStream(runtime(gate)), wantsFeedback(runtime(gate))], [true, true])
  gate.drawn = false
  assert.deepEqual([texturesStream(runtime(gate)), wantsFeedback(runtime(gate))], [false, false])
})

test('the stop has the session let go of what its seat asked, and answers whether its image may change', () => {
  const off = { drawn: false }
  assert.equal(followVirtualTextures(runtime(off)), false, 'nothing asked, no target written')
  assert.equal(followVirtualTextures(runtime(off, true)), true, 'asks let go')
  assert.equal(followVirtualTextures(runtime(off, false, true)), true, 'a target to give back')
  const kept = runtime(off, false, true)
  Object.assign(kept.context, { feedbackTargetAB: true })
  assert.equal(
    followVirtualTextures(kept),
    false,
    'a target the feedback A/B keeps: none to give back',
  )
  let rested = false
  const on = runtime({ drawn: true })
  on.vis.textures = { rest: () => (rested = true) } as never
  assert.equal(followVirtualTextures(on), true, 'the start draws the views again')
  assert.equal(rested, false, 'the start lets go of nothing')
  const bare = runtime({ drawn: true })
  Object.assign(bare.vis, { mapLayer: new Map() })
  assert.equal(
    followVirtualTextures(bare),
    false,
    'a scene that wears no texture: nothing to draw again',
  )
})

test("a world's word on the virtual textures has its open session follow it, no other module's release", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  const said = told.said.length
  world.modules.set('virtualTextures', false)
  assert.deepEqual(told.said.slice(said), ['virtualTextures'], 'the stop followed, nothing else')
  const frames = told.frames
  world.modules.set('virtualTextures', true)
  assert.deepEqual(told.said.slice(said), ['virtualTextures', 'virtualTextures'], 'the start too')
  assert.equal(told.frames, frames + 1, 'an image asked')
})

test('a session opened while the virtual textures are off and held nothing is asked no image', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  const said = told.said.length
  world.modules.set('virtualTextures', false)
  opened()
  // The modules off by default (the path tracing, the sampled lighting) are told as it opens too.
  const followed = told.said.slice(said).filter((name) => name === 'virtualTextures')
  assert.deepEqual([followed.length, told.frames], [1, 0])
})
