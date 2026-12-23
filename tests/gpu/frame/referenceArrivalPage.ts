// The page of the arrival proof in reference mode (`reference-arrival.gpu.ts`): a world opened in that mode
// (`referenceWorld.ts`), its first image shown, that a lit wall and a box then join — captured as soon
// as `world.awaitPages()` resolves, a box of the world still on its way before the wall, which would
// set the loading mist over it, and again a second of frames later, nothing on its way.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { apart, box, H, image, luma, W } from './referenceReads.ts'
import { flat, openWorld, wall } from './referenceWorld.ts'
import type { BoxHolds } from '../../../packages/sdk-browser/src/session/world/readingHolds.ts'

/** The time the world lives between the two captures, ms: past any arrival's dither. */
const LATER_MS = 1000
/** The worlds opened, each afresh: every one's meshes arrive anew. */
const TIMES = 5

/** A box on its way between the camera, at z = 6, and the wall, at 0, shown by a stand-in so close to
 *  it that no image waits for it: outside reference mode the loading mist starts at it. */
const onItsWay = (holds?: BoxHolds) => !holds || holds([-1, -1, 3, 1, 1, 4], 1e-4)

/** One world's two captures: the pixels apart and by how much, and each one's mean light. */
async function capturedTwice() {
  const opened = await openWorld({ factor: 2 }, flat)
  try {
    const { world, held } = opened
    wall()(world)
    await world.awaitPages()
    const { context } = opened.runtime()!
    const { arriving } = context
    Object.assign(context, { arriving: onItsWay })
    const first = await image(opened)
    Object.assign(context, { arriving })
    for (const started = performance.now(); performance.now() - started < LATER_MS;) {
      world.render()
      await sessionOf(world).engine.flush({ image: false })
    }
    const later = await image(opened)
    const all = box(0, 0, W, H)
    const light = (rgba: Uint8Array) => mean(all.map((p) => luma(rgba, p)))
    return { held, apart: apart(first, later), first: light(first), later: light(later) }
  } finally {
    opened.close()
  }
}

/** Every world's readings, one after the other, or the error that stopped them. */
export async function run() {
  const worlds: Awaited<ReturnType<typeof capturedTwice>>[] = []
  try {
    for (let k = 0; k < TIMES; k++) worlds.push(await capturedTwice())
    return { worlds }
  } catch (error) {
    return { worlds, error: error instanceof Error ? error.stack : String(error) }
  }
}
