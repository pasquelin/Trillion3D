import type { GeometryBlock } from '../../rows/page/pageRowMaterial.ts'
import { LAYOUT, LISTS, poolFits, poolFloats, type PoolList } from './geometryPoolLayout.ts'
import {
  copyPoolStores,
  createPoolBuffers,
  createPoolStores,
  poolResources,
  type PoolStores,
} from './geometryPoolStores.ts'
import { grownByCopy } from '../../../gpu/core/tableGrowth.ts'
import { releaseScratch } from './geometryPoolScratch.ts'
import { carries, holds, put, type Pool } from './geometryPoolWrite.ts'
import { grownLength } from '../../../../../math/src/sequence/resized.ts'
import { nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'

/** The lists of the normal atlas, written again at a growth. */
const ATLAS_LISTS: readonly PoolList[] = ['normal', 'uv1']

/** The lists a pool carries beside the positions and the normals (`poolFloats`). */
type Carried = Pick<Pool, 'coloured' | 'secondUv'>

/** Floats of each store of a pool of `count` vertices. */
const floatsOf = (p: Carried, count: number, tail: number) =>
  poolFloats(count, tail, p.coloured, p.secondUv)

/** The bytes `count` vertices of list `name` of `attributes` weigh in the pool, if it holds it. */
const weigh = (p: Pool, attributes: Geometry['attributes'], name: PoolList, count: number) =>
  holds(p, attributes, name) ? count * LAYOUT[name].stride * 4 : 0

/** The pool laid out for `size` vertices and a tail of `tail` floats, in place, carrying the lists
 *  of `carried` (the lists it holds, or more: `widen`): the buffers made over, what the held ones
 *  hold copied into them (positions, colours, the tail as it stood), the old ones freed. A pool of
 *  another size, or one that gains a second UV set, makes its normal atlas over too, whose rows
 *  follow its size and whose tail is the set, and every block's normals and second UV set are
 *  written again, as placed; one of the same layout keeps it. False when the device refuses the
 *  size. */
function remake(p: Pool, size: number, tail: number, carried: Carried = p) {
  const { device } = p
  const wider = floatsOf(carried, size, tail)
  if (!poolFits(wider, device.limits)) return false
  const resized = size !== p.size || carried.secondUv !== p.secondUv,
    made: PoolStores = resized
      ? createPoolStores(device, wider)
      : { ...createPoolBuffers(device, wider), concatNrm: p.stores.concatNrm }
  // A pool whose atlas stays frees the buffers alone.
  const held = p.stores
  grownByCopy(device, poolResources(held, resized), (encoder) =>
    copyPoolStores(encoder, held, made, [p.size, size, p.tailFloats], p.coloured),
  )
  p.stores = made
  p.size = size
  p.tailFloats = tail
  p.floats = wider
  p.coloured = carried.coloured
  p.secondUv = carried.secondUv
  if (!resized) return true
  // The atlas's rows follow its size: every block's normals and second UV set are written
  // again, as placed.
  for (const [attributes, block] of p.blocks)
    for (const name of ATLAS_LISTS)
      if (holds(p, attributes, name))
        put(p, attributes, name, { vertex: block.vertexBase, from: 0, n: block.count })
  releaseScratch() // a growth's largest list is not kept, as the open's
  return true
}

/** Makes the room for `need` more vertices in place when the pool is short (`remake`), the owners
 *  told. False when the device refuses the size — the caller then opens the session, as it did
 *  before (#1293). */
function ensure(p: Pool, need: number) {
  const { used, size } = p
  if (used + need <= size) return true
  const next = size * nextPow2((used + need) / size)
  if (!remake(p, next, p.tailFloats)) return false
  p.grown?.(next)
  return true
}

/** Room for a tail of `tail` floats after the positions, grown by the engine's rule when the pool
 *  is short (`remake`). False when the device refuses the size. The owners are told by the caller,
 *  which draws the tail again. */
export function reserveTail(p: Pool, tail: number) {
  return tail <= p.tailFloats || remake(p, p.size, grownLength(p.tailFloats, tail))
}

/** The pool carries the lists `attributes` has — colours, a second UV set — which it was opened
 *  without: laid out wider by the open's own rule (`poolFloats`), what it holds copied, the owners
 *  told. False when the device refuses the size. */
function widen(p: Pool, attributes: Geometry['attributes']) {
  const carried = {
    coloured: p.coloured || !!attributes.color,
    secondUv: p.secondUv || !!attributes.uv1,
  }
  if (carried.coloured === p.coloured && carried.secondUv === p.secondUv) return true
  if (!remake(p, p.size, p.tailFloats, carried)) return false
  p.grown?.(p.size)
  return true
}

/** The first of `count` vertices taken from the first run given back that holds them (`free`),
 *  -1 where none does. */
function takeFree(p: Pool, count: number) {
  const { free } = p
  for (let at = 0; count > 0 && at < free.length; at += 2) {
    if (free[at + 1] < count) continue
    const first = free[at]
    if (free[at + 1] === count) free.splice(at, 2)
    else {
      free[at] += count
      free[at + 1] -= count
    }
    return first
  }
  return -1
}

/** A block for `attributes` in a run of the room given back that holds it, else in the room left,
 *  grown when it is spent; undefined when the device bounds the size. */
export function claim(p: Pool, attributes: Geometry['attributes'], dynamic: boolean) {
  const count = attributes.position?.count ?? 0
  if (!widen(p, attributes)) return undefined
  let vertexBase = takeFree(p, count)
  if (vertexBase < 0) {
    if (!ensure(p, count)) return undefined
    vertexBase = p.used
    p.used += count
  }
  const block: GeometryBlock = {
    ...{ vertexBase, count, hasUv: !!attributes.uv, hasNormal: !!attributes.normal },
    ...{ hasTangent: !!attributes.tangent, hasColor: !!attributes.color, dynamic },
    hasExtraUv: !!attributes.uv1,
  }
  p.blocks.set(attributes, block)
  return block
}

/** Vertices `[first, first + count)` given back: a run of `free`, joined to the runs it touches,
 *  and given back to the room left where it ends the room used. */
function giveBack(p: Pool, first: number, count: number) {
  const { free } = p
  let at = 0
  while (at < free.length && free[at] < first) at += 2
  free.splice(at, 0, first, count)
  if (at + 2 < free.length && free[at] + free[at + 1] === free[at + 2]) {
    free[at + 1] += free[at + 3]
    free.splice(at + 2, 2)
  }
  if (at > 0 && free[at - 2] + free[at - 1] === free[at]) {
    free[at - 1] += free[at + 1]
    free.splice(at, 2)
    at -= 2
  }
  if (free[at] + free[at + 1] !== p.used) return
  p.used = free[at]
  free.splice(at, 2)
}

/** The block of `attributes` given back, out of the blocks: its room is the next block's that fits
 *  in it (`claim`), what it held never read again — no record the session holds reads it, a source
 *  let go for good (`../../../placement/ranks/compactCatalogue.ts`). */
export function releaseBlock(p: Pool, attributes: Geometry['attributes']) {
  const block = p.blocks.get(attributes)
  if (!block) return
  p.blocks.delete(attributes)
  if (block.count) giveBack(p, block.vertexBase, block.count)
}

/** Writes vertices `from` to `from + count - 1` of list `name` of placed `attributes` — a
 *  normal with its tangent — in place, no buffer allocated; returns the bytes written. */
export function writeBlock(
  p: Pool,
  attributes: Geometry['attributes'],
  name: PoolList,
  from: number,
  count: number,
) {
  const block = p.blocks.get(attributes)
  if (!block || !holds(p, attributes, name)) return 0
  const n = Math.min(count, block.count - from)
  return put(p, attributes, name, { vertex: block.vertexBase + from, from, n }) * 4
}

/** The block of `attributes`, placed when it has none, each of its lists written. Placed in room
 *  given back, which holds another geometry's vertices, it writes every list the pool carries, one
 *  it lacks at the values of its missing parts (`fillScratch`): nothing of the other is read. */
export function placeBlock(p: Pool, attributes: Geometry['attributes'], dynamic: boolean) {
  const known = p.blocks.get(attributes)
  if (known) return known
  const room = p.used,
    block = claim(p, attributes, dynamic)
  if (!block) return block
  const given = block.vertexBase < room
  for (const name of LISTS)
    if (holds(p, attributes, name) || (given && carries(p, name)))
      put(p, attributes, name, { vertex: block.vertexBase, from: 0, n: block.count })
  return block
}

/** The bytes `place` then `write` send for `ranges` of `attributes`: each list whole first when
 *  its block is still to place. */
export function poolBytesOf(
  p: Pool,
  attributes: Geometry['attributes'],
  ranges: readonly { name: PoolList; count: number }[],
) {
  let bytes = 0
  if (!p.blocks.has(attributes))
    for (const name of LISTS) bytes += weigh(p, attributes, name, attributes.position?.count ?? 0)
  for (const { name, count } of ranges) bytes += weigh(p, attributes, name, count)
  return bytes
}
