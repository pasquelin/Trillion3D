import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import type { WorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { families } from '../host/families.ts'
import type { AssemblyHooks } from './assemblies/assemblyState.ts'
import type { contentsOn } from './contents.ts'
import {
  cutAhead,
  dropAllAhead,
  heldContents,
  readAgain,
  takePending,
  type Counted,
  type HeldContents,
} from './contentsHeld.ts'
import { releasePlacement, type LoadedModel } from './models/loadedModel.ts'

/** A world's contents (`contents.ts`), as its runtime, its link and its session read them. */
export type WorldContents = ReturnType<typeof contentsOn>

/** What is read of them before their code arrives: no session is open. */
type Before = Pick<
  WorldContents,
  | ('moved' | 'changed' | 'entered' | 'left' | 'instances' | 'restyle' | 'stale' | 'writeValues')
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

/** A world's contents and what they wait for: what it holds of its scene, and whether the world is
 *  gone. */
type Ahead = {
  contents: WorldContents
  held: HeldContents
  disposed: boolean
}

/** The code arrived: the contents are made on what the world held, and read through the very object
 *  the world was given. None for a world gone. */
function arrive({ contents, held, disposed }: Ahead, code: Code) {
  if (!disposed) Object.setPrototypeOf(contents, code.contentsOn(held))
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
  const ahead: Ahead = { held, disposed: false, contents: undefined! }
  ahead.contents = Object.create(beforeCode(ahead)) as WorldContents
  family.waitArrival(ahead, arrive)
  return {
    contents: ahead.contents,
    code: {
      get arrived() {
        return family.arrived
      },
      /** Whether meshes wait for a resolve to read them. */
      get owes() {
        return held.stale.size > 0 || held.members.pending
      },
      /** The meshes to read cut now, before the code arrives (`cutAhead`). */
      cut: (counted?: Counted) => (family.arrived ? undefined : cutAhead(held, counted)),
      /** The code was refused: the cuts still under way are counted no more. */
      refused: () => void (held.ahead.counted = undefined),
      load: () => family.load(),
    },
  }
}

/** `ahead`'s contents before their code: what the scene tells them kept, nothing drawn. */
function beforeCode(ahead: Ahead): Before {
  const { held } = ahead,
    { members, cuts } = held
  const nothing = () => undefined
  return {
    changed: members.changed,
    entered: members.entered,
    // A seat writes its row as its mesh stands, and every model's dress is read once listed.
    ...{ left: nothing, moved: nothing, instances: nothing, restyle: nothing, seat: nothing },
    stale: (mesh: Mesh) => readAgain(held, mesh),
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
      dropAllAhead(held)
      held.watch.dispose()
      // No session drew them: what the world owes the models destroyed is their rank alone.
      for (const models of [held.destroyed, held.gone]) models.forEach(releasePlacement)
    },
  }
}

/** The frame's change set applied with nothing drawn: what the scene lost is let go, what it
 *  gained waits for no other (`contents.ts`, `applyChanges`). */
function applyHeld(held: HeldContents) {
  takePending(held)
  for (const node of held.went)
    if (!isLoadedModel<LoadedModel>(node)) held.drawn.forget(node as Mesh)
    else if (held.destroyed.delete(node)) held.drawn.told(node)
  for (const set of [held.came, held.went, held.hidden]) set.clear()
}
