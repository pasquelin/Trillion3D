// Flush no longer drops the held-image witness by default: a host that flushes every image — the
// measurement harness — would otherwise never hold an image, even when nothing the image
// depends on has moved. Only a drain that actually changes the image drops it, by incrementing the
// revision that names what it changed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createFrameGateCore } from '../gate/gateCore.ts'
import { HOLD_SIGNATURE_VALUES } from '../loop/signature.ts'
import { flushWebgpuPages } from './flush.ts'
import { preparedAhead } from '../loop/framePipelines.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The surfaces of resident clusters, none: one list, as a real layout answers the same one. */
const NO_SURFACES: never[] = []

/** A minimal flush state: no GPU, no texture, no in-flight residency. */
function flushState(adopts?: () => boolean, armed = true) {
  const gate = createFrameGateCore(HOLD_SIGNATURE_VALUES)
  const { revisions } = gate
  // Two identical consecutive images: the witness is armed and stable, as after two renders.
  if (armed) {
    gate.keep()
    gate.keep()
  }
  const run = {
    gate,
    lost: false,
    frame: 1,
    lastProgressMs: performance.now(),
    coverageBudgetLimited: false,
    coverageBudgetEvent: undefined,
    shown: [],
    desired: [],
    pendingScratch: [],
    selectedTriangles: 0,
    submittedTriangles: 0,
    blendFrustumRejected: 0,
    blendDrawCalls: 0,
    blendSubmittedTriangles: 0,
    imageRevision: 0,
    gpuSelection: adopts ? { flush: async () => {}, failed: () => false } : undefined,
    lastCamera: undefined,
  }
  const main = {}
  const rt = {
    run,
    gpu: {
      surfaces: undefined,
      deferred: undefined,
      displayTexture: undefined,
      displaySize: [8, 8],
    },
    // No displaced surface: the frame entry asks no tessellated program of the velocity stage
    // (`askVelocity`).
    vis: { textureJobs: [], materialTable: { displaced: { count: 0 } } },
    // No root and no caster row: the frame entry asks no roots' or rows' pass. No surface of a
    // resident cluster: no row of the pass slots wants the subsurface target (`wantsSubsurface`).
    layout: {
      rows: {},
      selectionRoots: [],
      rootIndex: { revision: 0 },
      clusters: { infoEpoch: 0, surfaces: { list: () => NO_SURFACES } },
    },
    capture: { capturing: false, capturePending: undefined },
    timing: { gpuTiming: undefined },
    diag: { engineDiagnostic: () => {}, diagnosticFailure: () => {} },
    services: {
      bootstrapState: { ready: true, ensure: async () => {} },
      residency: { pending: Promise.resolve() },
      adoptViewCut: adopts ?? (() => false),
    },
    setup: { bootstrap: [] },
    context: { gpuCanvas: undefined },
    // No water item: the water's row wants no image (`waterWanted`).
    blendState: {
      blendGpu: [],
      visibleBlend: [],
      retiredItems: 0,
      waterItems: [],
      blendIndex: { revision: 0 },
    },
    // The unlit view: the frame entry asks no program of the device (`askGlobalPasses`).
    lights: { store: { unlit: true, unlitAsked: true, count: 0 } },
    // No bounce asked: the frame entry asks no view probes' program (`viewProbesCast`).
    bounce: { wanted: false },
    // One view, the main one: the primed pyramid is off by default (`askPrimeHiz`).
    views: { active: main, main },
  } as unknown as WebgpuPagesRuntime
  return { rt, gate, revisions }
}

test('a flush that drains nothing leaves the held-image witness standing', async () => {
  const { rt, gate, revisions } = flushState()
  assert.equal(gate.held(), true, 'the witness starts armed')
  await flushWebgpuPages(rt)
  await flushWebgpuPages(rt)
  assert.equal(gate.held(), true, 'the flush dropped the witness without having drained anything')
  assert.equal(gate.hold.same(revisions), true, 'the revisions have not moved')
})

for (const [name, changed, held, why] of [
  [
    'a flush whose adoption changes the cut drops the witness',
    true,
    false,
    'the cut changed under the held image',
  ],
  [
    'a flush whose adoption changes nothing leaves the witness standing',
    false,
    true,
    'no list rewritten, no reason to redo the image',
  ],
] as const)
  test(name, async () => {
    const { rt, gate } = flushState(() => changed)
    await flushWebgpuPages(rt)
    assert.equal(gate.held(), held, why)
  })

test('three images and three flushes with no write: the third is held', async () => {
  // What a host that flushes per image does — the harness: render, flush, repeat. The GPU
  // returns one sample per image, identical at a still pose, so adoption rewrites nothing.
  let adoptions = 0
  const { rt, gate } = flushState(() => (adoptions++, false), false)
  let tenues = 0
  for (let image = 0; image < 3; image++) {
    // A complete image: it is stored with the signature of what it produced.
    if (gate.held()) tenues++
    else gate.keep()
    await flushWebgpuPages(rt)
  }
  assert.equal(adoptions, 3, 'the flush does replay one adoption per image')
  assert.equal(tenues, 1, 'the third image must be held')
  assert.equal(gate.held(), true, 'the witness survived the three flushes')
})

test('a flush ends once the bounce pools’ statistics in flight have landed: the world’s, the translucency’s, the diffuse grid’s', async () => {
  const { rt } = flushState()
  const order: string[] = []
  // Each pool's copy lands a turn of the timers after it is asked whether it has.
  const flying = (name: string) => ({
    settled: () => new Promise<void>((resolve) => setTimeout(() => (order.push(name), resolve()))),
  })
  Object.assign(rt.bounce, {
    probes: flying('world'),
    translucency: { probes: flying('translucency') },
    diffuseGrid: { probes: flying('diffuse grid') },
  })
  await flushWebgpuPages(rt)
  order.push('flushed')
  assert.deepEqual(order, ['world', 'translucency', 'diffuse grid', 'flushed'])
})

test('a flush under image: false settles the pages and reads no image back', async () => {
  const { rt } = flushState(undefined, false)
  // A page flushes once prepared (`prepareEngine`): the device is the kit's until prepare's end
  // started what no frame waits for — the composition's kernels — and saw it land
  // (`preparedAhead`); from then on, any read of it fails as an image read back.
  const kit = gatedDevice()
  let prepared = false,
    touched = 0
  const device = new Proxy(
    {},
    {
      get: (_, key) => {
        if (prepared) return (touched++, () => assert.fail('image read back'))
        const member: unknown = Reflect.get(kit.device, key)
        return typeof member === 'function' ? member.bind(kit.device) : member
      },
    },
  )
  // An image submitted into the display, as a page's world holds once it drew one
  // (`displaySubmitted`): a display no image was submitted into holds none, and no flush reads it.
  const display = {}
  Object.assign(rt.gpu, { device, displayTexture: display, composedDisplay: display })
  await preparedAhead({ rt, land: kit.land })
  prepared = true
  rt.run.imageRevision = 1
  await flushWebgpuPages(rt, { image: false })
  assert.equal(touched, 0, 'a wait for pages must take no picture')
  // A plain flush still starts the readback: it asks the device a staging buffer, which this
  // GPU-less runtime refuses, a refusal said by name (`readbackRing.ts`).
  await assert.rejects(flushWebgpuPages(rt), /READBACK_STAGING_REFUSED/)
  assert.ok(touched > 0, 'the readback asked the device')
})
