// Page of the runtime sky proof: a dome worn with a sky material the page made, whose picture the
// page rewrites, around a box. Generated scene: no file of the site.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { texture } from '../../../packages/sdk-browser/src/materials/live/index.ts'
import { changed, imageOf, flatWorld } from '../world/appendProof.ts'

/** The two pictures the dome shows, linear bytes. */
export const GREEN = [40, 200, 60, 255],
  MAGENTA = [200, 40, 180, 255]
const BACKGROUND = '#5b8fd0'

const SIDE = 4
const fill = (pixels: Uint8Array, rgba: readonly number[]) => {
  for (let i = 0; i < pixels.length; i += 4) pixels.set(rgba, i)
}

/** The image at each step: the dome and the box in the plain scene, its picture rewritten, the sky
 *  module's atmosphere on and its sky light captured in real time. RGBA rows from the top. */
export async function run() {
  const errors: string[] = []
  const { world, canvas, ready } = flatWorld(BACKGROUND)
  try {
    await ready
    const pixels = new Uint8Array(SIDE * SIDE * 4)
    fill(pixels, GREEN)
    const map = texture.data(pixels, SIDE, SIDE)
    const dome = object.mesh(
      geometry.sphere(200, 32, 16),
      material.meshBasic({ sky: true, map, side: 'back', opacity: 0.25 }),
    )
    const box = object.mesh(geometry.box(2, 2, 2), material.meshStandard({ color: 0xffffff }))
    world.scene.add(dome)
    world.scene.add(box)
    const digest = await changed(world, '')
    const plain = await imageOf(world)
    fill(pixels, MAGENTA)
    map.needsUpdate = true
    const rewrittenDigest = await changed(world, digest)
    const rewritten = await imageOf(world)
    world.scene.sky = {
      sun: { intensity: 3 },
      skyLight: { realTimeCapture: true },
      heightFog: false,
      clouds: false,
    }
    // Nothing moves: the world holds, its capture of the dome included (`changed`).
    const seen = await changed(world, rewrittenDigest)
    const moduleMagenta = await imageOf(world)
    fill(pixels, GREEN)
    map.needsUpdate = true
    await changed(world, seen)
    const moduleGreen = await imageOf(world)
    const images = { plain, rewritten, moduleMagenta, moduleGreen }
    return { images, errors }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
