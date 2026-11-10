// The placements' words follow the placements touched, not the span between them: two models moving
// at both ends of the roots write their own words, and the GPU holds, word for word, what a whole
// write holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MOBILITY_MOVING, MOBILITY_SHADOWLESS } from '../mobilityBits.ts'
import { rootWordsTwin } from './rootWords.fixture.ts'
import { shadowRootCount } from './shadowRoots.ts'
import { shadowRootBytes } from './rootWords.ts'
import { CAST_STATE_WORDS } from './castChanges.ts'

const ROOTS = 1000,
  /** Pages each placement holds. */
  PAGES = 3

const twin = () => rootWordsTwin(ROOTS, PAGES)

test('the words of a new set of roots are written once, a change writes the placements’ own', () => {
  const { rt, roots, held, sent, upload } = twin(),
    { mobility } = rt.lights
  // The pages the words name are no longer counted: they sized the raster's chunks, gone.
  assert.equal(upload(), true)
  assert.equal(sent(), ROOTS, 'every word once')
  // One placement turned moving at one end, one parked at the other: what an image of the scene
  // changes.
  mobility.move(3, roots[3].world.elements, true)
  ;(roots[ROOTS - 2] as { parked?: boolean }).parked = true
  mobility.touch(ROOTS - 2)
  assert.equal(upload(), true)
  assert.equal(sent(), 2, 'their two words, apart')
  const words = held()
  assert.equal(words[3], MOBILITY_MOVING)
  assert.equal(words[ROOTS - 2], MOBILITY_SHADOWLESS)
  assert.equal(words.filter((word) => word !== 0).length, 2, 'and the change reached nothing else')
  // A still image writes nothing.
  assert.deepEqual([upload(), sent()], [false, 0])
})

test('placements next to each other are written in one run, with the same words', () => {
  const { rt, roots, held, sent, upload, writes, inWords } = twin(),
    { mobility } = rt.lights
  upload()
  sent()
  for (const rank of [10, 11, 12, 500]) mobility.move(rank, roots[rank].world.elements, true)
  upload()
  assert.equal(writes.filter(inWords).length, 2, 'three neighbours in one write, one apart')
  assert.equal(sent(), 4, 'four words')
  const words = held()
  for (const rank of [10, 11, 12, 500]) assert.equal(words[rank], MOBILITY_MOVING, `${rank}`)
  assert.equal(words.filter((word) => word !== 0).length, 4)
})

test('a set of roots grown writes every word again, and keeps the state', () => {
  const { rt, roots, held, sent, upload } = twin(),
    { mobility } = rt.lights
  upload()
  mobility.move(7, roots[7].world.elements, true)
  upload()
  sent()
  roots.push({ world: { elements: new Float64Array(16) }, pages: new Array(PAGES).fill({}) })
  assert.ok(upload())
  assert.equal(mobility.moves(7), true, 'a moving placement stays moving')
  assert.equal(sent(), ROOTS + 1, 'the set is written whole')
  assert.equal(held()[7], MOBILITY_MOVING)
})

// The reference's scene arrays grow by doubling, and a primitive added is uploaded alone into them
// (`FGrowOnlySpanAllocator`, `FScatterUploadBuffer`): a growth past the room makes a buffer twice
// as large, the growths that follow take its room in place — no buffer made, the words of the new
// placements alone written, and the count after the sections, which every program reads them by.
test('roots grown within the room the words hold write the new ones alone into the same buffer, and their count', () => {
  const { rt, roots, held, reach, sent, shape, upload } = twin(),
    { mobility } = rt.lights
  const grow = (by: number) => {
    for (let k = 0; k < by; k++)
      roots.push({ world: { elements: new Float64Array(16) }, pages: new Array(PAGES).fill({}) })
    return upload()
  }
  upload()
  assert.deepEqual(shape(), [ROOTS, ROOTS], 'room for the placements alone at first')
  assert.equal(
    rt.lights.rootWords!.size,
    shadowRootBytes(ROOTS) - ROOTS * CAST_STATE_WORDS * 4,
    'the bytes the funding counts',
  )
  grow(1)
  sent()
  const made = rt.lights.rootWords
  assert.deepEqual(shape(), [ROOTS + 1, 2 * ROOTS], 'past the room: twice as large')
  assert.equal(grow(2), true, 'the count moved: the diff has a change to name')
  assert.equal(rt.lights.rootWords, made, 'within the room: the same buffer')
  assert.equal(sent(), 0, 'two still placements: their words, zero, are the ones the room holds')
  assert.deepEqual(shape(), [ROOTS + 3, 2 * ROOTS])
  mobility.move(ROOTS + 2, new Float64Array(16).fill(1), true)
  roots[ROOTS + 2].deformReach = 3
  upload()
  assert.equal(sent(), 1, 'a new one moved: its word alone')
  assert.equal(held()[ROOTS + 2], MOBILITY_MOVING)
  assert.equal(reach()[ROOTS + 2], 3, 'its reach in its section, at the room’s stride')
  assert.equal(rt.lights.rootWords, made)
  // A root added and not yet sized for is none of the shadows' placements, room or not.
  roots.push({ world: { elements: new Float64Array(16) }, pages: [] })
  assert.equal(shadowRootCount(rt), ROOTS + 3)
})
