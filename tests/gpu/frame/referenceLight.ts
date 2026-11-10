// The reference capture's proof on light that reaches a pixel another way (`referenceCapturePage.ts`):
// a planar mirror in view, refused, and the automatic exposure caught on its way.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { addFloorMirror, flat, held, mirrored, openWorld, wall } from './referenceWorld.ts'
import { apart, box, H, image, meanApart, shown, W } from './referenceReads.ts'

/** (7) A white card on a mirror floor, the mirror in view: its capture, refused by name — a reference
 *  draws no planar mirror until #1565 —, and whether the view held before it. */
export const mirror = (open: typeof openWorld) =>
  (async () => {
    // No bounced light: nothing is lit but the card, which emits.
    const lit = await open({ factor: 4 }, mirrored(0.37), { bounce: false })
    addFloorMirror(lit.world)
    flat(lit.world)
    lit.held = await held(lit.world)
    const refused = await image(lit).then(
      () => null,
      (error: { code?: string }) => error.code ?? String(error),
    )
    return { held: lit.held, refused }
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
    return {
      held: [a.held, b.held, caught.held],
      adapting,
      caught: apart(refA, refCaught),
      references: apart(refA, refB),
      views: apart(shownA, shownB),
      meanApart: meanApart(refA, refCaught, box(0, 0, W, H)),
    }
  })()
