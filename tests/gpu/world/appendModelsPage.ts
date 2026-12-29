// Page of the append-models proof: a world draws a row of meshes, then compiled models are added to
// its scene while its session runs — a model the compiler stacked coplanar surfaces in, a model
// whose cells a partition reads by distance, a crowd past a stream unit — and the image is the one
// of a world opened on all of them at once. A model that leaves the scene is parked, and drawn again
// where the scene takes it back. Generated scenes and the compiler's coplanar fixtures: no file of
// the site.
import {
  apartOfImages,
  ball,
  changed,
  imageOf,
  joined,
  open,
  paint,
  placed,
  row,
  type World,
} from './appendProof.ts'
import { coplanarModel, crowdModel } from './generatedModels.ts'
import type { HlodOptions } from '../../../packages/sdk-core/src/contracts/hlodOptions.ts'

/** The row of meshes every case starts from. */
const meshes = (world: World) => void row(world, ball, paint, -2)

/** The coplanar models, the first of them the one a session is based on. */
const stack = () => coplanarModel('three-stack')
const overlay = () => coplanarModel('blend-overlay')
const overlap = () => coplanarModel('partial-overlap')

/** A crowd past a stream unit — twenty-four hundred cubes: the compiler cuts it in cells. */
const crowd = () => crowdModel('crowd', 48, 50, [0.2, 0.55, 0.85, 1])
/** The layers of a crowd with a world DAG: its objects instanced to 512 m, merged to 1024 m, each
 *  merged actor wearing its sources' material. */
const CROWD_HLOD: HlodOptions = {
  layers: [
    { name: 'near', builder: 'instanced', parent: 'far', cellSize: 256, loadingRange: 512 },
    {
      name: 'far',
      builder: 'merge',
      cellSize: 512,
      loadingRange: 1024,
      lodSelection: 'lowest',
      mergeMaterials: false,
    },
  ],
  default: 'near',
}
/** The same crowd cooked with its world DAG: its far cells are drawn by their merged actors. */
const crowdDag = () =>
  crowdModel('crowd-dag', 48, 50, [0.85, 0.3, 0.3, 1], 'qem-endpoints', undefined, CROWD_HLOD)
/** A crowd the stream unit holds: one model, no cell. */
const small = () => crowdModel('small', 6, 4, [0.85, 0.7, 0.2, 1])

/** The row of meshes and the overlay model, as several cases' sessions start. */
const besideOverlay = async (world: World) => (
  meshes(world),
  void (await placed(world, overlay(), -3, 1))
)

/** A second model beside the one the session is based on. */
export const run = () =>
  joined(
    async (world) => (meshes(world), void (await placed(world, stack(), -3, 1))),
    async (world) => void (await placed(world, overlap(), 3, 1)),
  )

/** A second model whose coplanar layers the session was opened without: the slots are granted. */
export const runLayers = () =>
  joined(besideOverlay, async (world) => void (await placed(world, stack(), 3, 1)))

/** Two models, one after the other. */
export const runTwo = () =>
  joined(
    async (world) => (meshes(world), void (await placed(world, overlay(), 0, 1))),
    async (world) => {
      await placed(world, stack(), -3, 1)
      await placed(world, overlap(), 3, 1)
    },
  )

/** A model in a session that draws meshes alone: it joins as a session's first, its images read. */
export const runFirst = () =>
  joined(meshes, async (world) => void (await placed(world, stack(), -3, 1)))

/** A model a stream unit holds, no cell. */
export const runSmall = () =>
  joined(besideOverlay, async (world) => void (await placed(world, small(), 3, 3, 0.4)))

/** A model cut in cells, in a session that draws a model. */
export const runPartitioned = () =>
  joined(besideOverlay, async (world) => void (await placed(world, crowd(), 0, -9, 0.3)))

/** A model cut in cells with its world DAG, 750 m away on the ground along the camera's view — past
 *  the range of its objects, within its merged actors' (`CROWD_HLOD`) —, beside a model: its actors
 *  alone draw it, in a view narrow enough that it covers some seventy pixels of the image. */
export const runWorldDag = () =>
  joined(
    async (world) => {
      world.camera.fov = 10
      meshes(world)
      await placed(world, overlay(), -3, 1)
    },
    async (world) => void (await placed(world, crowdDag(), 0, -741, 1, -494)),
  )

/** A model cut in cells, in a session that draws meshes alone. */
export const runPartitionedFirst = () =>
  joined(meshes, async (world) => void (await placed(world, crowd(), 0, -9, 0.3)))

/** A model the scene loses is parked: the image is the one of a world that never had it, and it
 *  is drawn again, as it was, once the scene takes it back. */
export async function runRemoved() {
  const [first, cells] = [stack(), crowd()]
  const held = async (world: World) => {
    meshes(world)
    return Promise.all([placed(world, first, -3, 1), placed(world, cells, 0, -9, 0.3)])
  }
  const grown = open()
  try {
    await grown.world.ready
    const [, people] = await held(grown.world)
    // Settled as the images it is held against are (`changed`): six frames held alike.
    const full = await changed(grown.world, ''),
      fullImage = await imageOf(grown.world)
    const sessions = [grown.world.diagnostic.sessions]
    grown.world.scene.remove(people)
    const without = await changed(grown.world, full),
      withoutImage = await imageOf(grown.world)
    grown.world.scene.add(people)
    await changed(grown.world, without)
    const backImage = await imageOf(grown.world)
    sessions.push(grown.world.diagnostic.sessions)
    const bare = open()
    try {
      await bare.world.ready
      meshes(bare.world)
      await placed(bare.world, first, -3, 1)
      await changed(bare.world, '')
      // The world without the crowd against one that never had it, and the crowd taken back against
      // itself before: each within the noise its feedback leaves (`appendCases.ts`); the crowd gone
      // against it there, beyond them — what the bounds would miss of a crowd never parked.
      const apart = {
        bare: apartOfImages(withoutImage, await imageOf(bare.world)),
        back: apartOfImages(backImage, fullImage),
        gone: apartOfImages(withoutImage, fullImage),
      }
      return { full, without, sessions, apart }
    } finally {
      bare.close()
    }
  } finally {
    grown.close()
  }
}
