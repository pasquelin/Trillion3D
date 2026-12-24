// The probes traced a share an image (`viewProbeAmortizedTracing`) and the guided rays (`viewProbeGuidedRays`) add no pass nor dispatch and
// change no grid: off, the image is the one it was (`passSplit.test.ts` pins its keys); on, the same kernels over the same groups and grids —
// the work they spare is the rays the screen stage leaves idle and the scene's list, which its indirect arguments shorten on the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagePasses } from './passSplit.fixture.ts'
import { kernelShapeOf, viewProbeSources, type KernelSource } from './kernels.ts'
import { raysShader } from './importanceWgsl.ts'
import { createViewProbeParams } from './params.ts'
import { IMAGE_READS } from './imageReads.fixture.ts'
import {
  VIEW_PROBE_PARAMS,
  VIEW_PROBE_PARAMS_BYTES,
  viewProbeGeometry,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'

const keysOf = async (options: Record<string, unknown>) =>
  (await imagePasses(options)).map((pass) => pass.map((dispatch) => dispatch.key))

test('off, an image is the one it was; on, it dispatches the same kernels over the same grids, the screen trace alone reading more', async () => {
  const plain = await keysOf({})
  assert.deepEqual(
    await keysOf({ viewProbeAmortizedTracing: false, viewProbeGuidedRays: false }),
    plain,
  )
  const elseThanTrace = (keys: string[][]) =>
    keys.map((pass) => pass.map((key) => (key.startsWith('traceScreen:') ? 'traceScreen' : key)))
  const both = await keysOf({ viewProbeAmortizedTracing: true, viewProbeGuidedRays: true })
  assert.deepEqual(elseThanTrace(both), elseThanTrace(plain))
  assert.notDeepEqual(both, plain)
})

test('the kernels read the period and the guided rays only where they are on and the image can take them: a history to reuse, the importance sampling to guide', () => {
  const held = new Uint32Array(VIEW_PROBE_PARAMS.words)
  const device = {
    queue: {
      writeBuffer(_: unknown, __: number, words: Uint32Array, first: number, count: number) {
        held.set(words.subarray(first, first + count), first)
      },
    },
  } as unknown as GPUDevice
  const shares = (options: Record<string, unknown>, history = true) => {
    const settings = viewProbeSettings(options)
    const write = createViewProbeParams(device, { size: VIEW_PROBE_PARAMS_BYTES } as GPUBuffer)
    write(viewProbeGeometry(1920, 1080, settings), settings, { ...IMAGE_READS, history, frame: 3 })
    return Array.from(held.subarray(VIEW_PROBE_PARAMS.at.lit + 2, VIEW_PROBE_PARAMS.at.lit + 4))
  }
  const both = { viewProbeAmortizedTracing: true, viewProbeGuidedRays: true }
  assert.deepEqual(shares({}), [0, 0])
  assert.deepEqual(shares(both), [4, 32])
  assert.deepEqual(shares(both, false), [0, 32], 'no history: every probe is traced')
  assert.deepEqual(shares({ ...both, viewProbeImportanceSampling: false }), [4, 0])
  // The images the occlusion is held over, where the guided rays lengthen the light's alone.
  const { at } = VIEW_PROBE_PARAMS
  shares(both)
  assert.deepEqual([held[at.counts], held[at.frames + 1]], [20, 10])
  shares({})
  assert.deepEqual([held[at.counts], held[at.frames + 1]], [10, 0])
})

test('each setting changes the text of its own kernels alone, and the binding of what they read', () => {
  const sourcesOf = (options: Record<string, unknown>) =>
    viewProbeSources(
      kernelShapeOf(viewProbeSettings(options)),
      undefined,
      undefined,
      undefined,
      undefined,
      false,
    ) as Record<string, KernelSource<string>>
  const plain = sourcesOf({})
  const changed = (options: Record<string, unknown>) =>
    Object.entries(sourcesOf(options))
      .filter(([name, source]) => source.code !== plain[name].code)
      .map(([name, source]) => {
        assert.notEqual(source.key, plain[name].key, `${name} keyed apart`)
        return `${name}+${source.entries.length - plain[name].entries.length}`
      })
  assert.deepEqual(changed({ viewProbeAmortizedTracing: true }), [
    'screenData+0',
    'traceScreen+4',
    'composite+0',
    'spatial+0',
  ])
  assert.deepEqual(changed({ viewProbeGuidedRays: true }), [
    'rays+0',
    'composite+0',
    'spatial+0',
    'temporal+0',
    'young+0',
  ])
})

test('the guided rays’ kernel holds none of the sort it does not run, nor its merges', () => {
  const guided = raysShader(8, 8, [4, 4], undefined, true)
  for (const name of ['raysSort(', 'fn spRefine', '> subdivided', '> rays:'])
    assert.ok(!guided.includes(name), name)
  assert.ok(raysShader(8, 8, [4, 4]).includes('fn raysSort'))
})
