// The diff of the instances' boxes and their state per view on a GPU (`castDiffWgsl.ts`, `castDiff.ts`): over sequences of
// frames (`castWalk.fixture.ts`) — placements moved, moved back, carried far, removed, moved and removed in one frame, their
// words and worlds turned, arrivals, the placements, their words' count and the views grown, images dropped — the kernels that walk the
// placements the CPU lists (`castDiffList.ts`) leave the memory, the placements' words and the list of shadow changes as
// the kernels that walk every placement leave them, word for word: the list's header as it is, its records as a set, the
// GPU's appends taking any order. On most frames the walk lists fewer placements than the roots hold.
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/cast-walk.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { bufferEntries } from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { f64WordsInto } from '../../../packages/math/src/float/bits.ts'
import { MATRIX_VALUES } from '../../../packages/math/src/batch/strides.ts'
import {
  dispatchRows,
  WORKGROUP_THREADS,
} from '../../../packages/sdk-browser/src/gpu/dispatch/grid.ts'
import {
  CAST_DIFF_ENTRY,
  CAST_DIFF_WGSL,
  CAST_INSTANCE_STATE_ENTRY,
} from '../../../packages/sdk-browser/src/lighting/shadows/casters/castDiffWgsl.ts'
import {
  CAST_HEADER_WORDS,
  CAST_RECORD_WORDS,
} from '../../../packages/sdk-browser/src/lighting/shadows/casters/castChanges.ts'
import {
  CAST_STATE_WORDS,
  rootWordsLength,
} from '../../../packages/sdk-browser/src/lighting/shadows/casters/rowBuffers.ts'
import { ROOT_BOX_DOUBLES } from '../../../packages/sdk-browser/src/placement/roots/rootWorldSends.ts'
import { boxWords } from '../../../packages/sdk-browser/src/lighting/shadows/casters/castDiffKernel.fixture.ts'
import {
  playWalks,
  recordsOf,
  walkFrames,
  type WalkAsk,
} from '../../../packages/sdk-browser/src/lighting/shadows/casters/castWalk.fixture.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

/** The placements the buffers hold room for, the frames played, the records a list holds. */
const CAPACITY = 300,
  FRAMES = 120,
  RECORDS = 4096

type Gpu = NonNullable<Awaited<ReturnType<typeof openGpuDevice>>>

/** The diff's buffers on `gpu`, bound in the order of its bindings (`castDiffWgsl.ts`): the walk, the boxes, the words,
 *  the memory, the list, the worlds, the arrivals, the diff's parameters, the placements listed. */
function castBuffers(gpu: Gpu) {
  const { STORAGE, UNIFORM, COPY_DST, COPY_SRC } = GPUBufferUsage
  const make = (bytes: number, usage: number) =>
    gpu.buffer(Math.max(16, bytes), usage | COPY_DST | COPY_SRC)
  return {
    walk: make(16, UNIFORM),
    boxes: make(CAPACITY * ROOT_BOX_DOUBLES * 8, STORAGE),
    words: make(rootWordsLength(CAPACITY) * 4, STORAGE),
    state: make(CAPACITY * CAST_STATE_WORDS * 4, STORAGE),
    changes: make((CAST_HEADER_WORDS + RECORDS * CAST_RECORD_WORDS) * 4, STORAGE),
    worlds: make(CAPACITY * MATRIX_VALUES * 8, STORAGE),
    arrived: make(Math.ceil(CAPACITY / 32) * 4, STORAGE),
    diff: make(16, UNIFORM),
    ranks: make(CAPACITY * 4, STORAGE),
  }
}

/** A kernel of the walk on `gpu` (`WalkKernel`), the diff's and the state's `pipelines` over buffers of its own, and
 *  what a frame left in them. */
function gpuKernel(gpu: Gpu, pipelines: readonly GPUComputePipeline[]) {
  const { device } = gpu,
    b = castBuffers(gpu)
  // Each kernel its group: a group made on one pipeline's own layout binds on that pipeline alone.
  const groups = pipelines.map((pipeline) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: bufferEntries(Object.values(b)),
    }),
  )
  const write = (buffer: GPUBuffer, at: number, words: Uint32Array<ArrayBuffer>) =>
    device.queue.writeBuffer(buffer, at, words)
  const read = async (buffer: GPUBuffer) => [...(await readGpuBuffer(device, buffer, buffer.size))!]
  const countAt = (rootWordsLength(CAPACITY) - 1) * 4
  return {
    place: (r: number, box: number[] | null, word: number) => {
      write(b.boxes, r * ROOT_BOX_DOUBLES * 8, boxWords(box))
      write(b.words, r * 4, Uint32Array.of(word))
    },
    world: (r: number, x: number) => {
      const double = new Uint32Array(2)
      f64WordsInto(double, 0, x)
      write(b.worlds, (r * MATRIX_VALUES + 12) * 8, double)
    },
    count: (n: number) => write(b.words, countAt, Uint32Array.of(n)),
    frame(ask: WalkAsk) {
      write(b.changes, 0, new Uint32Array(CAST_HEADER_WORDS))
      const arrived = new Uint32Array(Math.ceil(CAPACITY / 32))
      for (const rank of ask.arrivals) arrived[rank >> 5]! |= 1 << (rank & 31)
      write(b.arrived, 0, arrived)
      write(b.diff, 0, Uint32Array.of(ask.quiet ? 1 : 0, ask.views, ask.arrivals.length ? 1 : 0, 0))
      const listed = ask.walk ? ask.walk.length : ask.roots
      write(b.walk, 0, Uint32Array.of(ask.roots, listed, ask.walk ? 0 : 1, 0))
      if (ask.walk?.length) write(b.ranks, 0, Uint32Array.from(ask.walk))
      if (!listed) return
      const encoder = device.createCommandEncoder(),
        pass = encoder.beginComputePass()
      for (const [k, runs] of [ask.diff, ask.state].entries()) {
        if (!runs) continue
        pass.setPipeline(pipelines[k]!)
        pass.setBindGroup(0, groups[k]!)
        dispatchRows(pass, ceilDiv(listed, WORKGROUP_THREADS))
      }
      pass.end()
      device.queue.submit([encoder.finish()])
    },
    async held() {
      const [state, words, changes] = await Promise.all([b.state, b.words, b.changes].map(read))
      const header = changes!.slice(0, CAST_HEADER_WORDS)
      return { state: state!, words: words!, header, records: recordsOf(changes!) }
    },
  }
}

/** The frames of `seed` played on two kernels of the GPU, one walking every placement and one the listed: the frames
 *  where what they left parted, and how many frames ran, walked fewer placements and named boxes. */
async function play(seed: number) {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('no WebGPU adapter')
  const { module, compilation } = await gpu.compile(CAST_DIFF_WGSL)
  if (compilation.length) throw new Error(compilation.join('\n'))
  const pipelines = await Promise.all(
    [CAST_DIFF_ENTRY, CAST_INSTANCE_STATE_ENTRY].map((entryPoint) =>
      gpu.device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } }),
    ),
  )
  const full = gpuKernel(gpu, pipelines),
    listed = gpuKernel(gpu, pipelines)
  const parted: string[] = []
  const seen = { frames: 0, fewer: 0, named: 0 }
  await playWalks(walkFrames(seed, CAPACITY, FRAMES), full, listed, async (f, ask, walked) => {
    const [a, b] = await Promise.all([full.held(), listed.held()])
    for (const key of ['state', 'words', 'header', 'records'] as const)
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) parted.push(`frame ${f}: ${key}`)
    seen.frames++
    if (walked < ask.roots) seen.fewer++
    seen.named += a.header[0]!
  })
  const adapter = (await gpu.fermer()).court
  return { adapter, parted, ...seen, errors: gpu.errors }
}

test('on the GPU the kernels that walk the listed placements leave what those that walk every one leave', async () => {
  for (const seed of [3, 11]) {
    const pageErrors: string[] = []
    const run = await runOnDawn(play, seed, pageErrors)
    const { adapter, frames, fewer, named } = run
    console.log(JSON.stringify({ seed, adapter, frames, fewer, named }))
    assert.deepEqual([...run.errors, ...pageErrors], [], `WebGPU errors on ${adapter}`)
    assert.deepEqual(run.parted.slice(0, 8), [], `seed ${seed}: the walks parted`)
    // A proof over walks of every placement, or over frames that name no box, proves nothing.
    assert.ok(fewer * 2 > frames, `seed ${seed}: ${fewer} of ${frames} walked fewer placements`)
    assert.ok(named > 0, `seed ${seed}: boxes were named`)
  }
})
