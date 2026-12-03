import test from 'node:test'
import assert from 'node:assert/strict'
// Where a follower clip stands when its leader stands at a time, by the sync markers they share.
import { animation } from '../family.ts'
import { markerSync, synced } from './syncMarkers.ts'
import type { Clip } from '../clip.ts'
import { Mixer } from '../mixer.ts'
import { Object3D } from '../../object/object3d.ts'
import { createGraph } from './animationGraph.ts'

const all = () => true
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`)

/** `clip` standing at `t`, as an action does: a `'once'` clock reads its time as it is, up to its
 *  clip's end. */
const at = (clip: Clip, t: number) => ({ clip, loop: 'once' as const, _time: t })

/** Where `follower`, at `t`, stands by `leader` at `lead`; `NaN` when the markers say nothing. */
const follow = (
  leader: Clip,
  lead: number,
  follower: Clip,
  t: number,
  valid: (name: string) => boolean,
) => (markerSync(at(leader, lead), at(follower, t), valid) ? synced.time : NaN)

/** A clip of `duration` with feet down at the given times. */
const steps = (duration: number, feet: [number, string][]) =>
  animation.clip('steps', duration, [], {
    markers: feet.map(([time, name]) => ({ time, name })),
  })

test('a follower takes the fraction between the same two markers the leader stands at', () => {
  // A walk's feet at 0.1 and 0.6 of 1 s; a run's at 0.2 and 0.3 of 0.8 s, its steps uneven.
  const walk = steps(1, [
    [0.1, 'L'],
    [0.6, 'R'],
  ])
  const run = steps(0.8, [
    [0.2, 'L'],
    [0.3, 'R'],
  ])
  close(follow(walk, 0.35, run, 0, all), 0.25)
  // Between R and the next lap's L: 0.6 → 1.1 in the walk, 0.3 → 1.0 in the run.
  close(follow(walk, 0.85, run, 0, all), 0.3 + 0.5 * 0.7)
  // Before the first marker of a lap: the last one of the lap before.
  close(follow(walk, 0.05, run, 0, all), (0.3 + 0.9 * 0.7) % 0.8)
})

test('a follower with the pair several times takes the one nearest where it stood', () => {
  const leader = steps(1, [
    [0, 'L'],
    [0.5, 'R'],
  ])
  const follower = steps(2, [
    [0, 'L'],
    [0.5, 'R'],
    [1, 'L'],
    [1.5, 'R'],
  ])
  close(follow(leader, 0.25, follower, 0.2, all), 0.25)
  close(follow(leader, 0.25, follower, 1.3, all), 1.25)
})

test('only the names that count line up, and none counting answers no time', () => {
  const leader = steps(1, [
    [0.1, 'L'],
    [0.2, 'X'],
    [0.6, 'R'],
  ])
  const follower = steps(1, [
    [0.3, 'L'],
    [0.8, 'R'],
  ])
  const shared = (name: string) => name !== 'X'
  close(follow(leader, 0.35, follower, 0, shared), 0.55)
  assert.ok(Number.isNaN(follow(leader, 0.35, follower, 0, () => false)))
  assert.ok(Number.isNaN(follow(leader, 0.35, steps(1, [[0.5, 'Q']]), 0, all)))
})

test('a graph refuses a clip whose markers are not by time, naming its state and the clip', () => {
  const mixer = new Mixer(new Object3D())
  const walk = (feet: [number, string][]) => ({ states: { walk: { clip: steps(1, feet) } } })
  const late: [number, string][] = [
    [0.6, 'R'],
    [0.1, 'L'],
  ]
  assert.throws(
    () => createGraph(mixer, walk(late)),
    /The state 'walk' plays the clip 'steps', whose markers are not by time\./,
  )
  const tied: [number, string][] = [
    [0.1, 'L'],
    [0.1, 'R'],
  ]
  createGraph(mixer, walk(tied))
})
