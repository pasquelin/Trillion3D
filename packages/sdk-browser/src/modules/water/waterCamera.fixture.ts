// A camera four metres over the water of the refraction's tests, and the uniform the engine writes the water's programs of it.
import { clipPixelX, clipPixelY } from '../../../../math/src/projection/clip.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { engineCameraAt, type EngineCamera } from '../../camera/engineCamera.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  THIN_WATER_RULES,
  readThinWaterSetting,
  type ThinWaterField,
  type ThinWaterOptions,
  type ThinWaterValues,
} from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { writeWaterParams } from './passes/waterGroups.ts'
import { WATER_AT, WATER_PARAMS_WORDS } from './waterLayout.ts'

/** The camera's height over the water unless said, which lies at height zero. */
const EYE = 4

/** The camera that looks `pitch` degrees down on a display of `display` from `high` metres over the water, in perspective or in an
 *  orthographic view (`flat`). */
export function waterCamera(
  pitch: number,
  display: readonly [number, number],
  flat = false,
  high = EYE,
) {
  const [cos, sin] = [Math.cos(pitch * DEG2RAD), Math.sin(pitch * DEG2RAD)]
  // The columns: right, up, back, the place.
  const world = [1, 0, 0, 0, 0, cos, -sin, 0, 0, sin, cos, 0, 0, high, 0, 1]
  const aspect = display[0] / display[1],
    box = { left: -2 * aspect, right: 2 * aspect, top: 2, bottom: -2 }
  const optics = { fov: 50, aspect, near: 0.1, far: 100, zoom: 1 }
  return engineCameraAt(world, { ...optics, orthographic: flat ? box : null })
}

/** The words of `water` (`WaterParams`), its `tiles` and `modes` written by hand, for an image of `size` seen by `camera`, its copy `factor` times smaller, and the copy's size, under the
 *  water's settings `options`, in an image whose hair strands wrote their depth in the pixels `strands`. */
export function waterWords(
  camera: EngineCamera,
  size: readonly [number, number],
  factor: number,
  options: ThinWaterOptions = {},
  strands?: readonly number[],
  tiled = false,
) {
  viewProj.set(camera.viewProjection)
  const copy = size.map((side) => ceilDiv(side, factor)),
    paramWords = new Float32Array(WATER_PARAMS_WORDS)
  const targets = {
    ...{ paramWords, paramInts: new Uint32Array(paramWords.buffer), factor },
    ...{ sceneColor: { width: copy[0], height: copy[1] }, params: {}, watch: { moved: true } },
    ...{ written: true, separate: false, masked: false },
  }
  const rt = {
    run: { gate: { cam: camera } },
    views: { active: {} },
    blendState: { waterItems: [] },
    vis: {},
    gpu: { targetSize: size, displaySize: size, hair: strands && { depthRect: strands } },
  }
  const device = { queue: { writeBuffer: () => {} } }
  const sun = { layer: 0, projected: false }
  const settings = Object.fromEntries(
    Object.keys(THIN_WATER_RULES).map((field) => [
      field,
      readThinWaterSetting({ context: options }, field as ThinWaterField),
    ]),
  ) as ThinWaterValues
  writeWaterParams(
    rt as never,
    device as never,
    targets as never,
    settings,
    false,
    sun,
    [0, 0, 0, 1],
    0,
    tiled,
  )
  const word = (from: number, count = 4) => [...paramWords.subarray(from, from + count)]
  const water = {
    inverseViewProjection: new Mat(word(WATER_AT.inverseViewProjection, 16)),
    depthRow: word(WATER_AT.depthRow),
    eye: word(WATER_AT.eye),
    scene: word(WATER_AT.scene),
    bounds: word(WATER_AT.bounds),
    refraction: word(WATER_AT.refraction),
    jitter: word(WATER_AT.jitter),
    strands: word(WATER_AT.strands),
    tiles: [0, 0, ...size],
    modes: [0, 0, 0, factor],
    filters: [...targets.paramInts.subarray(WATER_AT.filters, WATER_AT.filters + 4)],
  }
  return { water, copy }
}

/** The place of the image the world point `point` falls on, as a fraction of it. */
export function placeOf(point: readonly number[]) {
  const [x, y, , w] = [0, 1, 2, 3].map((row) =>
    [...point, 1].reduce((sum, value, i) => sum + value * viewProj[i * 4 + row]!, 0),
  )
  return [clipPixelX(x!, w!, 1), clipPixelY(y!, w!, 1)]
}

/** The device's depth of the world point `point`. */
export const deviceDepth = (point: readonly number[]) => {
  const [z, w] = [2, 3].map((row) =>
    [...point, 1].reduce((sum, value, i) => sum + value * viewProj[i * 4 + row]!, 0),
  )
  return z! / w!
}
