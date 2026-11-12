// The clips an export writes (`animations.ts`): each track a channel on the node a mixer on the
// exported root binds, its keys as the clip holds them, its events in the animation's
// `extras.events` — the layout the compiler reads back (`compiler/tables/motion/events.rs`); what
// glTF holds no channel for told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/family.ts'
import type { Track } from '../../../../../sdk-core/src/world/animation/clip.ts'
import { sample } from '../../../../../sdk-core/src/world/animation/sample.ts'
import { accessorValues, asFloats, readGlb, told } from './glb.fixture.ts'

/** A hip, a face under it with two morph targets, in a scene. */
function rigged() {
  const scene = new Scene()
  const hip = object.group()
  hip.name = 'hip'
  const shape = geometry.box(1, 1, 1)
  const rest = shape.attributes.position
  const target = () => new BufferAttribute(rest.array.slice(), rest.itemSize)
  shape.morphAttributes.position = [target(), target()]
  const face = object.mesh(shape, material.meshStandard())
  face.name = 'face'
  hip.add(face)
  scene.add(hip)
  return { scene, hip, face }
}

/** A track of `name` over `times`, kind and interpolation as given. */
const keyed = (
  name: string,
  kind: Track['kind'],
  times: Float32Array,
  values: number[],
  interpolation?: Track['interpolation'],
): Track => ({ name, kind, times, values: new Float32Array(values), interpolation })

test('a clip is an animation: a channel a track on the node it binds, its keys, its events', async () => {
  const { scene } = rigged()
  const times = new Float32Array([0, 0.5, 1])
  const turn = [0, 0, 0, 1, 0, 0, 0.6, 0.8, 0, 0, 0, 1]
  const weights = [0, 0, 0, 0, 0, 0, 0, 0, 1, 0.5, 0, 0]
  const walk = animation.clip(
    'walk',
    1,
    [
      keyed('hip.position', 'vector', times, [0, 0, 0, 0, 1, 0, 0, 0, 0]),
      keyed('hip.quaternion', 'quaternion', times, turn, 'step'),
      // A cubic spline's key: its in-tangent, value and out-tangent, two weights each.
      keyed('face.morphTargetInfluences', 'weights', new Float32Array([0, 1]), weights, 'cubic'),
    ],
    {
      events: [
        { name: 'foot', time: 0.25 },
        { name: 'swing', time: 0.5, duration: 0.25 },
        { name: 'tap', time: 0.75, duration: 0 },
      ],
    },
  )
  const { glb, skipped } = await scene.exportGlb(undefined, { animations: [walk] })
  const { json, bin } = readGlb(glb)
  assert.deepEqual(skipped, [])
  const rank = (name: string) => json.nodes!.findIndex((node) => node.name === name)
  const [written] = json.animations!
  assert.equal(written.name, 'walk')
  assert.deepEqual(
    written.channels.map(({ target }) => [target.node, target.path]),
    [
      [rank('hip'), 'translation'],
      [rank('hip'), 'rotation'],
      [rank('face'), 'weights'],
    ],
  )
  assert.deepEqual(
    written.samplers.map((sampler) => sampler.interpolation),
    ['LINEAR', 'STEP', 'CUBICSPLINE'],
  )
  const [moved, turned, weighed] = written.samplers
  assert.equal(moved.input, turned.input, 'key times two tracks share are written once')
  assert.deepEqual(accessorValues(json, bin, moved.input), asFloats(times))
  const { min, max } = json.accessors![moved.input]
  assert.deepEqual({ min, max }, { min: [0], max: [1] })
  assert.deepEqual(accessorValues(json, bin, moved.output), [0, 0, 0, 0, 1, 0, 0, 0, 0])
  assert.deepEqual(accessorValues(json, bin, turned.output), asFloats(turn))
  assert.deepEqual(accessorValues(json, bin, weighed.output), weights)
  assert.deepEqual(written.extras, {
    events: [
      { name: 'foot', time: 0.25 },
      { name: 'swing', time: 0.5, duration: 0.25 },
      { name: 'tap', time: 0.75 },
    ],
  })
})

test('a subtree’s clips bind under it, a track of no node name moving the subtree itself', async () => {
  const { hip } = rigged()
  const sway = animation.clip('sway', 1, [
    animation.vectorTrack('.position', [0, 1], [0, 0, 0, 1, 0, 0]),
  ])
  const { glb } = await new Scene().exportGlb(hip, { animations: [sway] })
  const { json } = readGlb(glb)
  assert.deepEqual(json.animations![0].channels[0].target, { node: 0, path: 'translation' })
  assert.equal(json.animations![0].extras, undefined, 'a clip of no event writes none')
})

test('a track glTF has no channel for is told and left out; a clip left with none keeps its length on no node', async () => {
  const { scene } = rigged()
  const t = [0, 1]
  // Left out before the walk: the field, the node, the binding, the width, the keys.
  const unbound = [
    animation.numberTrack('hip.visible', t, [1, 0]),
    animation.vectorTrack('ghost.position', t, [0, 0, 0, 1, 0, 0]),
    animation.numberTrack('face.material.opacity', t, [1, 0]),
    // A node's field named on another object: no channel of the node's.
    animation.vectorTrack('face.material.position', t, [0, 0, 0, 1, 0, 0]),
    animation.vectorTrack('hip.position.x', t, [0, 0, 0, 1, 1, 1]),
    animation.vectorTrack('hip.quaternion', t, [0, 0, 0, 1, 0, 0]),
    animation.vectorTrack('hip.scale', [], []),
  ]
  // Left out by the walk: weights of another width than the mesh's written targets.
  const unweighed = [
    animation.weightsTrack('hip.morphTargetInfluences', t, [0, 1]),
    animation.weightsTrack('face.morphTargetInfluences', t, [0, 1, 0, 1, 0, 1]),
  ]
  const walk = animation.clip('walk', 1, [
    animation.vectorTrack('hip.scale', t, [1, 1, 1, 2, 2, 2]),
    ...unbound,
    ...unweighed,
  ])
  const cue = animation.clip('cue', 1, unbound.slice(0, 2), { events: [{ name: 'go', time: 0 }] })
  const { glb, skipped } = await scene.exportGlb(undefined, { animations: [walk, cue] })
  const { json, bin } = readGlb(glb)
  assert.equal(json.animations!.length, 2, 'a clip of no channel of its own written all the same')
  assert.equal(json.animations![0].channels.length, 1)
  assert.deepEqual(told(skipped), [
    ...unbound.map((track) => ['walk', 'animation-track', track.name]),
    ['cue', 'animation-track', 'hip.visible'],
    ['cue', 'animation-track', 'ghost.position'],
    ...unweighed.map((track) => ['walk', 'animation-track', track.name]),
  ])
  const [held] = json.animations![1].samplers
  assert.deepEqual(json.animations![1].channels[0].target, { path: 'translation' }, 'no node')
  assert.deepEqual(accessorValues(json, bin, held.input), [0, 1], 'from 0 to its end')
  assert.deepEqual(accessorValues(json, bin, held.output), [0, 0, 0, 0, 0, 0], 'moving nothing')
  assert.deepEqual(json.animations![1].extras, { events: [{ name: 'go', time: 0 }] })
})

test('a cubic spline cut at its clip’s end bends as it did: the key there takes the curve’s slope', async () => {
  const { scene } = rigged()
  // Over 2 s from 0 to 2, leaving at 1 a second and arriving at 3: cut at 1 s, mid-segment.
  const arc = keyed(
    'hip.position',
    'vector',
    new Float32Array([0, 2]),
    [0, 0, 0, 0, 0, 0, 1, 0, 0, 3, 0, 0, 2, 0, 0, 0, 0, 0],
    'cubic',
  )
  // A half turn about x leaving at a turn a second: drawn as glTF draws it, then made unit as the
  // engine plays it — the key cut at 1 s holds the curve's own value there, (0.75, 0, 0, 0.5).
  const turn = keyed(
    'hip.quaternion',
    'quaternion',
    new Float32Array([0, 2]),
    [0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    'cubic',
  )
  const { glb } = await scene.exportGlb(undefined, {
    animations: [animation.clip('arc', 1, [arc, turn])],
  })
  const { json, bin } = readGlb(glb)
  const written = json.animations![0].samplers.map((sampler, at) => ({
    ...[arc, turn][at],
    times: new Float32Array(accessorValues(json, bin, sampler.input)),
    values: new Float32Array(accessorValues(json, bin, sampler.output)),
  }))
  assert.deepEqual([...written[0].times], [0, 1])
  assert.deepEqual(
    [...written[0].values.slice(9, 12)].map((v) => v + 0),
    [0.5, 0, 0],
    'the slope at 1 s, a second',
  )
  assert.deepEqual(
    [...written[1].values.slice(16, 20)].map((v) => v + 0),
    [0.75, 0, 0, 0.5],
    'the curve’s own turn, not made unit',
  )
  for (const [at, track] of [arc, turn].entries())
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const [was, is] = [track, written[at]].map((drawn) => {
        const bound = { owner: {}, field: '', key: 0, value: new Float64Array(at ? 4 : 3) }
        return [...sample(drawn, t, bound)]
      })
      for (let i = 0; i < was.length; i++)
        assert.ok(Math.abs(was[i] - is[i]) < 1e-6, `${track.name} at ${t} s: ${is}, as ${was}`)
    }
})
