// The bench takes a shader apart by itself: a kernel whose three stages cost what the proof makes
// them cost (a cheap one, a slow loop, a slower one) is cut at each named point in memory, and the
// steps the bench reads are in the order the proof built them, the biggest where the biggest loop is.
// The machine is shared: another job on it only ever adds time to a dispatch. So every variant is
// played once a round, the rounds interleaved — a burst of load lands on all of them, never on one —
// and each keeps its fastest round, the cost of its code with nothing beside it.
import assert from 'node:assert/strict'
import test from 'node:test'
import { setDissect } from '../../../bench/dawn/passes/dissectHooks.ts'
import { stepsOf, type Variant } from '../../../bench/dawn/passes/dissectReport.ts'
import { cutsOf, hashOf } from '../../../bench/dawn/passes/shaderCuts.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { openBenchDevice } from '../../kit/device/benchDevice.ts'
import { kernelOn } from '../../kit/device/computeReadback.ts'

const loop = (n: number, from: string) =>
  `for (var i = 0u; i < ${n}u; i++) { ${from} = fract(${from} * 1.7 + 0.31) + sin(${from}); }`
const KERNEL = /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> out: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  var x = f32(id.x) * 0.001;
  // @cut launch
  ${loop(2000, 'x')}
  // @cut cheap keep: if (x < -1.0e30) { out[0] = x; }
  ${loop(20000, 'x')}
  // @cut slow keep: if (x < -1.0e30) { out[0] = x; }
  ${loop(60000, 'x')}
  out[id.x] = x;
}`

/** How many times each variant is played, interleaved with the others. */
const ROUNDS = 15

type Device = Awaited<ReturnType<typeof openBenchDevice>>

/** The kernel made stopped at `cut` (null: whole): the cut is applied when its module is made. */
function variantOf(device: GPUDevice, hash: string, out: GPUBuffer, cut: string | null) {
  setDissect({ pass: 'kernel', hash, cut })
  return { cut, ...kernelOn(device, KERNEL, out) }
}

/** How many times a dispatch is played again where its pass came back with no timestamp of its own. */
const RESTAMPS = 8

/** One dispatch of `kernel`, its pass time read off the GPU's own timestamps: played again where the
 *  timer lost them (`state` not `ok`, its `ms` a 0 that times nothing), which the fastest round would
 *  otherwise keep for every variant alike. */
async function play({ gpu, device }: Device, kernel: ReturnType<typeof variantOf>) {
  for (let attempt = 0; attempt < RESTAMPS; attempt++) {
    await device.queue.onSubmittedWorkDone()
    gpu.timer.open(device)
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass({ label: 'kernel' })
    pass.setPipeline(kernel.pipeline)
    pass.setBindGroup(0, kernel.bind)
    pass.dispatchWorkgroups(1024)
    pass.end()
    device.queue.submit([encoder.finish()])
    const timed = (await gpu.timer.close())!.passes[0]
    if (timed.state === 'ok') return timed.ms
  }
  throw new Error(`the kernel's pass came back with no timestamp ${RESTAMPS} times in a row`)
}

/** A variant's rounds: its fastest one, and the spread of the middle half. */
function variantFrom(cut: string | null, runs: number[]): Variant {
  const sorted = [...runs].sort((a, b) => a - b)
  const quarter = (q: number) => sorted[Math.round(q * (sorted.length - 1))]
  return { cut, frameMs: sorted[0], passMs: sorted[0], iqrMs: quarter(0.75) - quarter(0.25) }
}

/** The whole shader first and last — how far the machine drifted —, each cut between, in
 *  `ROUNDS` interleaved rounds. */
async function measure(opened: Device, cuts: readonly string[]) {
  const out = opened.device.createBuffer({ size: 1 << 20, usage: GPUBufferUsage.STORAGE })
  const hash = hashOf(KERNEL)
  const whole = variantOf(opened.device, hash, out, null)
  const order = [whole, ...cuts.map((cut) => variantOf(opened.device, hash, out, cut)), whole]
  setDissect(null)
  const runs = order.map((): number[] => [])
  for (let round = 0; round < ROUNDS; round++)
    for (const [i, kernel] of order.entries()) runs[i].push(await play(opened, kernel))
  return order.map((kernel, i) => variantFrom(kernel.cut, runs[i]))
}

test(
  'the steps the bench reads follow the cost the proof put in each stage',
  { timeout: 240_000 },
  async () => {
    const { steps } = await runOnDawn(async () => {
      const cuts = cutsOf(KERNEL).map((c) => c.name)
      return stepsOf(cuts, await measure(await openBenchDevice(), cuts))
    }, null)
    const cost = Object.fromEntries(steps.map((s) => [s.to, s.passMs]))
    assert.ok(
      cost.slow > 2 * cost.cheap,
      `the 20000-turn loop (${cost.slow} ms) costs more than the 2000-turn one (${cost.cheap} ms)`,
    )
    assert.ok(
      cost.end > cost.slow,
      `the 60000-turn tail (${cost.end} ms) costs more than the 20000-turn loop (${cost.slow} ms)`,
    )
    assert.ok(cost.launch < cost.slow, 'the launch costs less than a loop')
  },
)
