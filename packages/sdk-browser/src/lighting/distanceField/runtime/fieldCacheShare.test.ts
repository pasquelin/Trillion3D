// The page's run-time fields shared between sessions as their builds run (`fieldCache.ts`, `keptFields.ts`, #1605): two sessions opening
// on the same meshes at once build each field once, the second racing the first's build, never waiting for it alone — it goes at its
// own session's pace, which a world no longer drawn holds —; a session on a world's clock takes none, so its fields land in the same
// frames run after run; a session let go before the field it took lands ends with nothing told.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createFieldCache, fieldKeyOf } from './fieldCache.ts'
import { bytesOf, digested, session } from './fieldCache.fixture.ts'
import { dropping, root, settle } from './runtimeFields.fixture.ts'
import { sessionFieldCache } from './sessionFields.ts'

/** A kernel whose measures land when the test lets them (`lands`, in the order asked). */
function heldKernel() {
  const lands: (() => void)[] = []
  const kernel: VoxelKernel = (job, land) =>
    new Promise((done) => lands.push(() => done(dropping(job, land))))
  return { kernel, lands }
}

/** The measures among the steps a session's builds took. */
const measures = (asked: string[]) => asked.filter((step) => step === 'measure').length

// Mutants, each red: the build under way not handed to the asks of its triangles (`take` as `entries.touch(key)`: the game measures
// them again); the game waiting for the editor's build alone (`raced` leaving `build` out of the line: it builds nothing once the
// editor is let go, its field never coming); a build left by the one it raced not made the page's (`build.lands = …` dropped in
// `raced`: a third session builds again).
test('two sessions missing the same triangles at once build them once, the second racing the first, never waiting for it alone', async () => {
  const cache = createFieldCache()
  const editor = session(cache)
  const game = heldKernel()
  const play = session(cache, game.kernel)
  const ahead = root(await digested(1.5))
  const [mine, theirs] = [root(await digested(1)), root(await digested(1))]
  editor.fields.fieldOf(mine)
  play.fields.fieldOf(ahead)
  play.fields.fieldOf(theirs)
  await settle()
  assert.ok(
    play.fields.fieldOf(theirs),
    'the editor’s field, while the game measures the one ahead',
  )
  assert.deepEqual(bytesOf(play.fields.fieldOf(theirs)!), bytesOf(editor.fields.fieldOf(mine)!))
  game.lands.shift()!()
  await settle()
  assert.equal(measures(play.asked), 1, 'the game measured the one ahead alone')
  assert.deepEqual(
    play.records.map((record) => record.cached),
    [true, false],
  )
  // The editor let go while its build runs: the game builds the field itself, for the page.
  const stalled = heldKernel()
  const editing = session(cache, stalled.kernel)
  const later = heldKernel()
  const playing = session(cache, later.kernel)
  editing.fields.fieldOf(root(await digested(0.75)))
  playing.fields.fieldOf(root(await digested(1.25)))
  const placed = root(await digested(0.75))
  playing.fields.fieldOf(placed)
  await settle()
  editing.fields.dispose()
  later.lands.shift()!()
  await settle()
  later.lands.shift()!()
  await settle()
  assert.ok(playing.fields.fieldOf(placed), 'built by the game, its editor let go')
  const third = session(cache)
  third.fields.fieldOf(root(await digested(0.75)))
  await settle()
  assert.deepEqual(third.asked, [], 'and kept for the page')
  for (const one of [editor, play, playing, third]) one.fields.dispose()
})

// Mutant, red: `sessionFieldCache` reading the page whatever the clock (`rt.context.worldImageClock === true ?` dropped): a session on
// a world's clock takes the field another built, landing it in other frames than a run that built it.
test('a session on a world’s clock builds a field the page keeps, and keeps its own for the others', async () => {
  const clocked = { context: { worldImageClock: true } } as unknown as WebgpuPagesRuntime
  const free = { context: {} } as unknown as WebgpuPagesRuntime
  const tree = await digested(0.375)
  const first = session(sessionFieldCache(free))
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
  const after = session(sessionFieldCache(free))
  after.fields.fieldOf(root(await digested(0.375)))
  await settle()
  assert.deepEqual(after.asked, [], 'a session off the clock takes it')
  for (const one of [first, clock, after]) one.fields.dispose()
})

// Mutant, red: a field taken landed whatever became of the session (`close` without its `fields.abort.signal.aborted` return): the
// version moves, the field is told built and its record told, in a session let go.
test('a session let go between the ask of a kept field and its landing ends its build with nothing told nor kept', async () => {
  const cache = createFieldCache()
  const editor = session(cache)
  const tree = await digested(1)
  editor.fields.fieldOf(root(tree))
  await settle()
  const kept = cache.take(fieldKeyOf(tree, false)!)
  const game = session(cache)
  const placed = root(await digested(1))
  game.fields.fieldOf(placed)
  assert.equal(game.fields.building, true)
  game.fields.dispose()
  await game.fields.settled(() => new Promise(() => {}))
  assert.equal(game.fields.building, false, 'its build ended')
  assert.equal(game.fields.awaits(placed), false)
  assert.equal(game.fields.version, 0, 'nothing placed')
  assert.equal(game.built(), 0, 'nothing told built')
  assert.deepEqual(game.records, [], 'no record')
  assert.equal(game.fields.fieldOf(placed), undefined)
  assert.equal(cache.take(fieldKeyOf(tree, false)!), kept, 'the page’s field as it was')
  editor.fields.dispose()
})
