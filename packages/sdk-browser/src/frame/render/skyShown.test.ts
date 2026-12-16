// What the sky meshes' faces show (`skyShown.ts`): a face drawn again for anything else hands in the
// same sky and owes the sky light's capture nothing; a sky that moved, on any of its words, does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSkyShown, skyMoved, skyTilesLanded } from './skyShown.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const dome = () => ({
  matrix: { elements: Float64Array.from(IDENTITY_MATRIX4) },
  hidden: false,
  placement: undefined as
    { rows: { matrices: Float32Array; live: Uint8Array }; index: number } | undefined,
  surface: {
    baseColor: [1, 1, 1],
    emissive: [0, 0, 0],
    map: { version: 3, sampling: 0, placement: 0 } as
      { version: number; sampling: number; placement: number } | undefined,
    emissiveMap: undefined as { version: number; sampling: number; placement: number } | undefined,
  },
})
type Dome = ReturnType<typeof dome>
const read = (
  shown: ReturnType<typeof createSkyShown>,
  items: readonly Dome[],
  placed = '0,0,0',
  landed = 7,
) => skyMoved(shown, items as never, placed, landed)

test('the first read moves; the same sky read again does not', () => {
  const shown = createSkyShown(),
    items = [dome()]
  assert.equal(read(shown, items), true)
  assert.equal(read(shown, items), false)
  assert.equal(read(shown, items), false)
})

test('each word of a sky surface moves it: its pose, hidden, colour and picture', () => {
  const shown = createSkyShown(),
    items = [dome(), dome()]
  read(shown, items)
  const writes: [string, () => void][] = [
    ['pose', () => (items[1]!.matrix.elements[12] = 5)],
    ['hidden', () => (items[0]!.hidden = true)],
    ['colour', () => (items[1]!.surface.baseColor[2] = 0.5)],
    ['glow', () => (items[1]!.surface.emissive[0] = 2)],
    ['picture', () => (items[0]!.surface.map!.version = 4)],
    ['sampling', () => (items[0]!.surface.map!.sampling = 1)],
    ['placement', () => (items[0]!.surface.map!.placement = 1)],
    [
      'glow picture',
      () => (items[1]!.surface.emissiveMap = { version: 0, sampling: 0, placement: 0 }),
    ],
    ['no picture', () => (items[0]!.surface.map = undefined)],
  ]
  for (const [name, write] of writes) {
    write()
    assert.equal(read(shown, items), true, name)
    assert.equal(read(shown, items), false, `${name}, read again`)
  }
})

test('the plan written again holds the same sky; one more surface, or another place, moves it', () => {
  const shown = createSkyShown(),
    items = [dome()]
  read(shown, items)
  assert.equal(read(shown, [...items]), false, 'the same surfaces in a list made again')
  assert.equal(read(shown, items, '0,1,0'), true, 'the light moved')
  assert.equal(read(shown, [...items, dome()], '0,1,0'), true, 'one more, its words grown')
  assert.equal(read(shown, items, '0,1,0'), true, 'one less')
})

test('what landed in the pools moves it: a picture’s finer tiles are drawn by none of its words', () => {
  const shown = createSkyShown(),
    items = [dome()]
  read(shown, items, '0,0,0', 7)
  assert.equal(read(shown, items, '0,0,0', 7), false)
  assert.equal(read(shown, items, '0,0,0', 8), true)
  assert.equal(read(shown, items, '0,0,0', 8), false)
})

// A row a parent composes is written the first time one of its views is read since the parent moved (`composeReaders.ts`): the buffer itself holds an old pose.
test('a surface a row places is posed through the view on its row, and parked by its row', () => {
  const shown = createSkyShown(),
    item = dome(),
    rows = { matrices: new Float32Array(32), live: new Uint8Array([1, 1]) }
  const view = rows.matrices.subarray(16, 32)
  let reads = 0
  item.placement = { rows, index: 1 }
  item.matrix = {
    get elements() {
      reads++
      return view
    },
  } as unknown as typeof item.matrix
  read(shown, [item])
  assert.ok(reads > 0, 'through its view')
  rows.matrices[16 + 12] = 3
  assert.equal(read(shown, [item]), true, 'its row moved')
  rows.matrices[12] = 3
  assert.equal(read(shown, [item]), false, 'another row')
  rows.live[1] = 0
  assert.equal(read(shown, [item]), true, 'its row parked')
})

test('the tiles landed of a sky picture count, those of any other do not, read when the resources moved', () => {
  const map = { version: 1, sampling: 0, placement: 0 },
    other = { version: 1, sampling: 0, placement: 0 }
  const item = { ...dome(), surface: { ...dome().surface, map } }
  const entries = [
    { texture: other, landed: 5 },
    { texture: map, landed: 2 },
  ]
  const revisions = { resources: 1 }
  const rt = {
    run: { gate: { revisions } },
    vis: { textures: { color: { textures: entries } } },
  } as never
  const shown = createSkyShown()
  assert.equal(skyTilesLanded(rt, shown, [item] as never), 2)
  entries[1]!.landed = 3
  assert.equal(skyTilesLanded(rt, shown, [item] as never), 2, 'the resources did not move')
  revisions.resources = 2
  assert.equal(skyTilesLanded(rt, shown, [item] as never), 3)
  entries[0]!.landed = 9
  revisions.resources = 3
  assert.equal(skyTilesLanded(rt, shown, [item] as never), 3, 'another picture’s tiles')
})
