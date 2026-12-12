// The plane a view's cut culls by (`writeCutViewSet`, `writeViewClipPlaneAtEye`): the one the raster and the fog read,
// written only where the view clips — every view with the project switch on, a planar mirror's in every world —, all
// zero elsewhere: a cut that culled what lies behind a plane no pass of the view cuts at would cut it by half, what
// crosses it drawn whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeViewClipPlaneAtEye } from './viewClip.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A runtime drawing a view of `role`, whose session clips `clipping`, a camera at `(0, 2, 0)` whose view has the
 *  plane `y = -1` facing up. */
function viewOf(clipping: 'distance' | undefined, role: number = VIEW_ROLE.main) {
  const view = { role }
  const rt = {
    setup: { clipping, planeClipping: 'distance' },
    views: { main: { role: VIEW_ROLE.main }, active: view },
    gpu: {},
  } as unknown as WebgpuPagesRuntime
  const cam = { viewSet: { clipPlane: [0, 1, 0, -1] }, eye: [0, 2, 0] } as unknown as EngineCamera
  return { rt, cam }
}

test('the cut is handed the plane only where the view clips: with the switch, or in a planar mirror’s view', () => {
  const cases = [
    [undefined, VIEW_ROLE.main, false],
    ['distance', VIEW_ROLE.main, true],
    [undefined, VIEW_ROLE.planarReflection, true],
  ] as const
  for (const [clipping, role, clips] of cases) {
    const { rt, cam } = viewOf(clipping, role)
    const cut = [9, 9, 9, 9]
    assert.equal(writeViewClipPlaneAtEye(rt, cam, cut, 0), clips, `${clipping} ${role}`)
    // `dot(xyz, p) + w` at least 0 kept, the offset taken to the eye: 1 + 2.
    assert.deepEqual(cut, clips ? [0, 1, 0, 3] : [0, 0, 0, 0], `${clipping} ${role}`)
  }
})

test('a view with no plane hands the cut none', () => {
  const { rt, cam } = viewOf('distance')
  ;(cam.viewSet as unknown as { clipPlane: number[] }).clipPlane = [0, 0, 0, 0]
  const cut = [9, 9, 9, 9]
  assert.equal(writeViewClipPlaneAtEye(rt, cam, cut, 0), false)
  assert.deepEqual(cut, [0, 0, 0, 0])
})
