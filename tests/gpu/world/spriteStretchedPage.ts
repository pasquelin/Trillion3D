// Page of the stretched sprite's drawing proof (`sprite-stretched.gpu.ts`): a white sprite stretched
// to `scale(10, 10, 1)`, its plane turned a quarter about y so that a camera looking down −z sees it
// edge-on, over black, seen through a narrow view aimed 3.5 to its side. The box of its own plane,
// 0.7 thick across the view, lies outside that view; its quad, turned to the camera, spans 5 each
// side and fills it. The image's centre pixel is read once the image settled: the sprite's white
// where every cut keeps it, black where one culls it by the box of its plane.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { changed, flatWorld, imageOf } from './appendProof.ts'

/** Looking down −z from 30 along, 3.5 to the sprite's side. */
const LOOK = { eye: [3.5, 0, 30], at: [3.5, 0, 0] }

/** The centre pixel of the settled image, its four bytes. */
export async function run() {
  const { world, canvas, ready } = flatWorld('#000000')
  try {
    await ready
    const sprite = object.sprite(material.sprite({ color: 0xffffff }))
    sprite.rotation.y = HALF_PI
    sprite.scale.set(10, 10, 1)
    world.scene.add(sprite)
    // 5° high: at 30 along, x from 1.75 to 5.25 across the view — the box's 0.7 left out.
    world.camera.fov = 5
    await changed(world, '', LOOK)
    const { body, w, h } = await imageOf(world)
    const at = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 4
    return { centre: Array.from(body.subarray(at, at + 4)), errors: [] }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
