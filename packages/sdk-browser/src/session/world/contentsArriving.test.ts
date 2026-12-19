// What a world tells its session is still on its way to it (`contentsArriving`, `EngineContext.arriving`), which the session's first
// image waits for: the round of its resolution under way when the session first asks, the seat of what landed, then what was handed
// to the session and not taken or refused yet — a terrain whose material's program compiles while the session opened among them
// (#1682) —; never what the scene asks after, so a scene that changes at every frame shows its first image all the same; never a
// model still loading over the network, whose wait the indicator says while the image the scene holds is shown.
// Mutant: the round, the seat or the joins read live rather than as they stood (`seatWanted || running || joining`), red: the scene
// that changes at every frame never shows its first image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { contentsArriving, worldArriving } from './runtimeParts.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { veilHoldsBox, VIEW_CONE_HALF_ANGLE } from '../../geometry/streaming/viewBand.ts'

type Parts = Parameters<typeof contentsArriving>[0]

/** A flight handed to the session, settled by `land`. */
function flight() {
  let land!: () => void
  const done = new Promise<void>((resolve) => (land = resolve))
  return { done, land }
}

/** A world's parts as `contentsArriving` reads them, nothing on its way: `world` moves them as its scene would. */
function worldOf() {
  const world = {
    state: { seatWanted: false, rounds: 0, seats: 0 },
    resolves: { running: null as Promise<void> | null },
    flights: new Set<Promise<void>>(),
    reading: false,
    contents: {
      get joining() {
        return world.flights.size ? Promise.all(world.flights) : undefined
      },
    },
    inputs: { flying: () => assert.fail('a model loading is not read') },
  }
  return { world, parts: world as unknown as Parts }
}

/** The promise callbacks run: what a flight's landing settles. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

test('a world with nothing on its way lets its session show its first image at once', () => {
  const { parts } = worldOf()
  assert.equal(contentsArriving(parts)(), false)
})

test('a terrain made while the session opened holds its first image through its cut, its seat and its join', async () => {
  const { world, parts } = worldOf()
  world.resolves.running = Promise.resolve() // its mesh is being cut
  const arriving = contentsArriving(parts)
  assert.equal(arriving(), true, 'its cut under way')
  // The round ends: it landed, its seat is asked.
  world.state.rounds++
  world.state.seatWanted = true
  world.resolves.running = null
  assert.equal(arriving(), true, 'landed, not seated')
  // Seated: its batch is handed to the session, whose classes compile.
  const join = flight()
  world.flights.add(join.done)
  world.state.seatWanted = false
  world.state.seats++
  assert.equal(arriving(), true, 'its join flies')
  await turn()
  assert.equal(arriving(), true, 'its classes still compile')
  join.land()
  world.flights.delete(join.done)
  await turn()
  assert.equal(arriving(), false, 'joined: its first image shows it')
})

test('a scene that changes at every frame shows its first image once what was on its way when it asked has joined', async () => {
  const { world, parts } = worldOf()
  // A page writing a mesh's geometry each frame: its resolution never runs dry, a seat is always
  // asked, a join always flies.
  world.resolves.running = Promise.resolve()
  world.state.seatWanted = true
  let join = flight()
  world.flights.add(join.done)
  const arriving = contentsArriving(parts)
  const said: boolean[] = []
  for (let frame = 0; frame < 8; frame++) {
    said.push(arriving())
    // The frame's apply seats what landed, handing a new join; the old one lands; a round ends and
    // the page's write asks the next.
    world.state.seats++
    world.flights.delete(join.done)
    join.land()
    join = flight()
    world.flights.add(join.done)
    world.state.rounds++
    world.state.seatWanted = true
    await turn()
  }
  assert.equal(
    world.resolves.running !== null && world.state.seatWanted && world.flights.size > 0,
    true,
  )
  assert.equal(said.at(-1), false, `shown though the scene still changes: ${said}`)
  assert.equal(said.indexOf(false) <= 3, true, `held a round, a seat and a join at most: ${said}`)
})

test('a resolution pass that ends by a throw, its round uncounted, holds the first image no longer', () => {
  const { world, parts } = worldOf()
  world.resolves.running = Promise.resolve()
  const arriving = contentsArriving(parts)
  assert.equal(arriving(), true)
  world.resolves.running = null
  assert.equal(arriving(), false)
})

/** A mesh as `meshWorldBox` reads it: a 2 m box at `(x, 0, z)`, its world matrix a translation. */
function meshAt(x: number, z: number) {
  const box = { min: { x: -1, y: -1, z: -1 }, max: { x: 1, y: 1, z: 1 } }
  const elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1]
  return { geometry: { boundingBox: box }, matrixWorld: { elements }, updateWorldMatrix() {} }
}

test('the round holds the first image only for the meshes it still reads in the view band 1, or of no box known', () => {
  const { world, parts } = worldOf()
  const reading = new Set<object>()
  Object.defineProperty(world.contents, 'reading', {
    get: () => (world.reading ? reading : undefined),
  })
  world.resolves.running = Promise.resolve()
  const arriving = contentsArriving(parts)
  // Band 1: a box ahead along −Z.
  const ahead = (box: ArrayLike<number>) => box[2] < 0
  assert.equal(arriving(ahead), true, 'its read not begun: nothing listed, everything holds')
  world.reading = true
  reading.add(meshAt(0, 20))
  assert.equal(arriving(ahead), false, 'a mesh behind lands after the first image')
  assert.equal(arriving(), true, 'with no view test, every mesh read holds')
  reading.add(meshAt(0, -20))
  assert.equal(arriving(ahead), true, 'a mesh ahead holds it')
  reading.clear()
  reading.add({
    geometry: { boundingBox: { min: { x: 1, y: 1, z: 1 }, max: { x: 0, y: 0, z: 0 } } },
  })
  assert.equal(arriving(ahead), true, 'a mesh of no box known holds it')
})

// The world weighs the stand-in its cuts show (`worldArriving`, `cuts.standIn`): a large mesh ahead,
// past the distance its coarse version strays by a pixel, holds no first image once that coarse
// version is shown; bare, it holds it.
// Mutant: `openSession` hands `contentsArriving(parts)`, no stand-in, red.
test('a large mesh far ahead, its stand-in shown, holds no first image; bare, it holds it', () => {
  const far = new Mesh(box(), new Material('meshStandard'))
  far.position.set(0, 0, -300)
  far.updateMatrixWorld(true)
  const view = {
    eye: [0, 0, 0],
    axis: [0, 0, -1],
    cone: VIEW_CONE_HALF_ANGLE,
    pixelsPerRadian: 1000,
  }
  const holds = (b: ArrayLike<number>, standIn?: number) => veilHoldsBox(view, b, standIn)
  const shown = { error: 0.01 as number | undefined }
  const world = {
    state: { seatWanted: false, rounds: 0, seats: 0 },
    resolves: { running: new Promise<void>(() => {}) },
    contents: {
      reading: new Set([far]),
      joining: undefined,
      cuts: { standIn: (mesh: Mesh) => (mesh === far ? shown.error : undefined) },
    },
  } as unknown as Parameters<typeof worldArriving>[0]
  assert.equal(worldArriving(world)(holds), false, 'its stand-in shown: the veil lifts')
  shown.error = undefined
  assert.equal(worldArriving(world)(holds), true, 'bare: it holds the veil')
})
