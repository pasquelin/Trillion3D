import {
  paletteReach,
  paletteStretch,
  PALETTE_FLOATS,
} from '../../../sdk-core/src/world/animation/skeleton.ts'
import type { Skeleton } from '../../../sdk-core/src/world/animation/skeleton.ts'
import { keepNumbers } from '../../../math/src/vector/vector.ts'
import { sameRange } from '../../../math/src/matrix/matrixElements.ts'
import { compactList, type Renumbering } from '../placement/ranks/rankMap.ts'
import type { Deformed } from './frame.ts'
import { keepPrevious } from './layout.ts'
import { joinBox, posedSkinBox } from './posedBox.ts'

/** The world a placement's palette is made in: that of its bones. */
const frameOf = (entry: Deformed) => entry.mesh.frame ?? entry.world.elements

/** What one placement's palette holds of its inputs and its last write. */
type Held = {
  skeleton: Skeleton | null
  /** The world the palette is made in, as last read. */
  world: Float64Array
  /** The palette's reach as last measured. */
  reach: number
  /** Its stretch as last measured (`stretchOf`), -1 once it was written anew; it can be `NaN`. */
  stretch: number
  /** Whether the last frame's palette is this one's. */
  settled: boolean
  /** Whether the last frame held every input. */
  whole: boolean
  /** Else the input whose change was enough: a bone, the placement's world (-1) or none (-2). */
  last: number
  /** The box of the vertices under the palette last written (`posedSkinBox`), `lo.xyz, hi.xyz`,
   *  then its join with the one before it: where the skin lies this frame and the last. */
  posed: Float32Array
  /** Whether the first box bounds the palette last written: none written yet, a ball missing or
   *  not finite, or a record older than the box of its vertices of no weight, and it bounds
   *  nothing. */
  bounded: boolean
  /** Whether the join bounds that palette and the one before it. */
  joined: boolean
}

/** The box a palette's joints carry their balls to, before it is held. */
const fresh = new Float32Array(6)

/** Placement `own`'s boxes once a palette is written: `fresh` its pose's where it bounds
 *  (`bounded`), joined with the box of the palette before it — none where the record starts
 *  `cold`, nothing before it to bound. */
function holdPose(own: Held, bounded: boolean, cold: boolean) {
  own.joined = bounded && (cold || own.bounded)
  if (own.joined) {
    own.posed.copyWithin(6, 0, 6)
    if (cold) own.posed.set(fresh, 6)
    else joinBox(own.posed, 6, fresh, 0)
  }
  if (bounded) own.posed.set(fresh, 0)
  own.bounded = bounded
}

/** Where each placement's joints rank, what each holds, and each bone as last read with its
 *  world's count then. */
type Inputs = {
  starts: number[]
  held: Held[]
  bones: (object | null)[]
  versions: number[]
}

/** The placements `entries` follow the ones held: their joints rank behind the others'. */
function appendPlacements(inputs: Inputs, entries: readonly (Deformed | null)[]) {
  const { starts, held, bones, versions } = inputs
  for (const entry of entries) {
    const joints = entry?.shape.joints ?? 0
    starts.push(starts[starts.length - 1] + joints)
    held.push({
      skeleton: null,
      world: new Float64Array(16),
      reach: 0,
      stretch: -1,
      settled: false,
      whole: false,
      last: -2,
      posed: new Float32Array(12),
      bounded: false,
      joined: false,
    })
    for (let j = 0; j < joints; j++) {
      bones.push(null)
      versions.push(0)
    }
  }
}

/** The placements `entries` keeps (`./frameRecords.ts`, `renumberRecords`), what each palette holds
 *  of its inputs with it — its joints ranked behind those before them, each bone as last read —:
 *  a palette that stays is written again only when an input it reads changes. */
function renumberPlacements(inputs: Inputs, entries: Renumbering) {
  const { starts, bones, versions } = inputs,
    was = starts.slice()
  let at = 0
  for (let old = 0; old + 1 < was.length; old++) {
    const now = entries.of(old)
    if (now < 0) continue
    for (let j = was[old]; j < was[old + 1]; j++, at++) {
      bones[at] = bones[j]
      versions[at] = versions[j]
    }
    starts[now + 1] = at
  }
  starts.length = entries.kept + 1
  bones.length = versions.length = at
  compactList(inputs.held, entries)
}

/** True when bone `j` of placement `i` is the world held for it, which it is from here on. */
function holdBone(inputs: Inputs, i: number, j: number, skeleton: Skeleton) {
  const { starts, bones, versions } = inputs
  const at = starts[i] + j,
    bone = skeleton.bones[j],
    version = bone._worldVersion
  if (bones[at] === bone && versions[at] === version) return true
  bones[at] = bone
  versions[at] = version
  return false
}

/** Whether placement `i`'s palette may differ from the one last written for it: true unless
 *  every input it reads is the one held. While every one is held, the first change found is
 *  enough. The palette is then taken as changed while that input still changes, the others
 *  left unread; once it stands, every input is read and held again, and the palette is written
 *  once more. A moving rig reads one input a frame, a still one all of them. */
function paletteChanged(inputs: Inputs, i: number, entry: Deformed) {
  const { starts, held } = inputs
  const skeleton = entry.mesh.skeleton!,
    count = skeleton.bones.length
  const own = held[i]
  // A skeleton grown past the record's joints is not held: the record cannot hold it either.
  if (count > starts[i + 1] - starts[i]) {
    own.whole = false
    own.last = -2
    return true
  }
  const enough = own.whole,
    moving = own.last
  let changed = !enough || own.skeleton !== skeleton
  own.skeleton = skeleton
  if (!enough && moving > -2 && moving < count) {
    const same =
      moving < 0 ? keepNumbers(own.world, frameOf(entry)) : holdBone(inputs, i, moving, skeleton)
    if (!same) return true
  }
  own.whole = false
  own.last = -1
  if (!keepNumbers(own.world, frameOf(entry))) {
    if (enough) return true
    changed = true
  }
  for (let j = 0; j < count; j++) {
    if (holdBone(inputs, i, j, skeleton)) continue
    if (enough) return ((own.last = j), true)
    changed = true
  }
  own.whole = true
  return changed
}

/**
 * The skin palettes of a frame's records (`frame.ts`), each written only when an input it reads
 * changed since it was last written: the palette would otherwise come out the very bits the
 * block holds, and its reach the one measured then. The inputs are the skeleton, the placement's
 * world at the same bits, and each bone's world. A bone, a node of the transform tree, is
 * unchanged while it is the same node at the same `_worldVersion`: the count the tree bumps at
 * every recalculation of a world matrix (`world/transform/update.ts`), the signal its own
 * children are recomputed by. A skeleton's bind (`boneInverses`) is made with it: a new bind is a
 * new skeleton. Each placement holds as many joints as its record.
 */
export function createSkinPalettes(placed: readonly (Deformed | null)[], block: Float32Array) {
  const inputs: Inputs = { starts: [0], held: [], bones: [], versions: [] }
  const { held } = inputs
  let kept = block,
    overran = false
  const append = (entries: readonly (Deformed | null)[]) => appendPlacements(inputs, entries)
  append(placed)
  return {
    append,
    /** The placements `entries` keeps, at their places (`renumberPlacements`). */
    renumber: (entries: Renumbering) => renumberPlacements(inputs, entries),
    /** The block the palettes are written into: a larger one replaces it when the records grew. */
    use(grown: Float32Array) {
      kept = grown
    },
    /** Placement `i`'s palette reach, as last measured. */
    reachOf: (i: number) => held[i].reach,
    /** Where placement `i`'s skin lies under the palette last written and the one before it
     *  (`holdPose`), written as `lo.xyz, hi.xyz` at `out[o..o+6]`; false, `out` untouched, where
     *  they are not both bounded or a record was written over. */
    boxOf(i: number, out: Float32Array, o = 0) {
      const own = held[i]
      if (!own?.joined || overran) return false
      for (let k = 0; k < 6; k++) out[o + k] = own.posed[6 + k]
      return true
    },
    /** Something wrote past its record, over what follows in the block: no stretch is kept from
     *  here on (`stretchOf`). */
    overrun() {
      overran = true
    },
    /** Placement `i`'s palette's stretch (`paletteStretch`), `joints` long from `at`: measured once
     *  per palette written, this being the one place a palette of the block is, unless a skeleton
     *  grown past its record's joints or a soft source past its nodes wrote over it (`overrun`). */
    stretchOf(i: number, at: number, joints: number) {
      const own = held[i]
      if (own.stretch < 0 || overran) own.stretch = paletteStretch(kept, at, joints)
      return own.stretch
    },
    /** Placement `i`'s palette, `floats` long from `at`, kept as the last frame's beside it. */
    keep(i: number, at: number, floats: number) {
      const own = held[i]
      if (!own.settled) keepPrevious(kept, at, floats)
      own.settled = true
    },
    /** Placement `i`'s palette of this frame from `at` (`keep` first), the last frame's taken for
     *  it when `cold`; returns whether the record moved: `moved`, or the palette did. */
    write(i: number, entry: Deformed, at: number, floats: number, cold: boolean, moved: boolean) {
      if (!paletteChanged(inputs, i, entry) && !cold) return moved
      const skeleton = entry.mesh.skeleton!
      skeleton.palette(frameOf(entry), kept, at)
      overran ||= skeleton.bones.length * PALETTE_FLOATS > floats
      return holdPalette(held[i], entry, kept, at, floats, cold, moved, overran)
    },
  }
}

/** Placement `own`'s palette just written into `block`, `floats` long from `at`: its reach and
 *  its pose's box held, no stretch kept, none of the box where a record was written over
 *  (`overran`), the last frame's taken for it when `cold`; returns whether the record moved:
 *  `moved`, or the palette did. */
function holdPalette(
  own: Held,
  entry: Deformed,
  block: Float32Array,
  at: number,
  floats: number,
  cold: boolean,
  moved: boolean,
  overran: boolean,
) {
  own.stretch = -1
  own.reach = paletteReach(block, at, entry.shape.joints, entry.reach.joints)
  holdPose(own, !overran && posedSkinBox(block, at, entry.shape.joints, entry.reach, fresh), cold)
  if (cold) keepPrevious(block, at, floats)
  else if (moved || !sameRange(block, block, floats, at, at + floats)) {
    own.settled = false
    return true
  }
  return moved
}
