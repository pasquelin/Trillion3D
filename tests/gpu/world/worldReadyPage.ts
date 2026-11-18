// The page of the world-readiness proof: worlds captured the moment something changes, as the
// editor's thumbnails take them — a world whose scene holds nothing, one a box has just joined
// before it opened, one opened on nothing that a box then joins, one a sphere joins beside its box
// —, with no frame drawn and no wait of the page's own. Generated scenes: no file of the site.
import { nothing } from '../../../packages/sdk-core/src/runtime/nothing.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { capture } from '../../../packages/sdk-browser/src/api/capture/index.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { flatWorld } from './appendProof.ts'

/** The size every capture is taken at. */
export const SIZE = { width: 64, height: 48 }

/** An image a world captured, top row first, and whether the world drew a frame of its own. */
export type Captured = { body: Uint8Array; framed: boolean }

type World = ReturnType<typeof flatWorld>['world']

/** A white shape, unlit: a flat colour over the background wherever it lies. */
const white = (shape: Parameters<typeof object.mesh>[0], x: number) => {
  const mesh = object.mesh(shape, material.meshBasic({ color: 0xffffff }))
  mesh.position.set(x, 0, 0)
  return mesh
}

/** The captures of a world made over a flat background, each `step` changing it and the capture
 *  taken at once; then a frame asked of it (`render`), which must draw. */
async function captured(...steps: ((world: World) => void)[]) {
  const { world, canvas, ready } = flatWorld('#5b8fd0')
  try {
    await ready
    world.camera.position.set(0, 0, 8)
    world.camera.lookAt(0, 0, 0)
    const images: Uint8Array[] = []
    for (const step of steps) {
      step(world)
      images.push((await capture.buffer(world, SIZE)).data)
    }
    world.render()
    await world.awaitPages()
    return images.map((body): Captured => ({ body, framed: lastFrameOf(world) !== null }))
  } finally {
    world.dispose()
    canvas.remove()
  }
}

const box = (world: World) => void world.scene.add(white(geometry.box(2, 2, 2), 0))
const sphere = (world: World) => void world.scene.add(white(geometry.sphere(1, 24, 12), 2.5))

/** Every capture: a world of nothing; a box before the opening; nothing, then a box joining; a
 *  box, then a sphere joining beside it. */
export async function run() {
  const errors: string[] = []
  try {
    const [empty] = await captured(nothing)
    const [boxed] = await captured(box)
    const [, joined] = await captured(nothing, box)
    const [, beside] = await captured(box, sphere)
    return { images: { empty, boxed, joined, beside }, errors }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  }
}
