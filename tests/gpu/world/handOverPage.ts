// Page of the hand-over proof (`hand-over.gpu.ts`): code-made balls a running world joins — eight
// added in one frame to a world holding its floor, each cut once with its levels and joined once, or
// one drawn and given another geometry, static or dynamic, the camera still or nudged by a hair at
// each frame, its new row joined hidden and handed over
// (`packages/sdk-browser/src/session/world/seats.ts`). Each frame drawn as it comes until every mesh
// draws from the row the case ends it on, inside the play; then the settled image's red
// pixels, whether the settled world draws each mesh from the row the play ended on, and the pages the
// streaming was asked for whole sources (`prefetched`). The balls are painted unlit: a frame's red
// pixels are what it drew of them, never their light. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { changed, frame, imageOf, open, type World } from './appendProof.ts'
import { floor, onLevels, play, PLAY_AFTER, redOf } from './brushRewritePage.ts'
import { handedToLevels } from './handOverJudge.ts'

/** The engine runtime of the world opened last: its residency's counters. */
const runtime = keepWorldRuntime()

/** The packed pages the world opened last asked for whole sources since it opened. */
const prefetched = () => runtime()?.services.residency.counters.prefetched ?? -1

/** The balls' paint: unlit, one red on every pixel a ball covers, whatever light falls on it. A lit
 *  paint's pixels move with the light the frames after a change settle — on the device, a stroke's
 *  first frame, which still draws the rows of the image settled before it, drew some 130 red pixels
 *  fewer than every row of that flat chunk settles at (`brush-rewrite.gpu.ts`) —, which a count of
 *  what a frame drew must not read. */
const FLAT = material.meshBasic({ color: 0xd02020 })

/** A ball half a metre across, of about a thousand triangles: more than one cluster, cut with its
 *  levels. */
const ball = (segments = 32) => geometry.sphere(0.5, segments, segments / 2)

/** The red pixels of `world`'s image once the change made since `before` settled. */
async function settledRed(world: World, before: string) {
  await changed(world, before)
  return redOf(await imageOf(world))
}

/** Eight red balls added in one frame to a world holding its floor, two rows of four: each cut once
 *  with its levels and drawn from them inside the play, never handed over (`levels`, per ball). */
export async function runBurst() {
  const { world, close } = open()
  try {
    await world.ready
    floor(world)
    const digest = await frame(world)
    const balls = Array.from({ length: 8 }, (_, k) => {
      const mesh = object.mesh(ball(), FLAT)
      mesh.position.set((k % 4) * 1.4 - 2.1, 0.5, k < 4 ? -0.8 : 0.8)
      return mesh
    })
    const { ended, ...played } = await play(world, balls, {
      least: PLAY_AFTER,
      // The eight in one call, as a burst comes: one change of the scene's structure, one resolution.
      step: (at) => {
        if (at !== 0) return
        const [a, b, c, d, e, f, g, h] = balls
        world.scene.add(a, b, c, d, e, f, g, h)
      },
      done: () => balls.every((mesh) => onLevels(world, mesh)),
    })
    const settled = await settledRed(world, digest)
    const levels = balls.map((mesh) => onLevels(world, mesh))
    return { ...played, ended: ended(), levels, settled, meshes: balls.length }
  } finally {
    close()
  }
}

/** A red ball drawn, then given another — finer — ball, static then `dynamic`, the camera still;
 *  then static, finer still, with the camera nudged by a hair at each frame (`turning`): a static
 *  one cut once with its levels, handed over to them; a dynamic one to its
 *  rewritten row. Under a still camera a row waits on the pages the camera asks of it, none
 *  prefetched; under one that left the view its last readback was cut for, on every page of its
 *  source, the missing ones prefetched (`webgpuSourceAsked` 'moved', `pagesOf`). */
export async function runRegeometry() {
  const cases = []
  for (const [dynamic, turning] of [
    [false, false],
    [true, false],
    [false, true],
  ] as const) {
    const { world, close } = open()
    try {
      await world.ready
      floor(world)
      const mesh = object.mesh(ball(), FLAT)
      mesh.position.set(0, 0.5, 0)
      world.scene.add(mesh)
      const digest = await frame(world)
      // Moving, a ball of some 25 000 triangles: its levels spread past its root page (64 clusters),
      // the finest on pages a view this far never asks, missing as it is handed over.
      const next = ball(turning ? 160 : 40)
      if (dynamic) next.usage = 'dynamic'
      const asked = prefetched()
      const { ended, ...played } = await play(world, [mesh], {
        least: PLAY_AFTER,
        step: (at) => {
          if (at === 0) mesh.geometry = next
          if (!turning) return
          // A micrometre a frame, a quarter of a millimetre over the longest play, a pixel some 4 cm
          // across the ball: the image keeps its pixels, every readback's view is one the camera left.
          world.camera.position.x += 1e-6
          world.camera.updateMatrixWorld(true)
        },
        done: ([frames], [levels]) =>
          dynamic ? frames.length > 0 : handedToLevels({ handOvers: frames, refinedAt: levels }),
      })
      const pages = prefetched() - asked
      const settled = await settledRed(world, digest)
      cases.push({
        dynamic,
        turning,
        ...played,
        ended: ended(),
        prefetched: pages,
        settled,
        meshes: 1,
      })
    } finally {
      close()
    }
  }
  return { cases }
}
