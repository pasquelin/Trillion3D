// The light functions' atlas is given back at the session's close (`releaseLightFunctions`, a step
// of `disposeLighting`): its texture and its parameters retired with the image that may still name
// them, then destroyed, and the frame's record forgotten — where the atlas was never given back and
// held its texture on the page's device past every session.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { newGraphClocks } from '../../materials/graph/clocks.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { LightFunctionMaps } from '../../lighting/lightFunction/maps.ts'
import { createLightFunctionAtlas } from './atlas.ts'
import { releaseLightFunctions } from './frame.ts'
import type { AtlasShape, LightFunctionPlan } from './plan.ts'

/** One slot of 8 texels, the atlas's whole side. */
const AT: AtlasShape = { edge: 1, slot: 8, side: 8 }
/** A colour atlas that holds every texture, read at every detail. */
const MAPS: LightFunctionMaps = { slotOf: () => 0, warm: () => true, entries: () => [] }

/** A runtime whose atlas drew one slot on `gpu`'s device. */
async function drawnAtlas(gpu: ReturnType<typeof fakeDevice>) {
  const graph = material.graph('lightFunction')
  graph.output('emissive', graph.constant(1, 1, 1))
  const worn = material.lightFunction({ graph })
  const atlas = createLightFunctionAtlas(gpu.device, newGraphClocks())
  const rt = { context: {}, run: {}, lights: { lightFunction: { active: true, atlas } } }
  const live = rt as unknown as WebgpuPagesRuntime
  atlas.ask(worn, AT, 'colour')
  await new Promise((landed) => setTimeout(landed, 20))
  const plan = {
    slots: [{ material: worn, x: 0, y: 0 }],
    entryOf: [1],
    table: new Float32Array(AT.side * 4),
    rows: 1,
    skipped: 0,
  } as LightFunctionPlan
  atlas.encode(gpu.device.createCommandEncoder(), plan, AT, 'colour', MAPS, live)
  return live
}

/** The labels of what the atlas holds: its texture and its parameters. */
const HELD_LABELS = new Set(['Trillion3D light function atlas', 'Trillion3D light function parameters'])

/** The atlas's textures and parameters the device made and has not destroyed. */
const held = (gpu: ReturnType<typeof fakeDevice>) =>
  [...gpu.textures, ...gpu.buffers].filter(
    (made) =>
      HELD_LABELS.has(made.label ?? '') && !gpu.destroyed.includes(made),
  ).length

test("the session's close gives the light functions' atlas back, retired then destroyed", async () => {
  const gpu = fakeDevice()
  const rt = await drawnAtlas(gpu)
  assert.ok(held(gpu) > 0, 'the atlas holds its texture and its parameters')
  releaseLightFunctions(rt)
  assert.equal(rt.lights.lightFunction, undefined, "the frame's record forgotten")
  destroyRetired(gpu.device)
  assert.equal(held(gpu), 0, 'all given back')
})
