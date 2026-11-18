import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { poolLayerBytes, poolLayerLimit } from '../../materials/texture/tiles.ts'
import { poolTaking } from '../../geometry/residency/memoryBudgets.ts'
import { tileCatalogue } from '../../materials/virtual/catalogue.ts'
import * as grants from '../../geometry/residency/poolGrants.ts'
import {
  catalogueReport,
  laneDemand,
  laneTails,
  pageTablesReport,
} from '../prepare/textureCensus.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { textureBudgetBeside } from './besidePools.ts'
import { prepareHostReductions } from '../../materials/texture/mips.ts'
import { queueTableGrowth } from '../prepare/growthQueue.ts'
import {
  PREVIEW_ATLAS_COLOR,
  PREVIEW_ATLAS_DATA,
} from '../../../../sdk-core/src/texture/previewFormat.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { pictureFills, pictureFits } from '../../materials/virtual/live.ts'
import { sourceSize } from '../../materials/texture/pictureSize.ts'
import { videoWithoutFrame } from '../../materials/texture/imageExtent.ts'
import { restackWearers } from './restack.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The slots of an atlas's textures. */
export const slotsOf = ({ vis }: WebgpuPagesRuntime, kind: 'color' | 'data') =>
  kind === 'color' ? vis.mapLayer : vis.dataLayer

/**
 * A texture taken by a live session's atlas after open, by the path the open ran: its catalogue
 * entry drawn as `prepareWebgpuTextures` draws each — its cache's whole chain, else its host image
 * —, its lane grown under the texture budget, the live textures beside it, only when its tail finds
 * no free place (`poolTaking`), granted under the out-of-memory scope, then its slot appended
 * (`growth.ts`). A refusal (`TEXTURE_BUDGET`) comes before anything moves. The catalogue, the page
 * tables and the pool bytes are published (`material-texture-appended`). Returns the texture's
 * slot, the one it already holds when it has one. Appends run one after the other, in the session's
 * growth queue (`queueTableGrowth`): the next one draws its lane from the pool that one left.
 * Internal: a created material's map goes through here.
 */
export function appendWebgpuTexture(
  rt: WebgpuPagesRuntime,
  texture: Texture,
  kind: 'color' | 'data',
): Promise<number> {
  return queueTableGrowth(rt, () => appendNow(rt, texture, kind))
}

/** `replacing`: the slot the texture holds, beside which it takes another (`reseatWebgpuTexture`);
 *  that slot answered, nothing taken, when the texture let go of it during the awaits — its link
 *  gone, or kept for a record that pins the slot (`MaterialTable.releaseDeferred`) —, or its picture
 *  no longer fills the entry drawn before them. A texture that holds a slot and is taken again is
 *  the session's again: a release a record deferred no longer stands (`MaterialTable.dropsRelease`),
 *  and a picture that changed size meanwhile, which took no other slot then
 *  (`reseatWebgpuTexture`), is followed now (`retaken`). */
async function appendNow(
  rt: WebgpuPagesRuntime,
  texture: Texture,
  kind: 'color' | 'data',
  replacing?: number,
): Promise<number> {
  const { vis, setup, gpu, run } = rt
  const slots = slotsOf(rt, kind)
  const held = slots.get(texture)
  if (held !== undefined && replacing === undefined) {
    retaken(rt, texture, kind, held)
    return held
  }
  rt.signal.throwIfAborted()
  const pools = setup.texturePools,
    streamer = vis.textures,
    device = gpu.device
  if (!pools || !streamer || !device || run.lost)
    throw new EngineError('UNSUPPORTED_SCENE_UPDATE', 'no texture atlas is open to take it', {})
  const { encoding } = pools
  // The previews' RGBA8 tails lying in their own file, loaded before the entry pins its tail.
  await rt.context.textureCaches.ensureLevels(encoding, rt.signal)
  // Its chain, in the cache whose scene built it — a joined model's own —: the levels it baked.
  const atlasRank = kind === 'color' ? PREVIEW_ATLAS_COLOR : PREVIEW_ATLAS_DATA
  const chain = () => rt.context.textureCaches.chainOf(texture, atlasRank)
  const [, entry] = tileCatalogue([texture], chain, encoding, kind)
  // A slot of the device's pages already gives its tiles — another world wears it —: taken, nothing
  // grown, nothing sent (`../../materials/virtual/streamer/residency.ts`).
  rt.signal.throwIfAborted()
  const shared = streamer.take(kind, entry)
  if (shared !== undefined) return takenSlot(rt, texture, kind, shared)
  const atlas = streamer[kind],
    taken = [...atlas.textures, entry]
  // What each lane takes, by the open's own rule, the new texture counted.
  const a: Append = {
    ...{ kind, slots, pools, streamer, device, entry, atlas, taken },
    ...{ tails: laneTails(taken), demand: laneDemand(taken) },
  }
  if ((await growLane(rt, a)) === 'moved') return appendNow(rt, texture, kind, replacing)
  // A host texture's mips reduce on the device, its raw texels turned as their first step: what
  // they take compiled before its tail does.
  if (entry.source.kind === 'host')
    await prepareHostReductions(device, encoding, [kind], entry.lane === 'hdr')
  rt.signal.throwIfAborted()
  if (
    replacing !== undefined &&
    (slots.get(texture) !== replacing ||
      vis.materialTable.releaseDeferred(kind, replacing) ||
      !pictureFills(entry))
  )
    return replacing
  return appendEntry(rt, texture, a)
}

/** `texture`, linked to `slot`, taken again by the session: a release a record deferred no longer
 *  stands (`MaterialTable.dropsRelease`). While its release was deferred, a picture that changed
 *  size took no other slot (`reseatWebgpuTexture`), and the frame tells a size once for each
 *  version of the picture: where its slot no longer fits it, this session is told now as a frame
 *  tells it (`SeatHooks.onPictureSize`), its new slot taken in the growth queue, never awaited
 *  here. The deferral is read before it is dropped. */
function retaken(rt: WebgpuPagesRuntime, texture: Texture, kind: 'color' | 'data', slot: number) {
  const table = rt.vis.materialTable,
    streamer = rt.vis.textures
  const letGo = table.releaseDeferred(kind, slot)
  table.dropsRelease(kind, slot)
  const entry = letGo ? streamer?.[kind].textures[slot] : undefined
  if (entry && !pictureFits(entry)) streamer!.seat.hooks.onPictureSize(texture, kind)
}

/** A texture taken by the session where its slot is already resident, appended where not
 *  (`appendWebgpuTexture`'s path), at once: what a session sitting on its device's pages takes its
 *  census with, inside its prepare (`../prepare/joinTextures.ts`). */
export const takeWebgpuTexture = (
  rt: WebgpuPagesRuntime,
  texture: Texture,
  kind: 'color' | 'data',
) => appendNow(rt, texture, kind)

/** `slot`, which another world's session holds resident — or this one, for a record that pins it
 *  (`releaseSlot`) —, is the texture's in this session: no record gives it back now
 *  (`MaterialTable.dropsRelease`), and the material records that name slots are read again. */
function takenSlot(rt: WebgpuPagesRuntime, texture: Texture, kind: 'color' | 'data', slot: number) {
  slotsOf(rt, kind).set(texture, slot)
  rt.vis.materialTable.dropsRelease(kind, slot)
  rt.vis.materialTable.forget()
  return slot
}

type Pools = NonNullable<WebgpuPagesRuntime['setup']['texturePools']>
type Streamer = NonNullable<WebgpuPagesRuntime['vis']['textures']>
/** One append as its steps read it: the texture's catalogue entry, its atlas, and the lanes'
 *  tails and demand with it counted. */
type Append = {
  kind: 'color' | 'data'
  slots: Map<Texture, number>
  pools: Pools
  streamer: Streamer
  device: GPUDevice
  entry: ReturnType<typeof tileCatalogue>[1]
  atlas: Streamer['color' | 'data']
  /** The atlas's textures as the census counted them, the new one last. */
  taken: readonly unknown[]
  tails: ReturnType<typeof laneTails>
  demand: ReturnType<typeof laneDemand>
}

/** The pool grown for the entry's lane when its tail finds no free place, granted under the
 *  out-of-memory scope; 'moved' when the pools or the atlas moved while the device granted it. */
async function growLane(rt: WebgpuPagesRuntime, a: Append) {
  const { setup, run, diag } = rt
  const { kind, pools, device, entry, atlas, taken, tails, demand } = a
  const { lane } = entry,
    { encoding } = pools,
    resident = atlas.residentIn(lane)
  const previousPool = pools.pool,
    previousBudget = setup.texturePoolBudget
  const pool = poolTaking(
    previousPool,
    { kind, lane, resident, tails: tails[lane], streams: demand[lane] > tails[lane] },
    poolLayerBytes(encoding.texelBytes(lane)),
    {
      budgetBytes: textureBudgetBeside(rt, setup.texturePoolBudget).bytes,
      maxLayers: poolLayerLimit(device.limits),
    },
  )
  if (pool === pools.pool) return undefined
  // Out of memory, absorbed: the grown pool is probed before any pool moves, a refusal named.
  const drawn = { poolFor: () => pool },
    probe = grants.textureProbe(device, encoding)
  const asked = grants.grantedTexturePool(device, 0, drawn, diag.engineDiagnostic, probe)
  const granted = await grants.probed(asked)
  if (!granted)
    throw new EngineError('TEXTURE_BUDGET', 'the device refused the pool', { kind, lane })
  rt.signal.throwIfAborted()
  if (run.lost) throw new Error('WEBGPU_LOST')
  // A release or budget update can run while the device grants the probe. Recompute its
  // census and admission instead of overwriting those changes with the pre-await snapshot.
  if (
    pools.pool !== previousPool ||
    setup.texturePoolBudget !== previousBudget ||
    atlas.textures.some((texture, index) => texture !== taken[index])
  )
    return 'moved'
  a.streamer.resize(pool.layers)
  pools.pool = pool
  return undefined
}

/** The entry's slot appended, the lanes' census kept, the append published. */
function appendEntry(rt: WebgpuPagesRuntime, texture: Texture, a: Append) {
  const { vis, run, diag } = rt
  const { kind, slots, pools, streamer, entry, atlas } = a
  const started = cpuNow(),
    { tally } = streamer.residency,
    before = { ...tally }
  let slot: number
  try {
    slot = streamer.append(kind, entry)
  } finally {
    // Rollback also replaces page-table buffers: readers must stop binding the old ones.
    run.gate.resourcesChanged(CAUSE.textureAppended)
  }
  pools.tails[kind] = a.tails
  pools.demand[kind] = a.demand
  slots.set(texture, slot)
  // The material records name atlas slots (`../../materials/table/materialTable.ts`): read again.
  vis.materialTable.forget()
  diag.engineDiagnostic('material-texture-appended', 'A texture joined the atlas', {
    kind,
    slot,
    uploadedBytes: tally.uploadedBytes - before.uploadedBytes,
    uploadMs: msSince(started),
    scratchBuilds: tally.scratches - before.scratches,
    catalogue: catalogueReport(atlas.textures),
    pageTables: pageTablesReport(streamer),
    pool: { layers: pools.pool.layers, bytes: pools.pool.allocatedBytes },
  })
  return slot
}

/** A slot given back by the session — kept resident while another world's session holds it
 *  (`../../materials/virtual/streamer/residency.ts`), or while a material record pins it, given
 *  back once none does unless the session took it again meanwhile (`MaterialTable.defersRelease`,
 *  `releasePinned`, `takenSlot`) —: its places and source, retaining reusable pool capacity.
 *  @internal */
export function releaseSlot(rt: WebgpuPagesRuntime, kind: 'color' | 'data', slot: number) {
  const streamer = rt.vis.textures
  if (!streamer || !rt.setup.texturePools) return
  if (rt.vis.materialTable.defersRelease(kind, slot)) return
  streamer.release(kind, slot)
  slotGone(rt, kind)
}

/** What a slot given back moves in the session: the material records that name slots, the lanes'
 *  census, the bindings. */
function slotGone(rt: WebgpuPagesRuntime, kind: 'color' | 'data') {
  const streamer = rt.vis.textures,
    pools = rt.setup.texturePools
  if (!streamer || !pools) return
  rt.vis.materialTable.forget()
  pools.tails[kind] = laneTails(streamer[kind].textures)
  pools.demand[kind] = laneDemand(streamer[kind].textures)
  rt.run.gate.resourcesChanged(CAUSE.textureReleased)
}

/** `texture` was disposed, its slot `slot` this world held given back in every world
 *  (`Texture.dispose`) — the one it is linked to, or one it left for another while a record pinned
 *  it (`reseatWebgpuTexture`) —: a release a record deferred no longer stands
 *  (`MaterialTable.dropsRelease`), the slot no longer this world's to give back; where it is
 *  linked, its link goes, and where the world still wears it — not let go of while a record
 *  pinned it (`releaseWebgpuTexture`) —, it draws its material without it, said by name. */
export function forgetDisposedTexture(
  rt: WebgpuPagesRuntime,
  kind: 'color' | 'data',
  texture: Texture,
  slot: number,
) {
  const table = rt.vis.materialTable,
    slots = slotsOf(rt, kind),
    linked = slots.get(texture) === slot,
    worn = linked && !table.releaseDeferred(kind, slot)
  table.dropsRelease(kind, slot)
  if (linked) slots.delete(texture)
  slotGone(rt, kind)
  if (!worn) return
  rt.diag.engineDiagnostic('texture-disposed-worn', 'A disposed texture is drawn without it', {
    kind: 'warning',
    texture: texture.name || texture.id,
    atlas: kind,
  })
}

/** The texture is no longer worn: its slot given back, and its link to it. While a material
 *  record pins the slot — held, or keeping a program that samples it —, both are kept, and go once
 *  none does (`MaterialTable.defersRelease`, `releasePinned`): a record written again with the
 *  program it keeps finds the texture where it lies. */
export function releaseWebgpuTexture(
  rt: WebgpuPagesRuntime,
  texture: Texture,
  kind: 'color' | 'data',
) {
  const slots = slotsOf(rt, kind)
  const slot = slots.get(texture)
  if (slot === undefined) return
  if (rt.vis.materialTable.defersRelease(kind, slot, texture)) return
  releaseSlot(rt, kind, slot)
  slots.delete(texture)
}

/** A release the material table deferred while a record pinned the slot
 *  (`MaterialTable.defersRelease`), made once none does: the texture's with its link where a
 *  texture let go of it, else the slot alone — one a texture left for another. What the table gives
 *  slots back by (`MaterialTable.giveSlotsBackBy`). */
export const releasePinned = (
  rt: WebgpuPagesRuntime,
  kind: 'color' | 'data',
  slot: number,
  texture: Texture | undefined,
) => (texture ? releaseWebgpuTexture(rt, texture, kind) : releaseSlot(rt, kind, slot))

/**
 * A texture whose picture changed size, a canvas resized, a video that learned its own: the tiles
 * of its slot were laid out at the old one (`pictureFits`); or a compiled model's texture whose
 * picture went live over its cooked chain, or was given back to it (`LoadedModel.setImage`), its
 * slot laid out from the other. It takes a new slot by the append's own path, catalogued as its
 * record asks now, its surfaces read it from the next image, and the old one is given back: until
 * then they draw what they drew, never nothing; once they read it, the scene moved in place, as
 * after a material written. A picture back at its size before its turn asks nothing, and one past
 * what the device holds is refused before its slot moves.
 * What its stacks list of it went with the old slot, and is listed again (`restackWearers`).
 */
export function reseatWebgpuTexture(
  rt: WebgpuPagesRuntime,
  texture: Texture,
  kind: 'color' | 'data',
) {
  return queueTableGrowth(rt, async () => {
    const atlas = rt.vis.textures?.[kind],
      old = slotsOf(rt, kind).get(texture)
    if (old === undefined || !atlas || pictureFits(atlas.textures[old])) return
    // A texture the session let go of, kept for a record that pins its slot, takes no other: the
    // record draws the picture it holds until it lets go of it in turn.
    if (rt.vis.materialTable.releaseDeferred(kind, old)) return
    if (videoWithoutFrame(texture.image)) return
    const largest = maxOf(sourceSize(texture)),
      limit = rt.gpu.device?.limits.maxTextureDimension2D ?? largest
    if (largest > limit)
      throw new EngineError('TEXTURE_BUDGET', 'the picture is past what the device holds', {
        kind,
        largest,
        limit,
      })
    if ((await appendNow(rt, texture, kind, old)) === old) return
    // Kept while a record pins it, the record then written again over the new slot
    // (`MaterialTable.defersRelease`): given back once none does.
    releaseSlot(rt, kind, old)
    restackWearers(rt, texture)
    // Its surfaces read another picture, as after a material written: a path traced image starts
    // over, never mixing the samples of the old one in.
    rt.run.gate.movedInPlace(CAUSE.materialChanged)
  })
}
