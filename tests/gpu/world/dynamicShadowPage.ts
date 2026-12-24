// The page of the shadow of a mesh that holds its own vertices (`dynamic-shadow.gpu.ts`): a sphere of many pieces above a floor under a
// sun, as it first holds, then once a rewrite moved its vertices a hair: the shadow maps' views reach all its pieces from the
// first, so both images are one.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { TOP_QUALITY } from '../../kit/device/proofQuality.ts'
import { apartOfImages, changed, frame, imageOf, open, type Image } from './appendProof.ts'

/** The sphere's detail in each case: its segments around and down, a dozen pieces then about a hundred. */
const CASES: Record<string, [number, number]> = { dozen: [32, 24], hundred: [96, 64] }

/** What a case read: its shadow's pixels in each image, whether the rewrite reached the image and how
 *  far the first image lies from the second. */
export type DynamicShadow = {
  shadows: [number, number]
  rewritten: boolean
  apart: ReturnType<typeof apartOfImages>
}

/** The pixels in shadow of `image`, around the sphere, the floor's far edge and the sky above it left
 *  out: dark on the blue-grey floor, the orange sphere and the lit floor being brighter or redder. */
function shadowOf({ body, w, h }: Image) {
  let dark = 0
  for (let y = Math.floor(h * 0.22); y < Math.floor(h * 0.72); y++)
    for (let x = Math.floor(w * 0.3); x < Math.floor(w * 0.7); x++) {
      const at = (y * w + x) * 4
      if (body[at] < 80 && body[at + 2] < 100 && body[at + 2] >= body[at]) dark++
    }
  return dark
}

/** Each case's images: as the world first holds it, and once its vertices were rewritten. */
export async function run() {
  const shadows: Record<string, DynamicShadow> = {}
  for (const [name, [around, down]] of Object.entries(CASES)) {
    // The shadow's pixels were counted on the top level's maps.
    const { world, close } = open(true, { quality: TOP_QUALITY })
    try {
      const shape = geometry.sphere(0.9, around, down)
      shape.usage = 'dynamic'
      const sphere = object.mesh(shape, material.meshStandard({ color: 0xc08040, roughness: 0.6 }))
      sphere.position.set(0, 1.2, 0)
      const floor = object.mesh(
        geometry.box(12, 0.2, 12),
        material.meshStandard({ color: 0x8090a0, roughness: 0.9 }),
      )
      floor.position.set(0, -0.1, 0)
      world.scene.add(sphere, floor)
      const digest = await frame(world)
      const first = await imageOf(world)
      const { position } = shape.attributes
      for (let at = 0; at < position.array.length; at++) position.array[at] *= 1.0001
      position.needsUpdate = true
      const after = await changed(world, digest)
      const second = await imageOf(world)
      shadows[name] = {
        shadows: [shadowOf(first), shadowOf(second)],
        rewritten: after !== digest,
        apart: apartOfImages(first, second),
      }
    } finally {
      close()
    }
  }
  return { shadows }
}
