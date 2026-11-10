// The reference capture's proof on light that reaches a pixel another way (`referenceCapturePage.ts`):
// a planar mirror's reflection, and the automatic exposure caught on its way.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { fromUnorm8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { addFloorMirror, flat, held, mirrored, openWorld, pixelOf, wall } from './referenceWorld.ts'
import { box, H, image, largest, luma, shown, W } from './referenceReads.ts'

/** The pixels row `y` of `rgba` ramps over: its light between 5 % and 95 % of the row's brightest. */
function ramp(rgba: Uint8Array, y: number) {
  const light = (p: number) => srgbToLinear(fromUnorm8(rgba[p * 4]!))
  const row = box(0, y, W, y + 1)
  const full = maxOf(row.map(light))
  return row.filter((p) => light(p) > 0.05 * full && light(p) < 0.95 * full).length
}

/** (7) A white card on a mirror floor: its edge reflected in the floor against the same edge seen
 *  directly, in the reference and in the frame the view shows, the most pixels a row ramps over. */
export const mirror = (open: typeof openWorld) =>
  (async () => {
    // No bounced light: nothing is lit but the card, which emits.
    const lit = await open({ factor: 4 }, mirrored(0.37), { bounce: false })
    addFloorMirror(lit.world)
    flat(lit.world)
    lit.held = await held(lit.world)
    const one = await shown(lit)
    const reference = await image(lit)
    // Rows of the card seen directly (y from −0.8 to 0.5 m) and of its reflection (−1.2 to −1.6 m).
    const rows = (heights: number[]) => heights.map((y) => Math.floor(pixelOf(0.37, y, 0)[1]))
    const [direct, reflected] = [rows([-0.8, -0.5, 0, 0.5]), rows([-1.2, -1.4, -1.6])]
    const widest = (rgba: Uint8Array, at: number[]) => maxOf(at.map((y) => ramp(rgba, y)))
    return {
      held: lit.held,
      rows: { direct, reflected },
      reference: { direct: widest(reference, direct), reflected: widest(reference, reflected) },
      shown: { direct: widest(one, direct), reflected: widest(one, reflected) },
      // The reflection is drawn: its rows hold the card's light.
      reflectedLight: maxOf(
        box(0, reflected[0]!, W, reflected[0]! + 1).map((p) => luma(reference, p)),
      ),
    }
  })()

/** (8) One still lit view: its reference with the meter settled, and with the meter caught
 *  mid-adaptation (its bias moved two stops, its speed slowed), against two settled worlds'
 *  references and held views (the A/A bound). */
export const exposure = (open: typeof openWorld) =>
  (async () => {
    const lit = (world: ReturnType<typeof createWorld>, more: object) => (
      wall()(world),
      (world.exposureSettings = { exposureBias: 0, ...more })
    )
    const settled = async () => {
      // The meter quick: settled within the hold.
      const made = await open({ factor: 4 }, (world) => lit(world, {}))
      made.world.exposureSettings = { exposureBias: 2, exposureSpeedUp: 64, exposureSpeedDown: 64 }
      made.held = await held(made.world)
      return made
    }
    const [a, b] = [await settled(), await settled()]
    const caught = await open({ factor: 4 }, (world) => lit(world, {}))
    caught.world.exposureSettings = {
      exposureBias: 2,
      exposureSpeedUp: 0.01,
      exposureSpeedDown: 0.01,
    }
    // A few frames show the new settings; the meter, slowed, is still on its way to them.
    for (let frame = 0; frame < 4; frame++) {
      caught.world.render()
      await sessionOf(caught.world).engine.flush({ image: false })
    }
    const adapting = caught.frames.at(-1)!.adapting
    const [shownA, shownB] = [await shown(a), await shown(b)]
    const [refA, refB, refCaught] = [await image(a), await image(b), await image(caught)]
    const all = box(0, 0, W, H)
    const apart = (x: Uint8Array, y: Uint8Array) => [
      compareImages(x, y).differentPixels,
      largest(x, y, all),
    ]
    return {
      held: [a.held, b.held, caught.held],
      adapting,
      caught: apart(refA, refCaught),
      references: apart(refA, refB),
      views: apart(shownA, shownB),
      meanApart: mean(all.map((p) => luma(refA, p) - luma(refCaught, p))),
    }
  })()
