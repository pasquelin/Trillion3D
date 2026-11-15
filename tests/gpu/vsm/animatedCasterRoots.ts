// What the GPU of a world holds of its roots against what its CPU holds, read as its view held (`animatedCasterWorld.ts`):
// each root's world in doubles — sent by the CPU, or written by the compose worlds pass for a root a parent composes — and
// its world box, as the root boxes pass derived it, against the CPU's world of the root (composed on read for a composed
// one) and its local box carried by that world. A root apart is drawn, culled and shadowed on the GPU at a place the scene
// no longer holds; none apart, what a world draws differently is not where its roots stand. The count of roots tells the
// merged cells' meshes too (`session/world/assemblies/`): each is a root of its own.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import {
  ROOT_BOX_WORDS,
  ROOT_LOCAL_WORDS,
  ROOT_WORLD_WORDS,
} from '../../../packages/sdk-browser/src/placement/roots/rootWorldSends.ts'
import { fromF64Words } from '../../../packages/math/src/float/bits.ts'
import { boxTransform } from '../../../packages/math/src/geometry/box.ts'
import { MATRIX_VALUES } from '../../../packages/math/src/batch/strides.ts'

/** A world's difference of a root's GPU world from its CPU world past which it stands elsewhere: the doubles agree
 *  bit for bit where the CPU sent them, and to a few ulps where the GPU composed them. */
const WORLD_APART = 1e-9
/** The difference of a root's GPU world box from its local box carried by its CPU world past which it is apart. */
const BOX_APART = 1e-5
/** The roots apart a read names, the farthest first. */
const NAMED = 4

/** The roots of a world as its view held: how many the session holds, how many the GPU's tables hold, how many of those
 *  stand apart on the GPU by their world and by their box, and the farthest of them (rank, world and box differences). */
export type RootsRead = {
  roots: number
  held: number
  worldsApart: number
  boxesApart: number
  farthest: { rank: number; world: number; box: number }[]
}

/** The double `at` of `words`, two words a double, the high one first (`packDoubles`). */
const doubleAt = (words: Uint32Array, at: number) => fromF64Words(words[at * 2], words[at * 2 + 1])

/** The greatest difference of the GPU world of root `rank` from `cpu`, its CPU world's elements. */
function worldApart(worlds: Uint32Array, rank: number, cpu: ArrayLike<number>) {
  let apart = 0
  for (let k = 0; k < MATRIX_VALUES; k++)
    apart = Math.max(apart, Math.abs(doubleAt(worlds, (rank * ROOT_WORLD_WORDS) / 2 + k) - cpu[k]))
  return apart
}

const local = new Float64Array(6),
  carried = new Float64Array(6)

/** The greatest difference of root `rank`'s GPU world box from its GPU local box carried by `cpu`, its CPU world; none
 *  for a root with no box (its flag word, `sendLocals`). */
function boxApart(locals: Uint32Array, boxes: Uint32Array, rank: number, cpu: ArrayLike<number>) {
  const at = rank * ROOT_LOCAL_WORDS
  if (locals[at + ROOT_LOCAL_WORDS - 2] === 0) return 0
  for (let k = 0; k < 6; k++) local[k] = doubleAt(locals, at / 2 + k)
  boxTransform(carried, 0, local, 0, cpu)
  let apart = 0
  for (let k = 0; k < 6; k++)
    apart = Math.max(apart, Math.abs(doubleAt(boxes, (rank * ROOT_BOX_WORDS) / 2 + k) - carried[k]))
  return apart
}

/** The roots of `rt`'s last frame on `device` (`RootsRead`); none before its tables are made. */
export async function rootsOf(
  device: GPUDevice,
  rt: WebgpuPagesRuntime | undefined,
): Promise<RootsRead | null> {
  const tables = rt?.rootWorlds
  if (!rt || !tables?.worlds || !tables.boxes || !tables.locals) return null
  const roots = rt.layout.selectionRoots,
    held = Math.min(tables.held, roots.length)
  const read: RootsRead = { roots: roots.length, held, worldsApart: 0, boxesApart: 0, farthest: [] }
  if (!held) return read
  const words = async (buffer: GPUBuffer, perRoot: number) =>
    (await readGpuBuffer(device, buffer, held * perRoot * 4))!
  const worlds = await words(tables.worlds, ROOT_WORLD_WORDS),
    boxes = await words(tables.boxes, ROOT_BOX_WORDS),
    locals = await words(tables.locals, ROOT_LOCAL_WORDS)
  const apart: RootsRead['farthest'] = []
  for (let rank = 0; rank < held; rank++) {
    // A root with no world of its own (none to send, none composed) holds nothing to read.
    const cpu = roots[rank]?.world?.elements
    if (!cpu) continue
    const world = worldApart(worlds, rank, cpu),
      box = boxApart(locals, boxes, rank, cpu)
    if (world > WORLD_APART) read.worldsApart++
    if (box > BOX_APART) read.boxesApart++
    if (world > WORLD_APART || box > BOX_APART) apart.push({ rank, world, box })
  }
  read.farthest = apart
    .sort((a, b) => Math.max(b.world, b.box) - Math.max(a.world, a.box))
    .slice(0, NAMED)
  return read
}
