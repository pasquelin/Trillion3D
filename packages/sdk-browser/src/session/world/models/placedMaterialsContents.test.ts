// A world's contents draw a placement in the material a page dressed it in: the session opens
// with the variants its placements wear, the table keeps their surfaces, and one dressed later
// joins the running session and is handed over once it draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createWorldNotices } from '../../../diagnostic/world/worldNotices.ts'
import type { DrawSource } from '../../../geometry/selection/drawSource.ts'
import { createWorldContents } from '../contents.ts'
import { createWorldLink } from '../link.ts'
import { linkOf } from '../contentsLinked.fixture.ts'
import { buildWorldSource } from '../source.ts'
import type { ModelSession } from './modelJoin.ts'
import type { ModelMeshSource } from './modelMeshSource.ts'
import { placeModel, placementIndex, type LoadedModel } from './loadedModel.ts'
import { ModelInstances } from './modelInstances.ts'
import { paintedModel } from './placedMaterials.fixture.ts'
import { LIVE_MS } from '../residentWait.ts'
import { rowFree } from '../../../placement/rows/rows.ts'

/** A world of one model placed twice, the first dressed in red paint before the world saw it. */
async function dressedScene() {
  const scene = new Group()
  const { model: first } = await paintedModel()
  const second = placeModel(first)
  first.setMaterial('paint', material.meshStandard({ color: 0xff0000 }))
  scene.add(first, second)
  // The world's clock in milliseconds, its slot stepped by hand.
  const clock = new Float64Array(1)
  const contents = createWorldContents(scene, createWorldNotices(), clock)
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  return { scene, first, second, contents, clock }
}

test('a session opens with the variants its placements wear, their surfaces kept', async () => {
  const { first, contents } = await dressedScene()
  const rowed = contents.models.drawsOf(first).rowed as ModelMeshSource[]
  const variants = rowed.filter((source) => source.base)
  assert.equal(variants.length, 2, 'the hull and the door in red')
  let disposed = 0
  for (const variant of variants)
    (variant.declaration as { released: Set<() => void> }).released.add(() => disposed++)
  const { draws } = buildWorldSource(contents.plan()).source.scene
  for (const variant of variants) assert.ok(draws.includes(variant), 'opened with it')
  contents.plan()
  assert.equal(disposed, 0, 'the table keeps what a placement wears across its openings')
  assert.deepEqual(
    rowed.map(({ rows }) => `${rows.live[0]}${rows.live[1]}`),
    ['01', '11', '01', '10', '10'],
    'the first placement in red, the second in its file’s paint',
  )
})

test('a world told a placement’s material was written seats it again, no mesh read again', async () => {
  const { model } = await paintedModel()
  const told: string[] = []
  const contents = {
    restyle: () => void told.push('restyle'),
    stale: () => void told.push('stale'),
  }
  const link = createWorldLink({
    contents: contents as never,
    lights: { boundsMoved: () => void told.push('bounds') } as never,
    schedule: () => void told.push('schedule'),
    ...{ invalidate() {}, relight() {}, repicture() {}, sky() {} },
    notices: { say() {} },
  })
  link.content(model)
  assert.deepEqual(told, ['restyle', 'schedule'])
})

test('a placement dressed while a session runs joins it, and is shown in it once it draws', async () => {
  const { second, contents } = await dressedScene()
  contents.plan()
  const joined: DrawSource[] = []
  let resident = false
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source) => void joined.push(source),
    sourceResident: () => resident,
  }
  contents.seat(session)
  second.setMaterial('trim', material.meshStandard({ color: 0x0000ff }))
  contents.restyle(second)
  contents.seat(session)
  await contents.joining
  const rail = contents.models.drawsOf(second).rowed.at(-1) as ModelMeshSource
  assert.ok(joined.length === 1 && joined[0] === rail, 'the rail in blue, handed as a batch is')
  assert.equal(contents.handOver(session), true, 'its pages not resident: a frame waits')
  assert.equal(rail.rows.live[1], 0, 'the rail drawn in its file’s trim meanwhile')
  resident = true
  assert.equal(contents.handOver(session), false)
  contents.poses.apply(second.parent!, new Map(), contents.models, () => {})
  assert.equal(rail.rows.live[1], 1, 'shown in blue')
  assert.equal(rail.base!.rows.live[1], 0, 'its file’s rail parked')
})

/** What a page replaces, dressed: a placement of a model, or its copies. */
const REPLACED: [string, (model: LoadedModel) => LoadedModel][] = [
  ['a placement', placeModel],
  ['its copies', (model) => new ModelInstances(model, 2)],
]

// Mutant: `keeps` out of `handDressesOver` (`placedMaterials.ts`), red: neither is drawn.
test('one replaced while its dress loads stays drawn as it stood till the other draws, and wears the dress once back (#1833)', async () => {
  for (const [what, make] of REPLACED) {
    const { scene, second, contents } = await dressedScene()
    const kept = make(second),
      { model: copy } = await paintedModel()
    const change = async (removed: LoadedModel | undefined, added: LoadedModel) => {
      if (removed) scene.remove(removed)
      scene.add(added)
      contents.changed(scene)
      await contents.resolve()
      contents.seat(session)
      await contents.joining
    }
    const rowed = (model: LoadedModel) => contents.models.drawsOf(model).rowed as ModelMeshSource[]
    let landed = false
    const session: ModelSession = {
      growsInPlace: () => true,
      growPlacements() {},
      addPlacements: async () => undefined,
      // The dress's pages land at `landed`; those of the other's own sources never do: it is
      // swapped in coarse once warmed (`leaving.ts`).
      sourceResident: (rows) =>
        (landed || !rowed(kept).some((of) => !!of.base && of.rows === rows)) &&
        !rowed(copy).some((of) => !of.base && of.rows === rows),
    }
    contents.plan()
    await change(undefined, kept)
    contents.handOver(session)
    /** The rows `model` draws from: of its file's sources, and of its variants. */
    const live = (model: LoadedModel) =>
      [false, true].map(
        (variants) =>
          rowed(model).filter(
            ({ base, rows }) => !!base === variants && rows.live[placementIndex(model)],
          ).length,
      )
    assert.deepEqual(live(kept), [3, 0], `${what}: drawn in its file’s materials`)
    const dress = (model: LoadedModel) => {
      model.setMaterial('trim', material.meshStandard({ color: 0x0000ff }))
      contents.restyle(model)
      contents.seat(session)
      return contents.joining
    }
    await dress(kept)
    assert.equal(contents.handOver(session), true, `${what}: its dress waits on its pages`)
    await change(kept, copy)
    landed = true
    contents.handOver(session)
    assert.deepEqual(
      [live(kept), live(copy)],
      [
        [3, 0],
        [0, 0],
      ],
      `${what}: kept as it stood`,
    )
    // The one that replaces it given another material meanwhile: held hidden still.
    await dress(copy)
    let frames = 0
    for (; !live(copy)[0] && frames < 20; frames++) {
      assert.deepEqual(
        [live(kept), live(copy)],
        [
          [3, 0],
          [0, 0],
        ],
        `${what}: at frame ${frames}`,
      )
      contents.handOver(session)
    }
    assert.deepEqual(
      [live(kept), live(copy)],
      [
        [0, 0],
        [2, 1],
      ],
      `${what}: the other draws`,
    )
    // Hidden, back in the scene, then shown.
    kept.visible = false
    await change(copy, kept)
    for (frames = 0; contents.handOver(session) && frames < 20; frames++);
    assert.deepEqual(live(kept), [0, 0], `${what}: back, hidden`)
    kept.visible = true
    contents.moved(kept)
    contents.poses.apply(scene, new Map(), contents.models, () => {})
    assert.deepEqual(live(kept), [2, 1], `${what}: shown in its dress`)
  }
})

// Mutant: `listed` out of `cameBack` (`members.ts`), red: no rail in blue is made.
test('a placement removed, dressed and added back in one turn wears its dress (#1787)', async () => {
  const { scene, second, contents } = await dressedScene()
  const { link } = linkOf(contents)
  scene.traverse((node) => (node._link = link))
  const variants = () => contents.models.drawsOf(second).variants
  const before = variants().length
  scene.remove(second)
  second.setMaterial('trim', material.meshStandard({ color: 0x0000ff }))
  scene.add(second)
  await contents.resolve()
  contents.seat()
  assert.equal(variants().length, before + 1, 'the rail in blue')
})

test('a dress that lands once its placement left the scene holds no row', async () => {
  const { scene, second, contents } = await dressedScene()
  contents.plan()
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async () => undefined,
    sourceResident: () => true,
  }
  contents.seat(session)
  second.setMaterial('trim', material.meshStandard({ color: 0x0000ff }))
  contents.restyle(second)
  contents.seat(session)
  await contents.joining
  scene.remove(second)
  contents.handOver(session)
  const { rows } = contents.models.drawsOf(second).rowed.at(-1) as ModelMeshSource
  assert.ok(rowFree({ rows, index: 1 }))
})

test('a dress waits on its pages for the world’s steps, `LIVE_MS` of them at most', async () => {
  const { second, contents, clock } = await dressedScene()
  contents.plan()
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async () => undefined,
    sourceResident: () => false,
  }
  contents.seat(session)
  second.setMaterial('trim', material.meshStandard({ color: 0x0000ff }))
  contents.restyle(second)
  contents.seat(session)
  await contents.joining
  // Each step counts 100 ms at most: a page in the background counts none.
  let steps = 0
  for (; steps <= LIVE_MS / 100 && contents.handOver(session); steps++) clock[0] += 100
  assert.equal(steps, LIVE_MS / 100, 'waiting while the first step and the 299 next count 29.9 s')
  const rail = contents.models.drawsOf(second).rowed.at(-1) as ModelMeshSource
  contents.poses.apply(second.parent!, new Map(), contents.models, () => {})
  assert.equal(rail.rows.live[1], 1, 'worn all the same')
})

test('a placement taken off the scene holds no row, no session drawing it', async () => {
  const { scene, second, contents } = await dressedScene()
  const { link } = linkOf(contents)
  scene.traverse((node) => (node._link = link))
  const held = () =>
    (contents.models.drawsOf(second).rowed as ModelMeshSource[]).some(
      ({ rows }) => !rowFree({ rows, index: 1 }),
    )
  contents.plan()
  assert.ok(held())
  scene.remove(second)
  await contents.resolve()
  contents.seat()
  contents.plan()
  assert.ok(!held(), 'off the scene, a session opening without it')
})
