// The row that gives a point's depth along the view, of a perspective and of an orthographic camera: metres either way, the
// same on the CPU and in a program.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mat } from '../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { DEPTH_ROW_WGSL, writeDepthRow } from './depthRow.ts'
import { engineCameraAt } from './engineCamera.ts'

const BOX = { left: -3, right: 3, top: 2, bottom: -2 }
for (const orthographic of [null, BOX])
  test(`a point's depth is in metres, ${orthographic ? 'from the near plane of an orthographic view' : 'from the eye'}`, () => {
    // A camera at (5, 6, 7) that looks along −x.
    const world = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 5, 6, 7, 1]
    const optics = { fov: 40, aspect: 1.5, near: 0.5, far: 60, zoom: 1, orthographic }
    const { viewProjection } = engineCameraAt(world, optics)
    const row = new Float32Array(6)
    writeDepthRow(row, 1, viewProjection)
    const run = shaderRun<{ depthRow: (m: Mat) => number[] }>(DEPTH_ROW_WGSL, ['depthRow'], {})
    const shader = run.depthRow(new Mat([...viewProjection]))
    for (const by of [[...row.subarray(1, 5)], shader]) {
      const depth = by[0]! * -4 + by[1]! * 5 + by[2]! * 8 + by[3]!
      assert.ok(Math.abs(depth - (orthographic ? 8.5 : 9)) < 1e-5, `${depth} m`)
    }
  })
