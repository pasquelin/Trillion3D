// A model placed twice places its cells twice through one partition (`PartitionCells.placement`):
// each placement its own frame, view and cells, both on the same rows and catalogue. A file the
// two name is admitted once and kept while either names it (`cellIndex.test.ts` lets it go); a
// placement let go parks its own rows alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { between, cellUrl, io, noBudget, opened, settled, world } from './cells.fixture.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'

/** The rows of `links` placed now. */
const live = (links: ReturnType<typeof world>['links']) =>
  links.map((link) => link.placements!.live.reduce((sum, flag) => sum + flag, 0))

test('two placements of a partition share its rows and catalogue, counted per placement', async () => {
  const partition = world(),
    { cells: first, links, bytes } = partition
  const second = first.placement()
  // The second stands 1 000 km away: what the eye reaches of it is nothing until it is moved.
  const far = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1e9, 0, 0, 1)
  second.pose(() => far, 1)
  // Rows for every node of both, sized before the engines read them.
  await opened(first, bytes, false, [1e9, 0, 0])
  await opened(second, bytes, false, [-1e9, 0, 0])
  const { port, held, admitted, forgotten } = io(bytes)
  for (const name of ['near.json', 'far.json']) held.add(cellUrl(name))
  await settled(first, between, port, noBudget)
  const named = admitted.map((page) => page.url)
  assert.equal(first.stats().held, 2)
  assert.deepEqual(live(links), [3, 3], 'the first places its three nodes on each primitive')
  // The second, posed where the eye stands, places its own: the same files, admitted once.
  second.pose(() => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), 1)
  await settled(second, between, port, noBudget)
  assert.equal(second.stats().held, 2)
  assert.deepEqual(
    admitted.map((page) => page.url),
    named,
    'no file admitted again',
  )
  assert.deepEqual(live(links), [6, 6], 'its own rows beside the first’s')
  // The first moved past every cell's reach: its rows parked, the second's kept, no file
  // forgotten while the second names it.
  first.pose(() => far, 0)
  await settled(first, [0, 0, 0], port, noBudget)
  assert.deepEqual([first.stats().held, second.stats().held], [0, 2])
  assert.deepEqual(live(links), [3, 3])
  assert.deepEqual(forgotten, [], 'the second still names every file')
  // Moved away too, the second gives its rows back.
  second.pose(() => far, 1)
  await settled(second, [0, 0, 0], port, noBudget)
  assert.deepEqual(live(links), [0, 0])
  // A placement let go gives back its rows alone: the first, placed again, then let go.
  first.pose(() => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), 0)
  await settled(first, between, port, noBudget)
  assert.deepEqual(live(links), [3, 3])
  first.close(port)
  assert.deepEqual(live(links), [0, 0])
})

test('a placement joining a running session grows the rows it shares under its growth, and tells it the rows it writes', async () => {
  // The first placement opened the session: its engines read its rows. The second joins it and
  // places its cells on the same rows: past them, they grow in place, never behind the engines.
  const partition = world(),
    { cells: first, links, bytes } = partition
  await opened(first, bytes, false)
  const before = links.map((link) => link.placements!)
  const second = first.placement()
  second.pose(() => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), 1)
  const grown: [PlacementRows, PlacementRows][] = [],
    updates: [PlacementRows, number, number][] = []
  const grow = {
    growsInPlace: () => true,
    growPlacements: (from: PlacementRows, to: PlacementRows) => void grown.push([from, to]),
  }
  await opened(second, bytes, false, [0, 0, 0], {
    grow,
    update: (rows, from, to) => void updates.push([rows, from, to]),
  })
  const after = links.map((link) => link.placements!)
  assert.deepEqual(
    grown,
    [0, 1].map((at) => [before[at], after[at]]),
    'every buffer of the mesh grown, the engine handed each',
  )
  // Its cells' rows, written past the first's, reach the engine on the grown buffers.
  assert.ok(second.stats().held > 0, 'the second placed its cells')
  const told = new Set<string>()
  for (const [rows, from, to] of updates) {
    assert.ok(after.includes(rows), 'told on the grown buffers alone')
    for (let row = from; row <= to; row++) told.add(`${after.indexOf(rows)}:${row}`)
  }
  for (const [at, rows] of after.entries())
    for (let row = 0; row < rows.capacity; row++)
      if (rows.live[row] && !before[at].live[row]) assert.ok(told.has(`${at}:${row}`), `row ${row}`)
})

test('a placement hidden parks its rows, its cells kept, and draws them again once shown', async () => {
  // Its model, or a node above it, hidden (`PartitionCells.show`): no row of it draws.
  const partition = world(),
    { cells, links, bytes } = partition
  await opened(cells, bytes, false)
  const { port, held } = io(bytes)
  for (const name of ['near.json', 'far.json']) held.add(cellUrl(name))
  await settled(cells, between, port, noBudget)
  const drawn = live(links)
  assert.ok(drawn[0]! > 0, 'its cells drawn')
  cells.show(false)
  await settled(cells, between, port, noBudget)
  assert.deepEqual(live(links), [0, 0], 'every row parked')
  assert.equal(cells.stats().held, 2, 'its cells kept placed')
  cells.show(true)
  await settled(cells, between, port, noBudget)
  assert.deepEqual(live(links), drawn, 'drawn again as they were')
})

test('a placement hidden before its first view is primed draws none of the cells it places', async () => {
  // A model joining hidden: its world writes it so (`show`) before its cells are primed.
  const { cells, links, bytes } = world()
  cells.show(false)
  await opened(cells, bytes, false)
  assert.ok(cells.stats().held > 0, 'its cells placed')
  assert.deepEqual(live(links), [0, 0], 'none drawn')
})

test('a placement primed hidden and shown before its first composed frame draws its cells; one primed shown and hidden then draws none', async () => {
  // A model joining hidden, then shown as its join settles — or the other way round —: the frame
  // that opens the slots of its parents rewrites its rows too.
  for (const primed of [false, true]) {
    const { cells, links, bytes } = world()
    cells.show(primed)
    await opened(cells, bytes, false)
    assert.ok(cells.stats().held > 0, 'its cells placed')
    cells.show(!primed)
    cells.frame([0, 0, 0], io(bytes).port, noBudget)
    const drawn = live(links)
    if (primed) assert.deepEqual(drawn, [0, 0], 'hidden: none drawn')
    else assert.ok(drawn[0]! > 0, 'shown: drawn')
  }
})

test('a placement told the nodes it hides parks the rows hung under them, and draws them once shown', async () => {
  // A node inside its model hidden (`PartitionCells.show`'s `hides`): the far cell's node hangs
  // under the core node, the near cell's two under the scene root.
  const partition = world(0, null),
    { cells, links, bytes, core, root } = partition
  await opened(cells, bytes, false)
  const { port, held } = io(bytes)
  for (const name of ['near.json', 'far.json']) held.add(cellUrl(name))
  await settled(cells, between, port, noBudget)
  assert.deepEqual(live(links), [3, 3])
  const parents = links[0].placements!.cells!.flatMap((at, row) =>
    at ? [cells.parentOf(at, row)] : [],
  )
  assert.deepEqual(
    [parents.filter((p) => p === core).length, parents.filter((p) => p === root).length],
    [1, 2],
    'each row hangs under its node’s parent',
  )
  const at = links[0].placements!.cells!.find((cell) => cell)!
  assert.ok(cells.parentOf(at, 99) === undefined, 'none for a row the cell does not hold')
  cells.show(true, new Set([core]))
  await settled(cells, between, port, noBudget)
  assert.deepEqual(live(links), [2, 2], 'the node under the core node parked')
  cells.show(true, new Set())
  await settled(cells, between, port, noBudget)
  assert.deepEqual(live(links), [3, 3], 'drawn again once shown')
})

test('a placement’s rows drawn from a streamed core node’s mesh read that placement’s own object of it', async () => {
  const meshes = [0, 1].map(() => object.mesh(geometry.box(1, 1, 1)))
  const partition = world(0, 0, [], undefined, [], new Map([[0, meshes]])),
    { cells: first, links, bytes } = partition
  const second = first.placement()
  // The second placement draws its own object of each streamed mesh (`CellFrame.objects`).
  const own = new Map(meshes.map((mesh) => [mesh, object.mesh(geometry.box(1, 1, 1))]))
  const back = new Map([...own].map(([mesh, made]) => [made, mesh]))
  const objects = { object: (mesh: Mesh) => own.get(mesh)!, mesh: (made: Mesh) => back.get(made)! }
  const identity = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
  second.pose(() => identity, 1, undefined, objects)
  await opened(first, bytes, false)
  await opened(second, bytes, false)
  const { port, held } = io(bytes)
  for (const name of ['near.json', 'far.json']) held.add(cellUrl(name))
  await settled(first, between, port, noBudget)
  await settled(second, between, port, noBudget)
  const drawnFrom = (at: number) => new Set(links[at].placements!.sources!.filter(Boolean))
  assert.deepEqual(
    [0, 1].map((at) => drawnFrom(at)),
    [0, 1].map((at) => new Set([meshes[at], own.get(meshes[at])])),
    'the first placement’s rows draw the file’s meshes, the second’s its own objects',
  )
  // Hidden in the second placement, the file's mesh parks its rows there alone.
  second.show(true, new Set([meshes[0], meshes[1]]))
  await settled(second, between, port, noBudget)
  assert.deepEqual(live(links), [3, 3], 'the first placement’s three rows a primitive drawn')
})
