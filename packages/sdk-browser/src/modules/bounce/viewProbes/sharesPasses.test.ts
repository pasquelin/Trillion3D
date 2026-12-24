// The probes traced a share an image (`viewProbeAmortizedTracing`) add no pass nor dispatch:
// off, the image is the one it was (`passSplit.test.ts` pins its keys); on, the same kernels in the same passes, the light a probe reuses kept
// apart. The work they spare is the rays the screen stage leaves idle and the scene's list, which its indirect arguments shorten on the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagePasses } from './passSplit.fixture.ts'
import { kernelShapeOf, viewProbeSources, type KernelSource } from './kernels.ts'
import { filterGroups, traceGroups } from './traceGroups.ts'
import type { GroupParts } from './groupParts.ts'
import { COMPOSITE_BINDINGS } from './compositeWgsl.ts'
import { SPATIAL_BINDINGS } from './spatialWgsl.ts'
import { TRACE_SCREEN_BINDINGS } from './traceWgsl.ts'
import { reservedNames, unbalanced, unresolvedNames } from '../../../gpu/core/wgslNames.fixture.ts'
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
  assert.deepEqual(await keysOf({ viewProbeAmortizedTracing: false }), plain)
  const on = await keysOf({ viewProbeAmortizedTracing: true })
  const named = (keys: string[][]) => keys.map((pass) => pass.map((key) => key.split(':')[0]))
  assert.deepEqual(named(on), named(plain))
  // The trace reads the last image's light, which the composite writes apart and the filter's first pass alone reads.
  const other = on.flat().filter((key, at) => key !== plain.flat()[at])
  assert.deepEqual(
    other.map((key) => key.split(':')[0]),
    ['traceScreen', 'composite', 'spatialFilter'],
  )
})

test('the kernels read the period only where it is on and the image can take it: a history to reuse', () => {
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
    return held[VIEW_PROBE_PARAMS.at.lit + 2]
  }
  const on = { viewProbeAmortizedTracing: true }
  assert.equal(shares({}), 0)
  assert.equal(shares(on), 4)
  assert.equal(shares(on, false), 0, 'no history: every probe is traced')
})

const sourcesOf = (options: Record<string, unknown>) =>
  viewProbeSources(
    kernelShapeOf(viewProbeSettings(options)),
    undefined,
    undefined,
    undefined,
    undefined,
    false,
  ) as Record<string, KernelSource<string>>

test('the setting changes the text of its own kernels alone, and the bindings of the trace', () => {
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
    'traceScene+0',
    'composite+0',
    'spatial+0',
  ])
  // The extra occlusion of the last image is one more, where the probes keep one.
  const open = { viewProbeExtraAmbientOcclusion: true }
  const screen = (options: Record<string, unknown>) =>
    sourcesOf({ ...open, ...options }).traceScreen!.entries.length
  assert.equal(screen({ viewProbeAmortizedTracing: true }) - screen({}), 5)
})

test('the setting’s programs declare every name they use, none reserved, and read what their groups bind, the extra occlusion kept or not', () => {
  // The bindings a program declares that its group has none for: a scene stage holds some no entry of its own reaches.
  const unbound = ({ code, entries }: KernelSource<string>) => {
    const bound = new Set(entries.map(({ binding }) => binding))
    const named = [...code.matchAll(/@group\(0\) @binding\((\d+)\)/g)].map((m) => Number(m[1]))
    return named.filter((binding) => !bound.has(binding))
  }
  for (const viewProbeExtraAmbientOcclusion of [false, true]) {
    const plain = sourcesOf({ viewProbeExtraAmbientOcclusion })
    const on = sourcesOf({ viewProbeExtraAmbientOcclusion, viewProbeAmortizedTracing: true })
    for (const name of ['screenData', 'traceScreen', 'traceScene', 'composite', 'spatial']) {
      const { code } = on[name]!
      const faults = [unresolvedNames(code), reservedNames(code), unbalanced(code)]
      assert.deepEqual(faults, [[], [], ''], name)
      assert.deepEqual(unbound(on[name]!), unbound(plain[name]!), name)
    }
  }
})

test('the light a probe reuses is the composite’s, in a texture no pass of the filter writes; off, the two that take turns are the only ones', () => {
  type Group = { entries: { binding: number; resource: unknown }[] }
  /** The textures the composite writes, each pass of the filter reads then writes, and a reused probe reads. */
  const wired = (unfiltered: string | undefined, passes: number) => {
    const named = {
      gather: ['g0', 'g1'],
      unfiltered,
      extraAo: ['a0', 'a1'],
      unfilteredAo: unfiltered && 'open',
      mips: { levels: [] },
    }
    const r = new Proxy(named, { get: (of, k) => Reflect.get(of, k) ?? (k in of ? undefined : []) })
    const parts = {
      device: { createBindGroup: (group: Group) => group },
      r,
      inputs: { field: { readEntries: () => [] }, hit: {} },
      features: { amortized: true, extraAo: true },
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
    const { gatherIn, gatherOut, aoIn, aoOut } = SPATIAL_BINDINGS.at
    return [
      at(filter.composite, COMPOSITE_BINDINGS.at.gather),
      filter.spatial.map((pass) => `${at(pass, gatherIn)}>${at(pass, gatherOut)}`).join(),
      at(traceGroups(parts, kernels).traceScreen, TRACE_SCREEN_BINDINGS.at.historyGather),
      at(filter.composite, COMPOSITE_BINDINGS.at.ao),
      filter.spatial.map((pass) => `${at(pass, aoIn)}>${at(pass, aoOut)}`).join(),
      at(traceGroups(parts, kernels).traceScreen, TRACE_SCREEN_BINDINGS.at.historyOpen),
    ]
  }
  assert.deepEqual(wired('own', 3), [
    ...['own', 'own>g1,g1>g0,g0>g1', 'own'],
    ...['open', 'open>a1,a1>a0,a0>a1', 'open'],
  ])
  assert.deepEqual(
    wired('own', 0),
    ['g0', '', 'g0', 'a0', '', 'a0'],
    'no pass: the composite’s is the final one',
  )
  assert.equal(wired(undefined, 3)[1], 'g0>g1,g1>g0,g0>g1')
})
