// Page of the hand-over proof (`hand-over.gpu.ts`): code-made balls a running world joins — eight
// added in one frame to a world holding its floor, or one drawn and given another geometry, static
// or dynamic —, each cut on its one level, then on its refined levels, joined hidden and handed
// over (`packages/sdk-browser/src/session/world/seats.ts`). Each frame drawn as it comes, the
// camera still, until every hand-over the case waits on fell inside the play; then the settled
// image's red pixels. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { changed, frame, imageOf, open, type World } from './appendProof.ts'
import { floor, PAINT, play, PLAY_AFTER, redOf } from './brushRewritePage.ts'

/** A ball half a metre across, of about a thousand triangles: more than one cluster, refined. */
const ball = (segments = 32) => geometry.sphere(0.5, segments, segments / 2)

/** The red pixels of `world`'s image once the change made since `before` settled. */
async function settledRed(world: World, before: string) {
  await changed(world, before)
  return redOf(await imageOf(world))
}

/** Eight red balls added in one frame to a world holding its floor, two rows of four. */
export async function runBurst() {
  const { world, close } = open()
  try {
    await world.ready
    floor(world)
    const digest = await frame(world)
    const balls = Array.from({ length: 8 }, (_, k) => {
      const mesh = object.mesh(ball(), PAINT)
      mesh.position.set((k % 4) * 1.4 - 2.1, 0.5, k < 4 ? -0.8 : 0.8)
      return mesh
    })
    const played = await play(world, balls, {
      least: PLAY_AFTER,
      step: (at) => void (at === 0 && world.scene.add(...balls)),
      done: (handOvers) => handOvers.every((frames) => frames.length > 0),
    })
    return { ...played, settled: await settledRed(world, digest) }
  } finally {
    close()
  }
}

/** A red ball drawn, then given another — finer — ball, static then `dynamic`: a static one cut on
 *  its one level and on its refined levels, two hand-overs; a dynamic one, one. */
export async function runRegeometry() {
  const cases = []
  for (const dynamic of [false, true]) {
    const { world, close } = open()
    try {
      await world.ready
      floor(world)
      const mesh = object.mesh(ball(), PAINT)
      mesh.position.set(0, 0.5, 0)
      world.scene.add(mesh)
      const digest = await frame(world)
      const next = ball(40)
      if (dynamic) next.usage = 'dynamic'
      const played = await play(world, [mesh], {
        least: PLAY_AFTER,
        step: (at) => void (at === 0 && (mesh.geometry = next)),
        done: ([frames]) => frames.length >= (dynamic ? 1 : 2),
      })
      cases.push({ dynamic, ...played, settled: await settledRed(world, digest) })
    } finally {
      close()
    }
  }
  return { cases }
}
