// What the proofs of a source added to a running WebGPU session share: a world of placements of
// one primitive on a mocked device, and the join of one source of placements into it, the bytes
// written to the device counted.
import type { EngineContext } from '../../session/engine/types.ts'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { MANIFEST_IDENTITY, dagRoots } from '../../session/engine/pagesEngine.fixture.ts'
import { QUAD_MANIFEST, triangleGeometry } from '../../session/engine/pagesEngineScenes.fixture.ts'
import { manifestCulling } from '../../geometry/dag/culling.fixture.ts'
import { rootPage } from '../../frame/backend/rootPages.fixture.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { createWebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { prepareWebgpuBackend } from '../../frame/prepare/prepare.ts'
import { disposeWebgpuPages } from '../../frame/io/metrics.ts'
import { createPlacementRows } from '../rows/rows.ts'
import { drawSourceOf, graphDraws } from '../../geometry/selection/drawSource.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { startGrownCut } from '../growth/grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import type { Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'

const structure = { version: 1, roots: [0], groups: [] }
/** A primitive of one page of `triangles`, `layer` coplanar layers deep. */
export const primitive = (mesh: number, url: string, layer = 0, triangles = 1): Primitive => {
  const page = rootPage(url, [-1, -1, 0], [1, 1, 0])
  const { pages } = dagRoots([
    { ...page, count: 3 * triangles, bytes: page.bytes * triangles, depthLayer: layer },
  ])
  return {
    mesh,
    primitive: 0,
    pass: 'exact-clusters',
    pages,
    structure,
    culling: manifestCulling(pages),
  } as never
}

/** A primitive of mesh `mesh` whose one page, `url`, a cooked mesh's root page, lies in the bundle
 *  `bundle` (`streams`): its records ask for that bundle (`PageRec.streamUrl`). */
export const streamed = (mesh: number, url: string, bundle: string): Primitive => {
  const made = primitive(mesh, url)
  Object.assign(made.pages[0], { stream: 0, streamOffset: 0 })
  made.streams = {
    ...{ version: 1, pinned: 1, bundleBytes: 65536, dependencyBound: 0, maxDependencies: 0 },
    pages: [{ url: bundle, sha256: 'x', bytes: made.pages[0].bytes, count: 1, dependencies: [] }],
  }
  return made
}

/** `count` rows of identity poses on a grid, all live. */
function rowsOf(count: number) {
  const rows = createPlacementRows(count)
  for (let i = 0; i < count; i++) {
    const world = rows.matrices.subarray(i * 16, i * 16 + 16)
    world[0] = world[5] = world[10] = world[15] = 1
    world[12] = (i % 500) * 2.5
    world[14] = -Math.floor(i / 500) * 2.5
    rows.live[i] = 1
  }
  return rows
}

/** A `before` for `session`: each texture its device makes labelled as one of `kept`'s keys pushed
 *  on that key's list, as made. */
export const keepTextures =
  <T>(kept: Readonly<Record<string, T[]>>) =>
  (device: GPUDevice) => {
    const make = device.createTexture.bind(device)
    device.createTexture = (descriptor) => {
      const texture = make(descriptor)
      const label = descriptor.label
      if (label !== undefined && Object.hasOwn(kept, label))
        kept[label].push(texture as unknown as T)
      return texture
    }
  }

/** A session over a world of `placements` of one primitive worn with `surface` on a mocked device,
 *  and what one source of `count` placements costs it to join: the bytes written. `before` sets its
 *  device up ahead of the open; `context` joins what the session opens on. */
export async function session(
  placements: number,
  before?: (device: GPUDevice) => void,
  surface = G.basicSurface({ color: 0xff0000, side: G.DOUBLE_SIDE }),
  context: Partial<EngineContext> = {},
) {
  installGpuGlobals()
  const geometry = triangleGeometry()
  const mesh = G.mesh(geometry, surface)
  const source = new Group()
  source.add(mesh)
  const held = primitive(7, 'held')
  const metadata = { ...QUAD_MANIFEST, primitives: [held], ...MANIFEST_IDENTITY }
  const indices = new Map(['held', 'other'].map((url) => [url, new Uint32Array([0, 1, 2])]))
  const associations = new Map([
    [mesh, { meshes: 7, primitives: 0, placements: rowsOf(placements) }],
  ])
  const gpu = fakeDevice({
    ...BACKEND,
    limits: { maxBufferSize: 1 << 30, maxStorageBufferBindingSize: 1 << 30 },
  })
  // What a test sets on the device before the session opens on it.
  before?.(gpu.device as unknown as GPUDevice)
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...{ source, metadata, indices, associations, gpuDevice: gpu.device },
    draws: graphDraws(source, associations),
    maxResidentPages: 4096,
    viewport: [1, 1],
    ...context,
  } as never)
  await prepareWebgpuBackend(rt, gpu.device)
  let made = 0
  /** `count` placements of a new mesh added to the session (`addWebgpuPlacements`), of the
   *  primitive `brings` (the held one by default), of the session's geometry or, `own`, of a
   *  geometry of its own, wearing `wears` where given; `before` is handed the new mesh before it
   *  joins. No cut is made beside nor adopted: the refusal, the source and its rows. */
  const add = async (
    count: number,
    brings?: Primitive,
    own = false,
    wears?: PageSurface,
    before?: (mesh: Object3D) => void,
  ) => {
    const added = G.mesh(
      own ? triangleGeometry() : geometry,
      wears ?? G.basicSurface({ color: 0x00ff00 + ++made, side: G.DOUBLE_SIDE }),
    )
    before?.(added)
    const rows = rowsOf(count)
    const ranks = { meshes: brings?.mesh ?? 7, primitives: 0, placements: rows }
    const source = drawSourceOf(added, ranks)
    return { refused: await addWebgpuPlacements(rt, source, brings ?? held), source, rows }
  }
  /** `count` placements of a new mesh joined (`add`), the cut made beside for them adopted. */
  const join = async (
    count: number,
    brings?: Primitive,
    own = false,
    wears?: PageSurface,
    before?: (mesh: Object3D) => void,
  ) => {
    gpu.writes.length = 0
    const cut = rt.run.gpuSelection
    const { refused } = await add(count, brings, own, wears, before)
    startGrownCut(rt)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'the roots joined the cut')
    await rt.layout.growing
    const written = new Map<string, number>()
    for (const { buffer, data } of gpu.writes)
      written.set(buffer.label ?? '', (written.get(buffer.label ?? '') ?? 0) + data.byteLength)
    const bytes = [...written.values()].reduce((sum, size) => sum + size, 0)
    return {
      refused,
      bytes,
      cut,
      same: rt.run.gpuSelection === cut,
    }
  }
  return { rt, add, join, dispose: () => disposeWebgpuPages(rt) }
}
