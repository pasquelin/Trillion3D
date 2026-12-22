// A lobe that enters a lit scene — a cluster wearing a lobed surface, a lobed translucent item — asks for its pass's lobe code at the frame's entry (`askLobedPrograms`), and
// the frame is held while it compiles (`pipelinesCompiling`, the frame gate's `deviceAnswering`):
// no image of a lobed surface is drawn unlit or without its lobes. Once landed, the frame is lit
// with the lobes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { clustersOfOne } from '../../geometry/cluster/oneSurface.fixture.ts'
import { askLobedPrograms, startLobedProgram } from './contractLight.ts'
import { lobelessLighting } from '../../lighting/deferred/recorder.fixture.ts'
import { createForwardVariants } from '../../lighting/deferred/forwardVariants.ts'
import { FULL_CONTRACT, variantLabel } from '../../lighting/deferred/contractCuts.ts'
import {
  pipelinesCompiling,
  pipelinesSettled,
  track,
} from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** Resident clusters wearing one surface, lobed or not. */
const clustersOf = (lobed: boolean) => clustersOfOne(lobed ? { clearcoat: 1 } : { roughness: 0.5 })

/** A lit runtime of these parts: what `askLobedPrograms` reads. */
const runtime = (parts: {
  deferred?: object
  clusters?: object
  blendPipelines?: object
  blendState?: object
  census?: object
}) =>
  ({
    context: {},
    lights: { store: { unlit: false } },
    // No bounce asked: `askLobedPrograms` reads the host's word (`bounce.asked`) to compile the bounce's lit program beside the probes' rigging.
    bounce: { asked: false, wanted: false },
    gpu: { deferred: parts.deferred },
    vis: { blendPipelines: parts.blendPipelines, shadeCensus: parts.census },
    layout: { clusters: parts.clusters ?? clustersOf(false) },
    blendState: { lobed: false, ...parts.blendState },
  }) as unknown as WebgpuPagesRuntime

test('a cluster that wears a lobe holds the frame until the lobed resolve lands, then lights it', async () => {
  const { device, lighting, labels, draw } = await lobelessLighting()
  assert.equal(pipelinesCompiling(device), false)
  // Lobeless clusters ask nothing.
  askLobedPrograms(runtime({ deferred: lighting }), device)
  assert.equal(pipelinesCompiling(device), false)
  askLobedPrograms(runtime({ deferred: lighting, clusters: clustersOf(true) }), device)
  assert.equal(pipelinesCompiling(device), true, 'the frame is held')
  await pipelinesSettled(device, true)
  assert.equal(pipelinesCompiling(device), false)
  // The frame the hold released is lit with the lobes, never unlit nor lobeless.
  assert.equal(draw({ lobeless: false }), true)
  assert.deepEqual(labels(), ['DIRECT_LOBELESS', 'DIRECT'])
  // Landed, the next frames ask nothing.
  askLobedPrograms(runtime({ deferred: lighting, clusters: clustersOf(true) }), device)
  assert.equal(pipelinesCompiling(device), false)
  lighting.dispose()
})

test('a lobed surface the scene holds and no resident row wears has its lobed resolve started after the asks the first image waits for, no frame held, before a row wears it, and asked no more once landed', async () => {
  const { device, lighting, labels, draw } = await lobelessLighting()
  const census = { lobed: true }
  // The lit programs the lighting is asked for, by key.
  const asked: unknown[] = [],
    awaited: unknown[] = []
  const deferred = new Proxy(lighting, {
    get: (target, key) =>
      key === 'awaited'
        ? (direct: typeof FULL_CONTRACT) => (awaited.push(direct), target.awaited(direct))
        : key === 'landing'
          ? (direct: typeof FULL_CONTRACT) => (asked.push(direct), target.landing(direct))
          : Reflect.get(target, key),
  })
  askLobedPrograms(runtime({ deferred, census }), device)
  assert.deepEqual([...asked, ...awaited], [], 'not among the asks the first image waits for')
  startLobedProgram(runtime({ deferred, census }))
  assert.deepEqual(asked, [FULL_CONTRACT], 'started ahead (`startProgramsAhead`)')
  assert.deepEqual(awaited, [], 'by no ask a frame may wait on')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  await lighting.landing(FULL_CONTRACT)
  // Landed: the entry that finds it so is the last to ask it, the next ones ask nothing.
  startLobedProgram(runtime({ deferred, census }))
  const told = asked.length
  startLobedProgram(runtime({ deferred, census }))
  assert.equal(asked.length, told, 'landed, a frame entry asks it no more')
  // The move that streams the lobed row in finds it compiled: nothing held.
  askLobedPrograms(runtime({ deferred, clusters: clustersOf(true), census }), device)
  assert.equal(pipelinesCompiling(device), false, 'the row that wears it holds no frame')
  assert.equal(draw({ lobeless: false }), true, 'and is lit with its lobes')
  assert.deepEqual(labels(), ['DIRECT_LOBELESS', 'DIRECT'])
  lighting.dispose()
})

test('prepare asks, held, the lobed resolve of a lobed surface the scene holds and no resident row wears yet: the first image a lobed row joins is lit with its lobes, held on nothing', async () => {
  const { device, lighting, labels, draw } = await lobelessLighting()
  const census = { lobed: true }
  // Prepare's asks (`askFramePipelines(rt, true)`): the rows that stream in with the first images wear the lobe, and that image binds its code (#1677).
  askLobedPrograms(runtime({ deferred: lighting, census }), device, true)
  assert.equal(
    pipelinesCompiling(device),
    true,
    "prepare waits for it, as for the first image's programs",
  )
  await pipelinesSettled(device, true)
  // The first images: the lobed row joins one, which finds the lobed resolve made.
  askLobedPrograms(runtime({ deferred: lighting, clusters: clustersOf(true), census }), device)
  assert.equal(pipelinesCompiling(device), false, 'the image the lobed row joins is not held')
  assert.equal(draw({ lobeless: false }), true, 'and is lit with its lobes')
  assert.deepEqual(labels(), ['DIRECT_LOBELESS', 'DIRECT'])
  lighting.dispose()
})

test('lobed blend items hold the frame until a lobed program lands, then are lit by it', async () => {
  const device = {} as GPUDevice
  let open = () => {}
  const gate = new Promise<void>((resolve) => (open = resolve))
  const programs = await createForwardVariants(
    async (key) => {
      if (!key.lobeless) await gate
      return `LIT${variantLabel(key)}`
    },
    { precompile: true, key: { ...FULL_CONTRACT, lobeless: true } },
  )
  // What `askBlendReach` asks at the frame's entry: the program of the frame's key.
  track(device, programs.awaited(FULL_CONTRACT, true), true)
  assert.equal(pipelinesCompiling(device), true, 'the frame is held')
  // No stand-in lacking the lobe code is lent meanwhile.
  assert.equal(programs.pick(FULL_CONTRACT, true), undefined)
  open()
  await pipelinesSettled(device, true)
  assert.equal(pipelinesCompiling(device), false)
  // The label is the blend program's: a translucent program holds no contact code, so its key says contactless.
  assert.equal(programs.pick(FULL_CONTRACT, true), 'LIT_CONTACTLESS')
})
