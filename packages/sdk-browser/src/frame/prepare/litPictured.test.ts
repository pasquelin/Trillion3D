// A specified cubemap given no cube, handed the sky module's backdrop's picture in its place, lights
// the world as one given its cube does: the bounce has a light to rig its probes with, and has none
// again once the picture is taken back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { resolveSkyLight } from '../../../../sdk-core/src/modules/sky/kit.fixture.ts'
import { holdSkyLight } from '../render/skyLightHeld.ts'
import { bounceHasLight } from './lit.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

test('a specified cubemap handed the backdrop’s picture in place of its cube lights the world', () => {
  const rt = {
    context: {},
    bounce: {},
    gpu: {},
    views: { active: { overrides: { skyLighting: true } } },
    lights: { store: { count: 0, simple: { count: 0 } } },
    vis: {},
  } as unknown as WebgpuPagesRuntime
  const bare = resolveSkyLight(
    { realTimeCapture: false, sourceType: 'specifiedCubemap' },
    DEFAULT_SKY_QUALITY,
  )
  holdSkyLight(rt, bare)
  assert.equal(bounceHasLight(rt), false, 'no cube, no picture: no light')
  const backdrop = { view: {}, version: 1, turn: [0, 1], scale: 1 }
  rt.skyLight = { source: { part: bare, position: [0, 0, 0], backdrop } } as never
  assert.equal(bounceHasLight(rt), true, 'its cube made of the picture')
  rt.skyLight = { source: { part: bare, position: [0, 0, 0] } } as never
  assert.equal(bounceHasLight(rt), false, 'the picture taken back')
})
