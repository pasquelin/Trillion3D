// A sequence made: its settings checked and its tracks compiled against what they write, each by
// its kind, then handed to its player (`sequencePlayer.ts`) — what `animation.sequence` answers.
import { animationRun } from './animationTrack.ts'
import { audioRun } from './audioTrack.ts'
import { cameraCutRun } from './cameraCutTrack.ts'
import { EventRun, eventRun } from './eventTrack.ts'
import { invalidSequence } from './keys.ts'
import { boolRun, colorRun, enumRun, numberRun } from './propertyTracks.ts'
import { Object3D } from '../object/object3d.ts'
import { SequencePlayer, settingsOf, type CompiledTracks } from './sequencePlayer.ts'
import { transformRun } from './transformTrack.ts'
import { particlesRun } from './particlesTrack.ts'
import type { TrackRun } from './trackRun.ts'
import type { Sequence, SequenceSpec, SequenceTrack } from './sequenceTypes.ts'

/** One track compiled: a run that writes, or the events it tells. */
function compileTrack(track: SequenceTrack, end: number, what: string): TrackRun | EventRun {
  switch (track.kind) {
    case 'number':
      return numberRun(track, what)
    case 'bool':
      return boolRun(track, what)
    case 'enum':
      return enumRun(track, what)
    case 'color':
      return colorRun(track, what)
    case 'transform':
      return transformRun(track, what)
    case 'event':
      return eventRun(track, what)
    case 'audio':
      return audioRun(track, what)
    case 'animation':
      return animationRun(track, end, what)
    case 'cameraCut':
      return cameraCutRun(track, end, what)
    case 'particles':
      return particlesRun(track, what)
    default:
      throw invalidSequence(`${what} is of no kind a sequence plays`, {
        kind: (track as { kind?: unknown }).kind,
      })
  }
}

/** Every track of `spec` compiled, in its order, for a sequence ending at `end`: the runs that
 *  write, and the event tracks. */
function compileTracks(spec: SequenceSpec, end: number): CompiledTracks {
  if (!Array.isArray(spec.tracks)) throw invalidSequence('it needs its tracks')
  const runs: TrackRun[] = [],
    events: EventRun[] = []
  spec.tracks.forEach((track, at) => {
    const run = compileTrack(track, end, `track ${at}`)
    if (run instanceof EventRun) events.push(run)
    else runs.push(run)
  })
  return { runs, events }
}

/** A sequence played under `root`: its settings checked, its tracks compiled. */
export function createSequence(root: Object3D, spec: SequenceSpec): Sequence {
  if (!(root instanceof Object3D)) throw invalidSequence('its root must be a node of the scene')
  const settings = settingsOf(spec)
  return new SequencePlayer(root, settings, compileTracks(spec, settings.end))
}
