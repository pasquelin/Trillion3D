import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createCellBoxes } from './boxes.ts'
import { createCellIndex } from './cellIndex.ts'
import { sourcesDistance } from './reach.ts'
import { createPartitionCells } from './cells.ts'
import { opened } from './cells.fixture.ts'
import { grid } from './cellGrid.fixture.ts'
import { openAll, paged, walked } from './paged.fixture.ts'
import { placedMesh, type RowLink } from './rows.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'

test("a frame's cell work is the same on a world sixteen times as large", () => {
  // The same camera, 25 m from the corner cell of both worlds: 8 × 8 cells, then 32 × 32, in
  // region pages of four.
  const eye = [45, 0.5, 45]
  const walk = (side: number) => {
    const { index, found, tested } = walked(grid(side).cells, eye, 25)
    return { tested, found: found.length, opened: index.stats() }
  }
  const small = walk(8),
    large = walk(32)
  assert.equal(large.found, small.found, 'the same cells within reach')
  assert.equal(large.tested.cells, small.tested.cells, 'the same cells tested')
  // The pages met grow by the levels the larger world adds, never by its cells; the index holds
  // the region pages the camera reached, the same in both.
  assert.ok(large.tested.pages <= small.tested.pages + 2 * 4, JSON.stringify([small, large]))
  assert.equal(large.opened.cells, small.opened.cells, 'the cells of the region pages reached')
  assert.ok(large.opened.cells < (32 * 32) / 8, `${large.opened.cells} of ${32 * 32} cells held`)
})

/** The rows the cook lists for `grid`'s cells, one node each on a lattice of 10 m (`rows.rs`): a
 *  window of one and a half times a rung's side, at half its side, meets that many cells a side,
 *  and one more. */
const LATTICE = {
  cube: Math.hypot(10, 10, 1),
  rows: (_: number, total: number, rung: number) =>
    Math.min(total, (ceilDiv(1.5 * Math.hypot(10, 10, 1) * 2 ** (rung / 2), 10) + 1) ** 2),
}

test('before its first frame a partition reads what its camera reaches, alike at 1× and 16× the world', async () => {
  const eye = [45, 0.5, 45]
  const open = async (side: number) => {
    const { cells, files: bodies } = grid(side)
    const { partition, files, root } = paged(cells, 4, undefined, LATTICE, [10, 20, 40])
    const link: RowLink = { meshes: 0, primitives: 0 }
    const partitioned = createPartitionCells({
      partition,
      base: 'https://cache.test/key/',
      root: new Group(),
      parents: [],
      meshes: new Map([[0, placedMesh([link])]]),
    })
    const read: string[] = []
    const bytes = (url: string) => {
      const name = url.split('/').at(-1)!
      read.push(name)
      return files.get(name) ?? bodies.get(name)!
    }
    const primed = await opened(partitioned, bytes, true, eye)
    const cellsRead = read.filter((name) => !name.startsWith('scene-page-'))
    const stats = partitioned.stats()
    return { stats, primed, cellsRead, rootBytes: JSON.stringify(root).length, link, read }
  }
  const [small, large] = [await open(16), await open(64)]
  assert.equal(small.rootBytes, large.rootBytes, 'one root, whatever the world')
  assert.deepEqual(
    large.cellsRead.sort(),
    small.cellsRead.sort(),
    'the same cells, read and placed',
  )
  assert.ok(large.stats.held > 0 && large.stats.held === small.stats.held, JSON.stringify(large))
  // The pages on the way grow by the levels the larger world adds, never by its cells.
  const pages = (world: typeof small) => world.read.length - world.cellsRead.length
  assert.ok(pages(large) <= pages(small) + 2 * 4, JSON.stringify([pages(small), pages(large)]))
  // The rows the view holds, bound by it: the same in both worlds, a part of either.
  const rows = [small, large].map((world) => world.link.placements!.capacity)
  assert.equal(rows[0], rows[1], 'the same rows at 1× and 16× the world')
  assert.ok(rows[1] < 16 * 16, `${rows[1]} rows`)
})

test('the index finds every cell a whole walk finds, under a parent moved and turned', () => {
  const { cells } = grid(16, 0)
  const root = new Group(),
    core = new Object3D()
  root.add(core)
  const { partition, files } = paged(cells, 4)
  const boxes = createCellBoxes([0], root, [core])
  const index = createCellIndex(partition.pages, 'https://cache.test/', boxes)
  const poses = [
    () => {},
    () => core.position.set(-70, 30, 0),
    () => core.rotation.set(0, 0, 0.7),
    () => core.scale.set(0.5, 2, 1),
  ]
  const none = { has: () => false }
  const nearest = new Float64Array(1)
  for (const pose of poses) {
    pose()
    boxes.refresh()
    for (const [x, z, radius] of [
      [0, 0, 15],
      [60, -40, 40],
      [-30, 90, 5],
    ]) {
      const eye = [x, 0.5, z]
      openAll(index, files, eye, radius)
      const found: number[] = []
      index.near(
        eye,
        radius,
        Infinity,
        none,
        (cell) => found.push(cell),
        () => {},
      )
      // Every cell of the world, opened whole on a second index: the walk finds the same.
      const whole = createCellIndex(partition.pages, 'https://cache.test/', boxes)
      openAll(whole, files)
      // A cell is met by the bounds its grid cell or its HLOD 0 cell streams by, as declared and
      // carried by its parent.
      const all = [...Array(whole.stats().cells).keys()]
        .filter((cell) => {
          const { bounds, parents, hlod } = whole.cell(cell)
          const around = (declared: ArrayLike<number>) =>
            boxes.around({
              declared,
              parents: parents.flatMap(([rank]) => (rank === null ? [] : [rank])),
              box: new Float64Array(6),
              written: -1,
            })
          const distance = (declared: ArrayLike<number>) => (
            sourcesDistance(nearest, 0, around(declared), eye),
            nearest[0]
          )
          const leaf = hlod ? distance(hlod[1]) : Infinity
          return Math.min(distance(bounds), leaf) <= radius
        })
        .map((cell) => whole.cell(cell).url)
      const urls = found.map((cell) => index.cell(cell).url)
      assert.deepEqual(urls.sort(), all.sort(), `eye ${eye}, reach ${radius}`)
    }
  }
})
