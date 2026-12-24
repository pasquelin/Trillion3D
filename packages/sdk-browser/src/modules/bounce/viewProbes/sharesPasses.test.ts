// The probes traced a share an image (`viewProbeAmortizedTracing`) and the guided rays (`viewProbeGuidedRays`) add no pass nor dispatch:
// off, the image is the one it was (`passSplit.test.ts` pins its keys); on, the same kernels in the same passes, the light a probe reuses kept
// apart. The work they spare is the rays the screen stage leaves idle and the scene's list, which its indirect arguments shorten on the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagePasses } from './passSplit.fixture.ts'
import { kernelShapeOf, viewProbeSources, type KernelSource } from './kernels.ts'
import { raysShader } from './importanceWgsl.ts'
import { filterGroups, traceGroups } from './traceGroups.ts'
import type { GroupParts } from './groupParts.ts'
import { COMPOSITE_BINDINGS } from './compositeWgsl.ts'
import { SPATIAL_BINDINGS } from './spatialWgsl.ts'
import { TRACE_SCREEN_BINDINGS } from './traceWgsl.ts'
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

test('off, an image is the one it was; on, it dispatches the same kernels in the same passes, three alone binding what a probe reuses', async () => {
  const plain = await keysOf({})
  assert.deepEqual(
    await keysOf({ viewProbeAmortizedTracing: false, viewProbeGuidedRays: false }),
    plain,
  )
  const both = await keysOf({ viewProbeAmortizedTracing: true, viewProbeGuidedRays: true })
  const named = (keys: string[][]) => keys.map((pass) => pass.map((key) => key.split(':')[0]))
  assert.deepEqual(named(both), named(plain))
  // The trace reads the last image's light, which the composite writes apart and the filter's first pass alone reads.
  const other = both.flat().filter((key, at) => key !== plain.flat()[at])
  assert.deepEqual(
    other.map((key) => key.split(':')[0]),
    ['traceScreen', 'composite', 'spatialFilter'],
  )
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

test('the light a probe reuses is the composite’s, in a texture no pass of the filter writes; off, the two that take turns are the only ones', () => {
  type Group = { entries: { binding: number; resource: unknown }[] }
  /** The textures the composite writes, each pass of the filter reads then writes, and a reused probe reads. */
  const wired = (unfiltered: string | undefined, passes: number) => {
    const named = { gather: ['g0', 'g1'], unfiltered, mips: { levels: [] } }
    const r = new Proxy(named, { get: (of, k) => Reflect.get(of, k) ?? (k in of ? undefined : []) })
    const parts = {
      device: { createBindGroup: (group: Group) => group },
      r,
      inputs: { field: { readEntries: () => [] }, hit: {} },
      features: { amortized: true },
      turn: 0,
      last: 1,
      final: passes % 2,
      ranks: Array.from({ length: passes }, () => ({})),
      common: {},
      probe: {},
      records: {},
    } as unknown as GroupParts
    const kernels = new Proxy({ mips: [] }, { get: (of, k) => Reflect.get(of, k) ?? {} }) as never
    const at = (group: unknown, binding: number) =>
      (group as Group).entries.find((entry) => entry.binding === binding)?.resource
    const filter = filterGroups(parts, kernels)
    const { gatherIn, gatherOut } = SPATIAL_BINDINGS.at
    return [
      at(filter.composite, COMPOSITE_BINDINGS.at.gather),
      filter.spatial.map((pass) => `${at(pass, gatherIn)}>${at(pass, gatherOut)}`).join(),
      at(traceGroups(parts, kernels).traceScreen, TRACE_SCREEN_BINDINGS.at.historyGather),
    ]
  }
  assert.deepEqual(wired('own', 3), ['own', 'own>g1,g1>g0,g0>g1', 'own'])
  assert.deepEqual(wired('own', 0), ['g0', '', 'g0'], 'no pass: the composite’s is the final one')
  assert.equal(wired(undefined, 3)[1], 'g0>g1,g1>g0,g0>g1')
})
