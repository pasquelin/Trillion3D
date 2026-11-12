// Two crossed sheets of one plane with nothing between them, hardware against hardware, measured apart from the own-depth proof's
// worlds (`ownDepthPage.ts`, whose world it opens and whose targets it reads): over the pixels both cover, the sheet that wins, as
// before the stage that writes no depth (`kept`) or with it.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { VIS_TRIANGLE_BITS } from '../../../packages/sdk-browser/src/visibility/visWords.ts'
import { heldTargets, inWorld } from './ownDepthPage.ts'
import { place, surface } from './ownDepthScene.ts'

/** A coplanar measure's case: two crossed sheets of one plane, in two slots, tilted by `tilt` (radians about x, then y), drawn as
 *  before the stage (`kept`) or with it. */
export type CoplanarCase = { tilt: [number, number]; kept: boolean }
/** The camera's sub-pixel offsets, in pixels at the sheets' distance (about 4.6 m, 7.1 mm a pixel). */
const JITTERS: [number, number][] = [
  [0, 0],
  [0.37, 0.21],
]
const PIXEL_METRES = 0.0071

/** Over the pixels both sheets cover at a jitter — each drawn alone over the wall, its pixels those whose row is not the wall's —, the
 *  sheet that wins when both are drawn: 1 the earlier slot's (the one-sided sheet, `BIN_BACK`), 2 the later's (two-sided,
 *  `BIN_NONE`), 0 elsewhere; one array a jitter. */
export function coplanar({ tilt, kept }: CoplanarCase) {
  return inWorld(kept, async (world) => {
    place(world, geometry.plane(9, 7), surface('#8090a0'), [0, 0, -3])
    const rotation: [number, number, number] = [tilt[0], tilt[1], 0]
    const earlier = place(
      world,
      geometry.plane(1.6, 1),
      surface('#c04040'),
      [-0.9, 0.3, -1.5],
      rotation,
    )
    const later = place(
      world,
      geometry.plane(1, 1.6),
      surface('#40c040', undefined, true),
      [-0.9, 0.3, -1.5],
      rotation,
    )
    world.scene.add(light.hemisphere({ color: '#ffffff', groundColor: '#404040', intensity: 1 }))
    const winners: Uint8Array[] = []
    for (const [jx, jy] of JITTERS) {
      const [dx, dy] = [jx * PIXEL_METRES, jy * PIXEL_METRES]
      world.camera.set({ position: [0.3 + dx, 0.4 + dy, 3], target: [-0.1 + dx, dy, -1], fov: 50 })
      const ids: Uint32Array[] = []
      for (const [a, b] of [
        [true, false],
        [false, true],
        [true, true],
      ]) {
        earlier.visible = a
        later.visible = b
        ids.push((await heldTargets(world)).ids)
      }
      const [onlyEarlier, onlyLater, both] = ids
      // The wall covers the image's corner: a row other than its, in the same image, is a sheet's (rows are numbered per image).
      const row = (word: number) => word >>> VIS_TRIANGLE_BITS
      const covers = (words: Uint32Array, i: number) =>
        words[i] !== 0 && row(words[i]) !== row(words[0])
      // The earlier sheet's row in the image of both: the row of a pixel it alone covers.
      let earlierRow = -1
      for (let i = 0; i < both.length && earlierRow < 0; i++)
        if (covers(onlyEarlier, i) && !covers(onlyLater, i)) earlierRow = row(both[i])
      winners.push(
        Uint8Array.from(both, (w, i) =>
          covers(onlyEarlier, i) && covers(onlyLater, i) ? (row(w) === earlierRow ? 1 : 2) : 0,
        ),
      )
    }
    return winners
  })
}

/** Every case of `cases`, one world after the other. */
export async function coplanarRun(cases: CoplanarCase[]) {
  const out: Uint8Array[][] = []
  for (const c of cases) out.push(await coplanar(c))
  return out
}
