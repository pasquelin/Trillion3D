// The traced reflections of the closures past the first: the trace's groups bind the sides of each closure, and the front surface resolves into pixels of its own.
import test from 'node:test'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createScreenReflection } from '../../lighting/reflections/gpu.ts'
import { traceGroups, type TraceInputs } from './trace/traceGroups.ts'
import {
  REFLECTION_TRACE_BINDINGS as B,
  traceLayouts,
} from '../../lighting/reflections/trace/traceBindings.ts'

installGpuGlobals()

/** A device that hands back the descriptor of what it is asked to make, the trace's groups read as they are named. */
const descriptors = {
  features: new Set<string>(),
  createBindGroupLayout: (descriptor: object) => descriptor,
  createBindGroup: (descriptor: object) => descriptor,
} as unknown as GPUDevice
const entryOf = (group: GPUBindGroup, binding: number) =>
  Array.from((group as unknown as GPUBindGroupDescriptor).entries).find(
    (entry) => entry.binding === binding,
  )?.resource

const view = (name: string) => ({ name }) as unknown as GPUTextureView
const deep: object = new Proxy(() => undefined, { get: () => deep, apply: () => deep })

/** The frame's inputs to the trace's groups, named by what they are, with the sides a test adds. */
const traceInputs = (extra: object = {}) =>
  ({
    flags: view('flags'),
    normals: view('normals'),
    lobes: view('lobes'),
    ...extra,
    lights: {},
    fog: { cubemap: {}, sampler: {} },
    field: deep,
    hit: deep,
    vectors: view('vectors'),
    layerMotion: view('layer motion'),
    movers: { name: 'movers' },
    blue: view('blue'),
  }) as unknown as TraceInputs

test('the groups of a closure past the first bind its flags, its normals and roughness, its grids, its resolved pixels and its layers of the target; the kernels are the first closure’s', () => {
  const { device } = fakeDevice()
  const reflection = createScreenReflection(device, 16, 8, false, false, 3)
  const layouts = traceLayouts(descriptors, false, 'r32uint')
  const inputs = traceInputs({ closureNormals: [view('normals 1'), view('normals 2')] })
  const groups = traceGroups(
    joined(reflection.traced, { device: descriptors, closureSides: reflection.closureSides }),
    {},
    layouts,
    inputs,
  )
  assert.equal(groups.closures.length, 2)
  const [first, second] = groups.closures
  const { sides } = reflection.closureSides
  for (const [at, own] of [first!, second!].entries()) {
    const side = sides[at]!
    assert.equal(entryOf(own.classify[0]!, B.flags), side.flagsView)
    assert.equal(entryOf(own.classify[0]!, B.normals), inputs.closureNormals![at])
    assert.equal(
      entryOf(own.classify[0]!, B.lobes),
      side.lobesView,
      'the lobes are the closure’s own, written with its flags',
    )
    assert.notEqual(side.lobesView, inputs.lobes)
    assert.equal(
      (entryOf(own.classify[0]!, B.tracingOut) as GPUBufferBinding).buffer,
      side.grids.tracing,
      'its own tile lists',
    )
    assert.equal(entryOf(own.clear[0]!, B.target), side.targetView, 'its two layers of the target')
    assert.equal(entryOf(own.clear[0]!, B.resolvedOut), side.resolvedView)
    assert.equal(entryOf(own.resolve[0]!, B.resolvedOut), side.resolvedView)
    assert.equal(entryOf(own.generate[0]!, B.rays), side.grids.rays, 'its own rays')
    assert.equal(entryOf(own.bilateral[0]!, B.target), side.targetView)
  }
  assert.notEqual(entryOf(first!.clear[0]!, B.target), entryOf(second!.clear[0]!, B.target))
  assert.equal(entryOf(groups.opaque.clear[0]!, B.target), reflection.targetView)
  assert.equal(entryOf(groups.opaque.classify[0]!, B.normals), inputs.normals)
  // A closure whose normals the frame does not bind is not traced.
  inputs.closureNormals = [inputs.closureNormals![0]!]
  const again = traceGroups(
    joined(reflection.traced, { device: descriptors, closureSides: reflection.closureSides }),
    {},
    layouts,
    inputs,
  )
  assert.equal(again.closures[1], undefined)
})

test('the front surface resolves into pixels of its own once it reflects, so the opaque surface’s accumulation reads its own', () => {
  const { device } = fakeDevice()
  const reflection = createScreenReflection(device, 16, 8, false)
  const layouts = traceLayouts(descriptors, false, 'r32uint')
  const inputs = traceInputs()
  const resources = () => joined(reflection.traced, { device: descriptors })
  // Before it reflects: the opaque surface's pixels are bound for it (it traces nothing).
  assert.equal(reflection.front.views.resolved, undefined)
  const before = traceGroups(resources(), {}, layouts, inputs)
  assert.equal(entryOf(before.front.resolve[0]!, B.resolvedOut), reflection.traced.resolvedView)
  // Once its pass wrote the surface it resolves into its own, and the opaque surface keeps its.
  const bytes = { targetBytes: 0 }
  reflection.front.begin(1, view('front'), 1, bytes)
  assert.ok(reflection.front.views.resolved)
  assert.ok(bytes.targetBytes >= 16 * 8 * 8, 'its resolved pixels are counted')
  const after = traceGroups(resources(), {}, layouts, inputs)
  assert.equal(entryOf(after.front.resolve[0]!, B.resolvedOut), reflection.front.views.resolved)
  assert.equal(entryOf(after.front.temporal[0]!, B.temporalIn), reflection.front.views.resolved)
  assert.equal(entryOf(after.opaque.resolve[0]!, B.resolvedOut), reflection.traced.resolvedView)
  assert.equal(entryOf(after.opaque.temporal[0]!, B.temporalIn), reflection.traced.resolvedView)
})

test('each parity’s classification binds the marks of the empty tiles of its own history and those of the resolved pixels, each surface its own (#1598)', () => {
  const { device } = fakeDevice()
  const reflection = createScreenReflection(device, 16, 8, false)
  const layouts = traceLayouts(descriptors, false, 'r32uint')
  const groups = traceGroups(
    joined(reflection.traced, { device: descriptors }),
    {},
    layouts,
    traceInputs(),
  )
  const marks = reflection.traced.grids.emptyMarks(reflection.traced.resolvedView)
  for (const parity of [0, 1]) {
    const classify = groups.opaque.classify[parity]!
    assert.equal(entryOf(classify, B.emptyResolved), marks.resolved)
    assert.equal(entryOf(classify, B.emptyHistory), marks.history[parity], `parity ${parity}`)
  }
  const front = reflection.front.grids.emptyMarks(reflection.traced.resolvedView)
  assert.equal(entryOf(groups.front.classify[1]!, B.emptyHistory), front.history[1])
  assert.notEqual(front.texture, marks.texture, 'the front surface’s own')
})

test('both surfaces’ accumulations bind the layers’ motion at either parity, the front one telling its stillness by it pixel by pixel; another target makes the groups again (#1598)', () => {
  const { device } = fakeDevice()
  const reflection = createScreenReflection(device, 16, 8, false)
  const layouts = traceLayouts(descriptors, false, 'r32uint')
  const inputs = traceInputs()
  const resources = () => joined(reflection.traced, { device: descriptors })
  const groups = traceGroups(resources(), {}, layouts, inputs)
  for (const surface of [groups.front, groups.opaque])
    for (const parity of [0, 1])
      assert.equal(entryOf(surface.temporal[parity]!, B.layerMotion), inputs.layerMotion)
  const resolve = entryOf(groups.front.resolve[0]!, B.layerMotion)
  assert.equal(resolve, undefined, 'the accumulation’s alone')
  inputs.layerMotion = view('another layer motion')
  const again = traceGroups(resources(), {}, layouts, inputs)
  assert.notEqual(again, groups)
  assert.equal(entryOf(again.front.temporal[0]!, B.layerMotion), inputs.layerMotion)
})

test('every surface’s resolve, accumulation and meshes’ fields stage bind the movers’ list at either parity, and no other kernel: a ray through a place a mover left, the light a mover left and a mover’s light are told there alone (#1598)', () => {
  const { device } = fakeDevice()
  const reflection = createScreenReflection(device, 16, 8, false)
  const layouts = traceLayouts(descriptors, false, 'r32uint')
  const inputs = traceInputs()
  const groups = traceGroups(
    joined(reflection.traced, { device: descriptors }),
    {},
    layouts,
    inputs,
  )
  for (const surface of [groups.front, groups.opaque])
    for (const kernel of ['resolve', 'temporal', 'meshTrace'] as const)
      for (const parity of [0, 1])
        assert.deepEqual(entryOf(surface[kernel][parity]!, B.movers), { buffer: inputs.movers })
  for (const kernel of ['bilateral', 'scene', 'meshCompact'] as const)
    assert.equal(entryOf(groups.opaque[kernel][0]!, B.movers), undefined, kernel)
})
