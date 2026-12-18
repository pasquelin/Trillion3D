// The ground grid as its tests draw it: generated cameras over the plane, and the shipped grid
// program's `gridAt` run pixel by pixel on the uniform `writeGridView` writes for them, in
// JavaScript (`shaderRun`): the tests measure what the real text draws, not a copy of its formula.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat3 } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4, IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { perspectiveProjection } from '../../../../math/src/projection/camera.ts'
import { GRID_WGSL } from './guideGridShader.ts'
import { GRID_UNIFORM_FLOATS, writeGridView } from './guideGridView.ts'
import type { GuideGridLook } from './guideGrid.ts'

/** A camera over the plane: its eye `height` metres up at `x`, `z`, turned `yaw` degrees about the
 *  vertical and tilted `pitch` degrees (down, negative), seeing `fov` degrees up and down. */
export type GridCamera = {
  height: number
  pitch: number
  yaw: number
  fov: number
  x: number
  z: number
}

/** The view-projection of `camera` over an image of `width` by `height` pixels. */
export function gridViewProjection(camera: GridCamera, [width, height]: readonly number[]) {
  const yaw = (camera.yaw * Math.PI) / 180,
    pitch = (camera.pitch * Math.PI) / 180
  const back = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const up = [
    back[1]! * right[2]! - back[2]! * right[1]!,
    back[2]! * right[0]! - back[0]! * right[2]!,
    back[0]! * right[1]! - back[1]! * right[0]!,
  ]
  const pose = Float64Array.from([
    ...right,
    0,
    ...up,
    0,
    ...back,
    0,
    camera.x,
    camera.height,
    camera.z,
    1,
  ])
  const view = invertMatrix4(new Float64Array(16), pose)
  const projection = perspectiveProjection(
    new Float64Array(16),
    camera.fov,
    width! / height!,
    0.05,
    1,
  )
  return multiplyMatrix4(new Float64Array(16), projection, view)
}

/** The uniform of `look` for `camera` over `size` at `pixelRatio`, the plane the world's ground:
 *  an error where the camera cannot see that plane, no grid drawn. */
export function gridUniform(
  look: GuideGridLook,
  camera: GridCamera,
  size: readonly number[],
  pixelRatio: number,
) {
  const into = new Float32Array(GRID_UNIFORM_FLOATS)
  const drawn = writeGridView(
    into,
    gridViewProjection(camera, size),
    Float64Array.from(IDENTITY_MATRIX4),
    size,
    pixelRatio,
    look,
    [0, 0],
  )
  // A law read on a grid that is not drawn would measure nothing.
  if (!drawn) throw new Error(`no grid drawn for ${JSON.stringify(camera)}`)
  return into
}

/** The `view` of the grid program read from its uniform `u`, as `shaderRun` binds it. */
export function gridView(u: Float32Array) {
  const at = (from: number, count = 4) => Array.from(u.subarray(from, from + count))
  return {
    viewport: at(0),
    scene: at(4, 2),
    foot: at(6, 2),
    toPlane: new Mat3([at(8, 3), at(12, 3), at(16, 3)]),
    depthRow: at(20),
    phases: [at(24), at(28), at(32), at(36)],
    widths: at(40),
    pales: at(44),
    fade: at(48),
    haze: at(52),
    color: at(56),
    majorColor: at(60),
    axisX: at(64),
    axisZ: at(68),
  }
}

/** The grid of the uniform `u` over an image `width` pixels wide, its rows `from` to the one
 *  before `to`: its premultiplied ink, four numbers a pixel, top row first, as the shipped `gridAt`
 *  lays it, the functions of `bound` run in place of the shipped ones. */
export function gridInk(
  u: Float32Array,
  width: number,
  from: number,
  to: number,
  bound: object = {},
) {
  const { gridAt } = shaderRun<{ gridAt: (pixel: number[]) => number[] }>(GRID_WGSL, ['gridAt'], {
    view: gridView(u),
    ...bound,
  })
  const ink = new Float64Array(width * (to - from) * 4)
  for (let row = from; row < to; row++)
    for (let column = 0; column < width; column++) {
      ink.set(gridAt([column + 0.5, row + 0.5]), ((row - from) * width + column) * 4)
    }
  return ink
}

/** One over the distance ahead of the eye of the plane point under the pixel point `(x, y)` of the
 *  view of `u`: the `W` its map gives (`writeGridView`). */
export const nearnessAt = (u: Float32Array, x: number, y: number) =>
  u[10]! * x + u[14]! * y + u[18]!

/** The pixel row, at the column `x`, under which the plane lies `distance` ahead of the eye. */
export const rowAhead = (u: Float32Array, x: number, distance: number) =>
  (1 / distance - u[10]! * x - u[18]!) / u[14]!

/** The metres of the plane a pixel at `(x, y)` spans across x and across z (the derivatives of its
 *  point along the screen, as the program reads them), and its point. */
export function footprint(u: Float32Array, x: number, y: number) {
  const q = [0, 1, 2].map((r) => u[8 + r]! * x + u[12 + r]! * y + u[16 + r]!)
  const inv = 1 / q[2]!
  const px = q[0]! * inv,
    pz = q[1]! * inv
  const across = (k: number, p: number) =>
    Math.hypot(u[8 + k]! - p * u[10]!, u[12 + k]! - p * u[14]!)
  return { x: px, z: pz, footX: across(0, px) * inv, footZ: across(1, pz) * inv }
}
