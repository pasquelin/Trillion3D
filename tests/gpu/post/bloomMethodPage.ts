// Page of the bloom's change of method (`bloom-method.gpu.ts`): a bright box over a dark background, its glow Gaussian, then
// a convolution's, then Gaussian again. Generated scene: no file of the site.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { Bloom } from '../../../packages/sdk-core/src/world/effect/bloom.ts'
import { testKernel } from '../../../packages/sdk-browser/src/modules/effects/bloom/kit.fixture.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { changed, flatWorld, settled, type Look } from '../world/appendProof.ts'

/** Close enough for the box and its glow to fill the image. */
const LOOK: Look = { eye: [0, 2, 4], at: [0, 0, 0] }

/** The image of each step, as a digest: no bloom, then each method; and what the console said of a teardown. */
export async function run() {
  const errors: string[] = [],
    forgotten: string[] = []
  const said = console.error
  console.error = (...parts: unknown[]) => {
    const line = parts.map(String).join(' ')
    if (line.includes('teardown forgot')) forgotten.push(line)
    said(...parts)
  }
  const bloom = new Bloom({
    intensity: 2,
    threshold: -1,
    convolution: { kernel: testKernel(), preFilterMin: 0, bufferScale: 0.5 },
  })
  const { world, canvas, ready } = flatWorld('#101010')
  const images: string[] = []
  try {
    await ready
    // Far brighter than white: a kernel's haze, a hundredth of the light, is then seen on the background.
    const lamp = material.meshStandard({
      color: 0x000000,
      emissive: 0xffffff,
      emissiveIntensity: 60,
    })
    world.scene.add(object.mesh(geometry.box(1, 1, 1), lamp))
    images.push(await changed(world, '', LOOK))
    // The world's own effects leave the image to this bloom alone, which `flatWorld` turned off.
    world.effects.clear()
    world.effects.add(bloom)
    world.bloom = { bloomQuality: 'highest' }
    const device = sessionOf(world).gpuDevice!
    for (const method of ['gaussian', 'convolution', 'gaussian'] as const) {
      bloom.method = method
      images.push(await settled(world, device, images.at(-1)!, LOOK))
    }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  } finally {
    world.dispose()
    canvas.remove()
    console.error = said
  }
  return { images, forgotten, errors }
}
