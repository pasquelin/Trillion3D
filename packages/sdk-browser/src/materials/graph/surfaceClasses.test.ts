// The graph classes are the page's, one table for every world on it, and each world's census says
// only what that world wears (`surfaceClasses.ts`): a class a world wears keeps its key whatever
// another world's census says, and its key is given back once no world wears it, its own world's
// end included (`forgetGraphClassWearer`, at `disposeVis`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SurfaceProgram } from './surfaceProgram.ts'
import {
  classIdentity,
  classStands,
  forgetGraphClassWearer,
  graphClassKey,
  graphClassOf,
  releaseGraphClasses,
} from './surfaceClasses.ts'
import { disposeVis } from '../../frame/io/drops.ts'
import { settledRt } from '../../frame/loop/hold.fixture.ts'
import { createWebgpuVisState } from '../../frame/backend/state/visState.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { sessionHandle, sharedGpuDevice } from '../../gpu/core/sessionHandle.ts'
import { pipelinesKept } from '../../gpu/core/pipelineCache.ts'
import { buildComputePipeline } from '../../lighting/deferred/fullscreen.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** A stand-in for the program of `name`: the classes read only its text (`compiled.key`). */
const program = (name: string) => ({ compiled: { key: name } }) as unknown as SurfaceProgram

/** `censuses` censuses of `wearer` wearing `keys`. */
const censuses = (wearer: object, keys: number[], count = 3) => {
  for (let k = 0; k < count; k++) releaseGraphClasses(keys, wearer)
}

/** Whether the class of `key` was let go: its key stands for it no more (`classStands`). */
const letGo = (key: number) => !classStands(key, classIdentity(key))

test("a world's census frees none of the classes another world wears", () => {
  const preview = {},
    scene = {}
  const worn = graphClassKey(program('two worlds: the preview'), 1)!
  releaseGraphClasses([worn], preview)
  const own = graphClassKey(program('two worlds: the scene'), 1)!
  // The scene draws on, image after image, its surfaces alone in its census.
  censuses(scene, [own])
  const before = classIdentity(worn)
  const next = graphClassKey(program('two worlds: the scene, later'), 1)!
  assert.notEqual(next, worn, "a new class takes no key the preview's surfaces still read")
  assert.equal(classIdentity(worn), before, "the preview's pipelines stand")
  assert.equal(graphClassOf(worn)?.program.compiled.key, 'two worlds: the preview')
  assert.equal(graphClassKey(program('two worlds: the preview'), 1), worn, 'asked again: its key')
})

test('a class one world freed and another wears is in use again, and freed once neither does', () => {
  const first = {},
    second = {}
  const shared = graphClassKey(program('one material, two worlds'), 2)!
  const released = () => graphClassOf(shared)!.released !== undefined
  releaseGraphClasses([shared], first)
  // The first world stops wearing it, then the second wears it: in use again.
  releaseGraphClasses([], first)
  assert.ok(released(), 'worn by no world: released')
  releaseGraphClasses([shared], second)
  assert.ok(!released(), "the second world's census takes it back")
  censuses(first, [])
  assert.ok(!released(), "the first world's censuses free none of the second's")
  // Neither wears it: released, its key free two censuses later.
  censuses(second, [])
  assert.ok(released())
  forgetGraphClassWearer(first)
  forgetGraphClassWearer(second)
})

test('the censuses keep no world: one counted, then dropped unforgotten, is collected', async () => {
  const key = graphClassKey(program('a world dropped unforgotten'), 4)!
  let dropped: WeakRef<object> | undefined
  ;(() => {
    const wearer = {}
    dropped = new WeakRef(wearer)
    releaseGraphClasses([key], wearer)
    censuses(wearer, [key])
  })()
  assert.ok(await collectUntil(() => dropped!.deref() === undefined), 'its world collected')
})

test("a world's end gives back the keys of the classes it alone wore", () => {
  const ended = { ...settledRt(), vis: createWebgpuVisState() },
    other = {}
  const alone = graphClassKey(program('a world that ends'), 4)!
  const released = () => graphClassOf(alone)!.released !== undefined
  releaseGraphClasses([alone], ended.vis)
  censuses(other, [])
  assert.ok(!released(), 'its world still wears it')
  disposeVis(ended as never)
  assert.ok(released(), 'its world gone: released')
  forgetGraphClassWearer(other)
})

// A class no world wears is let go two censuses on (`LET_GO`): no set holds its pipelines any more,
// the device keeps them a while (`lingerPipelines`), so the shape given back — an edit undone, a
// world opened again — finds them made. Where they went only once another class took the key: an
// edit left the last shape's pipelines held for as long as no new class came.
test('a class no world wears is let go two censuses on: its pipelines held no more, found again unmade', async () => {
  const { device, computePipelines } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:classes')
  const shared = sharedGpuDevice(handle)
  const code = '@compute @workgroup_size(1) fn main() {}'
  const describe = () => ({
    layout: 'auto' as const,
    compute: { module: handle.createShaderModule({ code }), entryPoint: 'main' },
  })
  const key = graphClassKey(program('a class edited away'), 8)!
  const made = graphClassOf(key)!
  await buildComputePipeline(handle, describe(), made)
  const wearer = {}
  releaseGraphClasses([key], wearer)
  const { held } = pipelinesKept(shared)
  // Worn by none from the next census on: released, then let go two censuses later.
  censuses(wearer, [], 2)
  assert.ok(!letGo(key) && pipelinesKept(shared).held === held, 'a census after: kept')
  censuses(wearer, [], 1)
  assert.ok(letGo(key), 'let go')
  assert.equal(classStands(key, made), false, 'out of every set of its pipelines')
  assert.deepEqual(pipelinesKept(shared), { kept: 1, held: held - 1 }, 'kept a while, by none')
  // The shape given back: its class again, its pipeline found made.
  assert.equal(graphClassKey(program('a class edited away'), 8), key)
  assert.ok(!letGo(key) && classStands(key, made), 'in use once more')
  await buildComputePipeline(handle, describe(), made)
  assert.equal(computePipelines.length, 1, 'compiled once')
  assert.equal(pipelinesKept(shared).held, held, 'held again')
  forgetGraphClassWearer(wearer)
})

// A set not pruned yet — the path tracer's shade before its prune — may ask a pipeline of a class
// after it was let go, the class its owner: the device lingered what it held before, not this one.
// Once another class takes its key, the class is gone and what it held goes with it; where nothing
// let it go, the device kept it for its life.
test('a pipeline asked for a class after it was let go goes once another class takes its key', async () => {
  const { device } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:classes')
  const shared = sharedGpuDevice(handle)
  const key = graphClassKey(program('a class asked after its let-go'), 16)!
  const made = graphClassOf(key)!
  const wearer = {}
  censuses(wearer, [], 3)
  assert.ok(letGo(key), 'worn by none: let go')
  const { held } = pipelinesKept(shared)
  const code = '@compute @workgroup_size(1) fn late() {}'
  const module = handle.createShaderModule({ code })
  await buildComputePipeline(
    handle,
    { layout: 'auto', compute: { module, entryPoint: 'late' } },
    made,
  )
  assert.equal(pipelinesKept(shared).held, held + 1, 'held by the class')
  // Classes made until one takes its key: the oldest let go first.
  for (let k = 0; k < 64 && graphClassOf(key) === made; k++)
    graphClassKey(program(`a class that takes a key ${k}`), 16)
  assert.notEqual(graphClassOf(key), made, 'its key taken')
  assert.equal(pipelinesKept(shared).held, held, 'held by none')
  forgetGraphClassWearer(wearer)
})
