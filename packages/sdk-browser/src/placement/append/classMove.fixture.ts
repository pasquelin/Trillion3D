// What the proofs of a class move share (`classMove.ts`): a session opened on nothing, on the mock
// device, that sources placed by rows join as a world's do; a write of their surfaces' mode as the
// material API writes it, asked of the refusal first; the images drawn until every move landed; and
// a census of what the session draws and holds.
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { camera, quadScene } from '../../frame/backend/testScenes.fixture.ts'
import { QUAD_MANIFEST, triangleGeometry } from '../../session/engine/pagesEngineScenes.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { FakeDeviceOptions } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createPlacementRows } from '../rows/rows.ts'
import { drawSourceOf, type DrawSource } from '../../geometry/selection/drawSource.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { rootBlends } from '../../geometry/selection/collectBlend.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive } from './appendSession.fixture.ts'
import { pendingClassMoves } from './classMoves.ts'
import { notDrawn } from '../hidden.ts'
import { write } from '../../api/materialValues.ts'
import { alphaModeOf, type AlphaMode } from '../../../../sdk-core/src/contracts/material.ts'
import {
  refreshWebgpuMaterials,
  webgpuMaterialClassRefusal,
} from '../../frame/io/refreshMaterials.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A source of one triangle wearing `surface`, drawn by `count` live rows, at mesh rank `mesh`. */
export function rowSource(surface: PageSurface, count = 1, mesh = 7) {
  const rows = createPlacementRows(count)
  for (let row = 0; row < count; row++) {
    rows.matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, row, 0, 0, 1], row * 16)
    rows.live[row] = 1
  }
  return drawSourceOf(G.mesh(triangleGeometry(), surface), {
    meshes: mesh,
    primitives: 0,
    placements: rows,
  })
}

/** An opaque green surface, or one blended at `opacity`. */
export const surfaceOf = (opacity?: number) =>
  G.basicSurface({
    color: 0x00ff00,
    side: G.DOUBLE_SIDE,
    ...(opacity === undefined ? {} : { transparent: true, opacity }),
  })

/** The turns of the event loop a wait of these proofs gives what it waits for: the mock device
 *  answers in microtasks, so what lands lands within a few; what a defect holds back — a frame held
 *  on a compile a test lets land only between images — never does. */
const WAIT_TURNS = 2000

/** `pending` waited for at most `WAIT_TURNS` turns of the event loop: a wait that would last for
 *  ever fails at once, by an assertion naming `what`, never at the runner's timeout. */
export async function within<T>(pending: Promise<T> | undefined, what: string) {
  if (!pending) return undefined
  let settled = false
  const watched = pending.finally(() => void (settled = true))
  watched.catch(() => undefined)
  for (let turn = 0; turn < WAIT_TURNS && !settled; turn++) await turns(1)
  assert.ok(settled, `${what} never settled: what it waits for never landed`)
  return watched
}

/** One image drawn as the page draws it, what landed meanwhile joining at its entry: the cut a
 *  join is made with and the image's flush waited for, each a bounded while (`within`). */
export async function oneImage(rt: WebgpuPagesRuntime) {
  renderWebgpuPages(rt, camera())
  await within(rt.growth?.making, 'the cut a join is made with')
  await within(flushWebgpuPages(rt), 'the image’s flush (a frame held on an answer)')
}

/** Images drawn, each entry joining what landed, until `done` holds or `most` were drawn. `each`,
 *  asked before each image, returns what is checked once it is drawn. */
export async function imagesUntil(
  rt: WebgpuPagesRuntime,
  done: () => boolean,
  most = 40,
  each?: () => () => void,
) {
  for (let image = 0; image < most && !done(); image++) {
    const check = each?.()
    await oneImage(rt)
    check?.()
  }
  assert.ok(done(), 'what the session was handed landed')
}

/** The calls `rt`'s deformation record is told to retire or write again, as `[rank, retired]` in
 *  order; `restore` puts its own back. */
export function retiresHeard(rt: WebgpuPagesRuntime) {
  const deformation = rt.vis.deformation!,
    retire = deformation.retire
  const told: [number, boolean][] = []
  deformation.retire = (rank: number, retired: boolean) => {
    told.push([rank, retired])
    retire(rank, retired)
  }
  return {
    told,
    restore: () => {
      deformation.retire = retire
    },
  }
}

/** No move in flight, no root waiting to join. */
export const still = (rt: WebgpuPagesRuntime) =>
  !pendingClassMoves(rt)?.size && !rt.growth?.roots.length && !rt.growth?.copies.length

/** A session on the quad's scene emptied — no node, no primitive, no draw —, its page index ready
 *  for the page a source brings: `held`, of one triangle, and those of `pages`. `options`, the
 *  session's; `device`, its mock's. */
export const emptySession = (
  options: Partial<EngineContext> = {},
  device?: FakeDeviceOptions,
  pages: Readonly<Record<string, Uint32Array>> = {},
) =>
  drawnQuad(
    { maxResidentPages: 64, ...options },
    emptiedQuad(new Map([['held', new Uint32Array([0, 1, 2])], ...Object.entries(pages)])),
    device,
  )

/** The quad's scene emptied — no node, no primitive, no draw, as a world of nothing opens —, its
 *  page index `indices`. */
export const emptiedQuad = (indices = new Map<string, Uint32Array>()) =>
  ({
    ...quadScene(),
    source: new Group(),
    pages: [],
    metadata: { ...QUAD_MANIFEST, primitives: [] },
    indices,
    associations: new Map(),
    draws: [],
  }) as unknown as ReturnType<typeof quadScene>

/** A session opened on nothing that `sources` joined, each drawn by its rows, a root a row. One
 *  primitive for them all, as one resource's batches share one. `options`, the session's;
 *  `device`, its mock's. */
export async function movingSession(
  sources: readonly DrawSource[],
  options: Partial<EngineContext> = {},
  device?: FakeDeviceOptions,
) {
  const { rt, gpu, events } = await emptySession(options, device)
  const drawn = primitive(7, 'held')
  for (const source of sources)
    assert.equal(await addWebgpuPlacements(rt, source, drawn), undefined, 'joined')
  const roots = sources.reduce((count, { rows }) => count + (rows?.capacity ?? 1), 0)
  await imagesUntil(rt, () => rt.layout.selectionRoots.length === roots && still(rt))
  return { rt, gpu, events }
}

/** `mode` written on `surfaces` as the material API writes it (`../../api/materialApi.ts`):
 *  the session's refusal asked first, nothing written when it refuses; else written, and the
 *  session told. The refusal, if any. */
export function writeMode(
  rt: WebgpuPagesRuntime,
  surfaces: readonly PageSurface[],
  mode: AlphaMode,
  opacity = 1,
) {
  const alpha = { surfaces, from: alphaModeOf(surfaces[0]), to: mode }
  const refused = webgpuMaterialClassRefusal(rt, alpha)
  if (refused) return refused
  for (const surface of surfaces) write(surface, { alphaMode: mode, opacity }, mode)
  refreshWebgpuMaterials(rt, true, alpha)
  return undefined
}

/** What the session draws and holds: its live roots, those drawn blended, those a move retired,
 *  the blend items drawn, the records, the transparent table's entries, the copies held by view,
 *  and the moves in flight. */
export function census(rt: WebgpuPagesRuntime) {
  const roots = rt.layout.selectionRoots,
    live = roots.filter((root) => !root.retired)
  return {
    live: live.length,
    blended: live.filter(rootBlends).length,
    retired: roots.length - live.length,
    items: rt.blendState.blendGpu.filter((item) => !notDrawn(item)).length,
    records: rt.setup.allPages.length,
    entries: rt.blendState.table?.length ?? 0,
    copies: rt.setup.pagedBlendCopies.size,
    moves: pendingClassMoves(rt)?.size ?? 0,
  }
}
