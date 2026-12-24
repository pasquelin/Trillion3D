// Page of the proof of the bed under rippled water drawn below its display (`water-dots.gpu.ts`): dark stones on a pale unlit bed, the
// same on both sides of the view, the left ones under half a metre of clear water, the right ones dry; half the display's side
// rendered. The view turns slowly over ripples that run (`rippled`), then stands over water that does not ripple, drawn at every
// image all the same (`still`), and there the stones move by themselves (`swum`). Each side is read from the canvas: the places that alternate from one pixel to the next, an
// image's mean, and how much a pixel changes from an image to the next.
import { camera } from '../../../packages/sdk-core/src/world/camera/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { inTurn } from '../../kit/turns.ts'
import type { World } from '../world/appendProof.ts'
import { stonesOf } from './waterDotsStones.ts'
import { flat, shown } from './waterTargetSizePage.ts'

const CANVAS = [640, 480] as const
const SCALE = 0.5
const DEPTH = 0.5
const PALE = 0.3
/** The stones arrive a few an image after the first one: all are there once no page landed for `QUIET` images, `OPENING` at most. */
const QUIET = 60
const OPENING = 1500
/** How long a busy machine has to open a world. */
const OPENS_WITHIN_MS = 240_000
/** The images counted, those the histories fill in before one is read, and how many apart those read are. */
const IMAGES = 90
const SETTLE = 54
const EACH = 4
/** The seconds an image lasts, and the radians a second the view turns by. */
const STEP = 1 / 60
const TURN = 0.03
/** The ripples' height, as the slope of the normal. */
const RIPPLES = 0.1
/** The eye's height over the bed and its distance from what it looks at, metres. */
const EYE = [1.25, 1.4] as const
/** The pixels about the middle, and at the image's edges, left out of both sides. */
const MIDDLE = 24
const EDGE = 8
/** The levels a pixel stands off both its neighbours by, at each of three in turn, where the image is dotted. */
const DOT_LEVELS = 8

/** The metres the stones that swim move by an image: a quarter of a rendered pixel, or near. */
const SWIM = 0.0016

export type Water = 'rippled' | 'still' | 'swum'
/** What a side of the view shows: its places that alternate, an image's mean, and a pixel's change an image, levels. */
export interface Side {
  dots: number
  change: number
}
export interface Dotted {
  water: Water
  /** The share of the display's side drawn. */
  scale: number
  /** The pages of the scene there when the first image was counted. */
  there: number
  wet: Side
  dry: Side
}

/** Clear water whose two running ripples bend its normal, their time and height parameters of its graph. */
function rippledWater(height: number) {
  const g = material.graph('surface')
  const clock = g.scalarParameter('clock', 0)
  type Three = readonly [number, number, number]
  const ripple = (shift: number, stretch: Three, flow: Three) =>
    g.noise({
      position: g.add(
        g.add(
          g.multiply(g.worldPosition(), g.constant(...stretch)),
          g.multiply(clock, g.constant(...flow)),
        ),
        shift,
      ),
      levels: 3,
      turbulence: false,
      outputMin: -1,
      outputMax: 1,
    })
  const slope = (shift: number) =>
    g.add(
      ripple(shift, [2.6, 1, 1.5], [0.05, 0.25, -0.9]),
      g.multiply(ripple(shift + 51.7, [7, 1, 5], [-0.2, 0.5, -2.6]), 0.45),
    )
  const lean = g.multiply(g.appendVector(slope(0), slope(19.3)), height)
  g.output('normal', g.normalize(g.appendVector(lean, g.constant(1))))
  g.output('baseColor', g.constant(0, 0, 0))
  g.output('opacity', g.constant(0))
  g.output('scatteringCoefficients', g.constant(0, 0, 0))
  g.output('absorptionCoefficients', g.constant(0, 0, 0))
  g.output('roughness', g.constant(0.05))
  g.output('refraction', g.constant(1.33))
  return { graph: g, surface: material.meshStandard({ graph: g }) }
}

/** The side of `image` between the columns `from` and `to`: how many of its places alternate, along its rows and its columns. */
function dotsOf(image: ArrayLike<number>, from: number, to: number) {
  const [width, height] = CANVAS
  const at = (x: number, y: number) => image[(y * width + x) * 4 + 1]!
  const alternates = (x: number, y: number, dx: number, dy: number) => {
    let sign = 0
    for (let k = 0; k < 3; k++) {
      const [u, v] = [x + k * dx, y + k * dy]
      const bent = (at(u, v) - (at(u - dx, v - dy) + at(u + dx, v + dy)) / 2) * (k % 2 ? -1 : 1)
      if (Math.abs(bent) < DOT_LEVELS || bent * sign < 0) return false
      sign = bent
    }
    return true
  }
  let count = 0
  for (let y = EDGE; y < height - EDGE; y++)
    for (let x = from; x < to; x++)
      count += Number(alternates(x, y, 1, 0)) + Number(alternates(x, y, 0, 1))
  return count
}

/** The mean change of a pixel of the columns `from` to `to` between `a` and `b`. */
function changeOf(a: ArrayLike<number>, b: ArrayLike<number>, from: number, to: number) {
  let sum = 0
  for (let y = EDGE; y < CANVAS[1] - EDGE; y++)
    for (let x = from; x < to; x++) {
      const i = (y * CANVAS[0] + x) * 4 + 1
      sum += Math.abs(a[i]! - b[i]!)
    }
  return sum / ((to - from) * (CANVAS[1] - 2 * EDGE))
}

/** Draws images of `world` until every page of it is there: how many are. `world.awaitPages` ends before the stones still to join. */
async function arrived(world: World, draw: () => Promise<void>) {
  const refused = performance.now() + OPENS_WITHIN_MS
  let [there, drawn, quiet] = [0, 0, 0]
  while (quiet < QUIET) {
    await draw()
    const now = lastFrameOf(world)?.residentPages ?? 0
    if (now) drawn++
    else if (performance.now() > refused) throw new Error('the world never opened')
    if (drawn > OPENING) throw new Error(`pages still land after ${OPENING} images: ${now}`)
    if (now === there) quiet += now ? 1 : 0
    else [there, quiet] = [now, 0]
  }
  return there
}

/** Lays `water`, the bed and its stones in `world`: the water's graph, and the stones that swim. */
function laid(world: World, water: Water) {
  const { graph, surface } = rippledWater(water === 'rippled' ? RIPPLES : 0)
  const paint = (shade: number) => material.meshBasic({ color: [shade, shade, shade] })
  // The proofs' worlds draw without it.
  world.temporalAntialiasing = true
  // A mesh that arrives is drawn whole at once, not through the holes of its dither.
  world.loadingDisplay = { loadingDither: false }
  world.thinWater = { thinWaterReflection: 'disabled' }
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 0] }))
  world.scene.add(flat(60, 60, [0, 0, 0], paint(PALE)))
  const swimmers: { stone: ReturnType<typeof flat>; from: number; side: number }[] = []
  for (const { at, size, turn, shade } of stonesOf()) {
    const worn = paint(shade)
    for (const side of [-1, 1]) {
      const stone = flat(...size, [side * at[0], at[1], at[2]], worn)
      stone.rotation.z = side * turn
      world.scene.add(stone)
      if (water === 'swum') swimmers.push({ stone, from: stone.position.x, side })
    }
  }
  world.scene.add(flat(20, 40, [-10, DEPTH, 0], surface))
  return { graph, swimmers }
}

/** Plays `water` in `world` and reads both sides. */
async function play(world: World, water: Water): Promise<Omit<Dotted, 'scale'>> {
  const { graph, swimmers } = laid(world, water)
  world.camera = camera.perspective({ fov: 45 })
  const eyeAt = (n: number) => {
    const angle = water === 'rippled' ? (n - IMAGES / 2) * STEP * TURN : 0
    return [EYE[1] * Math.sin(angle), EYE[0], EYE[1] * Math.cos(angle)] as const
  }
  const [half, width] = [CANVAS[0] / 2, CANVAS[0]]
  const sides = { wet: [EDGE, half - MIDDLE], dry: [half + MIDDLE, width - EDGE] } as const
  const read = { wet: { dots: [], change: [] }, dry: { dots: [], change: [] } } as Record<
    keyof typeof sides,
    { dots: number[]; change: number[] }
  >
  let last: ArrayLike<number> | undefined
  const drawImage = async (n: number) => {
    // The device is told once an image is drawn: from then on, none is drawn while a program compiles.
    await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    for (const { stone, from, side } of swimmers) stone.position.x = from + side * n * SWIM
    graph.set('clock', n * STEP)
    world.camera.position.set(...eyeAt(n))
    world.camera.lookAt(0, 0, 0)
    world.camera.updateMatrixWorld(true)
    world.render()
  }
  const there = await arrived(world, () => drawImage(0))
  for (let n = 1; n <= IMAGES; n++) {
    await drawImage(n)
    // Each image read has the one before it read too, for what a pixel changes.
    if (n < SETTLE || (n - SETTLE) % EACH > 1) continue
    const image = await canvasImage(world)
    const second = (n - SETTLE) % EACH === 1
    for (const side of ['wet', 'dry'] as const) {
      const [from, to] = sides[side]
      if (second) read[side].change.push(changeOf(last!, image, from, to))
      else read[side].dots.push(dotsOf(image, from, to))
    }
    last = image
  }
  const told = ({ dots, change }: { dots: number[]; change: number[] }) => ({
    dots: mean(dots),
    change: mean(change),
  })
  return { water, there, wet: told(read.wet), dry: told(read.dry) }
}

/** The water that ripples, the one that does not, then the one whose stones move by themselves under it, a world each; then the first
 *  two drawn at the display's own size, what the bed shows when nothing is made larger. */
const WORLDS = [
  { water: 'rippled', scale: SCALE },
  { water: 'still', scale: SCALE },
  { water: 'swum', scale: SCALE },
  { water: 'rippled', scale: 1 },
  { water: 'still', scale: 1 },
] as const

export async function run() {
  const watch = watchDevices(() => false)
  return {
    images: await inTurn(WORLDS, async ({ water, scale }) => {
      let told: Omit<Dotted, 'scale'> | undefined
      const { failed, errors, passes, drawn, pixels } = await shown(
        water,
        CANVAS,
        scale,
        watch,
        async (world) => void (told = await play(world, water)),
      )
      return { water, scale, failed, errors, passes, drawn, pixels, ...told }
    }),
  }
}
