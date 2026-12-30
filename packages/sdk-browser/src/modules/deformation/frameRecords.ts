/**
 * THE STORE OF A SESSION'S DEFORMATION RECORDS (`frame.ts`): the arrays and the block they lie in
 * (`deformationRecords`), the joining of placements behind the ones held (`appendRecords`), and a
 * compaction of them (`renumberRecords`).
 */
import { resized } from '../../../../math/src/sequence/resized.ts'
import {
  compactHeld,
  compactList,
  renumberRanks,
  type Renumbering,
} from '../../placement/ranks/rankMap.ts'
import { createWaveHeld, type WaveHeld } from './waveFrame.ts'
import { createSkinPalettes } from './skinPalettes.ts'
import type { Deformed } from './frame.ts'
import { recordLayout, RECORD_WORD } from './layout.ts'

/** The records of a session's placements and what writes them: each record's first float plus
 *  one and its layout, the block and its words, each placement's reach, whether it moves and
 *  whether its record is to upload, its staleness read this frame, the mesh each was written for, its waves' stretch, the skin
 *  palettes, whether no frame was written yet, and the uploaded revision. The per-placement arrays
 *  hold places for the placements and the block the floats the records span, both grown by the
 *  engine's one rule (`resized`) when placements join (`appendRecords`). */
export type Records = ReturnType<typeof deformationRecords>

/** An owner no mesh is: a record not written yet is written for another mesh than the one it meets. */
const UNWRITTEN = {}

export function deformationRecords() {
  const block = new Float32Array(1)
  return {
    placed: [] as (Deformed | null)[],
    /** The placements with a record, increasing: what a frame walks, not every placement — in the
     *  block's order, so that a record that writes past its own, a skeleton or a soft source grown
     *  past it, is walked before those it writes over, which measure their stretch again that
     *  frame (`skinPalettes.ts`, `stretchOf`). */
    recorded: [] as number[],
    /** Floats the records span, the block holding at least as many. */
    floats: 0,
    block,
    words: new Uint32Array(block.buffer),
    bases: new Uint32Array(0),
    layouts: [] as (ReturnType<typeof recordLayout> | null)[],
    reach: new Float64Array(0),
    waveReach: new Float64Array(0),
    moving: new Uint8Array(0),
    dirty: new Uint8Array(0),
    // Each record's mark, another at each frame that wrote it otherwise, never one another record had: what copied it reads
    // whether it stands (`tracedPoses.ts`).
    marks: new Float64Array(0),
    marked: 0,
    // Each placement's `stale` answer once read this frame: 0 not yet, 1 fresh, 2 stale; noted
    // for frame `knownFor` alone, -1 for none.
    known: new Uint8Array(0),
    knownFor: -1,
    waveHeld: [] as (WaveHeld | null)[],
    owners: [] as (object | null | undefined)[],
    skins: createSkinPalettes([], block),
    first: true,
    revision: 0,
  }
}

/**
 * Placements `entries` join the records behind the ones held, by the rule the open laid them out
 * with: a record's shape is fixed when it is made, its head written once, its floats end to end
 * after the others'. The arrays and the block grow by `resized` when they are full. Returns the
 * first new placement's rank.
 */
export function appendRecords(r: Records, entries: readonly (Deformed | null)[]) {
  const first = r.placed.length,
    count = first + entries.length
  r.bases = resized(r.bases, count)
  r.reach = resized(r.reach, count)
  r.waveReach = resized(r.waveReach, count)
  r.moving = resized(r.moving, count)
  r.dirty = resized(r.dirty, count)
  r.marks = resized(r.marks, count)
  r.known = resized(r.known, count)
  // A record's shape is fixed with the session: its layout is measured once.
  const added = entries.map((entry, k) => {
    if (!entry) return null
    const layout = recordLayout(entry.shape)
    r.bases[first + k] = r.floats + 1
    // Records lie end to end: the stage reads the block float by float (`deformWgsl.ts`).
    r.floats += layout.floats
    return layout
  })
  const block = resized(r.block, r.floats)
  if (block !== r.block) {
    r.block = block
    r.words = new Uint32Array(block.buffer)
    r.skins.use(block)
  }
  // A record's counts are fixed with the session too: its head is written once.
  entries.forEach((entry, k) => {
    if (!entry) return
    const at = r.bases[first + k] - 1
    const { joints, targets, waves, soft = 0 } = entry.shape
    r.words.set([joints, targets, waves, soft], at + RECORD_WORD.joints)
  })
  entries.forEach((entry, k) => {
    if (entry) r.recorded.push(r.placed.length)
    r.placed.push(entry)
    r.layouts.push(added[k])
    r.waveHeld.push(entry?.shape.waves ? createWaveHeld() : null)
    r.owners.push(UNWRITTEN)
  })
  r.skins.append(entries)
  return first
}

/**
 * The placements `entries` keeps (`../../placement/ranks/rankMap.ts`), at their places: each record
 * moved down the block to the end of those before it, its floats as they were — this frame's and
 * the last one's, its head —, so a record that stays is written on from its last pose, never cold;
 * the room the ones let go leave zeroed past them, as room no record wrote, and the block keeps its
 * length, which the float pool's tail is laid out by. Every table by placement follows them: what
 * each was written for, its layout, reach, flags and waves, the walk (`Records.recorded`), the skin
 * palettes' inputs. O(placements + the floats kept), once a compaction.
 */
export function renumberRecords(r: Records, entries: Renumbering) {
  const held = r.placed.length
  let floats = 0
  // In the block's order: a record only ever moves down, over room already read.
  for (let old = 0; old < held; old++) {
    const now = entries.of(old),
      base = r.bases[old],
      layout = r.layouts[old]
    if (now < 0) continue
    r.bases[now] = base && layout ? floats + 1 : 0
    if (!base || !layout) continue
    if (base - 1 !== floats) r.block.copyWithin(floats, base - 1, base - 1 + layout.floats)
    floats += layout.floats
  }
  r.block.fill(0, floats, r.floats)
  r.floats = floats
  r.bases.fill(0, entries.kept, held)
  for (const table of [r.reach, r.waveReach, r.moving, r.dirty, r.marks, r.known])
    compactHeld(table, entries, held)
  compactList(r.placed, entries)
  compactList(r.layouts, entries)
  compactList(r.waveHeld, entries)
  compactList(r.owners, entries)
  r.recorded.length = renumberRanks(r.recorded, entries)
  r.skins.renumber(entries)
  r.knownFor = -1
}

/**
 * Placement `i`'s record left out of every frame's walk while `resting` — its root parked for good
 * by a class move (`ClusterRoot.retired`) —: never written, never read stale, its flags down, so
 * that a parked animated placement writes no palette and moves nothing; walked again — at its place
 * in the block's order (`Records.recorded`) —, it is written cold at the next frame, its pose taken
 * for the last frame's too, as a record that joins. One with
 * no record, or already as asked, is left as it is. O(records) a call — a class move's, no frame's.
 */
export function restRecord(r: Records, i: number, resting: boolean) {
  const at = r.recorded.indexOf(i),
    walked = at >= 0
  if (!r.bases[i] || resting !== walked) return
  if (resting) {
    r.recorded.splice(at, 1)
    r.moving[i] = r.dirty[i] = r.known[i] = 0
    return
  }
  r.owners[i] = UNWRITTEN
  let k = r.recorded.length
  while (k > 0 && r.recorded[k - 1] > i) k--
  r.recorded.splice(k, 0, i)
}

/** Placement `i`'s record follows its world, `world` now (`DeformationFrame.rebind`): one with no
 *  record has none to follow. */
export function rebindRecord(r: Records, i: number, world: Deformed['world']) {
  const entry = r.placed[i]
  if (entry) entry.world = world
}
