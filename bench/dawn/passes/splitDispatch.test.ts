import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pipelineName, splitComputePass } from './splitDispatch.ts'

/** A pass begun under `label` that writes down what is asked of it. */
function recorder() {
  const log: string[] = []
  const begin = (label: string) => {
    log.push(`begin ${label}`)
    return {
      setPipeline: () => log.push('pipeline'),
      setBindGroup: (i: number, _g: unknown, offsets?: number[]) =>
        log.push(`group ${i}${offsets ? ` [${offsets.join(',')}]` : ''}`),
      dispatchWorkgroups: (x: number) => log.push(`dispatch ${x}`),
      dispatchWorkgroupsIndirect: (_b: unknown, offset: number) => log.push(`indirect ${offset}`),
      end: () => log.push('end'),
    } as unknown as GPUComputePassEncoder
  }
  return { log, begin }
}

test('each dispatch runs in a pass of its own, its pipeline and groups set again', () => {
  const { log, begin } = recorder()
  const pass = splitComputePass('probes', begin)
  const pipeline = {} as GPUComputePipeline
  const offsets = new Uint32Array([256])
  pass.setBindGroup(1, {} as GPUBindGroup)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, {} as GPUBindGroup, offsets)
  offsets[0] = 512
  pass.pushDebugGroup('kept out')
  pass.dispatchWorkgroups(4)
  pass.popDebugGroup()
  pass.dispatchWorkgroupsIndirect({} as GPUBuffer, 16)
  pass.end()
  assert.deepEqual(log, [
    'begin probes · kernel',
    'pipeline',
    'group 1',
    'group 0 [256]',
    'dispatch 4',
    'end',
    'begin probes · kernel',
    'pipeline',
    'group 1',
    'group 0 [256]',
    'indirect 16',
    'end',
  ])
})

test('a pass that dispatches nothing begins none', () => {
  const { log, begin } = recorder()
  const pass = splitComputePass('empty', begin)
  pass.setPipeline({} as GPUComputePipeline)
  pass.end()
  assert.deepEqual(log, [])
})

test('a split pass ending tells its first piece and its last, neither where it dispatched nothing', () => {
  const pieces: GPUComputePassEncoder[] = []
  const told: (GPUComputePassEncoder | undefined)[][] = []
  const begin = () => {
    const piece = { setPipeline() {}, dispatchWorkgroups() {}, end() {} }
    pieces.push(piece as unknown as GPUComputePassEncoder)
    return pieces.at(-1)!
  }
  const pass = splitComputePass('reflection scene', begin, (first, last) =>
    told.push([first, last]),
  )
  for (let k = 0; k < 3; k++) pass.dispatchWorkgroups(1)
  pass.end()
  assert.deepEqual([...told], [[pieces[0], pieces[2]]])
  splitComputePass('empty', begin, (first, last) => told.push([first, last])).end()
  assert.deepEqual(
    told.at(-1),
    [undefined, undefined],
    "no piece: told still, so the engine's pair is given none",
  )
})

test("a pipeline is named by its label, its module's and its entry point, the session's tags left out", () => {
  const of = (label: string | undefined, module: string, entryPoint?: string) =>
    pipelineName({
      label,
      layout: 'auto',
      compute: { module: { label: module } as GPUShaderModule, entryPoint },
    })
  assert.equal(of('@t3d:1', 'ViewProbe_trace @t3d:1', 'traceScreen'), 'ViewProbe_trace traceScreen')
  assert.equal(of('TAA_UPDATE @t3d:1 @t3d:1', 'taa @t3d:1', 'main'), 'TAA_UPDATE main')
  assert.equal(of(undefined, '', undefined), 'module')
})
