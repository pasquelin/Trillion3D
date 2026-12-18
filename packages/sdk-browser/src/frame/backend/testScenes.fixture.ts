import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import assert from 'node:assert/strict'
import { dagRoots, exactPrimitive } from '../../session/engine/pagesEngine.fixture.ts'
import { webgpuPagesEngine } from './pages.ts'
import { collectClusterPages } from '../../geometry/selection/collect.ts'
import { openPacked } from '../../geometry/dag/pack/pack.fixture.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals, transparentDraws } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { EngineContext, Engine } from '../../session/engine/types.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import {
  QUAD_MANIFEST,
  frontCamera,
  quadIndices,
  quadMesh,
  triangleGeometry,
} from '../../session/engine/pagesEngineScenes.fixture.ts'
import { rootPage, twoPrimitives } from './rootPages.fixture.ts'
import { graphDraws, type DrawAssociations } from '../../geometry/selection/drawSource.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { disposeWebgpuPages } from '../io/metrics.ts'
import type { WebgpuPagesRuntime } from './runtime.ts'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'

/** The red quad with its two root clusters, as the WebGPU tests hand it to the backend. */
/** `scene` with the sources of its graph's drawn nodes, as a session is handed them. */
export const withDraws = <S extends { source: Object3D; associations: DrawAssociations }>(
  scene: S,
) => ({ ...scene, draws: graphDraws(scene.source, scene.associations) })

export function quadScene(surface: PageSurface = G.basicSurface({ color: 0xff0000 })) {
  const { geometry, material, mesh, source } = quadMesh(surface)
  const roots = dagRoots(
    [0, 1].map((id) => ({
      id,
      url: String(id),
      count: 3,
      min: [-1, -1, 0] as number[],
      max: [1, 1, 0] as number[],
      bytes: 12,
      sha256: 'x',
    })),
  )
  const pages = roots.pages
  const metadata: ClusterManifest = { ...QUAD_MANIFEST, primitives: [exactPrimitive(roots)] }
  const indices = quadIndices()
  const associations = new Map([[mesh, { meshes: 0, primitives: 0 }]])
  return {
    ...{ geometry, material, source, pages, metadata, indices, associations },
    draws: graphDraws(source, associations),
  }
}

/**
 * The WebGPU backend as the tests want it: fresh texture caches, two resident pages and a 32 px
 * viewport unless `options` say otherwise. The one place a test builds its backend.
 */
export function backendOf(
  options: Omit<EngineContext, 'textureCaches' | 'maxResidentPages' | 'viewport'> &
    Partial<Pick<EngineContext, 'textureCaches' | 'maxResidentPages' | 'viewport'>>,
) {
  return webgpuPagesEngine({
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32],
    ...options,
  })
}

/**
 * The WebGPU backend mounted on the red quad — or the quad wearing `surface` — as the tests want
 * it: two resident pages, a 32 px viewport, and whatever the test adds. The fixture comes back for
 * the test to dispose.
 */
export function quadBackend(
  gpuDevice: EngineContext['gpuDevice'],
  options: Partial<Omit<EngineContext, 'source' | 'metadata' | 'indices' | 'draws'>> = {},
  surface?: PageSurface,
) {
  const fixture = quadScene(surface)
  const backend = backendOf({ ...fixture, gpuDevice, ...options })
  return { fixture, backend }
}

/** A surface wearing a white map of 2×2 texels: a textured surface, where only its texture's
 *  presence matters. */
export const whiteMapSurface = () =>
  G.standardSurface({ map: G.dataTexture(new Uint8Array(16).fill(255), 2, 2) })

/** `quadBackend` on a fresh kit device (the GPU globals installed), prepared and its first image
 *  drawn and flushed. */
export async function preparedQuad(
  options: Parameters<typeof quadBackend>[1] = {},
  surface?: PageSurface,
) {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const { fixture, backend } = quadBackend(gpu.device, options, surface)
  await backend.prepare()
  await flushedImage(backend)
  return { gpu, fixture, backend: backend as Engine }
}

/** A pages backend over `scene` that reads its pages on demand: nothing resident at prepare,
 *  three resident slots, a 32 px viewport. */
export function streamingQuadBackend(
  scene: Pick<EngineContext, 'source' | 'metadata' | 'draws'> & {
    indices: Map<string, Uint32Array>
  },
  gpuDevice: EngineContext['gpuDevice'],
) {
  return backendOf({
    ...scene,
    indices: new Map(),
    readPage: async (url) => scene.indices.get(url)!,
    gpuDevice,
    maxResidentPages: 3,
  })
}

/**
 * `scene` packed for the GPU cut, mounted on a mock GPU of `limits` that runs it — two resident
 * pages, a 32 px viewport and whatever `options` add — then prepared, rendered once and flushed.
 */
export async function flushedGpuScene(
  scene: Pick<EngineContext, 'source' | 'metadata' | 'indices' | 'draws'>,
  options: Partial<EngineContext> = {},
  limits?: Record<string, number>,
) {
  const collected = collectClusterPages(scene.source, scene.draws, scene.metadata, scene.indices)
  const packed = openPacked(collected.roots)
  const gpu = fakeDevice({ ...BACKEND, packed, limits })
  const backend = backendOf({ ...scene, gpuDevice: gpu.device, ...options })
  await backend.prepare()
  backend.render(camera())
  await backend.flush()
  return { ...gpu, packed, roots: collected.roots, backend }
}
/** `fixture`'s cluster roots packed for the GPU cut, as a mock GPU is handed them (`fakeDevice`). */
export function packedOf(fixture: {
  source: Object3D
  associations: DrawAssociations
  metadata: ClusterManifest
  indices: Map<string, Uint32Array>
}) {
  const { source, associations, metadata, indices } = fixture
  return openPacked(
    collectClusterPages(source, graphDraws(source, associations), metadata, indices).roots,
  )
}

/** A device roomy enough for the shadow tests' light cuts and pools, at the spec's alignment. */
export const SHADOW_LIMITS = {
  maxBufferSize: 1 << 28,
  maxStorageBufferBindingSize: 1 << 27,
  maxTextureDimension2D: 8192,
  maxComputeWorkgroupsPerDimension: 65535,
  minUniformBufferOffsetAlignment: 256,
}
/** A pose `x` metres along the X axis. */
export const along = (x: number) => Float32Array.from(translationList(x))

export function camera() {
  const cam = frontCamera()
  cam.updateMatrixWorld()
  return cam
}

/** One image under the GPU cut, the engine's one cut (#1483): drawn, then flushed — the flush adopts
 *  the readback cut under that pose, which the lists and counts read one image later. */
export async function flushedImage(backend: Pick<Engine, 'render' | 'flush'>, cam = camera()) {
  backend.render(cam)
  await backend.flush()
}

/** One pose under the GPU cut (#1483): drawn and flushed — its readback, cut under the poses in
 *  place, adopted —, then drawn again, `draws` holding that image's draws alone. */
export async function imageAfterReadback(
  backend: Pick<Engine, 'render' | 'flush'>,
  cam: ReturnType<typeof camera>,
  draws: unknown[],
) {
  await flushedImage(backend, cam)
  draws.length = 0
  backend.render(cam)
}

/** The triangles the transparent draws among `draws` drew, `draws` emptied: the instance count the
 *  cut writes, the encode plan the same from one image to the next. */
export const transparentTriangles = (draws: Parameters<typeof transparentDraws>[0][number][]) =>
  transparentDraws(draws.splice(0, draws.length)).reduce(
    (sum, draw) => sum + (draw.vertexCount * (draw.instanceCount ?? 0)) / 3,
    0,
  )

/** Renders the front view: both quad clusters are drawn, two triangles in all. */
export function assertBothQuadPagesDrawn(
  backend: Pick<Engine, 'render' | 'metrics' | 'selectedPageIds'>,
) {
  backend.render(camera())
  assert.deepEqual(backend.selectedPageIds().sort(), ['0', '1'])
  assert.equal(backend.metrics().submittedTriangles, 2)
}

/** Releases a backend and the quad it was mounted on. */
export function disposeQuadRun(
  backend: { dispose(): void },
  fixture: { geometry: Geometry; material: PageSurface },
) {
  backend.dispose()
  fixture.geometry.dispose()
  fixture.material.dispose()
}

/** Closes a runtime and the quad it was made of: its close begun, the quad released meanwhile, the
 *  close awaited. */
export async function disposeRuntimeRun(
  rt: WebgpuPagesRuntime,
  scene: { geometry: Geometry; material: PageSurface },
) {
  const closing = disposeWebgpuPages(rt)
  scene.geometry.dispose()
  scene.material.dispose()
  await closing
}

export function mixedBinScene() {
  const geoA = triangleGeometry([-1, -1, 0, 1, -1, 0, 1, 1, 0])
  const geoB = triangleGeometry([-1, -1, 0, 1, 1, 0, -1, 1, 0])
  const front = G.basicSurface({ color: 0xff0000, side: G.FRONT_SIDE }),
    both = G.basicSurface({ color: 0x00ff00, side: G.DOUBLE_SIDE })
  const meshA = G.mesh(geoA, front),
    meshB = G.mesh(geoB, both),
    source = new Group()
  source.add(meshA, meshB)
  const box = rootPage('0', [-1, -1, 0], [1, 1, 0])
  return {
    geoA,
    geoB,
    front,
    both,
    source,
    ...twoPrimitives(meshA, meshB, box, { ...box, url: '1' }),
  }
}
