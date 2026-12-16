// The image's word on the tessellation (`./ready.ts`): before the session's first image the set of
// programs the image binds of it is asked — the frames wait for it — and the word is on, so the
// first image tessellates; off where the image may not tessellate; a frame's entry that followed it
// has the displacement's ask work none of it out again; a kind of light that starts casting
// tessellated shadows after the first image leaves the word on, the shadow maps' chain asked by its
// own set; a displaced class of the scene a row streams in after the first image finds its pipeline
// made — the first image waited for every one —, the set that landed drawing on, and the velocity
// stage's displaced program waited for by none of it. Its swap after the first image is
// `../../modules/displacement/displacementSwap.test.ts`'s. A planar mirror's raster cut at its plane binds the kernels cut
// so, a set of their own: the main view tessellates on while they compile, the mirror's view waiting for them; one
// the device refused for good leaves the mirror's displaced surfaces undrawn, said once; their set is held on the
// mirror's raster cut at its plane, and goes with it (`releaseClipped`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { createPagedShadowResources } from '../../lighting/shadows/pagedShadow/resources.ts'
import { shadowPageLayout } from '../../lighting/shadows/casters/pageGroup.ts'
import { pagedShadowRenderContext } from '../../modules/shadows/pagedShadow/engine.ts'
import { NO_RASTERS } from '../../materials/graph/graphRasters.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { loadDisplacementCode } from '../../modules/displacement/kit.fixture.ts'
import { velocityProgram } from '../../post/taa/velocity.ts'
import { velocityWpo } from '../../post/taa/velocityWpo.ts'
import { followTessellationReady, mirrorKernels, mirrorKernelsReady } from './ready.ts'
import { tessellationPrograms } from '../../modules/displacement/engine.ts'
import { releaseClipped } from '../../frame/render/clippedRelease.ts'
import { tessellationWanted } from './wanted.ts'

installGpuGlobals()
// The displacement's code loaded, as its family loads it: it lends the renderer the tessellation.
const { passSlot } = await loadDisplacementCode()

/** A session whose scene holds a displaced surface, the velocity stage drawn, no class set yet:
 *  its context, plane switch, lights and frame gate as a test gives them. */
const displacedRuntime = ({
  context = {},
  setup = {},
  lights = {},
  resourcesChanged = () => {},
  failures = [] as string[],
}: {
  context?: object
  setup?: object
  lights?: object
  resourcesChanged?: (cause: number) => void
  failures?: string[]
}) =>
  ({
    context,
    setup,
    vis: {
      rasters: NO_RASTERS,
      materialTable: { displaced: { count: 1 } },
      displacedClasses: createPresentClasses(),
    },
    gpu: { temporal: {} },
    lights,
    run: { gate: { resourcesChanged } },
    diag: { diagnosticFailure: (code: string) => void failures.push(code) },
  }) as unknown as WebgpuPagesRuntime

test('before the first image the set is asked, the frames waiting for it, and the word is on; off where nothing is displaced', () => {
  const { device } = fakeDevice()
  // No map of the shadows.
  const rt = displacedRuntime({})
  followTessellationReady(rt, device)
  assert.equal(pipelinesCompiling(device), true, 'asked: the frames wait for the set')
  assert.equal(tessellationWanted(rt), true, 'the word on: the first image tessellates')
  rt.vis.materialTable.displaced.count = 0
  followTessellationReady(rt, device)
  assert.equal(tessellationWanted(rt), false, 'nothing displaced: off')
})

test('the displacement’s ask works the word out no second time where the frame’s entry followed it, and follows it where none did since', () => {
  const { device } = fakeDevice()
  // Each working out of the word reads the session's plane switch once (`fillPrograms`).
  let worked = 0
  const rt = displacedRuntime({
    setup: {
      get clipping() {
        worked++
        return false
      },
    },
  })
  // A frame's entry: the word followed, then the pass slots ask.
  followTessellationReady(rt, device)
  assert.equal(worked, 1, 'the entry works the word out')
  passSlot.ask!(rt, device)
  assert.equal(worked, 1, 'the slot’s ask finds it followed: none worked out again')
  // The preparation's end, no entry since: the ask follows the word.
  passSlot.ask!(rt, device)
  assert.equal(worked, 2, 'no entry followed it since: the ask works it out')
})

test('a kind of light that starts casting tessellated shadows after the first image leaves the word on, the shadow maps’ chain swapped in by its own set', async () => {
  const { device } = fakeDevice()
  const landings: number[] = []
  const context = { tessellationShadowsDirectional: false, tessellationShadowsLocal: false }
  // The maps hold a raster context for the session's graph outputs.
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 64,
  })
  pagedShadowRenderContext(res, device, shadowPageLayout(device), NO_RASTERS)
  const rt = displacedRuntime({
    context,
    lights: { pagedShadow: { res } },
    resourcesChanged: (cause) => void landings.push(cause),
  })
  // The session's preparation, no kind of light casting tessellated shadows: its programs landed,
  // its first image shown, tessellated.
  followTessellationReady(rt, device)
  await pipelinesSettled(device, true)
  noteFirstImage(device)
  followTessellationReady(rt, device)
  assert.equal(tessellationWanted(rt), true, 'the first images tessellate')
  // The sun's maps take displaced surfaces tessellated from now on.
  context.tessellationShadowsDirectional = true
  followTessellationReady(rt, device)
  assert.equal(
    tessellationWanted(rt),
    true,
    'the word stays on: the displaced surfaces stay tessellated while the chain compiles',
  )
  assert.equal(pipelinesCompiling(device), false, 'no frame held on the chain')
  await swapsSettled(device)
  assert.equal(landings.length, 1, 'the chain’s own set landed, told once')
})

/** A displaced class's pipeline as a test lands it: compiling once asked or started, until `land`;
 *  each read of its readiness counted in `reads`. */
function classPipeline(reads: { ready: number }) {
  let landed!: () => void
  const compile = new Promise<void>((resolve) => (landed = resolve))
  const pipeline = {
    asked: false,
    done: false,
    get ready() {
      reads.ready++
      return pipeline.done
    },
    get pending() {
      return pipeline.asked && !pipeline.done
    },
    ask: () => void (pipeline.asked = true),
    start: () => void (pipeline.asked = true),
    prepare: () => compile,
    land: () => ((pipeline.done = true), landed()),
  }
  return pipeline
}

/** The displaced pipelines of a class set, each made at its first read, the reads counted. */
function displacedSet() {
  const made = new Map<number, ReturnType<typeof classPipeline>>(),
    reads = { classes: 0, ready: 0 }
  const classes = {
    displaced(key: number) {
      reads.classes++
      let pipeline = made.get(key)
      if (!pipeline) made.set(key, (pipeline = classPipeline(reads)))
      return pipeline
    },
  }
  return { classes, made, reads }
}

test('a displaced class of the scene a row streams in after the first image finds its pipeline made: the set that landed draws on, no frame held; nothing moved, nothing read again', async () => {
  const { device } = fakeDevice()
  const { classes, made, reads } = displacedSet()
  const rt = displacedRuntime({})
  // The scene draws displaced surfaces under classes 4 and 6; a row of class 4 alone is resident.
  Object.assign(rt.vis, {
    shadeClasses: classes,
    shadeCensus: { displaced: new Set([4, 6]), revision: 0 },
  })
  noteClass(rt.vis.displacedClasses, 4, 1)
  followTessellationReady(rt, device)
  assert.deepEqual(
    [...made.keys()].sort(),
    [4, 6],
    'the first image waits for every displaced class of the scene, resident or not',
  )
  assert.ok(made.get(6)!.asked, 'the class no resident row draws under is asked too')
  for (const pipeline of made.values()) pipeline.land()
  await pipelinesSettled(device, true)
  noteFirstImage(device)
  followTessellationReady(rt, device)
  assert.equal(tessellationWanted(rt), true, 'the first images tessellate')
  assert.equal(
    velocityProgram(device, velocityWpo(NO_RASTERS.offsets)).displaced.ready,
    false,
    'the velocity stage draws, its displaced program asked by none of the word: the stage swaps it in',
  )
  // A row of class 6 streams in.
  noteClass(rt.vis.displacedClasses, 6, 1)
  followTessellationReady(rt, device)
  assert.equal(
    tessellationWanted(rt),
    true,
    'the word stays on: no displaced surface drawn flat for a class already made',
  )
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  // An entry where nothing the set is made of moved.
  const looked = reads.classes,
    read = reads.ready
  followTessellationReady(rt, device)
  assert.equal(tessellationWanted(rt), true)
  assert.equal(reads.classes, looked, 'no class pipeline looked up again')
  assert.equal(reads.ready, read, 'no program read again')
})

test('a planar mirror’s kernels cut at its plane are a set of their own: the main view tessellates on while they compile, the mirror waits', async () => {
  const { device } = fakeDevice()
  const rt = displacedRuntime({})
  assert.equal(mirrorKernels(rt, device, NO_RASTERS), undefined, 'no mirror: none')
  // The session's preparation: its programs landed, its first image shown, tessellated.
  followTessellationReady(rt, device)
  await pipelinesSettled(device, true)
  noteFirstImage(device)
  followTessellationReady(rt, device)
  assert.equal(tessellationWanted(rt), true)
  // A mirror comes, holding its raster cut at its plane.
  ;(rt.vis as { clipped?: object }).clipped = { clipping: 'pixel', rasters: NO_RASTERS }
  assert.deepEqual(
    mirrorKernels(rt, device, NO_RASTERS),
    tessellationPrograms(device, true, NO_RASTERS),
  )
  followTessellationReady(rt, device)
  assert.equal(tessellationWanted(rt), true, 'the main view’s displaced surfaces stay tessellated')
  assert.equal(mirrorKernelsReady(rt, device), false, 'the mirror waits for its own')
  await swapsSettled(device)
  assert.equal(mirrorKernelsReady(rt, device), true, 'landed: the mirror draws')
  ;(rt as { setup: object }).setup = { clipping: 'pixel' }
  assert.equal(mirrorKernels(rt, device, NO_RASTERS), undefined, 'the session’s cut so already')
})

test('a planar mirror’s kernel the device refused for good leaves its view waiting, said once', async () => {
  const { device } = fakeDevice()
  const failures: string[] = []
  const rt = displacedRuntime({ failures })
  followTessellationReady(rt, device)
  await pipelinesSettled(device, true)
  noteFirstImage(device)
  // The device refuses every compile from now on, for good: a validation error.
  const refused = async () => {
    throw new GPUPipelineError('NO', { reason: 'validation' })
  }
  device.createRenderPipelineAsync = refused
  device.createComputePipelineAsync = refused
  ;(rt.vis as { clipped?: object }).clipped = { clipping: 'pixel', rasters: NO_RASTERS }
  const kernels = mirrorKernels(rt, device, NO_RASTERS)!
  assert.equal(mirrorKernelsReady(rt, device), false, 'asked: the mirror waits')
  for (let turn = 0; turn < 50 && !kernels.some(({ unavailable }) => unavailable); turn++)
    await new Promise((done) => setTimeout(done, 1))
  assert.equal(
    mirrorKernelsReady(rt, device),
    false,
    'refused for good: nothing drawn rather than wrong',
  )
  assert.equal(mirrorKernelsReady(rt, device), false)
  assert.deepEqual(failures, ['planar-reflection-failed'], 'said once')
})

test('a planar mirror’s kernels are held with its raster cut at its plane, and go with it', async () => {
  const { device } = fakeDevice()
  const rt = displacedRuntime({})
  followTessellationReady(rt, device)
  await pipelinesSettled(device, true)
  noteFirstImage(device)
  const vis = rt.vis as { clipped?: { kernels?: object } }
  vis.clipped = { clipping: 'pixel', rasters: NO_RASTERS } as { kernels?: object }
  mirrorKernelsReady(rt, device)
  const held = vis.clipped!.kernels
  assert.ok(held, 'held with the mirror’s set')
  releaseClipped(rt.vis)
  assert.equal(rt.vis.clipped, undefined, 'the set let go')
  // A set asked again starts its own wait: nothing of the one let go is read.
  vis.clipped = { clipping: 'pixel', rasters: NO_RASTERS } as { kernels?: object }
  mirrorKernelsReady(rt, device)
  assert.notEqual(vis.clipped!.kernels, held, 'made again with the new set')
})
