// What a session does of the deformation module's word. Prepared while the module is off, it asks
// nothing of the stage — no code fetched, no record, no result, no block in the float pool — and
// draws every model at its rest pose, a source that joins it joining at rest; a world's manifest
// read meanwhile starts none of the code ahead. Told of the start, it deforms again: at once where
// none of its roots deforms, else once the code and the compute stand, its deformation made anew
// over its roots and the pool's tail laid out again for it. Told of the stop, it gives back all the
// stage holds of it — the compute retired with the image that may name it — and holds its models
// at rest, the tail laid out again over none. The order of the tests is the family's: the first
// asks none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../session/host/families.ts'
import { manifestFamilies } from '../../scene/manifestRead.ts'
import { swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'
import { prepareDeformationGeometry } from './prepare.ts'
import { followDeformationGate, joinDeformation } from './growth.ts'

/** A page whose node morphs: a root standing on it deforms. */
const morphed = () => ({
  attributes: G.triangleAttributes(),
  drawSource: { node: { morphTargetInfluences: [0] }, dynamic: false },
})

/** A page nothing moves. */
const still = () => ({ attributes: G.triangleAttributes() })

/**
 * A WebGPU session's prepare state on `device`, over the roots of `pages` — one each —, under the
 * module's word `gate`: the pool's tail laid out again counted by the code it was laid out for
 * (`laid`, after the preparation), the refusals said (`failed`).
 */
function sessionOf(device: GPUDevice, gate: SlotGate, pages: object[]) {
  const roots: { pages: object[]; world: object; deformationOutputs?: unknown[] }[] = pages.map(
    (page) => ({ pages: [page], world: {} }),
  )
  const failed: string[] = []
  const rt = {
    context: { deformationGate: gate },
    gpu: { device },
    signal: new AbortController().signal,
    diag: { diagnosticFailure: (phase: string) => void failed.push(phase) },
    vis: { geometryBlocks: new Map() } as Record<string, unknown> & {
      geometryBlocks: Map<never, never>
    },
    layout: { selectionRoots: roots, clusters: { placementInfo: { layOut() {} } } },
    setup: {
      worlds: { of: () => undefined },
      blendCopies: [],
      allPages: pages,
      deformationBlocks: [] as unknown[],
    },
    blendState: { blendGpu: [] },
    run: { lost: false, gate: { resourcesChanged() {} } },
  }
  const laid: { code: unknown; whole: boolean }[] = []
  /** The preparation done, the pool's layout spied: what a turn asks of it is counted. */
  const prepared = async () => {
    await prepareDeformationGeometry(rt as never, device)
    rt.vis.extendGeometry = (_: unknown, code: unknown, whole: boolean) =>
      laid.push({ code, whole }) > 0
  }
  const deformation = () =>
    rt.vis.deformation as {
      still: boolean
      rested: boolean
      base: number
      rowWord(rank: number): number
    }
  return { rt, roots, failed, laid, prepared, deformation }
}

/** The turn told to the session (`followDeformationGate`), whether it may change the image. */
const follow = (rt: object) => followDeformationGate(rt as never)

test('off, nothing is asked of the stage; on, a session whose roots deform nothing deforms at once', async () => {
  const { device } = fakeDevice()
  const gate = { drawn: false }
  manifestFamilies({ primitives: [{ deformation: {} }] } as never, gate.drawn)
  const session = sessionOf(device, gate, [still()])
  await session.prepared()
  await families.deformation.settled()
  const { vis, setup } = session.rt
  assert.deepEqual([vis.deformationCode, families.deformation.arrived], [undefined, false])
  assert.deepEqual([session.deformation().still, setup.deformationBlocks.length], [true, 0])
  // A source that joins at rest: no result of its own, no record, held by its rank all the same.
  const joining = { pages: [morphed()], world: {} } as (typeof session.roots)[number]
  session.roots.push(joining)
  joinDeformation(session.rt as never, [joining] as never, 1)
  assert.deepEqual([joining.deformationOutputs, session.deformation().rowWord(1)], [undefined, 0])
  assert.equal(follow(session.rt), false, 'off and at rest: nothing to follow')
  session.roots.pop()
  const { base } = session.deformation()
  gate.drawn = true
  assert.equal(follow(session.rt), false, 'nothing deforms: nothing to draw otherwise')
  assert.deepEqual([session.deformation().still, session.deformation().rested], [false, false])
  assert.ok(base > 0 && session.deformation().base === base, 'its block where the tail lies')
  assert.deepEqual([families.deformation.arrived, session.laid.length], [false, 0], 'none fetched')
})

test('off, a deforming root is drawn at rest; the start deforms it, the stop gives all back', async () => {
  const gpu = fakeDevice()
  const gate = { drawn: false }
  const session = sessionOf(gpu.device, gate, [morphed()])
  const { rt, roots } = session
  await session.prepared()
  assert.deepEqual([rt.vis.deformationCode, roots[0].deformationOutputs], [undefined, undefined])
  gate.drawn = true
  assert.equal(follow(rt), true, 'the start asks the code')
  assert.equal(follow(rt), false, 'asked once')
  await swapsSettled(gpu.device)
  assert.equal(rt.vis.deformationCode, families.deformation.get(), 'the code arrived')
  assert.ok(rt.vis.deformationCompute, 'the compute made')
  assert.equal(session.deformation().still, false)
  assert.ok(roots[0].deformationOutputs?.[0], 'the page has its results')
  assert.equal(rt.setup.deformationBlocks.length, 1)
  const code = rt.vis.deformationCode as { pooledDeformationRows: unknown }
  assert.deepEqual(session.laid, [{ code: code.pooledDeformationRows, whole: true }])
  gate.drawn = false
  const destroyed = gpu.destroyed.length
  assert.equal(follow(rt), true, 'the stop gives back')
  assert.deepEqual([rt.vis.deformationCode, rt.vis.deformationCompute], [undefined, undefined])
  assert.deepEqual([roots[0].deformationOutputs, rt.setup.deformationBlocks.length], [undefined, 0])
  assert.deepEqual([session.deformation().still, session.laid.length], [true, 2])
  assert.equal(session.laid[1].whole, true, 'the tail laid out again whole, over none')
  assert.equal(gpu.destroyed.length, destroyed, 'nothing destroyed while an image may name it')
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.length > destroyed, 'the compute given back once retired')
  assert.equal(follow(rt), false, 'stopped: nothing more to give back')
  gate.drawn = true
  follow(rt)
  await swapsSettled(gpu.device)
  assert.ok(rt.vis.deformationCompute && roots[0].deformationOutputs?.[0], 'made again')
  assert.deepEqual(session.failed, [])
})

test('a stop before the code arrived leaves the session at rest, nothing made', async () => {
  const gpu = fakeDevice()
  const gate = { drawn: false }
  const session = sessionOf(gpu.device, gate, [morphed()])
  await session.prepared()
  gate.drawn = true
  follow(session.rt)
  gate.drawn = false
  assert.equal(follow(session.rt), false, 'at rest already')
  await swapsSettled(gpu.device)
  assert.equal(session.deformation().still, true)
  assert.deepEqual([session.roots[0].deformationOutputs, session.laid.length], [undefined, 0])
})

test('a deforming source that joins a running session with no code joins at rest, then deforms', async () => {
  const gpu = fakeDevice()
  const gate = { drawn: true }
  const session = sessionOf(gpu.device, gate, [still()])
  await session.prepared()
  gate.drawn = false
  assert.equal(follow(session.rt), false, 'it held nothing: no image asked')
  assert.equal(session.deformation().still, true)
  gate.drawn = true
  assert.equal(follow(session.rt), false)
  const joining = { pages: [morphed()], world: {} } as (typeof session.roots)[number]
  session.roots.push(joining)
  joinDeformation(session.rt as never, [joining] as never, 1)
  assert.deepEqual([joining.deformationOutputs, session.deformation().rested], [undefined, true])
  await swapsSettled(gpu.device)
  assert.ok(joining.deformationOutputs?.[0], 'made again once its code arrived')
  assert.deepEqual([session.deformation().rested, session.laid.length], [false, 1])
})
