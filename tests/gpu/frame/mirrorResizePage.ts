// The page of a mirror whose render size changes while the camera moves (`mirror-resize.gpu.ts`): an opaque red pillar
// standing on a planar mirror at `y = -1`, the camera moving slowly then very fast along x, the render scale stepping
// through `SCALES` at every pose, beside a twin world with no mirror posed and scaled alike. A planar mirror's image is
// laid only for the mirrored camera it was drawn from (`drawnFor`, `modules/planarReflections/held.ts`): where its view
// is not drawn again for an image, that image shows no reflection. At each image the page reads the mirror's own word —
// whether the frame that drew the image shown encoded its composite pass (`shownFrame`: a frame that held the image
// before still encodes none) — and the red it adds to the twin on the floor
// in front of the pillar's foot (`addedAt`): the main view's traced reflections of the floor, which hold red too, are
// in both images and add none: the red it adds is only where its exact image and their trace differ, so the pillar is
// wide.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { recordPassLabels } from '../../kit/device/deviceProof.ts'
import { addFloorMirror, flat, held, openWorld, pixelOf, SIZE } from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'
import { shown } from './referenceReads.ts'
import { shownAtPose } from './shownAtPose.ts'
import { shownFrame } from './poseShown.ts'
import { addedAt, colourAt } from './mirrorPillarsCount.ts'

const { width: W, height: H } = SIZE

/** The pillar's foot behind the scene's centre, its half width, its place along x, and where it reaches. */
const FOOT_Z = -1.5,
  HALF = 0.6,
  PILLAR_X = 0,
  BOTTOM = -1,
  TOP = 0.2
/** The render scales stepped through, one a pose. */
const SCALES = [1, 0.75, 0.5] as const
/** The camera's x at each image of a regime: moving slowly, then very fast. */
const REGIMES = {
  moving: Array.from({ length: 24 }, (_, k) => k * 0.05),
  fast: Array.from({ length: 24 }, (_, k) => (k % 2) * 1.2 - 0.6),
} as const
/** The label of the pass that lays a mirror's image over the main view's reflection (`held.ts`). */
const COMPOSITE = 'Trillion3D planar reflection composite'

/** The scene: the mirror's floor, its top the plane, and the red pillar standing on it. */
function standing(world: ReturnType<typeof createWorld>) {
  const floor = object.mesh(
    geometry.box(20, 0.2, 20),
    material.meshStandard({ color: 0xffffff, metalness: 1, roughness: 0 }),
  )
  floor.position.set(0, -1.1, 0)
  const pillar = object.mesh(
    geometry.box(2 * HALF, TOP - BOTTOM, 2 * HALF),
    material.meshBasic({ color: 0xff0000 }),
  )
  pillar.position.set(PILLAR_X, (TOP + BOTTOM) / 2, FOOT_Z)
  world.scene.add(floor, pillar)
}

/** On the floor in front of the pillar's foot, its columns only, the camera at `x`: the red pixels the mirror adds to
 *  `twin` (`added`, its reflection), and, read only, the red pixels each image holds there and the brightest red of
 *  each (`red`, `peak`) — what tells a reflection laid where the twin's trace shows the same red, which adds none, from
 *  one missing, which leaves the mirror's image darker than the twin's. */
function reflected(mirrored: Uint8Array, twin: Uint8Array, x: number) {
  const [left] = pixelOf(PILLAR_X - x - HALF, -1, FOOT_Z),
    [right, foot] = pixelOf(PILLAR_X - x + HALF, -1, FOOT_Z)
  const light = new Uint8Array(4),
    read = { added: 0, red: { mirrored: 0, twin: 0 }, peak: { mirrored: 0, twin: 0 } }
  for (let row = Math.ceil(foot) + 2; row < H; row++)
    for (
      let column = Math.max(0, Math.floor(left));
      column <= Math.min(W - 1, Math.ceil(right));
      column++
    ) {
      const at = row * W + column
      if (colourAt(addedAt(mirrored, twin, at, light), 0) === 'red') read.added++
      if (colourAt(mirrored, at) === 'red') read.red.mirrored++
      if (colourAt(twin, at) === 'red') read.red.twin++
      read.peak.mirrored = Math.max(read.peak.mirrored, mirrored[at * 4]!)
      read.peak.twin = Math.max(read.peak.twin, twin[at * 4]!)
    }
  return read
}

/** `made` at camera `x` and render scale `scale`, drawn till its image of that pose is on the canvas (`before` run
 *  before each frame), read. */
async function posed(made: ProofWorld, x: number, scale: number, before?: () => void) {
  made.world.renderScale = scale
  made.world.camera.position.set(x, 0, 6)
  made.world.camera.lookAt(x, 0, 0)
  made.world.camera.updateMatrixWorld(true)
  await shownAtPose(made, `resize x ${x} scale ${scale}`, before)
  return shown(made)
}

/** One regime's images: at each, whether the frame that drew the image shown encoded the mirror's composite (`laid`)
 *  and the red the mirror adds (`reflected`); counted, with the scale and the pose's verdicts of each image the mirror laid
 *  none on (`notLaid`) and the image, scale and readings of those it added no red to (`noneAt`). */
async function regime(pair: [ProofWorld, ProofWorld], xs: readonly number[]) {
  const [mirror, twin] = pair
  const { labels, restore } = recordPassLabels(sessionOf(mirror.world).gpuDevice!)
  const counts = {
    images: 0,
    laid: 0,
    none: 0,
    notLaid: [] as { scale: number; verdicts: (string | null)[] }[],
    noneAt: [] as ({ image: number; scale: number } & ReturnType<typeof reflected>)[],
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
      if (read.added === 0) counts.none = counts.noneAt.push({ image: k, scale, ...read })
    }
  } finally {
    restore()
  }
  return counts
}

/** Each regime's images read, those the mirror laid and those it added no red to, the scales they were drawn at; and
 *  the worlds held still first, with the red the mirror adds there, as the count to beat. */
export async function run() {
  const worlds: ProofWorld[] = []
  try {
    for (const mirror of [true, false]) {
      const made = await openWorld(undefined, standing)
      worlds.push(made)
      if (mirror) addFloorMirror(made.world)
      flat(made.world)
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
