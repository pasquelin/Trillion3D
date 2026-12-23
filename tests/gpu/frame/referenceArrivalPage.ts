// The page of the reference arrival's proof (`reference-arrival.gpu.ts`): a world in reference mode
// (`referenceWorld.ts`), its first image shown, that a lit wall and a box then join — captured as soon
// as `world.awaitPages()` resolves, and again a second of frames later.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { apart, box, H, image, luma, W } from './referenceReads.ts'
import { flat, openWorld, wall } from './referenceWorld.ts'

/** The time the world lives between the two captures, ms: past any arrival's dither. */
const LATER_MS = 1000
/** The worlds opened, each afresh: every one's meshes arrive anew. */
const TIMES = 5

/** One world's two captures: the pixels apart and by how much, and each one's mean light. */
async function capturedTwice() {
  const opened = await openWorld({ factor: 2 }, flat)
  try {
    const { world, held } = opened
    wall()(world)
    await world.awaitPages()
    const first = await image(opened)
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
