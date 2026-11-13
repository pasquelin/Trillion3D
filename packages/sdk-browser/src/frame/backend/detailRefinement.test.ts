import test from 'node:test'
import assert from 'node:assert/strict'
import { webgpuPagesEngine } from './pages.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { untag } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import {
  backendOf,
  quadScene,
  camera,
  disposeQuadRun,
  flushedImage,
  streamingQuadBackend,
} from './testScenes.fixture.ts'
import { coarseQuadScene } from './coarseQuads.fixture.ts'
import { settledImage } from './settledImage.fixture.ts'
import { deepQuadScene } from './deepQuad.fixture.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import { dagLevel } from '../../session/engine/pagesEngine.fixture.ts'

test('detail replaces the complete GPU fallback only after every replacement is uploaded', async () => {
  installGpuGlobals()
  const fixture = coarseQuadScene(),
    { device } = fakeDevice(BACKEND)
  const backend = streamingQuadBackend(fixture, device) as ReturnType<typeof webgpuPagesEngine> & {
    selectedPageIds(): string[]
  }
  try {
    await backend.prepare()
    // The GPU cut's readback lands one image later (#1483): each pose is drawn, then flushed.
    await flushedImage(backend)
    assert.deepEqual(backend.selectedPageIds(), ['2'])
    backend.acceptPage('0', fixture.indices.get('0')!)
    backend.syncResident()
    await backend.flush()
    await flushedImage(backend)
    backend.render(camera())
    assert.deepEqual(
      backend.selectedPageIds(),
      ['2'],
      'one GPU detail page cannot replace the full fallback',
    )
    backend.dropPage('2')
    backend.dropPage('0')
    backend.acceptPage('1', fixture.indices.get('1')!)
    backend.syncResident()
    assert.deepEqual(backend.selectedPageIds(), ['2'], 'CPU arrival is not GPU residency')
    await backend.flush()
    await flushedImage(backend)
    await flushedImage(backend)
    // The temporal pass draws every image until its history is whole (`taaConverging`): an image's
    // counts are read once its readback has landed.
    await flushedImage(backend)
    assert.deepEqual(backend.selectedPageIds().sort(), ['0', '1'])
    assert.equal(backend.metrics().submittedTriangles, 2)
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// A page cap of two streaming slots beside the root cover: the pool of the root region and the
// streaming slots holds both leaves, the finest level — the coarse page that stepped in is let
// go —, so the view draws the leaves and the budget has limited none of its detail. (The cut still
// asks for the coarse page the closure holds above them: more pages than the pool has, which is not
// a loss of detail while no cluster is drawn above the finest level.)
test('a refinement the GPU budget holds to the two leaves draws the finest level and reports no limit', async () => {
  installGpuGlobals()
  const fixture = deepQuadScene(),
    { device } = fakeDevice(BACKEND),
    events: EngineDiagnostic[] = []
  const backend = backendOf({
    ...fixture,
    gpuDevice: device,
    onDiagnostic: (event) => events.push(event),
  }) as ReturnType<typeof webgpuPagesEngine> & { selectedPageIds(): string[] }
  try {
    await backend.prepare()
    // The first image draws the root, and asks for the floor's page before any leaf; that page
    // enters the residency the image after its bytes, and the cut on it is read back one image
    // later (#1483): drawn and drained until the pose settles.
    await settledImage(backend)
    for (let i = 0; i < 4; i++) {
      await flushedImage(backend)
      assert.deepEqual(
        backend.selectedPageIds().sort(),
        ['0', '1'],
        'the leaves replace the root the view refuses',
      )
      assert.equal(backend.metrics().submittedTriangles, 2)
      assert.equal(backend.metrics().coverageBudgetLimited, false, 'the finest level is drawn')
      assert.deepEqual(backend.pendingUrls!(), [])
    }
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// Load at best: a root page the opening cannot read leaves its geometry out, said by name, and the
// preparation goes on — nothing waits for it, no frame asks it again.
test('a failed initial page reader leaves its geometry out: preparation goes on and nothing waits for it', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device } = fakeDevice(BACKEND)
  const refused: [string, string][] = []
  const ready: unknown[] = []
  let reads = 0
  const backend = backendOf({
    ...fixture,
    indices: new Map(),
    readPage: async () => {
      reads++
      throw new Error('PAGE_STREAM_FAILED')
    },
    onContentRefused: (what, reason) => void refused.push([what, reason]),
    onDiagnostic: ({ phase, context }: EngineDiagnostic) =>
      void (phase === 'coverage-bootstrap-ready' && ready.push(context.pages)),
    gpuDevice: device,
  })
  try {
    await backend.prepare()
    assert.equal(backend.metrics().coverageReady, true, 'the cover is ready without it')
    // Said by the engine's channel and its trace alike.
    assert.deepEqual(ready, [0, 0], 'counted without the pages left out')
    assert.equal(refused.length, 1, 'said once, by name')
    assert.match(refused[0][0], /^the geometry of root page /)
    assert.match(refused[0][1], /PAGE_STREAM_FAILED/)
    const asked = reads
    for (let image = 0; image < 3; image++) {
      backend.render(camera())
      await backend.flush()
    }
    assert.deepEqual(backend.pendingUrls!(), [], 'no image waits for the pages left out')
    assert.equal(reads, asked, 'nor asks them again')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

/** The quad's two clusters under one group whose two roots — pages 2 and 3, the quad's halves again
 *  — stand in together, each its own root page, their error too small to show: the roots draw. */
function siblingRootsScene() {
  const fixture = quadScene()
  const leaves = fixture.metadata.primitives[0].pages
  const roots = [
    { ...leaves[0], id: 2, url: '2' },
    { ...leaves[1], id: 3, url: '3' },
  ]
  const level = dagLevel(leaves, roots, 1e-6)
  return {
    ...fixture,
    metadata: {
      ...fixture.metadata,
      primitives: [{ ...fixture.metadata.primitives[0], ...level }],
    },
    indices: new Map<string, Uint32Array>([
      ...fixture.indices,
      ['2', fixture.indices.get('0')!],
      ['3', fixture.indices.get('1')!],
    ]),
  }
}

// Load at best, end to end: a root the opening cannot read is given up (`residency.refuse`), the
// clusters' pass flags it, the cut reads it (`PageResidency.refused`), and its sibling root — which
// the two stood in together for — draws without it.
test('a root page the opening cannot read is given up: its sibling root, readable, is drawn', async () => {
  installGpuGlobals()
  const fixture = siblingRootsScene(),
    { device } = fakeDevice(BACKEND)
  const backend = backendOf({
    ...fixture,
    indices: new Map(),
    readPage: async (url) => {
      if (url === '3') throw new Error('PAGE_STREAM_FAILED')
      return fixture.indices.get(url)!
    },
    gpuDevice: device,
  }) as ReturnType<typeof webgpuPagesEngine> & { selectedPageIds(): string[] }
  try {
    await backend.prepare()
    for (let image = 0; image < 4; image++) await flushedImage(backend)
    assert.deepEqual(backend.selectedPageIds(), ['2'], 'the readable root draws, alone')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('streaming completion during image readback preserves the captured frame and resumes on render', async () => {
  installGpuGlobals()
  const fixture = coarseQuadScene(),
    { device, passes, textureBufferCopies } = fakeDevice(BACKEND)
  const createBuffer = device.createBuffer.bind(device)
  let mapped!: () => void, release!: () => void
  const mapping = new Promise<void>((resolve) => {
    mapped = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  // The readback is held once the host has been asked for the pages: not at the first image.
  let holding = false
  device.createBuffer = (descriptor) => {
    const buffer = createBuffer(descriptor)
    if (untag(descriptor.label) === 'Trillion3D explicit capture') {
      const map = buffer.mapAsync.bind(buffer)
      buffer.mapAsync = async (...args) => {
        if (!holding) return map(...args)
        mapped()
        await gate
        return map(...args)
      }
    }
    return buffer
  }
  const backend = streamingQuadBackend(fixture, device)
  try {
    await backend.prepare()
    // The first image's cut is read back; the next one starts the pages it asks and the host is
    // asked for their bytes (`pendingUrls`).
    await flushedImage(backend)
    const copied = textureBufferCopies.length
    holding = true
    backend.render(camera())
    const flushing = backend.flush()
    await mapping
    const before = passes.length
    assert.deepEqual(backend.pendingUrls?.().sort(), ['0', '1'])
    for (const [url, array] of fixture.indices) backend.acceptPage(url, array)
    backend.syncResident()
    backend.syncResident()
    release()
    await flushing
    assert.equal(passes.length, before, 'streaming must not overwrite an image being captured')
    assert.equal((await backend.capture()).length, 32 * 32 * 4)
    assert.deepEqual(backend.pendingUrls?.(), [], 'pages arriving during capture remain accepted')
    assert.equal(textureBufferCopies.length, copied + 1, 'the capture must not spin on updates')
    await flushedImage(backend)
    await flushedImage(backend)
    await flushedImage(backend)
    assert.equal(
      backend.metrics().submittedTriangles,
      2,
      'accepted geometry is rendered on subsequent frames',
    )
  } finally {
    release()
    disposeQuadRun(backend, fixture)
  }
})
