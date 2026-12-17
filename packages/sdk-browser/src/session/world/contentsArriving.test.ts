// What a world tells its session is still on its way to it (`contentsArriving`, `EngineContext.arriving`), which the session's first
// image waits for: the round of its resolution under way when the session first asks, the seat of what landed, then what was handed
// to the session and not taken or refused yet — a terrain whose material's program compiles while the session opened among them
// (#1682) —; never what the scene asks after, so a scene that changes at every frame shows its first image all the same; never a
// model still loading over the network, whose wait the indicator says while the image the scene holds is shown.
// Mutant: the round, the seat or the joins read live rather than as they stood (`seatWanted || running || joining`), red: the scene
// that changes at every frame never shows its first image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { contentsArriving } from './runtimeParts.ts'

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
