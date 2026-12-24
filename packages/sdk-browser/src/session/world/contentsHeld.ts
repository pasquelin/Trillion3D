import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import type { WorldNotices } from '../../diagnostic/world/worldNotices.ts'
import type { AssemblyHooks } from './assemblies/assemblyState.ts'
import { createWorldMembers } from './members.ts'
import { createWorldCuts } from './cuts.ts'
import { cameraView } from '../../camera/world.ts'
import { viewPerScan } from '../../geometry/work/host.ts'
import { watchPlacement, type LoadedModel } from './models/loadedModel.ts'

/** What a world holds of its scene from its making on, whether the code of its contents
 *  (`contents.ts`) arrived or not: who its scene draws, and the frame's change set. The contents
 *  are made on it and keep it (`contentsOn`). */
export type HeldContents = {
  scene: Object3D
  notices: WorldNotices
  /** The clock its frames live, in milliseconds in its slot `[0]`, none for the wall clock
   *  (`createWorldContents`). */
  clock: Float64Array | undefined
  hooks: AssemblyHooks
  members: ReturnType<typeof createWorldMembers>
  /** The loaded models it lists, watched for their destroy (`createModelWatch`). */
  watch: ReturnType<typeof createModelWatch>
  /** The geometry resources its meshes draw, cut from before the contents' code arrives
   *  (`cutAhead`). */
  cuts: ReturnType<typeof createWorldCuts>
  /** The meshes whose cut was asked before the code arrived, as they stand. */
  cutting: Set<Mesh>
  stale: Set<Mesh>
  /** The count of changes of `stale` and `reading` (`listed`). */
  lists: { listed: number }
  /** What the scene gained (`came`) and lost (`went`) since the last prologue: the frame's change
   *  set, applied there (`applyChanges`), as the GPU scene applies the adds and removes queued
   * between two frames together — each read meanwhile, a resource cut as soon
   *  as its mesh came, as a proxy is made at its add. */
  came: Set<Object3D>
  went: Set<Object3D>
  /** The copies written hidden whatever their chain till they draw whole (`holdCopies`,
   *  `poses.ts`). */
  hidden: Set<Object3D>
  /** The models destroyed that the world still draws: let go with the change set that takes them
   *  away (`letModelGo`) — at once, or once what it brought draws. */
  destroyed: Set<LoadedModel>
  /** Whether a take since the last resolve found a light entered or left (`take`). */
  lit: boolean
  /** The models destroyed before the contents were made, told them as they are (`contentsOn`). */
  gone: Set<LoadedModel>
  drawn: DrawnContents
}

/** What the held contents ask of what is drawn: the contents' own once made. */
type DrawnContents = {
  /** `mesh`, which left the scene, let go. */
  forget: (mesh: Mesh) => unknown
  /** `model`, destroyed, let go (`ModelJoins.told`). */
  told: (model: LoadedModel) => unknown
  /** Whether `node` is drawn until what its change set brought draws (`leaving.ts`). */
  leaves: (node: Object3D) => boolean
  /** `model`, which a member lists now, or whose material was written: its dress is read. */
  restyle: (model: LoadedModel) => void
}

/** What a world made on `scene` holds of it at first: nothing drawn yet — a mesh that leaves is
 *  read no more, a model destroyed is told later, and each model is dressed as it is listed by the
 *  contents once made. */
export function heldContents(
  scene: Object3D,
  notices: WorldNotices,
  clock: Float64Array | undefined,
  hooks: AssemblyHooks,
): HeldContents {
  const lists = { listed: 0 },
    stale = new ListedSet<Mesh>(lists),
    gone = new Set<LoadedModel>(),
    cuts = createWorldCuts(notices, clock, cutView(hooks.camera)),
    cutting = new Set<Mesh>(),
    watch = createModelWatch()
  const held: HeldContents = {
    ...{ scene, notices, clock, hooks, watch, lists, stale, gone, cuts, cutting },
    members: createWorldMembers(scene, (model) => (watch.listed(model), held.drawn.restyle(model))),
    ...{ came: new Set(), went: new Set(), hidden: new Set(), destroyed: new Set(), lit: false },
    drawn: {
      forget: (mesh) => (stale.delete(mesh), cutting.delete(mesh), cuts.leave(mesh)),
      told: (model) => gone.add(model),
      leaves: () => false,
      restyle: () => {},
    },
  }
  watch.bind(held)
  return held
}

/** `mesh`'s geometry or material was written: it is read again on the next resolve, its geometry's
 *  change heard on this frame (`dynamic/dynamic.ts`, `heard`). */
export function readAgain({ members, stale, cutting, cuts }: HeldContents, mesh: Mesh) {
  members.retype(mesh)
  stale.add(mesh)
  cutting.delete(mesh)
  cuts.dynamic.heard(mesh.geometry)
}

/** The view the page workers take a world's cuts by: its own camera (`CutOrder`), read once per
 *  post of their queue into one view (`viewPerScan`). */
function cutView(camera: AssemblyHooks['camera']) {
  if (!camera) return undefined
  const view = { eye: new Float64Array(3), axis: new Float64Array(3), up: new Float64Array(3) }
  return viewPerScan(() => cameraView(camera(), view))
}

/**
 * The meshes the scene brought or wrote cut before the contents' code arrives, each as soon as it
 * is taken: a cut waits for no download but its own workers', so the first image never waits for
 * the code, then for the cuts (#1652). The first resolve finds each cut under way (`cutOf`), and
 * reads every mesh as if none had been asked. Returns the count of meshes it will read.
 */
export function cutAhead(held: HeldContents) {
  const { members, stale, cutting, cuts } = held
  if (members.pending) take(held)
  let read = 0
  for (const mesh of stale) {
    if (!members.meshes.has(mesh)) continue
    read++
    if (cutting.has(mesh)) continue
    cutting.add(mesh)
    // One the scene lost meanwhile wears nothing; a cut that throws is asked, and said, by the
    // resolve.
    cuts.of(mesh).then(
      () => members.meshes.has(mesh) || stays(held, mesh) || cuts.leave(mesh),
      () => {},
    )
  }
  return read
}

/** The loaded models a world lists, each watched for its destroy — its own or a node's above it:
 *  the world drops it from its members at once — gone with the frame's change set, one it gained
 *  this frame never drawn —, and its joins hide its rows (`ModelJoins.told`) as the change set that
 *  took it away lets it go (`letModelGo`): at the next prologue, or once what that set brought
 *  draws, the destroyed model drawn meanwhile as it stood, never read — as the GPU scene deletes a
 *  primitive in the update that applies its removal. Disposed, the world is told nothing and owes nothing: the call a
 *  model keeps of it holds none of its tables. */
function createModelWatch() {
  const ref: { state: HeldContents | null } = { state: null }
  const gone = (model: LoadedModel) => {
    const { state } = ref
    if (!state) return false
    if (state.members.drop(model) && !state.came.delete(model)) state.went.add(model)
    if (stays(state, model)) state.destroyed.add(model)
    else state.drawn.told(model)
    // Forgotten at the next reconcile, which the scene may never ask for: it is asked here.
    watch.asked()
    return true
  }
  const watch = {
    /** Asks the reconcile that forgets a model destroyed: set by the runtime (`runtime.ts`). */
    asked: () => {},
    /** The world the watch tells. */
    bind: (state: HeldContents) => void (ref.state = state),
    listed: (model: LoadedModel) => watchPlacement(model, gone),
    dispose: () => void (ref.state = null),
  }
  return watch
}

/** A set of meshes whose every change, in place too, moves `lists.listed` (`contents.listed`). */
export class ListedSet<T> extends Set<T> {
  readonly lists: { listed: number }
  constructor(lists: { listed: number }, items: Iterable<T> = []) {
    super()
    this.lists = lists
    for (const item of items) this.add(item)
  }
  override add(item: T) {
    if (!this.has(item)) this.lists.listed++
    return super.add(item)
  }
  override delete(item: T) {
    const had = super.delete(item)
    if (had) this.lists.listed++
    return had
  }
  override clear() {
    if (this.size) this.lists.listed++
    super.clear()
  }
}

/** Whether `node`, which the scene lost, is drawn still: taken away this frame, leaving, or — a
 *  model — destroyed meanwhile; what its change set lets go (`letGo`), none else. */
export const stays = (state: HeldContents, node: Object3D) =>
  state.went.has(node) || state.destroyed.has(node as LoadedModel) || state.drawn.leaves(node)

/** What entered and left the scene since the last take joins the frame's change set (`queue`);
 *  the meshes that entered or moved between parents are read by the next resolve (`stale`), and a
 *  light that entered or left is said by it (`lit`). A resolve takes as it starts; the prologue
 *  takes what none took yet (`handOver`), so that the change set it applies holds every change
 *  made before its image, a resource read as soon as a resolve can. */
export function take(state: HeldContents) {
  const { added, removed, moved, lights, models } = state.members.take()
  queue(state, added, removed, models)
  for (const list of [added, moved]) for (const mesh of list) state.stale.add(mesh)
  state.lit ||= lights
}

/** What none took yet, taken before an image, and the resolve that reads it asked. */
export function takePending(state: HeldContents) {
  if (!state.members.pending) return
  take(state)
  state.watch.asked()
}

/**
 * What a take found the scene gained and lost joins the frame's change set (`came`, `went`): a node
 * gained then lost before a prologue is never drawn — a mesh let go now, a model parked by the
 * reconcile —, one lost then gained back stays as it is. A model gained is held hidden from this
 * take until the prologue applies its set (`hidden`, `holdCopies`), as the GPU scene adds a
 * primitive at the update that applies the frame's changes: its join, which
 * starts before, writes it hidden from its first write — the rows of a placement the session draws
 * already, the cells its prime places and hands the session at once —, whether the set takes a
 * node away in this take or a later one; a model still joining is written by none but its join
 * (`flip`).
 */
function queue(
  state: HeldContents,
  added: Mesh[],
  removed: Mesh[],
  models: { added: LoadedModel[]; removed: LoadedModel[] },
) {
  const { came, went } = state
  for (const list of [added, models.added])
    for (const node of list) if (!went.delete(node)) came.add(node)
  for (const list of [removed, models.removed])
    for (const node of list)
      if (!came.delete(node)) went.add(node)
      else if (!isLoadedModel(node)) state.drawn.forget(node as Mesh)
  for (const model of models.added) if (came.has(model)) state.hidden.add(model)
}
