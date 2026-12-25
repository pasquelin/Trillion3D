// The band-1 meshes a world's resolution reads round after round (`contentsArriving`), which hold
// the session's first image a bounded count of rounds: those asked while the first round runs, read
// again, new at every round, behind the view, or asked and landed between two calls (#1677).
import test from 'node:test'
import assert from 'node:assert/strict'
import { contentsArriving } from './contentsArriving.ts'
import { aheadOnly, flight, meshAt, resolvingWorld, turn } from './contentsArriving.fixture.ts'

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

// The rest of a view may load at any moment of a join, and the session asks for the first time then (#1745): water added once the
// session drew was in no image first shown. Mutants: `nextSeat` without the seat asked, the joins in flight unread; each red.
test('a first ask made at any step of a mesh’s way to the session holds the first image', () => {
  const water = meshAt(0, -10)
  type World = ReturnType<typeof resolvingWorld>
  const steps: Record<string, (world: World) => void> = {
    'asked for the next round': ({ lists }) => lists.asked.add(water),
    'read by the round': ({ lists }) => lists.read.add(water),
    'landed, its seat asked': ({ world }) => void (world.state.seatWanted = true),
    'landed, the pass over': ({ world }) => {
      Object.assign(world.state, { seatWanted: true, rounds: 2 })
      world.resolves.running = null
    },
    'seated, its join in flight': ({ world }) => {
      Object.assign(world.state, { seats: 3, rounds: 2 })
      world.resolves.running = null
      world.flights.add(flight().done)
    },
  }
  for (const [step, take] of Object.entries(steps)) {
    const made = resolvingWorld()
    Object.assign(made.world.state, { rounds: 1, seats: 2 })
    take(made)
    assert.equal(contentsArriving(made.parts)(aheadOnly), true, step)
  }
})
