// A terrain's collision: each held component a hidden static height field body of its samples, its
// quads of their dominant layer's material, its holes of none; a write sends the region it moved.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import {
  ADD_WORDS,
  BODY_INDEX,
  HEIGHT_FIELD_WRITTEN,
  SHAPE,
  CommandWriter,
} from '../../../../sdk-core/src/physics/kit.fixture.ts'
import { HEIGHT_FIELD_HOLE, OP } from '../../../../sdk-core/src/physics/engine.ts'
import { fakePhysicsWorld } from '../../physics/kit.fixture.ts'
import type { PhysicsHeightField, PhysicsHost } from '../../../../sdk-core/src/physics/index.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { createPendingFields, createSessionHost } from '../../physics/session/kit.fixture.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { hills } from './terrain.fixture.ts'
import type { TerrainOptions } from './terrain.ts'

const grass = { name: 'grass', friction: 0.9 },
  rock = { name: 'rock', friction: 0.4, restitution: 0.3 },
  dirt = { name: 'dirt', friction: 0.6 }
const grid = { components: [2, 2] as [number, number], grain: 16 as const, quad: 2 }
const heights = Float32Array.from({ length: 33 * 33 }, (_, k) => hills(k % 33, Math.floor(k / 33)))
const options: TerrainOptions = {
  ...grid,
  heights,
  layers: [
    { name: 'grass', physicalMaterial: grass },
    { name: 'sand' },
    { name: 'rock', physicalMaterial: rock },
  ],
  physicalMaterial: dirt,
}

/** A terrain of `options` with every component held, and the regions each collider sent. */
function heldTerrain(more: Partial<TerrainOptions> = {}) {
  const bare = bareTerrain({ ...options, ...more })
  bare.frame([16, 50, 16])
  const sent: [string, string, unknown][] = []
  const host = (name: string) =>
    ({
      heightField: (_: unknown, what: string, region: unknown) => sent.push([name, what, region]),
    }) as unknown as PhysicsHost
  for (const held of bare.state.held)
    if (held?.collider) held.collider.physics!._host = host(held.collider.name)
  return { ...bare, sent }
}

const colliderOf = (state: ReturnType<typeof bareTerrain>['state'], x: number, z: number) =>
  state.held[z * 2 + x]!.collider!
const fieldOf = (collider: Mesh) => collider.physics!.shape as PhysicsHeightField

test('each held component is a hidden static height field of its samples, at its corner', () => {
  const { terrain, state } = heldTerrain()
  for (const held of state.held) {
    const collider = held!.collider!
    assert.ok(collider.parent === terrain, 'under the terrain')
    assert.equal(collider.visible, false)
    assert.equal(collider.physics!.type, 'static')
    assert.deepEqual(collider.position.toArray(), [held!.x * 32, 0, held!.z * 32])
    const field = fieldOf(collider)
    assert.deepEqual([field.type, field.sampleCount, field.quad], ['heightField', 17, 2])
    for (const [i, j] of [
      [0, 0],
      [16, 0],
      [5, 9],
      [16, 16],
    ])
      assert.equal(
        field.heights[j * 17 + i],
        heights[(held!.z * 16 + j) * 33 + held!.x * 16 + i],
        `${held!.x},${held!.z} sample ${i},${j}`,
      )
    assert.deepEqual(
      field.materials,
      [
        { friction: 0.6, restitution: undefined, rubber: undefined, print: undefined },
        { friction: 0.9, restitution: undefined, rubber: undefined, print: undefined },
        { friction: 0.6, restitution: undefined, rubber: undefined, print: undefined },
        { friction: 0.4, restitution: 0.3, rubber: undefined, print: undefined },
      ],
      "the terrain's own, then each layer's, the terrain's where it names none, with what a tyre leaves on each",
    )
    assert.ok(
      (field.quadMaterials as Uint8Array).every((rank) => rank === 0),
      'unpainted: the terrain’s',
    )
  }
  assert.equal(heldTerrain({ collision: false }).state.held.filter((h) => h?.collider).length, 0)
})

test('a write of heights moves the colliders over it, the region each holds sent alone', () => {
  const { terrain, state, sent } = heldTerrain()
  // Samples 14..17 along x and 3..4 along z: the last three of component 0,0, the first two of 1,0.
  terrain.writeHeights({ x: 14, z: 3, width: 4, depth: 2 }, [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(sent, [
    ['terrain collision 0,0', 'heights', { x: 14, z: 3, width: 3, depth: 2 }],
    ['terrain collision 1,0', 'heights', { x: 0, z: 3, width: 2, depth: 2 }],
  ])
  const left = fieldOf(colliderOf(state, 0, 0)).heights,
    right = fieldOf(colliderOf(state, 1, 0)).heights
  assert.deepEqual([left[3 * 17 + 14], left[3 * 17 + 16], left[4 * 17 + 16]], [1, 3, 7])
  assert.deepEqual([right[3 * 17], right[3 * 17 + 1], right[4 * 17 + 1]], [3, 4, 8])
  assert.equal(left[5 * 17 + 14], Math.fround(heights[5 * 33 + 14]), 'a sample outside kept')
})

test('a hole makes its quads of no material; filled, of their layer again', () => {
  const { terrain, state, sent } = heldTerrain()
  terrain.writeHoles({ x: 15, z: 15, width: 2, depth: 2 }, [1, 1, 1, 0])
  assert.deepEqual(sent, [
    ['terrain collision 0,0', 'materials', { x: 15, z: 15, width: 1, depth: 1 }],
    ['terrain collision 1,0', 'materials', { x: 0, z: 15, width: 1, depth: 1 }],
    ['terrain collision 0,1', 'materials', { x: 15, z: 0, width: 1, depth: 1 }],
    ['terrain collision 1,1', 'materials', { x: 0, z: 0, width: 1, depth: 1 }],
  ])
  const ranks = (x: number, z: number, i: number, j: number) =>
    fieldOf(colliderOf(state, x, z)).quadMaterials![j * 16 + i]
  assert.deepEqual(
    [ranks(0, 0, 15, 15), ranks(1, 0, 0, 15), ranks(0, 1, 15, 0), ranks(1, 1, 0, 0)],
    [HEIGHT_FIELD_HOLE, HEIGHT_FIELD_HOLE, HEIGHT_FIELD_HOLE, 0],
  )
  terrain.writeHoles({ x: 15, z: 15, width: 1, depth: 1 }, [0])
  assert.equal(ranks(0, 0, 15, 15), 0)
})

test('painted weights give the quads about them their dominant layer, alone sent', () => {
  const { terrain, state, sent } = heldTerrain()
  terrain.writeWeights(2, { x: 4, z: 4, width: 2, depth: 2 }, [1, 1, 1, 1])
  // A sample weighs in the four quads about it: quads 3..5 along x and z.
  assert.deepEqual(sent, [
    ['terrain collision 0,0', 'materials', { x: 3, z: 3, width: 3, depth: 3 }],
  ])
  const ranks = fieldOf(colliderOf(state, 0, 0)).quadMaterials!
  assert.equal(ranks[4 * 16 + 4], 3, 'rock, the third layer, dominates where it is painted whole')
  assert.equal(ranks[2 * 16 + 2], 0, 'a quad away, unpainted')
  terrain.writeWeights(0, { x: 0, z: 16, width: 2, depth: 1 }, [1, 1])
  assert.deepEqual(
    sent.slice(1).map(([name]) => name),
    ['terrain collision 0,0', 'terrain collision 0,1'],
  )
})

test('a quad weighs its four corners: the layer of most weight over them dominates it', () => {
  const { terrain, state } = heldTerrain()
  terrain.writeWeights(0, { x: 4, z: 10, width: 2, depth: 1 }, [1, 1])
  terrain.writeWeights(1, { x: 4, z: 9, width: 2, depth: 1 }, [0.9, 0.9])
  const ranks = fieldOf(colliderOf(state, 0, 0)).quadMaterials!
  assert.equal(ranks[9 * 16 + 4], 1, "grass's two corners of 255 over sand's two of 230")
  assert.equal(ranks[8 * 16 + 4], 2, 'a row below, sand alone')
  assert.equal(ranks[10 * 16 + 4], 1, 'a row above, grass alone')
})

test('a physical material changed makes the colliders again, their samples kept', () => {
  const { terrain, state } = heldTerrain()
  const before = colliderOf(state, 1, 1).physics!,
    heightsBefore = fieldOf(colliderOf(state, 1, 1)).heights
  terrain.setComponentPhysicalMaterial(1, 1, { name: 'ice', friction: 0.05, rubber: 0.15 })
  const after = colliderOf(state, 1, 1).physics!
  assert.ok(after !== before, 'a new body: its materials are made with it')
  assert.ok(fieldOf(colliderOf(state, 1, 1)).heights === heightsBefore, 'its heights kept')
  const ice = { friction: 0.05, restitution: undefined, rubber: 0.15, print: undefined }
  assert.deepEqual(
    fieldOf(colliderOf(state, 1, 1)).materials![0],
    ice,
    'the rubber a tyre leaves too',
  )
  assert.deepEqual(fieldOf(colliderOf(state, 1, 1)).materials![2], ice)
  assert.equal(fieldOf(colliderOf(state, 0, 0)).materials![0].friction, 0.6, 'another kept')
  const worn = new Material('meshStandard')
  terrain.material = worn
  assert.ok(colliderOf(state, 0, 0).material === worn, 'its matter the material the terrain wears')
  terrain.physicalMaterial = { name: 'mud', friction: 1.2 }
  assert.equal(fieldOf(colliderOf(state, 0, 0)).materials![0].friction, 1.2)
  assert.equal(fieldOf(colliderOf(state, 1, 1)).materials![0].friction, 0.05, 'its own kept')
})

test('a component let go takes its collider with it; loaded again, a new one', () => {
  const { terrain, state, frame } = heldTerrain()
  const collider = colliderOf(state, 1, 0)
  terrain.setComponent(1, 0, false)
  assert.ok(collider.parent === null, 'it left')
  terrain.setComponent(1, 0, true)
  frame([16, 50, 16])
  assert.ok(colliderOf(state, 1, 0) !== collider, 'a new one')
  assert.ok(colliderOf(state, 1, 0).parent === terrain, 'under the terrain')
})

/** A writer, the session's host over it and the regions it keeps (`fields`), and the frames it
 *  asked for. */
function sessionHost() {
  const writer = new CommandWriter(),
    fields = createPendingFields(),
    asked = { frames: 0 }
  const host = createSessionHost(
    writer,
    () => [],
    () => {},
    () => asked.frames++,
    {} as never,
    fields,
  )
  return { writer, fields, host, asked }
}

test("the session sends a written region from the body's field, and asks a frame", () => {
  const { writer, fields, host, asked } = sessionHost()
  const { state } = heldTerrain()
  const body = colliderOf(state, 0, 0).physics!
  body._host = host
  body._index = 5
  body.writeHeightField('heights', { x: 2, z: 1, width: 1, depth: 1 })
  assert.equal(writer.length, 0, 'kept for the frame')
  fields.write(writer)
  const words = writer.take()
  assert.deepEqual([...words.subarray(0, 7)], [32, 5, 0, 2, 1, 1, 1])
  assert.equal(new Float32Array(words.buffer)[7], Math.fround(heights[1 * 33 + 2]))
  const ranks = (body.shape as PhysicsHeightField).quadMaterials as Uint8Array
  ranks[3 * 16 + 2] = HEIGHT_FIELD_HOLE
  body.writeHeightField('materials', { x: 2, z: 3, width: 1, depth: 1 })
  fields.write(writer)
  assert.deepEqual([...writer.take()], [32, 5, 1, 2, 3, 1, 1, HEIGHT_FIELD_HOLE])
  assert.equal(asked.frames, 2)
})

test('a terrain painted in many pieces in one frame sends each collider once, the least region over them', () => {
  const { writer, fields, host } = sessionHost()
  const { terrain, state } = heldTerrain()
  state.held.forEach((held, slot) =>
    Object.assign(held!.collider!.physics!, { _host: host, _index: slot }),
  )
  // Every layer painted in bands of four rows, as a page paints a large terrain.
  for (let layer = 0; layer < 3; layer++)
    for (let z = 0; z < 33; z += 4) {
      const depth = Math.min(4, 33 - z)
      terrain.writeWeights(
        layer,
        { x: 0, z, width: 33, depth },
        new Float32Array(33 * depth).fill(1),
      )
    }
  assert.equal(writer.length, 0, 'nothing sent before the frame')
  fields.write(writer)
  const words = writer.take(),
    sent: number[][] = []
  for (let p = 0; p < words.length; p += 7 + words[p + 5] * words[p + 6]) {
    assert.equal(words[p], OP.heightFieldWrite)
    sent.push([...words.subarray(p + 1, p + 7)])
  }
  const whole = [HEIGHT_FIELD_WRITTEN.materials, 0, 0, 16, 16]
  assert.deepEqual(
    sent,
    [0, 1, 2, 3].map((slot) => [slot, ...whole]),
    'one write a collider, its quads all',
  )
  fields.write(writer)
  assert.equal(writer.length, 0, 'sent once')
})

test('in a world, each held component adds a height field body, and a write reaches it', async () => {
  const { scene, physics, worker, restore } = await fakePhysicsWorld()
  try {
    const { terrain, frame } = bareTerrain(options)
    scene.add(terrain)
    frame([16, 50, 16])
    physics.time(1 / 60)
    physics.frame()
    const words = worker.words.at(-1)!,
      fields: number[] = []
    for (let p = 0; p + ADD_WORDS < words.length; p++)
      if (
        words[p] === OP.add &&
        words[p + 4] === SHAPE.heightField &&
        words[p + 24] === 2 + 2 * 4 + 17 * 17 + 16 * 16
      )
        fields.push(words[p + 1] & BODY_INDEX)
    assert.equal(fields.length, 4, 'one body a held component')
    terrain.writeHeights({ x: 20, z: 20, width: 1, depth: 1 }, [9])
    physics.time(1 / 60)
    physics.frame()
    const sent = [...worker.words.at(-1)!]
    const at = sent.findIndex(
      (word, p) => word === OP.heightFieldWrite && sent[p + 2] === HEIGHT_FIELD_WRITTEN.heights,
    )
    assert.ok(at >= 0, 'the write was sent')
    assert.ok(fields.includes(sent[at + 1]), "to a terrain's body")
    assert.deepEqual(sent.slice(at + 3, at + 7), [4, 4, 1, 1], "component 1,1's sample 4,4")
  } finally {
    physics.dispose()
    restore()
  }
})
