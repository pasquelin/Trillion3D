// The page of a mirror whose render size changes while the camera moves (`mirror-resize.gpu.ts`): a red slab hung over a
// planar mirror at `y = -1`, above the image's top edge — the camera looks down —, so that only the mirror shows it: its
// reflection falls on the floor in the image, which the main view's traced reflections, tracing what the image holds,
// cannot show. The camera moves slowly then very fast along x, the render scale stepping through `SCALES` at every
// pose, beside a twin world with no mirror posed and scaled alike, which must show none of it. A planar mirror's image
// is laid only for the mirrored camera it was drawn from (`drawnFor`, `modules/planarReflections/held.ts`): where its
// view is not drawn again for an image, that image shows no reflection. At each image the page reads the mirror's own
// word — whether the frame that drew the image shown encoded its composite pass (`shownFrame`: a frame that held the
// image before still encodes none) — and the red each world shows where the slab's reflection falls: any image of the
// mirror's with none of it is one the reflection is missing from.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { recordPassLabels } from '../../kit/device/deviceProof.ts'
import { addFloorMirror, flat, FOV, held, openWorld, SIZE } from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'
import { shown } from './referenceReads.ts'
import { shownAtPose } from './shownAtPose.ts'
import { shownFrame } from './poseShown.ts'
import { colourAt } from './mirrorPillarsCount.ts'
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

const { width: W, height: H } = SIZE

/** The slab's place along x and z, its half width, and the heights it spans: over the image's top edge, the camera
 *  looking `TILT` down (its top edge 5° over the horizon, the slab 9° and more), its reflection on the floor 23° to
 *  30° under the horizon, inside the image's bottom edge at 35°. */
const SLAB_X = 0,
  SLAB_Z = -1.5,
  HALF = 0.6,
  LOW = 1.2,
  HIGH = 2.4
/** How far the camera looks down, radians, and its height and distance to the plane `z = 0`. */
const TILT = 15 * DEG2RAD,
  EYE_Y = 0,
  EYE_Z = 6
/** The render scales stepped through, one a pose. */
const SCALES = [1, 0.75, 0.5] as const
/** The camera's x at each image of a regime: moving slowly, then very fast. */
const REGIMES = {
  moving: Array.from({ length: 24 }, (_, k) => k * 0.05),
  fast: Array.from({ length: 24 }, (_, k) => (k % 2) * 1.2 - 0.6),
} as const
/** The label of the pass that lays a mirror's image over the main view's reflection (`held.ts`). */
const COMPOSITE = 'Trillion3D planar reflection composite'

/** The scene: the mirror's floor, its top the plane, and the red slab hung over it out of the image. */
function hung(world: ReturnType<typeof createWorld>) {
  const floor = object.mesh(
    geometry.box(20, 0.2, 20),
    material.meshStandard({ color: 0xffffff, metalness: 1, roughness: 0 }),
  )
  floor.position.set(0, -1.1, 0)
  const slab = object.mesh(
    geometry.box(2 * HALF, HIGH - LOW, 2 * HALF),
    material.meshBasic({ color: 0xff0000 }),
  )
  slab.position.set(SLAB_X, (LOW + HIGH) / 2, SLAB_Z)
  world.scene.add(floor, slab)
}

/** Where the point `p` lands from the camera at `x`, looking `TILT` down, in pixels from the image's top-left corner. */
function landing(x: number, [px, py, pz]: readonly [number, number, number]) {
  const [dx, dy, dz] = [px - x, py - EYE_Y, pz - EYE_Z],
    [sin, cos] = [Math.sin(TILT), Math.cos(TILT)]
  // The camera's axes: right along x, forward (0, -sin, -cos), up (0, cos, -sin).
  const ahead = -dy * sin - dz * cos,
    up = dy * cos - dz * sin,
    slope = perspectiveSlope(FOV)
  return [
    ((dx / (ahead * slope * (W / H)) + 1) / 2) * W,
    (1 - (up / (ahead * slope) + 1) / 2) * H,
  ] as const
}

/** The pixels the slab's reflection covers seen from the camera at `x`: the box of its mirror image through the plane
 *  `y = -1` (`y` to `-2 - y`), its corners landed (`landing`), a pixel taken in. */
function reflectionBox(x: number) {
  const corners = [-1, 1].flatMap((sx) =>
    [-2 - LOW, -2 - HIGH].flatMap((y) =>
      [-1, 1].map((sz) => landing(x, [SLAB_X + sx * HALF, y, SLAB_Z + sz * HALF])),
    ),
  )
  const columns = corners.map(([column]) => column),
    rows = corners.map(([, row]) => row)
  return {
    left: Math.max(0, Math.floor(minOf(columns)) - 1),
    right: Math.min(W - 1, Math.ceil(maxOf(columns)) + 1),
    top: Math.max(0, Math.floor(minOf(rows)) - 1),
    bottom: Math.min(H - 1, Math.ceil(maxOf(rows)) + 1),
  }
}

/** The red pixels each image shows where the slab's reflection falls, the camera at `x`: the mirror's reflection of
 *  it in `mirrored`, and in `twin`, which no mirror reflects it in, none. */
function reflected(mirrored: Uint8Array, twin: Uint8Array, x: number) {
  const { left, right, top, bottom } = reflectionBox(x),
    red = { mirrored: 0, twin: 0 }
  for (let row = top; row <= bottom; row++)
    for (let column = left; column <= right; column++) {
      if (colourAt(mirrored, row * W + column) === 'red') red.mirrored++
      if (colourAt(twin, row * W + column) === 'red') red.twin++
    }
  return red
}

/** The camera of `made` at `x`, looking `TILT` down. */
function place(made: ProofWorld, x: number) {
  made.world.camera.position.set(x, EYE_Y, EYE_Z)
  made.world.camera.lookAt(x, EYE_Y - EYE_Z * Math.tan(TILT), 0)
  made.world.camera.updateMatrixWorld(true)
}

/** `made` at camera `x` and render scale `scale`, drawn till its image of that pose is on the canvas (`before` run
 *  before each frame), read. */
async function posed(made: ProofWorld, x: number, scale: number, before?: () => void) {
  made.world.renderScale = scale
  place(made, x)
  await shownAtPose(made, `resize x ${x} scale ${scale}`, before)
  return shown(made)
}

/** One regime's images: at each, whether the frame that drew the image shown encoded the mirror's composite (`laid`)
 *  and the red each world shows where the slab's reflection falls (`reflected`); counted, with the scale and the pose's
 *  verdicts of each image the mirror laid none on (`notLaid`), the image and scale of those the mirror's world shows
 *  none of it in (`noneAt`), and of those the twin shows some in (`twinShows`), which it must not. */
async function regime(pair: [ProofWorld, ProofWorld], xs: readonly number[]) {
  const [mirror, twin] = pair
  const { labels, restore } = recordPassLabels(sessionOf(mirror.world).gpuDevice!)
  const counts = {
    images: 0,
    laid: 0,
    none: 0,
    notLaid: [] as { scale: number; verdicts: (string | null)[] }[],
    noneAt: [] as { image: number; scale: number }[],
    twinShows: [] as { image: number; scale: number; red: number }[],
  }
  try {
    for (let k = 0; k < xs.length; k++) {
      const scale = SCALES[k % SCALES.length]!
      // The labels each frame of the pose encoded, in the order of its frames.
      const from = mirror.frames.length,
        passes: Set<string>[] = []
      const image = await posed(mirror, xs[k]!, scale, () => {
        if (mirror.frames.length > from) passes.push(new Set(labels))
        labels.clear()
      })
      passes.push(new Set(labels))
      const frames = mirror.frames.slice(from),
        drew = shownFrame(frames)
      const laid = drew >= 0 && passes[drew]!.has(COMPOSITE)
      const read = reflected(image, await posed(twin, xs[k]!, scale), xs[k]!)
      counts.images++
      if (laid) counts.laid++
      else counts.notLaid.push({ scale, verdicts: frames.map((frame) => frame.verdict) })
      if (read.mirrored === 0) counts.none = counts.noneAt.push({ image: k, scale })
      if (read.twin > 0) counts.twinShows.push({ image: k, scale, red: read.twin })
    }
  } finally {
    restore()
  }
  return counts
}

/** Each regime's images read, those the mirror laid, those with no reflection and those the twin shows red in, the
 *  scales they were drawn at; and the worlds held still first, the camera at 0, with the red each shows there. */
export async function run() {
  const worlds: ProofWorld[] = []
  try {
    for (const mirror of [true, false]) {
      const made = await openWorld(undefined, hung)
      worlds.push(made)
      if (mirror) addFloorMirror(made.world)
      flat(made.world)
      place(made, 0)
      made.held = await held(made.world)
    }
    const pair = worlds as [ProofWorld, ProofWorld]
    const still = reflected(await shown(pair[0]), await shown(pair[1]), 0)
    const regimes: Record<string, Awaited<ReturnType<typeof regime>>> = {}
    for (const [name, xs] of Object.entries(REGIMES)) regimes[name] = await regime(pair, xs)
    return { held: pair.map((made) => made.held), still, regimes }
  } finally {
    for (const { close } of worlds) close()
  }
}
