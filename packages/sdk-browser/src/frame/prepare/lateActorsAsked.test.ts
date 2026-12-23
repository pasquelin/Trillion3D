// What a session's late actors (`lateActors.ts`) cost and answer besides their coming and going: a
// refusal said to every hold until the actor may be tried again, one lay of the transparent pass an
// image, nothing looked at again once it stands; and the same actors in a world that joins a session
// that runs, whose cells may be let go meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hasPage, pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import { lateRecords, wornRoots } from '../../geometry/hlod/worldRecords.ts'
import { layLateBlend } from '../../blend/lateBlend.ts'
import type { BlendCopy } from '../../geometry/cluster/blendCopyContract.ts'
import { leaveCatalogue } from './catalogueGrowth.ts'
import { drawn, joining, surfacesOf } from './lateActors.fixture.ts'

const glass = () => surfacesOf(() => ({ transparent: true, opacity: 0.5 }))
/** The images an actor let go takes to leave, at most. */
const LEAVES = 8

test('every hold of a cell whose actor was refused fails, its other placement’s too', async (t) => {
  const { rt, actor, roots, lower, image } = await drawn(t),
    { census } = rt.setup
  await roots.hold(lower.cell)
  const address = pageAddress(actor.pages[0])
  roots.release(lower.cell)
  for (let k = 0; k < LEAVES; k++) await image()
  census.homes.set(address, 4)
  census.geometryUrls.set(address, 'another')
  await assert.rejects(roots.hold(lower.cell), /HLOD_ACTOR_REFUSED/)
  // One more session hears of the heads after this one: a refusal hides none from it.
  const heard: number[] = []
  t.after(rt.context.worldRoots!.takeHeads((cell) => void heard.push(cell))!)
  await assert.rejects(roots.hold(lower.cell), /HLOD_ACTOR_REFUSED/, 'a second hold beside it')
  assert.deepEqual(heard, [lower.cell], 'the head is told to the next session too')
})

test('a pool refused is said once with its cause, and asked again by the next hold', async (t) => {
  const { rt, actor, roots, lower, image } = await drawn(t),
    cache = rt.gpu.cache!,
    { resizedBytes } = cache,
    { mock } = t.mock.method(rt.diag, 'diagnosticFailure', () => undefined)
  /** The pool's next growth is refused, `meanwhile` done as it is asked. */
  const refuseOnce = (meanwhile?: () => void) => {
    cache.resizedBytes = () => {
      cache.resizedBytes = resizedBytes
      meanwhile?.()
      throw new Error('no memory')
    }
  }
  const said = () =>
    mock.calls
      .filter(({ arguments: [phase] }) => phase === 'hlod-actor-refused')
      .map(({ arguments: [, error] }) => ((error as Error).cause as Error).message)
  // The cell is let go while the pool is asked: the refusal is no later hold's.
  refuseOnce(() => roots.release(lower.cell))
  await assert.rejects(roots.hold(lower.cell), /the device refused the page pool/)
  assert.deepEqual(said(), ['no memory'])
  assert.ok(actor.pages.every(hasPage), 'its records are in, without a home')
  refuseOnce()
  await assert.rejects(roots.hold(lower.cell), /the device refused the page pool/)
  await assert.rejects(roots.hold(lower.cell), /HLOD_ACTOR_REFUSED/, 'a second hold beside it')
  assert.equal(said().length, 2, 'once a try, never once a hold')
  roots.release(lower.cell)
  roots.release(lower.cell)
  const records = rt.setup.allPages.length
  await roots.hold(lower.cell)
  const seats = rt.run.gpuSelection!.seats!
  assert.ok(seats.holds(lower.cell), 'the pool has room again, no image drawn since')
  assert.equal(rt.setup.allPages.length, records, 'its records joined once')
  // Housed, it asks the pool no more: the refusal ahead is never met.
  refuseOnce()
  await roots.hold(lower.cell)
  assert.notEqual(cache.resizedBytes, resizedBytes)
  cache.resizedBytes = resizedBytes
  roots.release(lower.cell)
  roots.release(lower.cell)
  for (let k = 0; k < LEAVES; k++) await image()
  assert.ok(!actor.pages.some(hasPage), 'what it brought left')
  // Refused again, then gone from the session: the next hold brings its records anew.
  refuseOnce(() => roots.release(lower.cell))
  await assert.rejects(roots.hold(lower.cell), /the device refused the page pool/)
  for (let k = 0; k < LEAVES; k++) await image()
  assert.ok(!actor.pages.some(hasPage), 'those of a pool refused leave too')
  await roots.hold(lower.cell)
  assert.ok(actor.pages.every(hasPage) && seats.holds(lower.cell))
})

test('actors that come between two images have the transparent pass laid once', async (t) => {
  const { rt, roots, entries, image } = await drawn(t, glass()),
    { mock } = t.mock.method(rt.blendState.table!, 'lay')
  const cells = entries.filter(({ parent, clusters }) => parent >= 0 && clusters > 0)
  assert.ok(cells.length > 1)
  for (const { cell } of cells) await roots.hold(cell)
  await image()
  assert.equal(mock.callCount(), 1)
  await image()
  assert.equal(mock.callCount(), 1, 'nothing came since')
})

test('a cell whose actor has no root in the session is looked at once, not at each image', async (t) => {
  const { rt, actor, roots, lower, image } = await drawn(t),
    { layout } = rt
  layout.selectionRoots.splice(layout.selectionRoots.indexOf(actor), 1)
  await roots.hold(lower.cell)
  await image()
  const { mock } = t.mock.method(roots, 'wantsHead')
  for (let k = 0; k < 3; k++) await image()
  assert.equal(mock.callCount(), 0)
  layout.selectionRoots.push(actor)
})

test('a copy that waits for a cut learns what the first pages of its surface carry', async (t) => {
  const { rt, roots, lower, actor } = await drawn(t, glass())
  await roots.hold(lower.cell)
  const page = actor.pages.find(({ geometryPage }) => geometryPage)!
  const copy = { surface: page.material } as unknown as BlendCopy
  const waiting = { roots: [], copies: [copy], appended: 0, asked: false }
  layLateBlend({ ...rt, growth: waiting } as unknown as typeof rt, actor.pages)
  assert.equal(copy.pageFlags, page.geometryPage!.flags)
})

test('the records late actors wear are each call’s own: those of a join refused leave emptied', async (t) => {
  const { rt, actor, roots } = await drawn(t, glass())
  const [first] = wornRoots([actor], roots.surfaces)
  leaveCatalogue(rt, first.pages)
  const [again] = wornRoots([actor], roots.surfaces)
  assert.deepEqual(
    again.pages.map(({ material }) => material),
    [...roots.surfaces],
  )
  assert.ok(again.pages.every(({ left, transparent }) => !left && transparent))
})

test('a world that joins a session draws its blended actors as an open of it does', async (t) => {
  const open = await drawn(t, glass()),
    late = await joining(t, glass())
  const wearing = (rt: typeof open.rt, { surfaces }: typeof open.roots) =>
    rt.blendState.blendGpu
      .map(({ copy }) => surfaces.indexOf(copy!.surface as never))
      .filter((at) => at >= 0)
      .sort((a, b) => a - b)
  assert.equal(await late.join(), undefined)
  assert.deepEqual(wearing(late.rt, late.roots), wearing(open.rt, open.roots))
  await late.roots.hold(late.lower.cell)
  await late.image()
  const actor = late.actorOf(),
    { table } = late.rt.blendState
  for (const [offset] of actor.pages.entries())
    assert.ok(table!.entryOf(actor.packedBase! + offset) >= 0, `cluster ${offset} drawn`)
})

test('a blended world the pool refuses keeps no copy, and draws once it joins', async (t) => {
  const { rt, join } = await joining(t, glass()),
    cache = rt.gpu.cache!,
    { resizedBytes } = cache,
    { pagedBlendCopies } = rt.setup,
    before = pagedBlendCopies.size
  cache.resizedBytes = () => {
    cache.resizedBytes = resizedBytes
    throw new Error('no memory')
  }
  await assert.rejects(join(), /no memory/)
  assert.equal(pagedBlendCopies.size, before)
  assert.equal(await join(), undefined)
  assert.ok(pagedBlendCopies.size > before)
})

test('a blended world whose growth of the transparent pass throws keeps no copy, and draws once it joins', async (t) => {
  const { rt, join } = await joining(t, glass()),
    { pagedBlendCopies } = rt.setup,
    before = pagedBlendCopies.size
  // The growth throws at its last step, its programs compiled: once.
  Object.defineProperty(rt.blendState, 'frontGranted', {
    configurable: true,
    set() {
      Object.defineProperty(rt.blendState, 'frontGranted', { value: false, writable: true })
      throw new Error('no memory')
    },
  })
  await assert.rejects(join(), /no memory/)
  assert.equal(pagedBlendCopies.size, before)
  assert.equal(await join(), undefined)
  assert.ok(pagedBlendCopies.size > before)
})

test('a cell let go while its world joins has its actor leave once the join ends', async (t) => {
  const { rt, roots, lower, join, image, queue, actorOf } = await joining(t)
  await roots.hold(lower.cell)
  const head = lateRecords(roots.dag!, { cell: lower.cell, layer: 1 } as never, roots.surfaces, 0)
  const ended = join()
  await image()
  roots.release(lower.cell)
  assert.equal(await ended, undefined)
  for (let k = 0; k < LEAVES; k++) await image()
  assert.ok(!actorOf().pages.some(hasPage), 'its records left')
  assert.ok(!rt.run.gpuSelection!.seats!.holds(lower.cell), 'and its slot')
  assert.ok(
    head.pages.every((page) => !queue.has(page.url)),
    'and its head',
  )
  await roots.hold(lower.cell)
  assert.ok(rt.run.gpuSelection!.seats!.holds(lower.cell))
})

test('a cell held while its world joins has its actor once the join ends', async (t) => {
  const { rt, roots, lower, join, image, actorOf } = await joining(t)
  // The pool is laid out for the world's pages once the head came: its roots join no list before.
  let landed = () => {}
  rt.run.funding.pending = new Promise<void>((resolve) => (landed = resolve))
  let rooted = true
  const first = async () => {
    roots.takeHeads(() => {
      rooted = !!actorOf() || !!rt.growth?.roots.length
      landed()
    })
    await roots.hold(lower.cell)
  }
  assert.equal(await join(first), undefined)
  assert.ok(!rooted, 'none of its roots was the session’s as its head came')
  for (let k = 0; k < LEAVES; k++) await image()
  assert.ok(actorOf().pages.every(hasPage))
  assert.ok(rt.run.gpuSelection!.seats!.holds(lower.cell))
})
