import type { ArmProbe } from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SessionParts } from '../session/sessionParts.ts'
import { createArmProbe } from './armSweep.ts'
import { createIgnoreSetIds, avatarBodies, type AvatarBodies } from './avatarBodies.ts'

/** What the probes ask of the session's controls: the sweep posted, the scene's tree changed. */
interface ProbeControls {
  castTo(query: Uint32Array, answer: (hits: Uint32Array) => void): void
  structure(): void
}

/** Writes ignore set `set` in the worker (`CAST_AT.ignoredSet`): posted before the queries asked
 *  after it, which it holds for — after the start, as they are, while the worker starts. */
function postIgnore(parts: SessionParts, set: number, ids: Uint32Array) {
  const post = () => parts.worker.postMessage({ type: 'ignore', set, ids })
  if (parts.s.ready) post()
  else void parts.started.then(post)
}

/**
 * The sweeps of the possessed avatars' arms a session answers (`world.controls.possess`): one per
 * avatar node, through every body under it (`avatarBodies.ts`), the bodies made and let go of told to
 * the avatars in hand alone (`BodySlots.heard`, unset while there is none) and the tree's changes
 * through `structure`, ahead of the controls'. An avatar let go of (`unprobe`) gives its ignore set
 * back, emptied, for the next.
 */
export function createAvatarProbes(parts: SessionParts, controls: ProbeControls) {
  const probes = new WeakMap<Object3D, { probe: ArmProbe; own: AvatarBodies }>()
  const live = new Set<AvatarBodies>()
  const sets = createIgnoreSetIds()
  const ignore = (set: number, ids: Uint32Array) => postIgnore(parts, set, ids)
  const heard = (node: Object3D, id: number, made: boolean) => {
    for (const own of live) own.heard(node, id, made)
  }
  const { slots } = parts.bodies
  return {
    /** The sweep of the arm of the avatar whose body is `node`. */
    armProbe(node: Object3D) {
      let held = probes.get(node)
      if (!held) {
        const own = avatarBodies(node, slots.bodiesOf, ignore, sets)
        held = { probe: createArmProbe(controls.castTo, own.body, own.set), own }
        probes.set(node, held)
        live.add(own)
        slots.heard = heard
      }
      return held.probe
    },
    /** The avatar whose body is `node` let go of: its set given back, its bodies no more heard. */
    unprobe(node: Object3D) {
      const held = probes.get(node)
      if (!held) return
      held.own.dispose()
      live.delete(held.own)
      probes.delete(node)
      if (!live.size) slots.heard = null
    },
    /** The scene's tree changed — under `node` where it is known —: an avatar it hangs under reads
     *  its bodies again, and the bodies are reconciled before the next frame. */
    structure(node?: Object3D) {
      if (node) for (const own of live) own.moved(node)
      controls.structure()
    },
  }
}
