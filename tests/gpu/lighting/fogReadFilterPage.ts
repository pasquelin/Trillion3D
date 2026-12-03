// The page of the fog read filter's proof (`fog-read-filter.gpu.ts`): generated scenes — a spot's
// wide cone in an even fog on black, its upper edge slanting across the view at several angles, the
// whole seen from several distances —, each drawn at the volume's `low` level (cells of 16 pixels)
// through the default read filter and through `trilinear`, read back, and the slope jumps of its
// ramps measured on the lines of texel centres and between them. Nothing else lights the fog, nothing stands behind it: the image is the volume's read.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { capture } from '../../../packages/sdk-browser/src/api/capture/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { volumetricFogKnobs } from '../../../packages/sdk-core/src/contracts/volumetricFogOptions.ts'
import { fromUnorm8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'
import { compiledFrame } from '../../kit/device/frame.ts'

/** The canvas: 24 × 16 cells of the `low` level. */
const SIZE = { width: 384, height: 256 }
const CELL = volumetricFogKnobs('low')!.cellSize
/** The camera's vertical field, degrees. */
const FOV = 50
/** The angles of the cone's upper edge over the image's rows, degrees, and the camera's distances to
 *  the plane the cone's axis lies in, metres. */
export const ANGLES = [10, 20, 30] as const
export const DISTANCES = [8, 16] as const
/** Half the cone's opening, the light whole up to its edge (the inner cone held to the outer). */
const HALF_OPENING = 20 * DEG2RAD
/** The most frames a view is drawn to settle: the volume's history keeps 0.9 of itself an image. */
const SETTLE_FRAMES = 240

type World = ReturnType<typeof createWorld>

/** Draws until the world holds its image, or `SETTLE_FRAMES`; whether it held. */
async function settle(world: World) {
  for (let frame = 0; frame < SETTLE_FRAMES; frame++) {
    await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    world.render()
    await sessionOf(world).engine.flush({ image: false })
    if (lastFrameOf(world)?.frameHeld) return true
  }
  return false
}

/** The image's red bytes, top row first (the fog is grey), and its peak's light, linear. */
const imageOf = async (world: World) => {
  const { data } = await capture.buffer(world, SIZE)
  const bytes = Uint8Array.from({ length: SIZE.width * SIZE.height }, (_, p) => data[p * 4]!)
  return { bytes, peak: srgbToLinear(fromUnorm8(maxOf(bytes))) }
}

/** The scene: fog of even density, black, lit by one spot alone, its apex at the view's left, its
 *  axis in the plane `z = 0` the camera faces from `distance`, turned so its upper edge rises at
 *  `angle` degrees. */
function build(world: World, angle: number, distance: number) {
  world.scene.background = math.color('#000000')
  world.scene.sky = {
    sun: false,
    atmosphere: false,
    clouds: false,
    skyLight: false,
    heightFog: { color: [0, 0, 0], baseDensity: 0.02, falloff: 0, volumetric: {} },
  }
  const halfHeight = distance * Math.tan((FOV / 2) * DEG2RAD)
  const halfWidth = (halfHeight * SIZE.width) / SIZE.height
  const apex = [-0.9 * halfWidth, -0.8 * halfHeight, 0] as const
  const axis = angle * DEG2RAD - HALF_OPENING
  const spot = light.spot({
    color: '#ffffff',
    intensity: 400 * distance,
    intensityUnits: 'candelas',
    distance: 4 * distance,
    outerConeAngle: HALF_OPENING,
    innerConeAngle: HALF_OPENING,
    castShadow: false,
    position: [...apex],
    target: [apex[0] + Math.cos(axis), apex[1] + Math.sin(axis), 0],
  })
  world.scene.add(spot)
  world.camera.fov = FOV
  world.camera.position.set(0, 0, distance)
  world.camera.lookAt(0, 0, 0)
  world.camera.updateMatrixWorld(true)
}

/**
 * The image's slope jumps, in display steps: at every pixel of the beam's ramps (its four bytes
 * between 5 % and 95 % of the image's peak), the slope over the two pixels on one side of a line
 * less the slope over the two on its other side, across the lines of texel centres (`CELL·k +
 * CELL/2`, columns and rows) and across the lines half a cell off them (`CELL·k`). The bilinear read
 * is linear along a row or a column within a texel square, its slope jumping only on the lines of
 * centres, by the texels' second difference over the cell; the cubic B-spline's slope is
 * continuous, its jump over one pixel its curvature, as small on either line. The means of both, of
 * the display's dither alone where nothing jumps, and their ratio.
 */
function jumps(bytes: Uint8Array) {
  const { width, height } = SIZE
  const top = maxOf(bytes)
  const across = (offset: number) => {
    const out: number[] = []
    for (const columns of [true, false]) {
      const [lines, along] = columns ? [width, height] : [height, width]
      for (let k = offset; k + 1 < lines; k += CELL) {
        if (k < 2) continue
        for (let m = 0; m < along; m++) {
          const at = (o: number) => bytes[columns ? m * width + k + o : (k + o) * width + m]!
          const four = [at(-2), at(-1), at(0), at(1)]
          if (minOf(four) < 0.05 * top || maxOf(four) > 0.95 * top) continue
          out.push(Math.abs(at(1) - at(0) - (at(-1) - at(-2))))
        }
      }
    }
    return out
  }
  const [centres, between] = [across(CELL / 2), across(CELL)]
  const [on, off] = [mean(centres), mean(between)]
  return { pixels: [centres.length, between.length], on, off, ratio: on / off }
}

/** One scene's readings, through the default filter and through `trilinear`. */
async function scene(angle: number, distance: number) {
  const canvas = new FakeCanvas(document, SIZE, 1) as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
  } as never)
  try {
    await world.ready
    let exposure = 1
    world.exposure = exposure
    world.volumetricFog = { volumetricFogQuality: 'low' }
    build(world, angle, distance)
    const out: Record<string, unknown> = { angle, distance }
    for (const filter of ['default', 'trilinear'] as const) {
      if (filter !== 'default') world.volumetricFog = { volumetricFogReadFilter: filter }
      const held = await settle(world)
      // The beam's peak brought into the display's range — neither clipped nor a few steps tall.
      let image = await imageOf(world)
      for (let tries = 0; tries < 4 && (image.peak < 0.25 || image.peak > 0.85); tries++) {
        exposure *= 0.5 / Math.max(image.peak, 1e-4)
        world.exposure = exposure
        await settle(world)
        image = await imageOf(world)
      }
      out[filter] = {
        filter: world.volumetricFog.volumetricFogReadFilter,
        held,
        peak: maxOf(image.bytes),
        ...jumps(image.bytes),
      }
    }
    return out
  } catch (error) {
    return { angle, distance, error: String(error) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** Every scene's readings. */
export async function run() {
  const readings = []
  for (const distance of DISTANCES)
    for (const angle of ANGLES) readings.push(await scene(angle, distance))
  return { readings }
}
