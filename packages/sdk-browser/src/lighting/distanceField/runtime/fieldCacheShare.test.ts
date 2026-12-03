// The page's run-time fields shared between sessions as their builds run (`fieldCache.ts`, `keptFields.ts`, #1605): the builds of the
// same triangles in several sessions are one field — the first to end with one gives it to the others, which never wait for it alone:
// it goes at its own session's pace, which a world no longer drawn holds —; each session builds in its own order, a build that got its
// field taking no step more, and a session let go held by none; a session on a world's clock takes none, so its fields land in the same
// frames run after run.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createFieldCache, fieldKeyOf } from './fieldCache.ts'
import { bytesOf, digested, heldKernel, measures, session } from './fieldCache.fixture.ts'
import { compiling, dropping, root, settle } from './runtimeFields.fixture.ts'
import { sessionFieldCache } from './sessionFields.ts'

// Mutants, each red: a build that got its field left in the line and planned all the same (`landKept` leaving the line and `planOf` its
// `build.closed`: three plans); the field another session built not handed (`landed` not passed to `join` in `keptOrInLine`: the game
// measures the triangles again).
test('a build whose field another session gave takes no step more: the others plan and measure once', async () => {
  const cache = createFieldCache()
  const held = heldKernel()
  const editor = session(cache, held.kernel)
  const game = heldKernel()
  const play = session(cache, game.kernel)
  const mine = root(await digested(1))
  editor.fields.fieldOf(mine)
  await settle()
  const [ahead, behind, theirs] = await Promise.all([1.5, 2, 1].map(digested))
  for (const tree of [ahead, behind, theirs]) play.fields.fieldOf(root(tree))
  await settle()
  assert.deepEqual(play.planned, [1.5, 2], 'the one ahead measures, the one behind planned')
  held.lands.shift()!()
  await settle()
  assert.ok(play.fields.fieldOf(root(theirs)), 'the editor’s field')
  assert.deepEqual(
    bytesOf(play.fields.fieldOf(root(theirs))!),
    bytesOf(editor.fields.fieldOf(mine)!),
  )
  for (let image = 0; image < 2; image++) {
    game.lands.shift()?.()
    await settle()
  }
  assert.equal(play.fields.building, false)
  assert.deepEqual(play.planned, [1.5, 2], 'two plans')
  assert.equal(measures(play.asked), 2, 'two measures')
  assert.deepEqual(
    play.records.map((record) => [record.cached, record.triangles]),
    [
      [true, 4],
      [false, 4],
      [false, 4],
    ],
    'the field it took said cached, its triangles told',
  )
  for (const one of [editor, play]) one.fields.dispose()
})

// Mutant, red: a builder's word of the field left with the way as it ends (`way.lands.delete(landed)` dropped from `offer`): a session
// let go stays held by the page while another builds the same triangles.
test('a session let go while another builds the same triangles is held by none', async () => {
  const cache = createFieldCache()
  const [one, two] = [heldKernel(), heldKernel()]
  const [editor, play] = [session(cache, one.kernel), session(cache, two.kernel)]
  const tree = await digested(0.875)
  for (const each of [editor, play]) each.fields.fieldOf(root(await digested(0.875)))
  await settle()
  const key = fieldKeyOf(tree, false)!
  assert.equal(cache.landing(key), 2, 'each build told of the field')
  play.fields.dispose()
  assert.equal(cache.landing(key), 1, 'the session let go no longer')
  editor.fields.dispose()
  assert.equal(cache.landing(key), 0)
})

// Mutants, each red: a field built by a session that joined second not kept (`build.offer?.(…)` dropped from `close`: the third session
// builds again); a build left measuring on the device once it got its field (the `signal` dropped from `measureField` in
// `measureOnDevice`: the editor's job never withdrawn).
test('the second session’s field ends the first’s build, the first withdrawn from its device and let go, and the page keeps it', async () => {
  const cache = createFieldCache()
  const stalled = heldKernel()
  const editor = session(cache, stalled.kernel)
  const placed = root(await digested(0.75))
  editor.fields.fieldOf(placed)
  await settle()
  const play = session(cache)
  const playing = root(await digested(0.75))
  play.fields.fieldOf(playing)
  await settle()
  assert.ok(play.fields.fieldOf(playing), 'the game builds its own')
  assert.ok(editor.fields.fieldOf(placed), 'the editor’s build ended with the game’s field')
  assert.equal(stalled.jobs[0].signal?.aborted, true, 'its device’s measure withdrawn')
  editor.fields.dispose()
  const third = session(cache)
  third.fields.fieldOf(root(await digested(0.75)))
  await settle()
  assert.deepEqual(third.asked, [], 'kept for the page')
  for (const one of [play, third]) one.fields.dispose()
})

// Mutants, each red: the field handed only to the builds under way before one ended without (`ended` settling the way with none at the
// first builder let go, `--way.live > 0` as `false`): the third session, left by the first, measures the triangles the second built; a
// build whose plan ran said cached (`!!kept && !build.plan` as `!!kept`).
test('a session let go leaves the others building: the first field built is every one’s, however many joined', async () => {
  const cache = createFieldCache()
  const stalled = heldKernel()
  const editor = session(cache, stalled.kernel)
  editor.fields.fieldOf(root(await digested(1)))
  await settle()
  const [two, three] = [heldKernel(), heldKernel()]
  const [second, third] = [session(cache, two.kernel), session(cache, three.kernel)]
  const trees = await Promise.all([1.5, 1, 1.25, 1].map(digested))
  for (const [one, at] of [
    [second, 0],
    [third, 2],
  ] as const)
    for (const tree of trees.slice(at, at + 2)) one.fields.fieldOf(root(tree))
  await settle()
  editor.fields.dispose()
  await settle()
  for (let image = 0; image < 2; image++) {
    two.lands.shift()?.()
    await settle()
  }
  assert.equal(measures(second.asked), 2, 'the second builds both')
  three.lands.shift()!()
  await settle()
  assert.equal(third.fields.building, false)
  assert.equal(measures(third.asked), 1, 'the third measures the one ahead alone')
  assert.deepEqual(
    third.records.map((record) => record.cached),
    [false, false],
    'its plan ran: not said cached',
  )
  for (const one of [second, third]) one.fields.dispose()
})

// Mutants, each red: `sessionFieldCache` reading the page whatever the clock (`rt.context.worldImageClock === true ?` dropped, or its
// `landed` passed to `join`): a session on a world's clock takes the field another built, landing it in other frames than a run that
// built it.
test('a session on a world’s clock builds a field the page keeps, and keeps its own for the others', async () => {
  const clocked = { context: { worldImageClock: true } } as unknown as WebgpuPagesRuntime
  const wall = { context: {} } as unknown as WebgpuPagesRuntime
  const tree = await digested(0.375)
  const first = session(sessionFieldCache(wall))
  first.fields.fieldOf(root(tree))
  await settle()
  const clock = session(sessionFieldCache(clocked))
  const placed = root(await digested(0.375))
  clock.fields.fieldOf(placed)
  await settle()
  assert.equal(measures(clock.asked), 1, 'built on its own clock')
  assert.ok(clock.fields.fieldOf(placed))
  assert.deepEqual(
    clock.records.map((record) => record.cached),
    [false],
  )
  const after = session(sessionFieldCache(wall))
  after.fields.fieldOf(root(await digested(0.375)))
  await settle()
  assert.deepEqual(after.asked, [], 'a session off the clock takes it')
  // Two at once: the one on the clock builds on its own, whatever the other gives.
  const stalled = heldKernel()
  const editing = session(sessionFieldCache(clocked), stalled.kernel)
  const free = session(sessionFieldCache(wall))
  editing.fields.fieldOf(root(await digested(0.625)))
  free.fields.fieldOf(root(await digested(0.625)))
  await settle()
  assert.equal(editing.fields.building, true, 'the session on the clock waits for its own')
  stalled.lands.shift()!()
  await settle()
  assert.equal(editing.records[0].cached, false)
  for (const one of [first, clock, after, editing, free]) one.fields.dispose()
})

// Mutant, red: the build's end read before its wait for the workers' room (`build.closed` checked after `planOf` alone, in `measureOne`):
// the build the editor's field ended takes the room the workers freed and is measured whole, for nothing, the build behind it waiting.
test('a build another session’s field ends while it waits for the workers’ room is measured by none, the build behind taking that room', async () => {
  const cache = createFieldCache()
  const held = heldKernel()
  const editor = session(cache, held.kernel)
  editor.fields.fieldOf(root(await digested(1)))
  await settle()
  const play = session(cache, compiling().kernel, undefined, 1)
  const placed = (await Promise.all([1.5, 1, 2].map(digested))).map(root)
  for (const one of placed) play.fields.fieldOf(one)
  await settle()
  const whole = () => play.wholes.map(({ size }) => size)
  assert.deepEqual(whole(), [1.5], 'the workers full: the shared build waits for their room')
  held.lands.shift()!()
  await settle()
  assert.ok(play.fields.fieldOf(placed[1]), 'the editor’s field ended it')
  play.wholes[0].land()
  await settle()
  assert.deepEqual(whole(), [1.5, 2], 'the room freed goes to the build behind')
  play.wholes[1].land()
  await settle()
  assert.equal(play.fields.building, false)
  assert.equal(measures(play.asked), 0)
  for (const one of [editor, play]) one.fields.dispose()
})

// Mutant, red: the build's end read before its wait for the device's program (`build.closed` checked after `planOf` alone, in
// `measureOne`): the build the editor's field ended is sent to the device once the program lands, for nothing.
test('a build another session’s field ends while the device’s program compiles is not sent to the device', async () => {
  const cache = createFieldCache()
  const held = heldKernel()
  const editor = session(cache, held.kernel)
  editor.fields.fieldOf(root(await digested(1)))
  await settle()
  const program = compiling(dropping)
  const play = session(cache, program.kernel)
  const placed = root(await digested(1))
  play.fields.fieldOf(placed)
  await settle()
  held.lands.shift()!()
  await settle()
  assert.ok(play.fields.fieldOf(placed), 'the editor’s field ended it')
  assert.equal(play.fields.building, false)
  program.land()
  await settle()
  assert.equal(measures(play.asked), 0, 'nothing sent to the device')
  assert.deepEqual(play.wholes, [])
  for (const one of [editor, play]) one.fields.dispose()
})
