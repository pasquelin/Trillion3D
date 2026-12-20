// What a world tells its session is still on its way to it (`contentsArriving`, `EngineContext.arriving`), which the session's first
// image waits for: the round of its resolution under way when the session first asks, the seat of what landed, then what was handed
// to the session and not taken or refused yet — a terrain whose material's program compiles while the session opened among them
// (#1682) —, and the band-1 meshes its pass asks as it runs, a bounded count of rounds (#1677); never more, so a scene that
// changes at every frame shows its first image all the same; never a model still loading over the network, whose wait the
// indicator says while the image the scene holds is shown.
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

/** A world whose resolution runs, its read and the meshes asked for its next round listed: `read` the
 *  round under way's, `asked` what waits for the next. */
function resolvingWorld() {
  const { world, parts } = worldOf()
  const lists = { read: new Set<object>(), asked: new Set<object>() }
  Object.defineProperty(world.contents, 'reading', { get: () => lists.read })
  Object.defineProperty(world.contents, 'toRead', { get: () => lists.asked })
  world.resolves.running = Promise.resolve()
  return { world, parts, lists }
}
/** Band 1: a box ahead along −Z. */
const aheadOnly = (box: ArrayLike<number>) => box[2] < 0

// a-meadow-in-the-wind (#1677): the round under way when the session first asked read 9 meshes
// behind; the terrain's ~1800, asked as it ran, were read by the next round of the same pass, and
// the first image showed with 604 of band 1 still unread.
// Mutant: the round step reads the round under way at the first ask alone, red.
test('band-1 meshes asked while the first round runs hold the first image through the next round', () => {
  const { world, parts, lists } = resolvingWorld()
  const arriving = contentsArriving(parts)
  lists.read.add(meshAt(0, 20))
  lists.asked.add(meshAt(0, -20))
  assert.equal(arriving(aheadOnly), true, 'a mesh ahead waits for the next round')
  // The round ends; the next one reads what was asked.
  world.state.rounds++
  lists.read = lists.asked
  lists.asked = new Set()
  assert.equal(arriving(aheadOnly), true, 'the mesh ahead is still read')
  lists.read.clear()
  assert.equal(arriving(aheadOnly), false, 'it landed: nothing ahead is on its way')
})

test('meshes asked behind or far out of band 1 hold no first image past the first round', () => {
  const { world, parts, lists } = resolvingWorld()
  const arriving = contentsArriving(parts)
  lists.read.add(meshAt(0, -20))
  lists.asked.add(meshAt(0, 20))
  assert.equal(arriving(aheadOnly), true, 'the first round reads a mesh ahead')
  lists.read.clear()
  assert.equal(arriving(aheadOnly), false, 'only a mesh behind is asked')
  world.state.rounds++
  lists.read = lists.asked
  assert.equal(arriving(aheadOnly), false, 'the next round reads only meshes behind')
})

test('a mesh ahead read again at each round holds the first image one later round at most', () => {
  const { world, parts, lists } = resolvingWorld()
  const written = meshAt(0, -20)
  const arriving = contentsArriving(parts)
  const said: boolean[] = []
  for (let frame = 0; frame < 6; frame++) {
    world.state.rounds++
    lists.read = new Set([written])
    lists.asked = new Set([written])
    said.push(arriving(aheadOnly))
  }
  assert.equal(said.indexOf(false) >= 0 && said.indexOf(false) <= 2, true, `${said}`)
  assert.equal(said.at(-1), false, `${said}`)
})

test('new meshes ahead at every round hold the first image a bounded count of rounds', () => {
  const { world, parts, lists } = resolvingWorld()
  const arriving = contentsArriving(parts)
  const said: boolean[] = []
  for (let frame = 0; frame < 12; frame++) {
    world.state.rounds++
    lists.read = new Set([meshAt(0, -20 - frame)])
    lists.asked = new Set([meshAt(0, -40 - frame)])
    said.push(arriving(aheadOnly))
  }
  assert.equal(said.at(-1), false, `the cap lifts it: ${said}`)
})

// The veil and the mist ask the world several times a frame, each with its own test: a mesh was
// marked as read only where a test walked it, and a hold by a later round took the seat and the join
// marks anew at each call, so the veil's answer hung on what else asked before it (#1677). Mutants,
// each red: a round's meshes marked only where a test walks them (`fresh` marking); the marks taken
// anew at each call a later round holds.
test('the answers to the veil are the same whatever other tests ask the world each frame', () => {
  const said = (probes: ((box: ArrayLike<number>) => boolean)[]) => {
    const { world, parts, lists } = resolvingWorld()
    const arriving = contentsArriving(parts)
    const [first, second, third] = [meshAt(0, -20), meshAt(0, -30), meshAt(0, -40)]
    const frames = [[first], [first, second], [second, third], [third], []]
    return frames.map((read, frame) => {
      world.state.rounds = frame
      world.state.seatWanted = frame % 2 === 0
      if (frame % 2 === 0) world.state.seats++
      lists.read = new Set(read)
      for (const probe of probes) arriving(probe)
      return arriving(aheadOnly)
    })
  }
  const alone = said([])
  assert.deepEqual(said([() => false, () => true]), alone, `alone: ${alone}`)
  assert.deepEqual(said([() => false, () => true, () => false]), alone)
})

// The marks of the lists were kept by each list's identity and size, and the next round's list is
// changed in place: a mesh behind gone and one ahead added in one round kept its size, and the mesh
// ahead held nothing (#1677). The world moves `listed` at each change of its lists. Mutant, red: the
// marks kept by the lists' identity and size.
test('a list changed in place, its size kept, is read again', () => {
  const { world, parts, lists } = resolvingWorld()
  let listed = 0
  Object.defineProperty(world.contents, 'listed', { get: () => listed })
  const behind = meshAt(0, 30)
  lists.read.add(behind)
  lists.asked.add(behind) // written again: asked for the next round
  const arriving = contentsArriving(parts)
  world.state.rounds = 1 // a later round of the pass
  assert.equal(arriving(aheadOnly), false, 'only a mesh behind, read already, is asked')
  lists.asked.delete(behind)
  lists.asked.add(meshAt(0, -20))
  listed += 2
  assert.equal(arriving(aheadOnly), true, 'a mesh ahead asked in its place holds')
})

// a-meadow-in-the-wind (#1677): a later round read 900 meshes new to the pass, all behind the
// camera, and their seat and joins held the first image up to `LATER_ROUNDS_HELD` rounds, though no
// view test kept one. Only a mesh a test keeps waits for its seat and joins. Mutant, red: the marks
// let go for any mesh new to the pass (`news()` alone).
test('new meshes a later round reads behind the view hold no first image, nor their seat', async () => {
  const { world, parts, lists } = resolvingWorld()
  const arriving = contentsArriving(parts)
  lists.read.add(meshAt(0, 20))
  assert.equal(arriving(aheadOnly), false, 'the round under way reads a mesh behind alone')
  // A later round reads the meadow behind; what landed is seated and joins the session meanwhile.
  world.state.rounds = 1
  lists.read = new Set(Array.from({ length: 900 }, (_, at) => meshAt(at % 30, 20 + at)))
  world.state.seatWanted = true
  const join = flight()
  world.flights.add(join.done)
  assert.equal(arriving(aheadOnly), false, 'nothing a view test keeps is on its way')
  assert.equal(arriving(), true, 'with no view test, the meadow holds')
  // A mesh ahead read by that round, then landed: its seat and its join hold the image.
  const ahead = meshAt(0, -20)
  lists.read.add(ahead)
  assert.equal(arriving(aheadOnly), true, 'read ahead')
  lists.read.delete(ahead)
  assert.equal(arriving(aheadOnly), true, 'landed ahead, not seated')
  world.state.seatWanted = false
  world.state.seats++
  assert.equal(arriving(aheadOnly), true, 'seated, its join flies')
  world.flights.delete(join.done)
  join.land()
  await turn()
  assert.equal(arriving(aheadOnly), false, 'joined')
})

// A mesh ahead asked for the next round was read and landed between two calls, seen in no list
// read by a call: it never waited for its seat, and the first image lifted without it (#1677).
// Mutant, red: a mesh only asked never filed among the later round's meshes.
test('a mesh asked ahead, read and landed between two calls, holds the first image till seated', () => {
  const { world, parts, lists } = resolvingWorld()
  const arriving = contentsArriving(parts)
  world.state.rounds = 1 // the round under way at the first ask is past: nothing on its way
  assert.equal(arriving(aheadOnly), false, 'nothing ahead on its way')
  lists.asked.add(meshAt(0, -20))
  assert.equal(arriving(aheadOnly), true, 'a mesh ahead asked for the next round')
  // The next round reads it and it lands, in one task: its seat is asked.
  world.state.rounds = 2
  lists.asked = new Set()
  world.state.seatWanted = true
  assert.equal(arriving(aheadOnly), true, 'landed ahead, not seated')
  world.state.seatWanted = false
  world.state.seats++
  assert.equal(arriving(aheadOnly), false, 'seated')
})
