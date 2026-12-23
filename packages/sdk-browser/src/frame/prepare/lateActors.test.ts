// An HLOD actor's records come with its cell and go with it (`lateActors.ts`), on the stated world
// opened on its index and drawn by a session on a mocked device: what its head brings joins the
// catalogue before its cell counts as holding it, and the cut seats it; it leaves once nothing names
// a page of it, everything it brought with it; and a world crossed many times costs what it holds.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { session } from '../../placement/append/appendSession.fixture.ts'
import { joinLandedRoots } from '../../placement/webgpuGrownCut.ts'
import { servedWorld } from '../../geometry/hlod/worldIndexed.fixture.ts'
import { hasPage, pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import { createTransparentTable } from '../../blend/transparent/table.ts'
import { metricsOf } from '../io/metrics.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

const surfacesOf = (more: (k: number) => object = () => ({})) =>
  Array.from({ length: 64 }, (_, k) => G.basicSurface({ color: k + 1, ...more(k) }))

/** The served world drawn by a session, its actors wearing `surfaces`. */
async function drawn(t: TestContext, surfaces: readonly PageSurface[] = surfacesOf()) {
  const world = await servedWorld(t)
  world.roots.wear(surfaces)
  const { rt, dispose } = await session(1, undefined, undefined, {
    ...{ worldRoots: world.roots, slotFloor: 1 },
    readGeometryPage: (url: string) => world.queue.readBytes(url, world.queue.signal),
    forgetPages: (urls: readonly string[]) => world.queue.forget(urls),
  })
  t.after(dispose)
  const actor = rt.layout.selectionRoots.find(({ hlod }) => hlod?.cell === world.lower.cell)!
  /** An image but for its drawing: its entry, its streaming update, the pool's pages told to the cut. */
  const image = async () => {
    const { clusters } = rt.layout
    joinLandedRoots(rt)
    rt.services.queueCutResidency()
    rt.services.syncClusters()
    rt.run.gpuSelection!.updateResidency(clusters.residency, clusters.residencyChanges)
    clusters.clearResidencyChanges()
    rt.run.frame++
    await new Promise((resolve) => setTimeout(resolve))
  }
  return { ...world, rt, actor, image }
}

test('an actor whose cell is held joins the catalogue with its records, then takes its slot', async (t) => {
  const { rt, actor, roots, lower } = await drawn(t)
  const { setup, layout, run } = rt
  assert.ok(!actor.pages.some(hasPage))
  const before = setup.allPages.length
  assert.ok(before < 128, `${before} records at the open: none a cluster of a late actor`)
  let seenIn: unknown
  roots.watchCells((_cell, held) => (seenIn ??= held && actor.hlod!.late!.made))
  await roots.hold(lower.cell)
  assert.ok(seenIn, 'its records are in when its cell counts as holding it')
  assert.ok(actor.pages.every(hasPage))
  assert.equal(setup.allPages.length, before + lower.clusters)
  for (const [offset, page] of actor.pages.entries()) {
    const address = pageAddress(page)
    assert.ok(setup.tracking.keyOf(page) >= 0)
    assert.equal(layout.clusters.instances.first(address), actor.packedBase! + offset)
    assert.ok(setup.census.homes.has(address), 'a home in the pool')
  }
  assert.ok(run.gpuSelection!.seats!.holds(lower.cell))
  const cover = actor.pages.filter(({ holder }) => holder !== undefined)
  assert.ok(cover.length && cover.every((page) => rt.services.residencySets.accepts(page)))
})

test('an actor let go leaves once nothing names its pages, all it brought with it, and comes back', async (t) => {
  const { rt, actor, roots, lower, image, queue } = await drawn(t),
    opened = roots.graph.read
  const { setup } = rt,
    held = () => ({
      homes: setup.census.homes.size,
      roots: setup.rootUrls.size,
      graph: roots.graph.standing,
    })
  const before = held()
  await image()
  for (let turn = 0; turn < 2; turn++) {
    await roots.hold(lower.cell)
    for (let k = 0; k < 6; k++) await image()
    assert.equal(metricsOf(rt).worldGraphReadBytes, opened, 'what the first image waited for alone')
    assert.equal(metricsOf(rt).worldGraphBytes, before.graph + lower.recordBytes)
    const pages = actor.pages,
      covered = pages.filter(({ holder }) => holder !== undefined)
    assert.ok(covered.length && covered.every((page) => rt.services.residencySets.accepts(page)))
    roots.release(lower.cell)
    assert.equal(actor.pages, pages, 'the cut in hand names them still')
    assert.ok(queue.has(pages[0].url), 'and its head stays with them')
    for (let k = 0; k < 6; k++) await image()
    assert.ok(!actor.pages.some(hasPage))
    assert.equal(actor.hlod!.late!.made, undefined)
    assert.ok(pages.every((page) => page.left && !queue.has(page.url)))
    assert.ok(pages.every((page) => !rt.gpu.cache!.get(pageAddress(page))))
    assert.deepEqual(held(), before)
  }
})

test('an actor whose page is still named stays whole till it is not', async (t) => {
  const { rt, actor, roots, lower, image } = await drawn(t),
    { tracking } = rt.setup
  await roots.hold(lower.cell)
  for (let k = 0; k < 3; k++) await image()
  const pages = actor.pages,
    key = tracking.keyOf(pages.at(-1)!)
  roots.release(lower.cell)
  for (let k = 0; k < 6; k++) {
    tracking.keep.add(key)
    await image()
    assert.equal(actor.pages, pages)
  }
  assert.ok(
    !rt.run.gpuSelection!.seats!.holds(lower.cell),
    'its slot is free: the page alone holds it',
  )
  assert.ok(pages.every((page) => !page.left))
  tracking.keep.clear()
  for (let k = 0; k < 6; k++) await image()
  assert.ok(!actor.pages.some(hasPage))
})

test('a head that lands before the session draws brings its actor at the first image', async (t) => {
  const world = await servedWorld(t),
    { roots, lower } = world
  roots.wear(surfacesOf())
  let held: Promise<void> | undefined
  const { rt, dispose } = await session(1, () => void (held = roots.hold(lower.cell)), undefined, {
    ...{ worldRoots: roots, slotFloor: 1 },
  })
  t.after(dispose)
  await held
  joinLandedRoots(rt)
  await until(() => rt.run.gpuSelection!.seats!.holds(lower.cell))
  const actor = rt.layout.selectionRoots.find(({ hlod }) => hlod?.cell === lower.cell)!
  assert.ok(actor.pages.every(hasPage))
})

test('an actor the session cannot take fails its hold, and is tried again by the next alone', async (t) => {
  const { rt, actor, roots, lower, image } = await drawn(t),
    { census } = rt.setup
  await roots.hold(lower.cell)
  const address = pageAddress(actor.pages[0])
  roots.release(lower.cell)
  for (let k = 0; k < 6; k++) await image()
  census.homes.set(address, 4)
  census.geometryUrls.set(address, 'another')
  await assert.rejects(roots.hold(lower.cell), /HLOD_ACTOR_REFUSED: cell/)
  const { mock } = t.mock.method(rt.diag, 'diagnosticFailure', () => undefined)
  for (let k = 0; k < 3; k++) await image()
  assert.equal(mock.callCount(), 0, 'its records are not tried again at each image')
  assert.ok(!actor.pages.some(hasPage), 'no page of it joined')
  roots.release(lower.cell)
  await image()
  census.homes.delete(address)
  census.geometryUrls.delete(address)
  await roots.hold(lower.cell)
  assert.ok(rt.run.gpuSelection!.seats!.holds(lower.cell))
})

test('a world crossed again and again holds the records of what it draws, and as many left', async (t) => {
  const { rt, roots, entries, image } = await drawn(t),
    { setup } = rt
  const cells = entries.filter(({ parent, clusters }) => parent >= 0 && clusters > 0)
  const most = cells.reduce((sum, { clusters }) => sum + clusters, 0)
  let keys = 0,
    least = Infinity,
    records = 0,
    joined = 0
  while (joined < 3 * 4096) {
    await Promise.all(cells.map(({ cell }) => roots.hold(cell)))
    joined += most
    keys = Math.max(keys, setup.tracking.pageCatalog.length)
    for (const { cell } of cells) roots.release(cell)
    for (let k = 0; k < cells.length + 4; k++) await image()
    records = Math.max(records, setup.allPages.length)
    least = Math.min(least, setup.tracking.pageCatalogIds.size)
  }
  assert.ok(records < 4096 + 2 * most + 128, `${records} records for ${joined} joined`)
  assert.ok(keys < most + 128, `${keys} keys`)
  assert.ok(least < keys, `${least} keys once those of the actors that left are given back`)
})

test('the blended pages of an actor that comes take the order an open of it gives them', async (t) => {
  const surfaces = surfacesOf(() => ({ transparent: true, opacity: 0.5 }))
  const { rt, roots, lower, image, actor } = await drawn(t, surfaces)
  const { blendState, layout } = rt,
    table = blendState.table!
  const items = blendState.blendGpu.length
  assert.ok(items > 0 && blendState.compaction?.encode, 'its items are the open’s')
  const { length } = table
  await roots.hold(lower.cell)
  const opened = () =>
    createTransparentTable(layout.selectionRoots, layout.packedPages, [...blendState.blendGpu])
  const laid = ({ pageOfEntry, length: end }: typeof table) => [...pageOfEntry.subarray(0, end)]
  const expected = opened()
  assert.ok(table.length > length)
  assert.deepEqual(laid(table), laid(expected))
  for (const [offset] of actor.pages.entries())
    assert.ok(table.entryOf(actor.packedBase! + offset) >= 0)
  assert.ok(actor.mixed && blendState.blendGpu.length === items)
  const worn = new Set(actor.pages.map(({ material }) => material))
  for (const { copy } of blendState.blendGpu)
    if (worn.has(copy!.surface)) assert.equal(typeof copy!.pageFlags, 'number')
  roots.release(lower.cell)
  for (let k = 0; k < 6; k++) await image()
  assert.equal(table.length, length)
  assert.equal(actor.mixed, undefined)
})
