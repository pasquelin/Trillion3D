// The surface atlas's suns traced through the meshes' fields are the lights': while the lights are
// off (`directLights`, `WebgpuLightState.lampsOn`) no sun is traced, whatever the last plan of the
// shadow maps still holds — the plan is not made again while they are off.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { meshShadowWanted } from './meshShadowSuns.ts'

/** A runtime whose scene holds a mesh with a field, the last plan holding one casting sun, its
 *  lights on where `lampsOn`. */
const runtime = (lampsOn: boolean) =>
  ({
    distanceFields: { scene: { meshes: { generation: 1, count: 1 } } },
    lights: {
      lampsOn,
      pagedShadow: {
        plan: { projected: [{ clipmap: { light: { shadow: true, direction: [0, -1, 0] } } }] },
      },
    },
  }) as unknown as WebgpuPagesRuntime

test("the meshes' sun shadow of the atlas is traced while the lights shine, never while they are off", () => {
  assert.equal(meshShadowWanted(runtime(true)), true)
  assert.equal(meshShadowWanted(runtime(false)), false)
})
