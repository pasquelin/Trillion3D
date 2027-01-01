import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import {
  rayTracingTreeOf,
  soupIndices,
  treeArrays,
  type RayTracingTree,
} from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { DrawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { RAY_TRACING_DEFORMATION_BUDGET } from '../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import {
  PAGE_TASK_PROTOCOL,
  type PageCutPayload,
  type PageTaskAnswer,
  type PageTaskDone,
  type PageTaskRequest,
} from '../../../../sdk-core/src/page/taskContracts.ts'

/** A task's success: `fields` over an answer that carries nothing else, `transfer` beside it. */
function done(
  request: PageTaskRequest,
  started: number,
  fields: Partial<PageTaskDone>,
  transfer: ArrayBuffer[],
) {
  const answer: PageTaskDone = {
    protocol: PAGE_TASK_PROTOCOL,
    id: request.id,
    ok: true,
    taskMs: msSince(started),
    ...fields,
  }
  return { answer, transfer }
}

type Block = NonNullable<PageTaskRequest['blocks']>

/** The texels of one level of blocks, in the kind a float pool asks. */
async function decodeBlocks(source: Uint8Array, blocks: Block) {
  const { decodeBcLevel } = await import('../../materials/texture/blockDecode.ts')
  const { width, height, twoChannel, codec, single, to } = blocks
  const more = () => import('../../materials/texture/blockDecodeMore.ts')
  const floats = () => import('../../materials/texture/floatTexels.ts')
  if (codec === 'rgba32f' || codec === 'r32f' || codec === 'r16f')
    return (await floats()).decodeFloatLevel(source, width, height, codec, to!)
  const texels =
    codec === 'bc4'
      ? (await more()).decodeBc4Level(source, width, height, single)
      : codec === 'g8' || codec === 'a8'
        ? (await more()).decodeRawLevel(source, width, height, codec, single)
        : codec === 'bc6h'
          ? (await more()).decodeBc6hLevel(source, width, height)
          : decodeBcLevel(source, width, height, twoChannel)
  // The texels the codec gave, in the kind a float pool asks.
  const own = codec === 'bc6h' ? 'rgba16' : single ? 'r8' : 'rgba8'
  return to && to !== own ? (await floats()).convertTexels(texels, own, to) : texels
}

/**
 * The acceleration structures in `request.source`, checked against their fingerprint and parsed here rather than on the main thread:
 * `crypto.subtle` copies what it hashes on the calling thread, and parsing walks every record and rebuilds every triangle. A file that
 * is not the one announced is not parsed. The words that are views of the file are copied out of it, so that what the parsing left behind (the
 * vertices and the triangles as stored) does not live as long as the session.
 */
async function runRayTracing(request: PageTaskRequest, started: number) {
  const { sha256, version } = request.sidecar!
  const [{ parseRayTracing }, { sha256Hex }] = await Promise.all([
    import('../../../../sdk-core/src/lighting/rayTracingFile.ts'),
    import('../streaming/sha256Hex.ts'),
  ])
  const found = await sha256Hex(request.source)
  if (found !== sha256) return done(request, started, { rayTracing: { sha256: found } }, [])
  const parsed = parseRayTracing(new Uint8Array(request.source), version)
  const own = (words: Uint32Array) => (words.buffer === request.source ? words.slice() : words)
  const file = {
    ...parsed,
    records: own(parsed.records),
    nodes: own(parsed.nodes),
    triangles: own(parsed.triangles),
    corners: own(parsed.corners),
    maskCorners: own(parsed.maskCorners),
  }
  const words = [file.records, file.nodes, file.triangles, file.corners, file.maskCorners]
  const transfer = [...new Set(words.map((held) => held.buffer as ArrayBuffer))]
  return done(request, started, { rayTracing: { file } }, transfer)
}

/** `tree` with the digest of its triangles (`RayTracingTree.digest`), the key of its distance field
 *  built at run time; `tree` itself where the thread takes no digest (no `crypto.subtle` off a
 *  secure origin). */
async function digested(tree: RayTracingTree): Promise<RayTracingTree> {
  const { sha256Hex } = await import('../streaming/sha256Hex.ts')
  const digest = await sha256Hex(tree.triangles as Uint32Array<ArrayBuffer>).catch(() => undefined)
  return digest ? { ...tree, digest } : tree
}

/** The drawn triangles `source` packs, cut — shared with the workers that help on `share`
 *  (`sharedCut.ts`) where it is a static surface, with its levels or in one level —, with the tree rays walk over them —
 *  its triangles' digest taken unless the cut is `transient`: geometry rewritten as it is drawn is
 *  not seen again. */
async function cutOf(source: ArrayBuffer, transient?: boolean, share: readonly MessagePort[] = []) {
  // Loaded on the first cut alone: a worker that only reads cells never loads the cutter.
  const cutting = import('../runtime/runtimeCut.ts')
  const { unpackDrawn } = await import('../runtime/runtimePack.ts')
  const { cutDrawnTriangles, cutShareOf, sharesCut } = await cutting
  const { drawn, faces, blended, levels } = unpackDrawn(source)
  const statics = sharesCut(drawn, faces, blended)
  const sharing = share.length > 0 && statics ? await import('./sharedCut.ts') : undefined
  const cut =
    (sharing && (await sharing.leadSharedCut(() => cutShareOf(drawn, levels), share, source))) ??
    (await cutDrawnTriangles(drawn, faces, blended, levels))
  // Rays meet the faces of a mesh as they stand at rest, with its levels or not — a static surface is
  // cut once (`session/world/cuts.ts`) —, and a deforming one's corners carry what moves them.
  const { positions, indices, deformation } = drawn
  // A deformation past the budget gives the mesh no tree, said (`deformedTreeRefused`): one mesh never takes the rays from the scene.
  const refused = (bytes: number) =>
    void (cut.deformedTreeRefused = { bytes, budget: RAY_TRACING_DEFORMATION_BUDGET })
  const tree = faces
    ? rayTracingTreeOf(positions, indices, undefined, deformation, refused)
    : undefined
  // A deformed tree has no distance field (`fieldTreeOf`), so no key for one.
  if (tree) cut.rayTracing = transient || tree.deformation ? tree : await digested(tree)
  if (statics && !transient) cut.flatFaces = await flatFacesFor(drawn)
  return cut
}

/** The flat faces of `drawn` as the coplanar detector reads them from the geometry its resource
 *  draws (`flatFacesOf` over `hostGeometry`): made here, a pass over every triangle — a second
 *  and more for a large mesh — the main thread no longer takes. */
async function flatFacesFor(drawn: DrawnTriangles) {
  const [{ hostGeometry }, { flatFacesOf }] = await Promise.all([
    import('../../session/world/geometry.ts'),
    import('../../placement/coplanar/flatFaces.ts'),
  ])
  return flatFacesOf(hostGeometry(drawn))
}

/** Triangles under which a stand-in's flat faces are the mesh's own, tens of milliseconds: a ledge
 *  its roots lose has a decal on it fight the ledge its finest level draws. */
const WHOLE_FACES = 65_536

/** The stand-in of the drawn triangles `source` packs, cut with the quick levels in a second or
 *  less (`geometry-rust/src/runtime/quick.rs`): no tree — rays meet the mesh once its own cut lands.
 *  Its flat faces are the mesh's, which its finest level draws, under `WHOLE_FACES` triangles; past
 *  them, those its roots draw: a pass over a few thousand triangles, where the mesh's would hold it
 *  for a second, and a mesh's large plane stays its plane in them, so what lies on that plane is
 *  layered over it from its first image (`placement/coplanar`). */
async function standInCutOf(source: ArrayBuffer) {
  const [{ unpackDrawn }, { cutDrawnTriangles }] = await Promise.all([
    import('../runtime/runtimePack.ts'),
    import('../runtime/runtimeCut.ts'),
  ])
  const { drawn, faces, blended, levels } = unpackDrawn(source)
  const { roots, ...cut } = await cutDrawnTriangles(drawn, faces, blended, levels, true)
  const whole = drawn.indices.length < 3 * WHOLE_FACES
  if (whole || roots) cut.flatFaces = await flatFacesFor(whole ? drawn : roots!.drawn)
  return { ...cut, standIn: 0 }
}

/** The roots and placements `source` packs (`packAssembly`), assembled. */
async function assemblyOf(source: ArrayBuffer) {
  const { assembleRoots } = await import('../runtime/runtimeCut.ts')
  const { unpackAssembly } = await import('../runtime/runtimePack.ts')
  const { roots, parts, instances } = unpackAssembly(source)
  return assembleRoots(roots, parts, instances)
}

/** The buffers a cut's answer hands over, each once: the one its pages are views on, its roots',
 *  its parents', its tree's (`treeArrays`: its deformation's among them) and its flat faces'. */
function cutTransfer({ pages, roots, parents, rayTracing, flatFaces }: PageCutPayload) {
  const buffers = new Set<ArrayBufferLike>()
  for (const page of pages) buffers.add(page.index.buffer).add(page.geometry.buffer)
  const { positions, normals, uvs, colors, indices } = roots?.drawn ?? {}
  const owned = [positions, normals, uvs, colors, indices, parents]
  const tables = [...treeArrays(rayTracing), flatFaces?.planes, flatFaces?.masks]
  for (const array of [...owned, ...tables]) if (array?.length) buffers.add(array.buffer)
  return [...buffers] as ArrayBuffer[]
}

/** Triangles from which a cut asks the store: fewer are cut in milliseconds, while a worker's first
 *  ask opens the store, seconds on a loaded machine, each worker then held as a dense world opened
 *  (#1606). */
const STORED_TRIANGLES = 2048

/** How long a stand-in waits for the store's answer, ms: past it the store is slower than the quick
 *  cut, which shows the mesh meanwhile. */
const STORE_WAIT_MS = 250

/** The cut (`cut`) or the assembly (`assemble`) `request` carries, or the one the store kept for
 *  the same source (`cutStore.ts`); a transient one asks no store, nor a small one. A stand-in's ask
 *  is answered by the mesh's own cut where the store kept it: on a second opening, a stand-in and its
 *  own cut a moment later both sought places for the 48 000 copies of a mesh, past what the device
 *  holds, and all that joined after them waited for good (#1606). */
async function runCut(request: PageTaskRequest, started: number) {
  const { keptCut, keptOrMade, cutStores } = await import('../runtime/cutStore.ts')
  const { op, source, transient, share = [], standIn } = request
  const made = () =>
    op === 'assemble'
      ? assemblyOf(source)
      : standIn
        ? standInCutOf(source)
        : cutOf(source, transient, share)
  try {
    const own =
      standIn && !transient
        ? await Promise.race([
            keptCut(op, source, cutStores.thread()),
            new Promise<void>((late) => setTimeout(late, STORE_WAIT_MS)),
          ])
        : undefined
    if (own) return done(request, started, { cut: own }, cutTransfer(own))
    const { packedTriangles } = await import('../runtime/runtimePack.ts')
    const kept =
      !transient && !standIn && (op !== 'cut' || packedTriangles(source) >= STORED_TRIANGLES)
    const cut = await keptOrMade(op, source, made, kept ? cutStores.thread() : null)
    return done(request, started, { cut }, cutTransfer(cut))
  } finally {
    // A cut the store kept, or one that failed, dismisses the helpers it was given all the same.
    if (share.length) (await import('./sharedCut.ts')).dismissHelpers(share)
  }
}

/** Helps the cut another worker leads on `request.share` (`sharedCut.ts`), over its own climb of
 *  the same source: answered once dismissed, with nothing of its own. */
async function runCutHelp(request: PageTaskRequest, started: number) {
  const [port] = request.share ?? []
  if (port) {
    const { unpackDrawn } = await import('../runtime/runtimePack.ts')
    const { cutShareOf } = await import('../runtime/runtimeCut.ts')
    const { helpSharedCut } = await import('./sharedCut.ts')
    await helpSharedCut(async (source) => {
      const { drawn, levels } = unpackDrawn(source)
      const climb = await cutShareOf(drawn, levels)
      if (!climb) throw new Error('SDK_WASM_UNAVAILABLE')
      return climb
    }, port)
  }
  return done(request, started, {}, [])
}

/** The cell file `request` carries, decoded. */
async function runCells(request: PageTaskRequest, started: number) {
  const { decodeCellFile, CELL_COLUMNS } = await import('../partition/cellDecode.ts')
  const cells = decodeCellFile(request.source, request.name)
  return done(
    request,
    started,
    { cells },
    CELL_COLUMNS.map((name) => cells[name]),
  )
}

/** The level of blocks `request` carries, decoded to texels. */
async function runBlocks(request: PageTaskRequest, started: number) {
  const texels = await decodeBlocks(new Uint8Array(request.source), request.blocks!)
  const buffer = texels.buffer as ArrayBuffer
  return done(request, started, { texels: buffer }, [buffer])
}

/** The page of the cell index `request` carries, read. */
async function runCellPage(request: PageTaskRequest, started: number) {
  const { readCellPage } = await import('../../../../sdk-core/src/scene/core/tablePartition.ts')
  const cellPage = readCellPage(new Uint8Array(request.source), request.name ?? 'a scene page')
  return done(request, started, { cellPage }, [])
}

/** The triangles a field task carries, nine floats each, and the indices naming their corners in turn. */
function fieldTriangles(request: PageTaskRequest) {
  const positions = new Float32Array(request.source)
  return { positions, indices: soupIndices(positions) }
}

/** The first CPU half of the distance field of the triangles `request` carries (`prepareDistanceField`). */
async function runFieldPlan(request: PageTaskRequest, started: number) {
  const { prepareDistanceField } =
    await import('../../../../sdk-core/src/lighting/distanceFieldBuild.ts')
  const { positions, indices } = fieldTriangles(request)
  const fieldPlan = prepareDistanceField(positions, indices, request.field) ?? null
  const transfer = fieldPlan ? [fieldPlan.words.buffer, fieldPlan.points.buffer] : []
  return done(request, started, { fieldPlan }, transfer)
}

/** The second half (`finishDistanceField`), the device's results in `request.field` read here. */
async function runFieldFinish(request: PageTaskRequest, started: number) {
  const { finishDistanceField } =
    await import('../../../../sdk-core/src/lighting/distanceFieldBuild.ts')
  const { positions, indices } = fieldTriangles(request)
  const { mesh, results } = request.field!
  const measured = { results: new Uint32Array(results!) }
  const distanceField =
    finishDistanceField(mesh!, positions, indices, measured, request.field) ?? null
  const transfer =
    distanceField?.mips.flatMap((mip) => [mip.indirection.buffer, mip.bricks.buffer]) ?? []
  return done(request, started, { distanceField }, transfer as ArrayBuffer[])
}

/** A task's failure: its message, and the code of a named refusal. */
function failed(
  request: PageTaskRequest,
  error: unknown,
): { answer: PageTaskAnswer; transfer: ArrayBuffer[] } {
  const message = error instanceof Error ? error.message : String(error)
  return {
    answer: {
      protocol: PAGE_TASK_PROTOCOL,
      id: request.id,
      ok: false,
      code: 'PAGE_TASK_FAILED',
      message,
      // A named refusal keeps its code across the thread (#575).
      ...(error instanceof EngineError ? { refusal: error.code } : {}),
    },
    transfer: [],
  }
}

/** What the answer to `request` hands over across the thread: `transfer`, and every buffer of the
 *  request — its `source`, and those of the records it carries, a field's results —, each once — moved back to the thread that asked, never copied, they are its collector's to
 *  free. Kept by the worker that ran the task, they stayed till its own collection, which a worker
 *  waiting between tasks seldom runs: each task's bytes held meanwhile, whatever the asking thread
 *  collected — those the request was copied with as those it was transferred with. */
export function handedOver(request: PageTaskRequest, transfer: ArrayBuffer[]) {
  const handed = new Set(transfer)
  const walk = (held: unknown): void => {
    if (held instanceof ArrayBuffer) handed.add(held)
    else if (held && typeof held === 'object') Object.values(held).forEach(walk)
  }
  walk(request)
  return [...handed]
}

/**
 * The work itself, written once. The worker runs it, and the synchronous fallback runs exactly
 * the same function on the main thread: that sharing — and not a re-read of both codes — is what
 * guarantees the same output byte on both sides of the thread.
 */
export async function runPageTask(
  request: PageTaskRequest,
): Promise<{ answer: PageTaskAnswer; transfer: ArrayBuffer[] }> {
  const started = cpuNow()
  try {
    if (request.op === 'cut' || request.op === 'assemble') return await runCut(request, started)
    if (request.op === 'cutHelp') return await runCutHelp(request, started)
    if (request.op === 'cells') return await runCells(request, started)
    if (request.op === 'blocks') return await runBlocks(request, started)
    if (request.op === 'fieldPlan') return await runFieldPlan(request, started)
    if (request.op === 'fieldFinish') return await runFieldFinish(request, started)
    if (request.op === 'rayTracing') return await runRayTracing(request, started)
    return await runCellPage(request, started)
  } catch (error) {
    return failed(request, error)
  }
}
