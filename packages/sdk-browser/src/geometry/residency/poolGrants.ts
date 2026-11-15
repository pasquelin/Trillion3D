import { deviceMade } from '../../gpu/core/errorScope.ts'
import { budgetRefused, ledgerTentative } from '../../gpu/core/deviceLedger.ts'
import { createPageBuffer } from '../pages/pool/resize.ts'
import { tilePoolTexture } from '../../materials/virtual/pool/pool.ts'
import { tileUseBuffer } from '../../materials/virtual/slotUse.ts'
import { TILES_PER_LAYER } from '../../materials/texture/tiles.ts'
import { POOL_LANES, type PoolEncoding } from '../../materials/texture/blockFormats.ts'
import type { GeometryPool } from '../../session/memory/pools.ts'
import type { TexturePool, TexturePools } from './memoryBudgets.ts'
import {
  halvings,
  outOfMemoryContext,
  type HalvedPool,
  type ShrunkPool,
} from '../../session/memory/outOfMemory.ts'

/** What a probe is named: never a pool's own label, which a reader of the device looks for. */
const PROBE_LABEL = 'Trillion3D pool probe'

type Diagnose = (phase: string, message: string, context: Record<string, unknown>) => void
export type Made = { destroy(): void }
/** A pool the device granted, and what was allocated for it: the pool itself at prepare, a probe
 *  at a resize (`probed`); `halvings` the refusals it took, 0 when granted as asked. */
export type Granted<P, R> = { pool: P; made: R; halvings: number }

/**
 * Out of memory, absorbed: what a pool needs is allocated under an out-of-memory scope
 * (`deviceMade`), and a refusal shrinks that pool — half the bytes it would have held, drawn
 * again by its own rule — until the device grants it or the pool reaches its floor, where half
 * the bytes draws no smaller pool (the root cover of the geometry, the tails of each texture
 * lane). The pool in place is never replaced by one the device refused, so the frame goes on:
 * what no longer fits draws coarser. A refusal is published once per request as
 * `gpu-out-of-memory`, naming the pool, the bytes asked and the bytes granted (`null` when even
 * the floor was refused: the caller then keeps what it holds).
 */
export async function grantedPool<P extends ShrunkPool, R extends Made>(options: {
  device: GPUDevice
  name: HalvedPool
  budgetBytes: number
  draw: (budgetBytes: number) => P
  make: (pool: P) => R
  diagnose: Diagnose
}): Promise<Granted<P, R> | undefined> {
  const { device, name, draw, make, diagnose } = options
  try {
    return await grantedWithin(device, name, draw(options.budgetBytes), draw, make, diagnose)
  } catch (error) {
    // The budget refused the pool beside what it holds: no device memory was refused, so no
    // smaller pool is drawn, and the pool in place stays — the session is never refused for it.
    if (budgetRefused(error)) return undefined
    throw error
  }
}

/** `grantedPool`'s halvings from `pool`, each asked of the device under the budget, tentatively
 *  (`ledgerTentative`): a budget refusal throws, the device's halves the pool. */
async function grantedWithin<P extends ShrunkPool, R extends Made>(
  device: GPUDevice,
  name: HalvedPool,
  first: P,
  draw: (budgetBytes: number) => P,
  make: (pool: P) => R,
  diagnose: Diagnose,
): Promise<Granted<P, R> | undefined> {
  const requestedBytes = first.allocatedBytes
  let refusals = 0
  for (const pool of halvings(first, draw)) {
    const made = await deviceMade(device, () => ledgerTentative(device, () => make(pool)))
    if (!made) {
      refusals++
      continue
    }
    if (refusals)
      diagnose(
        'gpu-out-of-memory',
        `The device refused the ${name} pool; drawn smaller`,
        outOfMemoryContext(name, requestedBytes, pool),
      )
    return { pool, made, halvings: refusals }
  }
  const refused = outOfMemoryContext(name, requestedBytes)
  diagnose('gpu-out-of-memory', `The device refused the ${name} pool's floor`, refused)
  return undefined
}

/**
 * A budget that pays first for the bytes held beside its pool, outside it: a live texture's
 * working texture, the vertex buffers beside the geometry slots. The pool is drawn
 * and granted from `bytes`, what the budget leaves them, so a refusal halves the pool alone; the
 * budget recorded is the pool's plus `deducted`, the one declared.
 */
export function budgetBeside(budgetBytes: number, heldBytes: number) {
  const deducted = Math.min(heldBytes, budgetBytes - 1)
  return { bytes: budgetBytes - deducted, deducted }
}

/** The geometry pool the device grants for `budgetBytes`, by the session's own rule; `make`
 *  allocates the pool itself, or its probe (`geometryProbe`). */
export const grantedGeometryPool = <R extends Made>(
  device: GPUDevice,
  budgetBytes: number,
  draw: (budgetBytes: number) => GeometryPool,
  diagnose: Diagnose,
  make: (pool: GeometryPool) => R,
) => grantedPool({ device, name: 'geometry', budgetBytes, draw, make, diagnose })

/** The texture lane pools the device grants for `budgetBytes`, by the session's own rule; `make`
 *  allocates the pools themselves, or their probe (`textureProbe`). */
export const grantedTexturePool = <R extends Made>(
  device: GPUDevice,
  budgetBytes: number,
  pools: Pick<TexturePools, 'poolFor'>,
  diagnose: Diagnose,
  make: (pool: TexturePool) => R,
) =>
  grantedPool({
    device,
    name: 'texture',
    budgetBytes,
    draw: pools.poolFor,
    make,
    diagnose,
  })

/** What a probe hands its grant: nothing left to let go. */
const LET_GO: Made = { destroy() {} }

/** A probe of the device's room: what `make` allocates, let go as soon as it is made. The device
 *  answers the scope its allocation was asked under (`deviceMade`) frames later in a browser; the
 *  answer is the allocation's, not the resource's, so none waits for it alive: no frame is drawn
 *  beside a probe. */
function probeOnly(make: () => readonly Made[]): Made {
  for (const made of make()) made.destroy()
  return LET_GO
}

/** A geometry pool's probe: the buffer the pool is laid out in — `bytesOf` it, its rule's bytes
 *  where none is said —, under the probe's label (`probeOnly`). */
export const geometryProbe =
  (device: GPUDevice, bytesOf = (pool: GeometryPool) => pool.allocatedBytes) =>
  (pool: GeometryPool) =>
    probeOnly(() => [createPageBuffer(device, bytesOf(pool), PROBE_LABEL)])

/** A texture pool's probe: one texture per lane it takes and each atlas's place words
 *  (`tileUseBuffer`), as the pool makes them, under the probe's label (`probeOnly`). */
export const textureProbe =
  (device: GPUDevice, encoding: PoolEncoding) =>
  (pool: TexturePool): Made =>
    probeOnly(() =>
      (['color', 'data'] as const).flatMap((kind) => {
        const lanes = POOL_LANES.filter((lane) => pool.layers[kind][lane] > 0)
        const layers = lanes.reduce((sum, lane) => sum + pool.layers[kind][lane], 0)
        return [
          ...lanes.map((lane) =>
            device.createTexture({
              ...tilePoolTexture({
                kind,
                lane,
                format: encoding.formatOf(kind, lane),
                texelBytes: encoding.texelBytes(lane),
                layers: pool.layers[kind][lane],
              }),
              label: PROBE_LABEL,
            }),
          ),
          device.createBuffer({
            ...tileUseBuffer(kind, layers * TILES_PER_LAYER),
            label: PROBE_LABEL,
          }),
        ]
      }),
    )

/** The pool a probe was granted: a resize allocates the pool itself when it lays it out, the probe
 *  let go as it was made (`probeOnly`). */
export const probed = async <P>(granted: Promise<Granted<P, Made> | undefined>) =>
  (await granted)?.pool

/** True when two texture pools hold the same layers in every lane: nothing to replace. */
export const sameLayers = (a: TexturePool, b: TexturePool) =>
  (['color', 'data'] as const).every((kind) =>
    POOL_LANES.every((lane) => a.layers[kind][lane] === b.layers[kind][lane]),
  )
