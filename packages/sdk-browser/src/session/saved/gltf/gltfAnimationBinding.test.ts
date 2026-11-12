// Where an export's clips land and how long they last (`animationTargets.ts`, `animations.ts`):
// each track on the node the mixer that plays its clip binds it to, that node written by its parts
// (glTF animates no matrix), the clip's length kept to its `duration`, and what glTF or the
// compiler would refuse told rather than written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { light } from '../../../../../sdk-core/src/world/light/light.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/family.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { accessorValues, asFloats, readGlb, told } from './glb.fixture.ts'

/** A group named `name`. */
const named = (name: string) => {
  const node = object.group()
  node.name = name
  return node
}

test('a node a clip moves is written by its parts: under a moved parent, posed by a matrix, a turned light', async () => {
  const scene = new Scene(),
    level = named('level'),
    hero = named('hero'),
    statue = named('statue')
  level.position.set(10, 0, 0)
  level.add(hero)
  statue.matrixAutoUpdate = false
  statue.matrix.copy(new Matrix4().makeTranslation(1, 2, 3))
  const lamp = light.spot({ position: [0, 5, 0], target: [0, 0, 0] })
  lamp.name = 'lamp'
  scene.add(level, statue, lamp)
  hero.position.set(0, 1, 0)
  const nod = animation.clip('nod', 1, [
    animation.vectorTrack('.position', [0, 1], [0, 1, 0, 0, 2, 0]),
  ])
  const { glb } = await scene.exportGlb(hero, { animations: [nod] })
  const { json } = readGlb(glb)
  // The parent's world matrix on a node of its own, never moved; the hero by its parts under it.
  const [place, moved] = json.nodes!
  assert.deepEqual(json.scenes![0].nodes, [0])
  assert.deepEqual(place.matrix?.slice(12, 15), [10, 0, 0])
  assert.deepEqual(place.children, [1])
  assert.deepEqual([moved.name, moved.translation, moved.matrix], ['hero', [0, 1, 0], undefined])
  assert.deepEqual(json.animations![0].channels[0].target, { node: 1, path: 'translation' })
  const shake = animation.clip('shake', 1, [
    animation.vectorTrack('statue.scale', [0, 1], [1, 1, 1, 2, 2, 2]),
    animation.quaternionTrack('lamp.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
  ])
  const all = readGlb((await scene.exportGlb(undefined, { animations: [shake] })).glb).json
  const rank = (name: string) => all.nodes!.findIndex((node) => node.name === name)
  const still = all.nodes![rank('statue')]
  assert.deepEqual(
    [still.translation, still.matrix],
    [[1, 2, 3], undefined],
    'read from its matrix',
  )
  // The lamp's turn would be lost to the channel: a child holds the light, turned to aim it.
  const spot = all.nodes![rank('lamp')]
  assert.equal(spot.extensions, undefined)
  assert.equal(spot.rotation, undefined)
  const aimed = all.nodes![spot.children![0]]
  assert.deepEqual(aimed.extensions, { KHR_lights_punctual: { light: 0 } })
  assert.ok(aimed.rotation, 'turned down at its target')
})

test('a node a clip moves posed by a matrix that shears is told, a mirrored one written whole', async () => {
  const scene = new Scene(),
    sheared = named('sheared'),
    mirrored = named('mirrored')
  sheared.matrixAutoUpdate = mirrored.matrixAutoUpdate = false
  sheared.matrix.set(1, 0.5, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
  // Turned and mirrored: its parts compose it again to a float's rounding.
  const mirror = new Matrix4().makeRotationY(0.5).multiply(new Matrix4().makeScale(-1, 2, 1))
  mirrored.matrix.copy(mirror.setPosition(0, 3, 0))
  scene.add(sheared, mirrored)
  const sway = animation.clip('sway', 1, [
    animation.vectorTrack('sheared.position', [0, 1], [0, 0, 0, 1, 0, 0]),
    animation.vectorTrack('mirrored.position', [0, 1], [0, 3, 0, 1, 3, 0]),
  ])
  const { glb, skipped } = await scene.exportGlb(undefined, { animations: [sway] })
  assert.deepEqual(told(skipped), [['sheared', 'matrix-shear', null]])
  const { json } = readGlb(glb)
  const written = json.nodes!.find((node) => node.name === 'mirrored')!
  assert.deepEqual([written.translation, written.matrix], [[0, 3, 0], undefined])
  const scale = written.scale!.map((v) => Math.round(v * 1e6) / 1e6)
  assert.deepEqual(scale, [-1, 2, 1], 'its mirror a negative scale')
})

test('a clip binds under the root of the mixer that plays it, as that mixer binds it', async () => {
  const scene = new Scene(),
    a = named('a'),
    b = named('b')
  a.add(named('hip'))
  b.add(named('hip'))
  b.position.set(5, 0, 0)
  scene.add(a, b)
  const sway = animation.clip('sway', 1, [
    animation.vectorTrack('hip.position', [0, 1], [0, 0, 0, 1, 0, 0]),
  ])
  const lift = animation.clip('lift', 1, [
    animation.vectorTrack('.position', [0, 1], [0, 0, 0, 0, 1, 0]),
  ])
  const { glb, skipped } = await scene.exportGlb(undefined, {
    animations: [{ clip: sway, root: b }, sway, { clip: lift, root: b }],
  })
  const { json } = readGlb(glb)
  const ranks = json.nodes!.map((node) => node.name)
  const [onB, onA, onRoot] = json.animations!.map(({ channels }) => channels[0].target.node)
  assert.equal(onB, json.nodes![ranks.indexOf('b')].children![0], "b's own hip")
  assert.equal(
    onA,
    json.nodes![ranks.indexOf('a')].children![0],
    "a bare clip: the scene's mixer, a's",
  )
  assert.equal(onRoot, ranks.indexOf('b'), "no node name: the mixer's root")
  assert.deepEqual(skipped, [])
  // The mixer's root not written — a subtree below it exported —: its track is not the subtree's.
  const under = await scene.exportGlb(b.children[0], { animations: [{ clip: lift, root: b }] })
  assert.deepEqual(told(under.skipped), [['lift', 'animation-track', '.position']])
  // Its length kept on a channel of no node, which moves nothing: the subtree's top stays written
  // at b's place, as no clip moves it.
  const held = readGlb(under.glb).json
  assert.deepEqual(held.animations![0].channels[0].target, { path: 'translation' })
  assert.deepEqual(held.nodes![0].matrix?.slice(12, 15), [5, 0, 0])
})

test('a clip keeps its length: tracks held or cut to its duration, one of events alone on no node', async () => {
  const scene = new Scene(),
    hip = named('hip')
  scene.add(hip)
  const walk = animation.clip(
    'walk',
    1.2,
    [
      animation.vectorTrack('hip.position', [0, 1], [0, 0, 0, 0, 1, 0]),
      // Keys past the end: cut there, the value played then a key.
      animation.vectorTrack('hip.scale', [0, 2], [1, 1, 1, 3, 3, 3]),
      // A cubic spline's key: in-tangent, value, out-tangent; its last out-tangent flattened.
      {
        ...animation.numberTrack('hip.quaternion', [0, 1], []),
        kind: 'quaternion',
        values: new Float32Array([
          0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0,
        ]),
        interpolation: 'cubic',
      },
    ],
    {
      events: [
        { name: 'land', time: 1.1 },
        { name: 'end', time: 1.2 },
      ],
    },
  )
  const beat = animation.clip('beat', 0.5, [], { events: [{ name: 'tick', time: 0.25 }] })
  const { glb, skipped } = await scene.exportGlb(undefined, { animations: [walk, beat] })
  const { json, bin } = readGlb(glb)
  assert.deepEqual(told(skipped), [['walk', 'animation-keys', 'hip.scale']])
  const [moved, sized, turned] = json.animations![0].samplers
  const end = Math.fround(1.2)
  assert.deepEqual(accessorValues(json, bin, moved.input), [0, 1, end])
  assert.deepEqual(accessorValues(json, bin, moved.output), [0, 0, 0, 0, 1, 0, 0, 1, 0], 'held')
  assert.deepEqual(accessorValues(json, bin, sized.input), [0, end])
  assert.deepEqual(accessorValues(json, bin, sized.output), asFloats([1, 1, 1, 2.2, 2.2, 2.2]))
  assert.equal(turned.input, moved.input, 'the same times, one accessor')
  const cubic = accessorValues(json, bin, turned.output)
  assert.deepEqual(cubic.slice(20, 24), [0, 0, 0, 0], 'its last out-tangent flattened')
  assert.deepEqual(cubic.slice(24), [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0], 'held, flat')
  assert.deepEqual(json.animations![0].extras, { events: walk.events })
  const [ticked] = json.animations![1].samplers
  // Its length on a channel of no node, which moves nothing: readers skip it.
  assert.deepEqual(json.animations![1].channels[0].target, { path: 'translation' }, 'of no node')
  assert.ok(
    json.animations![0].channels.every(({ target }) => target.node !== undefined),
    'a track’s on its node',
  )
  assert.deepEqual(accessorValues(json, bin, ticked.input), [0, 0.5])
  assert.deepEqual(accessorValues(json, bin, ticked.output), [0, 0, 0, 0, 0, 0])
  assert.deepEqual(json.animations![1].extras, { events: [{ name: 'tick', time: 0.25 }] })
})

test('a clip of events alone is written by an export of no node, its length on no node', async () => {
  const beat = animation.clip('beat', 0.5, [], { events: [{ name: 'tick', time: 0.25 }] })
  const { glb, skipped } = await new Scene().exportGlb(undefined, { animations: [beat] })
  const { json } = readGlb(glb)
  assert.deepEqual(told(skipped), [], 'none left out')
  assert.deepEqual(json.animations![0].channels, [{ sampler: 0, target: { path: 'translation' } }])
})

test('a clip of no length writes its tracks’ keys as they are, none held nor cut', async () => {
  const scene = new Scene()
  scene.add(named('hip'))
  const track = animation.vectorTrack('hip.position', [0, 0.5], [0, 0, 0, 1, 0, 0])
  const { glb, skipped } = await scene.exportGlb(undefined, {
    animations: [animation.clip('still', 0, [track])],
  })
  const { json, bin } = readGlb(glb)
  const [keys] = json.animations![0].samplers
  assert.deepEqual(accessorValues(json, bin, keys.input), [0, 0.5])
  assert.deepEqual(accessorValues(json, bin, keys.output), [0, 0, 0, 1, 0, 0])
  assert.deepEqual(told(skipped), [], 'no key cut')
})

test('what glTF or the compiler would refuse is told, never written', async () => {
  const scene = new Scene(),
    hip = named('hip')
  scene.add(hip)
  const t = [0, 1]
  const refused = [
    animation.weightsTrack('hip.morphTargetInfluences', t, []),
    animation.vectorTrack('hip.position', t, [0, 0, 0, 1, 0, 0]),
    animation.vectorTrack('hip.position', t, [0, 0, 0, 2, 0, 0]),
    {
      ...animation.vectorTrack('hip.scale', [0], [1, 1, 1, 1, 1, 1, 1, 1, 1]),
      interpolation: 'cubic' as const,
    },
    animation.vectorTrack('hip.scale', [0, 0], [1, 1, 1, 2, 2, 2]),
    animation.quaternionTrack('hip.quaternion', [-1, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    animation.quaternionTrack('hip.quaternion', [0, NaN], [0, 0, 0, 1, 0, 0, 0, 1]),
  ]
  const events = [
    { name: '', time: 0.1 },
    { name: 'early', time: -0.1 },
    { name: 'never', time: NaN },
    { name: 'shrunk', time: 0.2, duration: -1 },
    { name: 'kept', time: 0.3, duration: 0 },
    // A clip read from JSON may hold `null` for no duration: an instant, as the compiler reads it.
    JSON.parse('{ "name": "unset", "time": 0.4, "duration": null }'),
    // −0 is written 0: the compiler keeps the clip's order at one time.
    { name: 'first', time: 0 },
    { name: 'nought', time: -0 },
  ]
  const clip = animation.clip('bad', 1, refused, { events })
  const { glb, skipped } = await scene.exportGlb(undefined, { animations: [clip] })
  const { json } = readGlb(glb)
  assert.deepEqual(told(skipped), [
    ['bad', 'animation-track', 'hip.morphTargetInfluences'],
    ['bad', 'animation-track', 'hip.position'],
    ['bad', 'animation-track', 'hip.scale'],
    ['bad', 'animation-track', 'hip.quaternion'],
    ...[0, 1, 2, 3].map((at) => ['bad', 'animation-event', `events[${at}]`]),
  ])
  assert.equal(json.animations![0].channels.length, 1, 'the first position track alone')
  assert.deepEqual(json.animations![0].extras, {
    events: [
      { name: 'kept', time: 0.3 },
      { name: 'unset', time: 0.4 },
      { name: 'first', time: 0 },
      { name: 'nought', time: 0 },
    ],
  })
})
