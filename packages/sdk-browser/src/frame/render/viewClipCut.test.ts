// The plane a view's cut culls by (`writeCutPlaneAtEye`): written whenever the camera has one, the
// project switch on or off — a planar mirror's view culls what lies under its plane either way —,
// while the raster's and the fog's (`writeViewClipPlaneAtEye`) still need the switch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeCutPlaneAtEye, writeViewClipPlaneAtEye } from './viewClip.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A runtime drawing its main view, whose session clips `clipping`, a camera at `(0, 2, 0)` whose view has the plane `y = -1` facing up. */
function viewOf(clipping: 'distance' | undefined) {
  const main = { role: VIEW_ROLE.main }
  const rt = {
    setup: { clipping },
    views: { main, active: main },
    gpu: {},
  } as unknown as WebgpuPagesRuntime
  const cam = { viewSet: { clipPlane: [0, 1, 0, -1] }, eye: [0, 2, 0] } as unknown as EngineCamera
  return { rt, cam }
}

test('the cut is handed the plane whatever the project switch; the raster and the fog only with it', () => {
  for (const clipping of [undefined, 'distance'] as const) {
    const { rt, cam } = viewOf(clipping)
    const cut = [9, 9, 9, 9]
    assert.equal(writeCutPlaneAtEye(rt, cam, cut, 0), true, `${clipping}`)
    // `dot(xyz, p) + w` at least 0 kept, the offset taken to the eye: 1 + 2.
    assert.deepEqual(cut, [0, 1, 0, 3], `${clipping}`)
    const raster = [9, 9, 9, 9]
    assert.equal(writeViewClipPlaneAtEye(rt, cam, raster, 0), clipping !== undefined)
    assert.deepEqual(raster, clipping ? [0, 1, 0, 3] : [0, 0, 0, 0])
  }
})

test('a view with no plane hands the cut none', () => {
  const { rt, cam } = viewOf(undefined)
  ;(cam.viewSet as unknown as { clipPlane: number[] }).clipPlane = [0, 0, 0, 0]
  const cut = [9, 9, 9, 9]
  assert.equal(writeCutPlaneAtEye(rt, cam, cut, 0), false)
  assert.deepEqual(cut, [0, 0, 0, 0])
})
