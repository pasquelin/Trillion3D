// A world's model joins on a scene, and a session that records what it is handed, in order: the
// stand-in every join test opens.
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Primitive } from '../../../../../sdk-core/src/contracts/geometry.ts'
import type { DrawSource } from '../../../geometry/selection/drawSource.ts'
import { placeModel, watchPlacement, type LoadedModel } from './loadedModel.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { createModelJoins, type ModelSession } from './modelJoin.ts'
import { createWorldModels } from './models.ts'
import { createWorldPoses } from '../poses/poses.ts'
import { createWorldRanks } from '../ranks.ts'

/** A model of `count` meshes (`loadedModel`). */
export const model = (count: number, partitions: object[] = []) =>
  loadedModel(meshLinks(count), { partitions }).loaded

/** The joins of a world on a scene, and a session that records what it is handed, in order. */
export function joinWorld(refusal?: string) {
  const scene = new Object3D()
  const ranks = createWorldRanks(),
    models = createWorldModels(ranks),
    poses = createWorldPoses()
  const said: string[][] = [],
    calls: string[] = []
  const joins = createModelJoins({
    scene,
    models,
    poses,
    refused: (what, reason) => said.push([what, reason]),
  })
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements: (from, to) => void calls.push(`grow ${from.capacity}→${to.capacity}`),
    addPlacements: (source: DrawSource, primitive: Primitive) => (
      calls.push(`add ${source.mesh}/${primitive.mesh}`),
      Promise.resolve(refusal)
    ),
    preparePartitions: (_cells, _roots, placedAgain) => (
      calls.push(placedAgain ? 'prepare under growth' : 'prepare'),
      Promise.resolve()
    ),
    followPartitions: () => void calls.push('follow'),
    leavePartitions: () => void calls.push('leave'),
  }
  const members = new Set<LoadedModel>()
  // Listed, a model is watched for its destroy, as the world's members watch it (`contents.ts`).
  const gone = (loaded: LoadedModel) => (members.delete(loaded), joins.told(loaded), true)
  /** `loaded` listed where it hangs already, as the world's members list it. */
  const list = (loaded: LoadedModel) => {
    members.add(loaded)
    watchPlacement(loaded, gone)
  }
  const add = (loaded: LoadedModel) => (scene.add(loaded), list(loaded))
  return { joins, session, said, calls, members, add, list, scene, models }
}

/** A partition's cells as the world poses and shows them, each placement its own. */
export function cells() {
  const told = {
    shown: [] as boolean[],
    world: undefined as (() => Float64Array) | undefined,
    closed: 0,
  }
  const one = {
    told,
    pose: (world: () => Float64Array) => void (told.world = world),
    show: (shown: boolean) => void told.shown.push(shown),
    close: () => void told.closed++,
    placement: () => cells(),
  }
  return one
}

/** A world (`joinWorld`) on a session whose joins `refusal` refuses — none without one —, `first`
 *  joining it as it opened, its join in flight. */
export function openedOn(first: LoadedModel, refusal?: string) {
  const world = joinWorld(refusal)
  world.add(first)
  world.joins.opened([])
  world.joins.reconcile(world.members, world.session)
  return { ...world, first }
}

/** A world holding one model of one mesh with a partition, joined (`joinWorld`). */
export async function joined() {
  const world = openedOn(model(1, [cells()]))
  await world.joins.flying
  world.calls.length = 0
  return world
}

/** A second placement of `world`'s first model added and reconciled, in the same turn: its join
 *  still in flight, nothing of it awaited yet. */
export function joinSecond(world: Awaited<ReturnType<typeof joined>>) {
  const second = placeModel(world.first)
  world.add(second)
  world.joins.reconcile(world.members, world.session)
  return second
}

/** A world `joined` holds, then a second placement of its model joined (`joinSecond`) and its
 *  join awaited. */
export async function joinedTwice() {
  const world = await joined()
  const second = joinSecond(world)
  await world.joins.flying
  return { ...world, second }
}
