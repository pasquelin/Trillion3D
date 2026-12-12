// How the drawn view cuts at its plane (`viewClipping`): every view as the session says where the
// project switch `cutClipPlane` is on; without it, a planar mirror's view alone, the device's way —
// the hardware's distance where it has `clip-distances`, else each pixel —, its plane then written
// for the raster, the blends and the fog as the switch writes it; any other view clips nothing. A mirror's view culls
// by its plane, what rests on it too, and hands what crosses it to its raster's cut, whatever the host's switch of
// the plane's cull (`cutClipPlaneCulling`), which any other view follows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { planeCullOn, viewClipFlags, viewClipping, writeViewClipPlaneAtEye } from './viewClip.ts'
import { CLIP_PLANE_RASTER, CLIP_PLANE_RESTING } from '../../geometry/dag/shader/viewsWgsl.ts'
import { planeProgramsClipping } from '../../gpu/core/clipDistances.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A runtime drawing a view of `role`, whose session clips `clipping`, on a device granted `features`. */
function drawing(
  role: number,
  clipping?: 'distance' | 'pixel',
  features: GPUFeatureName[] = [],
  context: Record<string, unknown> = {},
) {
  const view = { role }
  return {
    context,
    setup: { clipping },
    views: { main: { role: VIEW_ROLE.main }, active: view },
    gpu: { device: fakeDevice({ features }).device },
  } as unknown as WebgpuPagesRuntime
}

const MIRRORED = VIEW_ROLE.planarReflection

test('without the switch a planar mirror’s view clips the device’s way, any other view not at all', () => {
  assert.equal(viewClipping(drawing(MIRRORED)), 'pixel')
  assert.equal(viewClipping(drawing(MIRRORED, undefined, ['clip-distances'])), 'distance')
  assert.equal(viewClipping(drawing(VIEW_ROLE.main)), undefined)
})

test('with the switch every view clips as the session does', () => {
  for (const role of [VIEW_ROLE.main, MIRRORED])
    assert.equal(viewClipping(drawing(role, 'distance', ['clip-distances'])), 'distance')
})

test('a planar mirror’s view writes its plane for the raster and the fog without the switch', () => {
  const cam = { viewSet: { clipPlane: [0, 1, 0, -1] }, eye: [0, 2, 0] } as unknown as EngineCamera
  const out = [9, 9, 9, 9]
  assert.equal(writeViewClipPlaneAtEye(drawing(MIRRORED), cam, out, 0), true)
  assert.deepEqual(out, [0, 1, 0, 3])
  assert.equal(writeViewClipPlaneAtEye(drawing(VIEW_ROLE.main), cam, out, 0), false)
  assert.deepEqual(out, [0, 0, 0, 0])
})

test('the programs a mirror’s view may draw — the blends, the particles — cut the session’s way, else the device’s', () => {
  const plain = fakeDevice().device,
    granted = fakeDevice({ features: ['clip-distances'] }).device
  assert.equal(planeProgramsClipping(undefined, plain), 'pixel')
  assert.equal(planeProgramsClipping(undefined, granted), 'distance')
  assert.equal(
    planeProgramsClipping('pixel', granted),
    'pixel',
    'the session’s where its switch is on',
  )
  assert.equal(planeProgramsClipping(undefined, undefined), undefined, 'no device, no programs')
})

test('a planar mirror’s view culls by its plane and hands what crosses it to the raster whatever the host’s switch of the cull', () => {
  const cam = { viewSet: { clipPlane: [0, 1, 0, -1] }, eye: [0, 2, 0] } as unknown as EngineCamera
  const off = { cutClipPlaneCulling: false }
  const mirror = drawing(MIRRORED, undefined, [], off)
  assert.equal(planeCullOn(mirror), true, 'its cull kept')
  assert.equal(
    viewClipFlags(mirror, cam),
    CLIP_PLANE_RASTER | CLIP_PLANE_RESTING,
    'the slab culled, what crosses cut',
  )
  const main = drawing(VIEW_ROLE.main, 'pixel', [], off)
  assert.equal(planeCullOn(main), false, 'any other view follows the switch')
  assert.equal(viewClipFlags(main, cam), 0)
  assert.equal(
    viewClipFlags(drawing(VIEW_ROLE.main, 'pixel'), cam),
    CLIP_PLANE_RASTER,
    'the switch on',
  )
})
