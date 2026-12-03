// A sequence of 200 tracks on plain objects and nodes, the load its frame cost is measured on
// (`sequenceAllocation.test.ts`, `bench/perf/core/sequence.perf.ts`): cubic curves of 24 keys,
// transforms, booleans, enums, colours and events, every channel moving each frame.
import { Color } from '../math/color.ts'
import { Euler } from '../math/euler.ts'
import { Vector3 } from '../math/vector3.ts'
import { Object3D } from '../object/object3d.ts'
import { createSequence } from './sequenceTracks.ts'
import type { CurveSpec } from './keys.ts'
import type { SequenceTrack } from './sequenceTypes.ts'

/** Seconds the sequence lasts. */
export const LOAD_SECONDS = 24

/** A cubic curve of a key a second, auto tangents, shifted by `phase`. */
const wave = (phase: number): CurveSpec => ({
  keys: Array.from({ length: LOAD_SECONDS + 1 }, (_, at) => ({
    time: at,
    value: Math.sin(at + phase),
  })),
})

/** A node's three vectors heard by nobody: what a transform track writes with the engine's own
 *  write path (`objectPose.ts`, which tells the transform tree) left out. */
export const looseNode = () =>
  ({ position: new Vector3(), rotation: new Euler(), scale: new Vector3() }) as unknown as Object3D

/** How the load is made: the nodes its transforms move, and whether they turn them too. */
type LoadOptions = { node?: () => Object3D; turns?: boolean }

/** The 200 tracks, by kind: 120 numbers, 30 transforms of 9 curves (6 where they do not turn), 20
 *  booleans, 10 enums, 10 colours, 10 event tracks of a key a second. */
function loadTracks({ node = () => new Object3D(), turns = true }: LoadOptions = {}) {
  const tracks: SequenceTrack[] = []
  for (let i = 0; i < 120; i++)
    tracks.push({ kind: 'number', target: { x: 0 }, property: 'x', channel: wave(i) })
  for (let i = 0; i < 30; i++) {
    const axes = (at: number) => ({ x: wave(i + at), y: wave(i + at + 1), z: wave(i + at + 2) })
    tracks.push({
      kind: 'transform',
      target: node(),
      position: axes(0),
      rotation: turns ? axes(3) : undefined,
      scale: axes(6),
    })
  }
  const steps = Array.from({ length: LOAD_SECONDS }, (_, at) => at)
  for (let i = 0; i < 20; i++)
    tracks.push({
      kind: 'bool',
      target: { on: false },
      property: 'on',
      channel: { keys: steps.map((time) => ({ time, value: time % 2 === 0 })) },
    })
  for (let i = 0; i < 10; i++)
    tracks.push({
      kind: 'enum',
      target: { mode: 'a' },
      property: 'mode',
      values: ['a', 'b', 'c'],
      channel: { keys: steps.map((time) => ({ time, value: 'abc'[time % 3] })) },
    })
  for (let i = 0; i < 10; i++)
    tracks.push({
      kind: 'color',
      target: { color: new Color() },
      property: 'color',
      channels: { r: wave(i), g: wave(i + 1), b: wave(i + 2) },
    })
  for (let i = 0; i < 10; i++)
    tracks.push({ kind: 'event', keys: steps.map((time) => ({ time, name: `beat${i}` })) })
  return tracks
}

/** The 200 tracks' sequence, looping forever, playing, an event listener heard; `keep` keeps
 *  the tracks it takes. */
export function loadSequence(
  options: LoadOptions = {},
  keep: (track: SequenceTrack) => boolean = () => true,
) {
  const sequence = createSequence(new Object3D(), {
    end: LOAD_SECONDS,
    loopCount: -1,
    tracks: loadTracks(options).filter(keep),
  })
  let heard = 0
  sequence.onEvent(() => heard++)
  sequence.play()
  return { sequence, heard: () => heard }
}
