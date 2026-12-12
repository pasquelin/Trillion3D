// The page of a mirror whose render size changes while the camera moves (`mirror-resize.gpu.ts`): an opaque red pillar
// standing on a planar mirror at `y = -1`, the camera moving slowly then very fast along x, the render scale stepping
// through `SCALES` at every pose. A planar mirror's image is laid only for the mirrored camera it was drawn from
// (`drawnFor`, `modules/planarReflections/held.ts`): where its view is not drawn again for an image, that image shows no
// reflection. The page counts, at each regime, the images read and those whose floor in front of the pillar's foot holds
// none of its red — a measure, before any fallback to the image before is made.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { addFloorMirror, flat, held, openWorld, pixelOf, SIZE } from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'
import { shown } from './referenceReads.ts'
import { shownAtItsPose } from './poseShown.ts'

const { width: W, height: H } = SIZE

/** The pillar's foot behind the scene's centre, its half width, its place along x, and where it reaches. */
const FOOT_Z = -1.5,
  HALF = 0.2,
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
/** Frames a pose is drawn again for while its image is not put on the canvas. */
const SHOWN_TRIES = 30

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

/** The red pixels on the floor in front of the pillar's foot, its columns only, the camera at `x`: its reflection. */
function reflected(rgba: Uint8Array, x: number) {
  const [left] = pixelOf(PILLAR_X - x - HALF, -1, FOOT_Z),
    [right, foot] = pixelOf(PILLAR_X - x + HALF, -1, FOOT_Z)
  let red = 0
  for (let row = Math.ceil(foot) + 2; row < H; row++)
    for (
      let column = Math.max(0, Math.floor(left));
      column <= Math.min(W - 1, Math.ceil(right));
      column++
    ) {
      const at = (row * W + column) * 4
      if (rgba[at]! > 60 && rgba[at + 1]! < 40 && rgba[at + 2]! < 40) red++
    }
  return red
}

/** `made` at camera `x` and render scale `scale`, drawn till its image of that pose is on the canvas, read. */
async function pose(made: ProofWorld, x: number, scale: number) {
  made.world.renderScale = scale
  made.world.camera.position.set(x, 0, 6)
  made.world.camera.lookAt(x, 0, 0)
  made.world.camera.updateMatrixWorld(true)
  for (let k = 0; k < SHOWN_TRIES; k++) {
    made.world.render()
    await sessionOf(made.world).engine.flush({ image: false })
    if (shownAtItsPose(made.frames)) return reflected(await shown(made), x)
  }
  throw new Error(`MIRROR_RESIZE: no image shown at x ${x} in ${SHOWN_TRIES} frames`)
}

/** Each regime's images read and those with no reflection, the scales they were drawn at; and the world held still
 *  first, with its reflection, as the count to beat. */
export async function run() {
  const made = await openWorld(undefined, standing)
  try {
    addFloorMirror(made.world)
    flat(made.world)
    made.held = await held(made.world)
    const still = reflected(await shown(made), 0)
    const regimes: Record<string, { images: number; none: number; noneAt: number[] }> = {}
    for (const [name, xs] of Object.entries(REGIMES)) {
      const counts = { images: 0, none: 0, noneAt: [] as number[] }
      for (let k = 0; k < xs.length; k++) {
        const scale = SCALES[k % SCALES.length]!
        counts.images++
        if ((await pose(made, xs[k]!, scale)) === 0) {
          counts.none++
          counts.noneAt.push(scale)
        }
      }
      regimes[name] = counts
    }
    return { held: made.held, still, regimes }
  } finally {
    made.close()
  }
}
