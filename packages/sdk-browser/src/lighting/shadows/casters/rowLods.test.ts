// The diff of the instances' boxes (`castDiff.ts`) is asked when the event the reference follows may
// have happened — a placement's world was written, its word was written, the roots grew — and never otherwise; the
// first diff of a memory made anew only remembers; what it followed is remembered when it is
// encoded, and not before its kernel is compiled. A still scene pays no thread; a memory made anew walks every
// placement, a frame after it the placements its lists name (`castDiffList.ts`). And what it names,
// as the reference invalidates an instance: the box a placement leaves in the layer it was cached
// in, the box it enters in the layer it is cached in now (`castDiffWgsl.ts`, run in JavaScript).
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  SHADOW_CHANGE_BOXES,
  createShadowChanges,
} from '../../../../../sdk-core/src/scene/light/shadow/changes.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { castDiffStages, encodeCastDiff, followRoots } from './castDiff.ts'
import { ROOT_BOX_DOUBLES } from '../../../placement/roots/rootWorldSends.ts'
import { createShadowMobility } from './mobility.ts'

/** The diff's kernels compiled, as the preparation asks them (`castDiffStages`). */
const compiledDiff = (device: GPUDevice) =>
  Promise.all(castDiffStages(device).map((stage) => stage.prepare()))

/** A runtime of `roots` placements of one page each, their boxes and worlds on buffers, no world written yet. */
function runtime(roots = 6) {
  const { device, buffers } = fakeDevice()
  const selectionRoots = Array.from({ length: roots }, () => ({
    world: { elements: new Float64Array(16) },
    pages: [{}],
  }))
  const boxes = device.createBuffer({
    size: 64 * 8 * ROOT_BOX_DOUBLES,
    usage: GPUBufferUsage.STORAGE,
  })
  const worlds = device.createBuffer({ size: 64 * 8 * 16, usage: GPUBufferUsage.STORAGE })
  const rt = {
    layout: { selectionRoots, placement: { packedCount: roots } },
    lights: { mobility: createShadowMobility(), changes: createShadowChanges(SHADOW_CHANGE_BOXES) },
    rootWorlds: { held: roots, boxes, worlds },
    rootBoxes: { written: 0 },
    vis: { rootOffsets: { rowOf: () => undefined } },
    context: {},
    gpu: { device },
  } as unknown as WebgpuPagesRuntime
  return { rt, device, selectionRoots, buffers }
}

test('a memory made anew only remembers; later the diff is asked by what changed alone', async () => {
  const { rt, device, selectionRoots } = runtime()
  const { lights } = rt
  const encode = (ask: NonNullable<ReturnType<typeof followRoots>>) => {
    const encoder = device.createCommandEncoder()
    const steps = new ComputeRun().begin(encoder)
    encodeCastDiff(rt, device, steps, ask, encoder)
    steps.end()
  }
  const first = followRoots(rt, device)
  assert.ok(first, 'the first frame asks')
  assert.equal(first.quiet, true, 'a memory made anew names no placement')
  assert.equal(lights.changes.count(), 1, 'and the pages every caster stands in go stale once')
  // The kernel compiling: nothing is remembered, the next frame asks again.
  encode(first)
  assert.equal(followRoots(rt, device)!.diff, true, 'not encoded: asked again')
  await compiledDiff(device)
  const again = followRoots(rt, device)!
  encode(again)
  assert.equal(followRoots(rt, device)!.diff, false, 'a still scene: no diff')
  // The roots pass wrote worlds: the placements it moved may have moved.
  rt.rootBoxes!.written = 1
  const moved = followRoots(rt, device)
  assert.ok(
    moved && !moved.quiet && moved.roots === 6,
    'a world written: the diff, over every placement',
  )
  assert.ok(lights.casts!.appended && lights.casts!.pending >= 12, 'room for two boxes each')
  encode(moved)
  assert.equal(followRoots(rt, device)!.diff, false)
  // A placement's word: it started moving, still at the same revision.
  lights.mobility.move(3, selectionRoots[3].world.elements, true)
  assert.equal(followRoots(rt, device)!.diff, true, 'a word written: the diff')
})

test('the roots grown ask the diff, and the memory keeps the placements it held', async () => {
  const { rt, device, selectionRoots } = runtime(4)
  await compiledDiff(device)
  const first = followRoots(rt, device)!
  const encoder = device.createCommandEncoder()
  const steps = new ComputeRun().begin(encoder)
  encodeCastDiff(rt, device, steps, first, encoder)
  steps.end()
  assert.equal(followRoots(rt, device)!.diff, false)
  const memory = rt.lights.casts!.state
  selectionRoots.push({ world: { elements: new Float64Array(16) }, pages: [{}] })
  rt.rootWorlds!.held = 5
  const grown = followRoots(rt, device)
  assert.ok(grown && !grown.quiet, 'a new placement arrives: it is named')
  assert.ok(rt.lights.casts!.stateRoots >= 5, 'the memory holds room for it')
  assert.notEqual(rt.lights.casts!.state, memory, 'made larger')
})

/** The words of the diff's last buffer of `buffers` labelled `name`. */
function diffWords(buffers: ReturnType<typeof runtime>['buffers'], name: string) {
  const { data } = buffers.findLast(({ label }) => label?.endsWith(`castDiff.${name}`))!
  return [...new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)]
}

/** A frame of `rt` followed and its diff encoded on a command buffer of its own, not settled. */
function encodeFrame(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const encoder = device.createCommandEncoder()
  const steps = new ComputeRun().begin(encoder)
  encodeCastDiff(rt, device, steps, followRoots(rt, device)!, encoder)
  steps.end()
  return encoder
}

test('the kernels walk every placement of a memory made anew, then the placement a word moved alone', async () => {
  const { rt, device, selectionRoots, buffers } = runtime()
  await compiledDiff(device)
  const held = (name: string) => diffWords(buffers, name)
  /** A frame encoded and its command buffer submitted: the walk's placements, those it lists,
   *  whether it walks every one, and the placements listed. */
  const frame = () => {
    commitSubmitted(encodeFrame(rt, device))
    const [roots, listed, whole] = held('walk')
    return [roots, listed, whole, held('ranks').slice(0, whole ? 0 : listed)]
  }
  assert.deepEqual(frame(), [6, 6, 1, []], 'a memory made anew')
  assert.deepEqual(frame(), [6, 6, 1, []], 'the state’s second run')
  rt.lights.mobility.move(3, selectionRoots[3].world.elements, true)
  assert.deepEqual(frame(), [6, 1, 0, [3]], 'a word written: its placement')
})

test('the arrivals an image carried and dropped are read by the next one, one marked before its submit kept', async () => {
  const { rt, device, selectionRoots, buffers } = runtime(4)
  await compiledDiff(device)
  // The first image: every placement arrived; its command buffer dropped, its state run not done.
  dropSubmitted(encodeFrame(rt, device))
  const next = encodeFrame(rt, device)
  assert.equal(diffWords(buffers, 'params')[2], 1, 'the next image reads the arrivals still')
  // A placement appended between that image's encoding and its submit arrives: kept for the next.
  selectionRoots.push({ world: { elements: new Float64Array(16) }, pages: [{}] })
  rt.rootWorlds!.held = 5
  followRoots(rt, device)
  commitSubmitted(next)
  assert.deepEqual([...rt.lights.mobility.arrivals.subarray(0, 1)], [0b10000], 'the one since')
})
