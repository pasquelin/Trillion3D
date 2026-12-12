// The page of the pillars across a mirror (`mirror-pillars.gpu.ts`): a planar mirror on the floor at
// `y = -1` (`addFloorMirror`), and three shapes crossing its plane behind the scene's centre — an
// opaque red pillar, a transparent green one and a column of blue particles —, each sunk 0.9 m
// under the plane and standing 0.5 m over it. Drawn twice: on the device as it is, which cuts at the
// mirror's plane by `clip-distances` where it grants it, then with that feature taken off its device
// (`trillion3dGpuFeaturesOff`), which cuts each pixel instead. In each, the camera held still, moving
// slowly, then very fast along x; at each pose the image beside a twin world with no mirror, read pixel
// by pixel: a pillar's colour the mirror adds on the floor behind its foot is its sunk part reflected
// (it must be none), one it adds in front of its foot its standing part reflected (there must be some).
//
// Why behind the foot: the main eye and the mirrored one stand symmetric about the plane, so the floor
// pixels whose mirrored ray meets the sunk part at a depth `d` are those whose direct ray meets the
// pillar `d` over the plane; a sunk part deeper than the standing part is tall shows on floor pixels
// the pillar does not hide — farther than its foot, above it on the screen.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { FEATURE, gpuCapsOf } from '../../../packages/sdk-browser/src/gpu/core/gpuCaps.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { addFloorMirror, flat, held, openWorld, pixelOf, SIZE } from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'
import { shown } from './referenceReads.ts'
import { SHOWN_FRAME_VERDICTS } from '../../../packages/sdk-core/src/contracts/metrics.ts'

const { width: W, height: H } = SIZE

/** The pillars' foot, behind the scene's centre, their half width, and where they reach. */
const FOOT_Z = -1.5,
  HALF = 0.2,
  BOTTOM = -1.9,
  TOP = -0.5
/** Each shape by the channel it is drawn in: its place along x. */
const SHAPES = { red: -1.6, green: 0, blue: 1.6 } as const
type Colour = keyof typeof SHAPES

/** The camera's x at each image of a regime: still, moving slowly, then very fast. */
const REGIMES = {
  still: [0, 0, 0, 0],
  moving: [0, 0.05, 0.1, 0.15],
  fast: [0, 0.6, 1.2, 1.8],
} as const

/** The scene: the mirror's floor, its top the plane, and the three shapes across the plane. */
function pillars(world: ReturnType<typeof createWorld>) {
  const floor = object.mesh(
    geometry.box(20, 0.2, 20),
    material.meshStandard({ color: 0xffffff, metalness: 1, roughness: 0 }),
  )
  floor.position.set(0, -1.1, 0)
  const pillar = (x: number, paint: ReturnType<typeof material.meshBasic>) => {
    const shape = object.mesh(geometry.box(2 * HALF, TOP - BOTTOM, 2 * HALF), paint)
    shape.position.set(x, (TOP + BOTTOM) / 2, FOOT_Z)
    return shape
  }
  world.scene.add(
    floor,
    pillar(SHAPES.red, material.meshBasic({ color: 0xff0000 })),
    pillar(SHAPES.green, material.meshBasic({ color: 0x00ff00, transparent: true, opacity: 0.6 })),
  )
  // A still column of blue particles: born at once in the pillar's box, at rest, living past the
  // proof; the world's clock is paused once they are born (`bornAndStill`), so the image can hold.
  const column = world.particles.add({
    capacity: 3000,
    rate: 0,
    origin: [SHAPES.blue, (TOP + BOTTOM) / 2, FOOT_Z],
    shape: { kind: 'box', size: [2 * HALF, TOP - BOTTOM, 2 * HALF] },
    lifetime: [1000, 1000],
    speed: 0,
    // At rest: no gravity (the default acceleration), which the first images' long steps — the
    // world's loading — would drop the column under the floor by before the clock is paused.
    acceleration: [0, 0, 0],
    blend: 'additive',
    size: 0.05,
    colorOverLife: [
      { at: 0, color: [0, 0, 1, 1] },
      { at: 1, color: [0, 0, 1, 1] },
    ],
    seed: 7,
  })
  column.burst(3000)
}

/** The world's particles born and its clock paused: a pool stands while its clock does, its
 *  particles kept where they are — a live one otherwise ages, and the image never holds. */
async function bornAndStill(made: ProofWorld) {
  for (let frame = 0; frame < 4; frame++) {
    made.world.render()
    await sessionOf(made.world).engine.flush({ image: false })
  }
  made.world.clock.paused = true
}

/** The channel a pixel of `rgba` shows, where one stands out, else none. */
function colourAt(rgba: Uint8Array, at: number): Colour | null {
  const [r, g, b] = [rgba[at * 4]!, rgba[at * 4 + 1]!, rgba[at * 4 + 2]!]
  if (r > 60 && g < 40 && b < 40) return 'red'
  if (g > 60 && r < 40 && b < 40) return 'green'
  if (b > 60 && r < 40 && g < 40) return 'blue'
  return null
}

/** The pixels of each shape's colour the mirror adds to `twin` (the same pose, no mirror), on the
 *  floor behind its foot (`sunk`) and in front of it (`standing`), its columns only, the camera at `x`;
 *  the twin's pixels of its colour over its foot (`seen`): the shape itself, which the mirror can
 *  reflect only where it is drawn; and, read only, the brightest of its channel in front of its foot
 *  in each image (`peak`): what tells a reflection drawn too dim to count from none drawn. */
function added(mirrored: Uint8Array, twin: Uint8Array, x: number) {
  const out = {} as Record<
    Colour,
    { sunk: number; standing: number; seen: number; peak: { mirrored: number; twin: number } }
  >
  const channel = { red: 0, green: 1, blue: 2 } as const
  for (const [colour, px] of Object.entries(SHAPES) as [Colour, number][]) {
    const [left] = pixelOf(px - x - HALF, -1, FOOT_Z),
      [right, foot] = pixelOf(px - x + HALF, -1, FOOT_Z)
    const counts = { sunk: 0, standing: 0, seen: 0, peak: { mirrored: 0, twin: 0 } }
    for (let row = 0; row < H; row++)
      for (
        let column = Math.max(0, Math.floor(left) - 2);
        column <= Math.min(W - 1, Math.ceil(right) + 2);
        column++
      ) {
        const at = row * W + column
        if (row > Math.ceil(foot) + 1) {
          const c = channel[colour]
          counts.peak.mirrored = Math.max(counts.peak.mirrored, mirrored[at * 4 + c]!)
          counts.peak.twin = Math.max(counts.peak.twin, twin[at * 4 + c]!)
        }
        if (row < Math.floor(foot) - 1 && colourAt(twin, at) === colour) counts.seen++
        if (colourAt(mirrored, at) !== colour || colourAt(twin, at) === colour) continue
        if (row < Math.floor(foot) - 1) counts.sunk++
        else if (row > Math.ceil(foot) + 1) counts.standing++
      }
    out[colour] = counts
  }
  return out
}

/** The verdicts of an image put on the canvas at its frame (`SHOWN_FRAME_VERDICTS`), or at its slot,
 *  which the capture sends before it reads (`drawnOwed`). */
const ON_CANVAS = new Set<string>([...SHOWN_FRAME_VERDICTS, 'drawnOwed'])
/** Frames a pose is drawn again for while its image is not put on the canvas. */
const SHOWN_TRIES = 30

/** One image of `made` at its camera put on the canvas: drawn again at the same pose while the
 *  engine withholds it — a load blocking on streaming after a jump — or holds the one before, as
 *  the capture would read the image before, of another pose; refused by name past `SHOWN_TRIES`.
 *  Where it took more than one frame, the verdicts are said. */
async function shownAtPose(made: ProofWorld, x: number) {
  const verdicts: (string | null)[] = []
  for (let k = 0; k < SHOWN_TRIES; k++) {
    made.world.render()
    await sessionOf(made.world).engine.flush({ image: false })
    verdicts.push(made.frames.at(-1)?.verdict ?? null)
    if (ON_CANVAS.has(verdicts.at(-1)!)) {
      if (k > 0) console.log(`[pillars] x ${x}: shown after ${verdicts.join(', ')}`)
      return
    }
  }
  throw new Error(
    `MIRROR_PILLARS: no image shown at x ${x} in ${SHOWN_TRIES} frames: ${verdicts.join(', ')}`,
  )
}

/** Both worlds placed at camera `x`, its image drawn and put on the canvas — till each holds, where
 *  `hold` —, and read. */
async function pose(worlds: [ProofWorld, ProofWorld], x: number, hold: boolean) {
  const images: Uint8Array[] = []
  for (const made of worlds) {
    made.world.camera.position.set(x, 0, 6)
    made.world.camera.lookAt(x, 0, 0)
    made.world.camera.updateMatrixWorld(true)
    if (hold) await held(made.world)
    else await shownAtPose(made, x)
    images.push(await shown(made))
  }
  return added(images[0]!, images[1]!, x)
}

/** The page's address naming the device's features off (`trillion3dGpuFeaturesOff`), none by default. */
const featuresOff = (off: string | null) =>
  (location.search = off ? `?trillion3dGpuFeaturesOff=${off}` : '')

/** One way to cut: the mirror world and its twin opened on a device with `clip-distances` taken off
 *  where `off` names it, every regime read, and how the device cut (`clipDistances`). */
async function way(off: string | null) {
  const address = location.search
  featuresOff(off)
  const worlds: ProofWorld[] = []
  try {
    for (const mirror of [true, false]) {
      const made = await openWorld(undefined, pillars)
      worlds.push(made)
      if (mirror) addFloorMirror(made.world)
      flat(made.world)
      await bornAndStill(made)
    }
    const pair = worlds as [ProofWorld, ProofWorld]
    // Held first: the mirror's own programs, made apart, land before any image is read.
    for (const made of pair) made.held = await held(made.world)
    const regimes: Record<string, ReturnType<typeof added>[]> = {}
    for (const [name, xs] of Object.entries(REGIMES)) {
      regimes[name] = []
      for (const x of xs) regimes[name].push(await pose(pair, x, name === 'still'))
    }
    const device = sessionOf(pair[0].world).gpuDevice
    return {
      clipDistances: !!device && gpuCapsOf(device).clipDistances,
      held: pair.map((made) => made.held),
      regimes,
    }
  } finally {
    for (const { close } of worlds) close()
    location.search = address
  }
}

/** Both ways' readings, or the error that stopped one. */
export async function run() {
  const reading = (off: string | null) =>
    way(off).catch((error: unknown) => ({ error: String(error) }))
  return { device: await reading(null), fallback: await reading(FEATURE.clipDistances) }
}
