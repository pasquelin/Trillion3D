import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import type { WorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { families } from '../host/families.ts'
import type { AssemblyHooks } from './assemblies/assemblyState.ts'
import type { contentsOn } from './contents.ts'
import { cutAhead, heldContents, take, type HeldContents } from './contentsHeld.ts'
import { releasePlacement, type LoadedModel } from './models/loadedModel.ts'

/** A world's contents (`contents.ts`), as its runtime, its link and its session read them. */
export type WorldContents = ReturnType<typeof contentsOn>

/** What is read of them before their code arrives: no session is open. */
type Before = Pick<
  WorldContents,
  | ('moved' | 'changed' | 'entered' | 'instances' | 'restyle' | 'stale' | 'writeValues')
  | ('seat' | 'handOver' | 'seatEpoch' | 'seats' | 'handing' | 'waitsOnHandOver')
  | ('joining' | 'joined' | 'repaintPending' | 'repainted' | 'leftBehind' | 'modelDrawn')
  | (
      | 'loaded'
      | 'meshes'
      | 'volumes'
      | 'decals'
      | 'placedObjects'
      | 'shape'
      | 'watch'
      | 'dispose'
      | 'cuts'
    )
> & {
  poses: Pick<WorldContents['poses'], 'structure' | 'touchRange' | 'pending'>
  assemblies: Pick<WorldContents['assemblies'], 'of' | 'step' | 'dispose'>
}

/** A world's contents and what they wait for: what it holds of its scene, the nodes moved
 *  meanwhile, and whether the world is gone. */
type Ahead = {
  contents: WorldContents
  held: HeldContents
  moved: Set<Object3D>
  disposed: boolean
}

/** The code arrived: the contents are made on what the world held, each node moved meanwhile told
 *  them, and read through the very object the world was given. None for a world gone. */
function arrive({ contents, held, moved, disposed }: Ahead, code: Code) {
  if (disposed) return
  const made = code.contentsOn(held)
  Object.setPrototypeOf(contents, made)
  moved.forEach((node) => made.moved(node))
  moved.clear()
}

/** The code of the contents, the `session` family's (`../explorer.ts`). */
type Code = { contentsOn: typeof contentsOn }
/** The family that brings it, as a world asks it: `families.session`, another in a test. */
type CodeFamily = {
  arrived: boolean
  load(): Promise<Code>
  waitArrival(holder: Ahead, tell: (ahead: Ahead, code: Code) => void): void
}

/**
 * The contents of a world whose code is the session's (`../host/families.ts`), since nothing of a
 * scene is seated or drawn for a page before it opens one: until the code arrives the world holds
 * who its scene draws and what changed, cuts its meshes (`contentsHeld.ts`), and answers as contents
 * that draw nothing; once it has — at once where a world opened before —, the contents are made on
 * that. `code` says whether it is there and asks it, and has the meshes cut
 * meanwhile (`cut`); its `load` rejects as the family's does.
 */
export function worldContents(
  scene: Object3D,
  notices: WorldNotices,
  clock: Float64Array | undefined,
  hooks: AssemblyHooks,
  family: CodeFamily = families.session,
) {
  const held = heldContents(scene, notices, clock, hooks)
  const ahead: Ahead = {
    ...{ held, moved: new Set(), disposed: false },
    contents: undefined!,
  }
  ahead.contents = Object.create(beforeCode(ahead)) as WorldContents
  family.waitArrival(ahead, arrive)
  return {
    contents: ahead.contents,
    code: {
      get arrived() {
        return family.arrived
      },
      /** The meshes to read cut now, before the code arrives (`cutAhead`): their count. */
      cut: () => (family.arrived ? 0 : cutAhead(held)),
      load: () => family.load(),
    },
  }
}

/** `ahead`'s contents before their code: what the scene tells them kept, nothing drawn. */
function beforeCode(ahead: Ahead): Before {
  const { held, moved } = ahead,
    { members, stale, cuts, cutting } = held
  const nothing = () => undefined
  return {
    moved: (node: Object3D) => void moved.add(node),
    changed: members.changed,
    entered: members.entered,
    // A session about to open reads every row as it stands, and every model's dress.
    ...{ instances: nothing, restyle: nothing, seat: nothing },
    stale(mesh: Mesh) {
      members.retype(mesh)
      stale.add(mesh)
      cutting.delete(mesh)
      cuts.dynamic.heard(mesh.geometry)
    },
    writeValues: () => false,
    handOver: () => (applyHeld(held), false),
    ...{ seatEpoch: 0, seats: new Map(), joining: undefined, joined: 0 },
    ...{ handing: () => [], waitsOnHandOver: () => false, modelDrawn: () => false },
    ...{ repaintPending: false, repainted: () => [], leftBehind: () => undefined },
    ...{ loaded: members.models, meshes: members.meshes, watch: held.watch, cuts },
    ...{ volumes: members.volumes, decals: members.decals, placedObjects: members.placedObjects },
    get shape() {
      return members.shape
    },
    poses: { structure: nothing, touchRange: nothing, pending: false },
    assemblies: { of: () => null, step: () => false, dispose: nothing },
    dispose() {
      ahead.disposed = true
      held.watch.dispose()
      // No session drew them: what the world owes the models destroyed is their rank alone.
      for (const models of [held.destroyed, held.gone]) models.forEach(releasePlacement)
    },
  }
}

/** The frame's change set applied with nothing drawn: what the scene lost is let go, what it
 *  gained waits for no other (`contents.ts`, `applyChanges`). */
function applyHeld(held: HeldContents) {
  if (held.members.pending) {
    take(held)
    held.watch.asked()
  }
  for (const node of held.went)
    if (!isLoadedModel<LoadedModel>(node)) held.drawn.forget(node as Mesh)
    else if (held.destroyed.delete(node)) held.drawn.told(node)
  for (const set of [held.came, held.went, held.hidden]) set.clear()
}
