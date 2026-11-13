// Page of the graph edits proof (`graph-edits.gpu.ts`): a world draws a box worn with a transparent
// graph material, then gives the material a graph of a new shape `ROUNDS` times — a material edited
// node by node —, each drawn until the compiles it asked landed and its image settled; after each,
// the collector run until the device holds no more pipelines than after the first edit (twenty
// turns at most), the pipelines the device keeps and those an owner or the engine holds are read
// (`pipelinesKept`). Then the shape before the last is given back: the compiles that asks are
// counted. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { pipelinesSettled } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { pipelinesKept } from '../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts'
import { sharedGpuDevice } from '../../../packages/sdk-browser/src/gpu/core/sessionHandle.ts'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { changed, flatWorld, type Look, type World } from './appendProof.ts'

/** The graphs of new shapes given in turn. */
const ROUNDS = 10
/** Before and above the box. */
const LOOK: Look = { eye: [0, 2, 4], at: [0, 0, 0] }

/** A transparent surface graph of a shape of its own: a red tint times a noise of `seed`'s scale,
 *  half opaque. */
function shaped(seed: number) {
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.constant(0.9, 0.2, 0.2), g.noise({ scale: 1 + seed })))
  g.output('opacity', g.constant(0.5))
  return g
}

/** The pipelines `device` is asked to compile from now on, counted. */
function countCompiles(device: GPUDevice) {
  const counted = { compiles: 0 }
  const target = device as unknown as Record<string, (descriptor: never) => Promise<unknown>>
  for (const name of ['createComputePipelineAsync', 'createRenderPipelineAsync']) {
    const make = target[name].bind(device)
    target[name] = (descriptor: never) => (counted.compiles++, make(descriptor))
  }
  return counted
}

/** `world` drawn until the compiles its device was asked landed and its image settled. */
async function settled(world: World, device: GPUDevice, image: string) {
  image = await changed(world, image, LOOK)
  for (let landing = pipelinesSettled(device); landing; landing = pipelinesSettled(device))
    await landing
  return changed(world, image, LOOK)
}

/** The pipelines the device keeps and holds after each edit, and the compiles a shape given back
 *  asked. */
export async function runEdits() {
  const { world, canvas, ready } = flatWorld('#000000')
  try {
    await ready
    const paint = material.meshStandard({ color: '#ffffff', transparent: true, opacity: 0.5 })
    paint.graph = shaped(0)
    world.scene.add(object.mesh(geometry.box(1.2, 1.2, 1.2), paint))
    let image = await changed(world, '', LOOK)
    const device = sessionOf(world).gpuDevice!
    const read = () => pipelinesKept(sharedGpuDevice(device))
    const kept: { kept: number; held: number }[] = []
    for (let round = 1; round <= ROUNDS; round++) {
      paint.graph = shaped(round)
      image = await settled(world, device, image)
      const first = kept[0]?.held ?? Infinity
      await collectUntil(() => read().held <= first, 20, 20)
      kept.push(read())
    }
    const counted = countCompiles(device)
    paint.graph = shaped(ROUNDS - 1)
    await settled(world, device, image)
    return { kept, back: counted.compiles }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
