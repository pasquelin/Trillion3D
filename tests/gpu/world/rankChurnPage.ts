// Page of the rank churn proof (`rank-churn.gpu.ts`): content that joins a world's session and leaves
// it again and again, each join taking ranks of the session's and what leaves for good letting them
// go at the next cut made beside (`../../../packages/sdk-browser/src/placement/ranks/compactSession.ts`).
// The transparent material `BOXES` boxes wear is given a graph of a new shape `EDITS` times, each
// drawn until the compiles it asked landed and its image settled, the collector then run, and the
// page reads after each edit the bytes its device allocated (`gpuAllocatedBytes`) and the pipelines
// it keeps and holds (`pipelinesKept`), and at the end the bytes each label gained since the
// `WARM_LAST`th (`runGraphEdits`). A model is spawned beside a row of meshes and removed
// `WAVES` times, each drawn until it settled; its image is then held against a world that never had
// it, and, the model spawned once more, against a world opened on it (`runModelWaves`). A generated
// scene and a generated model.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { pipelinesKept } from '../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts'
import { sharedGpuDevice } from '../../../packages/sdk-browser/src/gpu/core/sessionHandle.ts'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import {
  apartOfImages,
  changed,
  flatWorld,
  imageOf,
  open,
  row,
  type Image,
  type Look,
  type World,
} from './appendProof.ts'
import { crowdModel } from './generatedModels.ts'
import { settled, shaped } from './graphEditsPage.ts'

/** The graphs of new shapes the boxes' material is given in turn, and the waves of the model. */
const EDITS = 40
/** The boxes that wear it, one geometry's rows: each edit parks the generation its rows drew, let go
 *  for good at the next, enough roots over a few edits to ask a compaction (`compactionDue`). */
const BOXES = 16
/** The edit after which the device holds what it holds at most: what grew since is named. */
const WARM_LAST = 16
const WAVES = 30
/** Before and above the box: where the graph edits' page looks from (`settled`). */
const LOOK: Look = { eye: [0, 2, 4], at: [0, 0, 0] }

/** What the device holds after an edit: the bytes it allocated, the pipelines it keeps and holds. */
type Read = { gpu: number; kept: number; held: number }

/** The bytes the device holds by label now. */
const byLabel = (world: World) => ({ ...sessionOf(world).engine.metrics().gpuAllocatedByLabel })

/** The reads after each edit of transparent boxes given a graph of a new shape in turn, and the
 *  bytes each label gained after the `WARM_LAST`th. */
export async function runGraphEdits() {
  const paint = material.meshStandard({ color: '#ffffff', transparent: true, opacity: 0.5 })
  paint.graph = shaped(0)
  const { world, canvas, ready } = flatWorld('#000000')
  try {
    await ready
    const box = geometry.box(0.3, 0.3, 0.3)
    for (let k = 0; k < BOXES; k++) {
      const mesh = object.mesh(box, paint)
      mesh.position.set(((k % 4) - 1.5) * 0.5, 0, (Math.floor(k / 4) - 1.5) * 0.5)
      world.scene.add(mesh)
    }
    let image = await changed(world, '', LOOK)
    const device = sessionOf(world).gpuDevice!
    const shared = sharedGpuDevice(device)
    const reads: Read[] = []
    let warm: Record<string, number> = {}
    for (let edit = 1; edit <= EDITS; edit++) {
      paint.graph = shaped(edit)
      image = await settled(world, device, image)
      // What the edit let go collected — its finalizers run a task apart, a few turns.
      await collectUntil(() => false, 4, 30)
      reads.push({
        gpu: sessionOf(world).engine.metrics().gpuAllocatedBytes ?? 0,
        ...pipelinesKept(shared),
      })
      if (edit === WARM_LAST) warm = byLabel(world)
    }
    const grew = Object.entries(byLabel(world)).flatMap(([label, bytes]) =>
      bytes > (warm[label] ?? 0) ? [[label, bytes - (warm[label] ?? 0)] as const] : [],
    )
    return { reads, grew: Object.fromEntries(grew) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The row of meshes the waves' worlds draw. */
const ball = geometry.sphere(0.6, 16, 12)
const ballPaint = material.meshStandard({ color: 0xb04a3a, roughness: 0.7 })

/** The model of `url` spawned in `world`, before its row of meshes. */
async function spawned(world: World, url: string) {
  const model = await world.scene.load(url)
  model.position.set(0, 0, 1)
  model.scale.setScalar(0.4)
  return model
}

/** A world on the proofs' canvas and lights, its row of meshes drawn, handed to `run` with the image
 *  it settled on, and closed after. */
async function opened<T>(run: (world: World, image: string) => Promise<T>) {
  const { world, close } = open()
  try {
    await world.ready
    row(world, ball, ballPaint, -2)
    return await run(world, await changed(world, ''))
  } finally {
    close()
  }
}

/** The image of a world that spawned and removed `url`'s model `WAVES` times, against a world opened
 *  bare, and then spawned it once more, against a world that spawned it once: what the waves left
 *  of it, apart from what a join draws apart from an open (`appendModelsPage.ts`). */
export async function runModelWaves() {
  const url = crowdModel('rank-churn', 6, 4, [0.85, 0.7, 0.2, 1])
  /** `url`'s model spawned in `world` once it drew `image`, then its settled image. */
  const spawnedIn = async (world: World, image: string) => {
    await spawned(world, url)
    await changed(world, image)
    return imageOf(world)
  }
  const grown = await opened(async (world, image) => {
    for (let wave = 0; wave < WAVES; wave++) {
      const model = await spawned(world, url)
      image = await changed(world, image)
      world.scene.remove(model)
      image = await changed(world, image)
    }
    const bare = await imageOf(world)
    return { bare, full: await spawnedIn(world, image), sessions: world.diagnostic.sessions }
  })
  const apart = {
    bare: apartOfImages(grown.bare, await opened<Image>((world) => imageOf(world))),
    full: apartOfImages(grown.full, await opened(spawnedIn)),
  }
  return { apart, sessions: grown.sessions }
}
