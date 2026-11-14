// The deformation at a compaction of the session's ranks (`deformationRanks.ts`): the records of the
// roots let go leave the block, those that stay move down it with their floats — this frame's pose
// and the last one's, a skin's inputs as last read —, so a record that stays is written on, never
// cold; the tracks' rows name their palettes where their records lie now, the banked roots their new
// ranks, a page list no root plays any more let go; the result blocks the roots let go held alone
// leave the float pool's list, and the block is sent at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Skeleton } from '../../../sdk-core/src/world/animation/skeleton.ts'
import { createBankClock } from '../../../sdk-core/src/world/animation/bankClock.ts'
import {
  bankTrack,
  type AnimationBanks,
  type DecodedBanks,
} from '../../../sdk-core/src/scene/core/animationBanks.ts'
import { createPlacementRows } from '../placement/rows/rows.ts'
import { renumberHeld, renumberingOf } from '../placement/ranks/rankMap.ts'
import type { ClusterRoot, DeformationOutput, PageRec } from '../geometry/selection/types.ts'
import { IDENTITY_WORLD } from '../session/host/matrixElements.ts'
import { createSessionDeformation } from './session.ts'
import { createDeformationFrame } from './frame.ts'
import { createBankTracks } from './bankTracks.ts'
import { deformedOf } from './source.ts'
import { counted } from './skinPalettes.fixture.ts'
import { recordLayout, RECORD_HEAD } from './layout.ts'
import { holdDeformationRanks } from './deformationRanks.ts'

/** `count` roots on rows of their own, each morphed by one target at weight `(rank + 1) / 10` but
 *  those of `still` ranks, which take no record. */
function rootsOf(count: number, still: readonly number[] = []) {
  const rows = createPlacementRows(count)
  const owners = Array.from({ length: count }, () => new Mesh())
  rows.sources = owners
  rows.sourceModels = new Set(owners)
  return owners.map((mesh, index) => {
    const moves = !still.includes(index)
    if (moves)
      (mesh as unknown as { morphTargetInfluences: number[] }).morphTargetInfluences = [
        (index + 1) / 10,
      ]
    return {
      pages: [{ drawSource: { node: mesh } }],
      world: mesh.matrixWorld,
      placement: { rows, index },
      deformation: moves ? { joints: [], targets: [2] } : null,
      localBox: Float64Array.of(-1, -1, -1, 1, 1, 1),
    }
  }) as unknown as ClusterRoot<PageRec>[]
}

/** A placement at `world` morphed by one target. */
const morphedAt = (world: Matrix4) =>
  deformedOf({ morphTargetInfluences: [0.5] }, { deformation: { joints: [], targets: [2] } }, world)

/** The ranks of `count` roots but those of `gone`. */
const without = (count: number, ...gone: number[]) =>
  renumberingOf(count, (old) => !gone.includes(old))

test('the records of the roots that stay move down the block with both their poses, written on, never cold', () => {
  const roots = rootsOf(4, [1])
  const session = createSessionDeformation(roots),
    { frame } = session
  frame.update(0)
  const layout = recordLayout({ joints: 0, targets: 1, waves: 0 }),
    gone = frame.bases[session.entryOf(2)]
  session.renumber(roots, without(4, 2))
  assert.equal(session.ranks, 3)
  assert.deepEqual(session.recordRanks, [0, 2], 'the walk at the new ranks')
  assert.deepEqual([0, 1, 2].map(session.entryOf), [0, 1, 2])
  assert.equal(frame.bases[2], gone, 'the last record where the one let go lay')
  const at = frame.bases[2] - 1 + layout.weights
  assert.deepEqual(
    [frame.block[at], frame.block[at + 1]],
    [Math.fround(0.4), Math.fround(0.4)],
    'its weights, this frame’s and the last one’s',
  )
  assert.equal(frame.floats, 2 * layout.floats)
  assert.ok(frame.block.subarray(frame.floats, 3 * layout.floats).every((value) => value === 0))
  assert.equal(session.wordOfWorld(roots[3].world), session.rowWord(2), 'its world names it')
  assert.equal(session.wordOfWorld(roots[2].world), 0, 'the world let go names none')
  assert.equal(frame.update(1), false, 'nothing moved: no record written cold')
})

test('a skin that stays keeps its palette and the inputs it read: none written again', () => {
  const rig = new Object3D(),
    bones = [new Object3D(), new Object3D()]
  rig.add(bones[0].add(bones[1]))
  rig.updateMatrixWorld()
  const world = new Matrix4(),
    mesh = { skeleton: new Skeleton(bones) },
    morph = morphedAt(world),
    skin = deformedOf(
      mesh,
      { deformation: { joints: [0, 1, 0, 1, 0, 1, 0, 1], targets: [] } },
      world,
    )
  const frame = createDeformationFrame([morph, skin]),
    writes = counted(mesh.skeleton)
  frame.update(0)
  frame.renumber(without(2, 0))
  rig.updateMatrixWorld()
  assert.equal(frame.update(1), false, 'nothing moved')
  assert.equal(writes.writes, 1, 'its palette held: every bone read as it was')
})

/** One bank of one track, a second long at 24 keys a second. */
function oneTrack(): AnimationBanks {
  const decoded: DecodedBanks = {
    bakes: [{ joints: 1, frames: 25, inverseAt: 0, keysAt: 12, rate: 24 }],
    items: [
      {
        bake: 0,
        looping: true,
        position: 0,
        playRate: 1,
        minScreenSize: 0,
        mesh: 0,
        bounds: new Float64Array(6),
      },
    ],
    pool: new Float32Array(0),
  }
  return { ...decoded, clock: createBankClock(decoded) }
}

test('the tracks’ rows name their palettes where their records lie now, a page list none plays let go', () => {
  const world = new Matrix4()
  const frame = createDeformationFrame([morphedAt(world)])
  const tracks = createBankTracks(frame),
    banks = oneTrack(),
    track = bankTrack(banks, 0)
  tracks.join(banks)
  frame.append([null, null])
  const banked = () => ({ pages: [], localBox: new Float64Array(6), world: IDENTITY_WORLD })
  const kept = banked(),
    gone = banked(),
    block: DeformationOutput = { from: 0, count: 3, shared: true }
  tracks.add(1, kept as unknown as ClusterRoot<PageRec>, { bank: track }, 2)
  tracks.add(2, gone as unknown as ClusterRoot<PageRec>, { bank: track }, 3)
  tracks.shared.set(kept.pages, new Map([[track, []]]))
  tracks.shared.set(gone.pages, new Map([[track, [block]]]))
  assert.equal(tracks.table[0], frame.bases[1] - 1 + RECORD_HEAD, 'behind the root’s record')
  // The morphed root and the second banked one let go.
  const ranks = renumberingOf(3, (old) => old === 1),
    entries = renumberingOf(4, (entry) => entry === 1 || entry === 2)
  frame.renumber(entries)
  assert.deepEqual(tracks.renumber(ranks, entries), [block], 'its page list’s blocks given back')
  assert.equal(tracks.table[0], RECORD_HEAD, 'the track’s record first in the block now')
  assert.ok(tracks.shared.has(kept.pages) && !tracks.shared.has(gone.pages))
  assert.deepEqual(
    tracks.playing.map(({ rank, entry }) => [rank, entry]),
    [[0, 1]],
    'the banked root that stays at its new rank, its record with it',
  )
  assert.ok(tracks.plays(0) && !tracks.plays(1))
})

test('the result blocks the roots let go leave the float pool’s list, and the block is sent at once', () => {
  const roots = rootsOf(3, [0, 1, 2])
  const blocks: DeformationOutput[] = roots.map(() => ({ from: 0, count: 3 }))
  roots.forEach((root, rank) => (root.deformationOutputs = [blocks[rank]]))
  const session = createSessionDeformation(roots),
    pool = {} as GPUBuffer,
    sent: unknown[][] = []
  const layout = { selectionRoots: roots }
  const rt = {
    layout,
    vis: { deformation: session, concatPos: pool },
    setup: { deformationBlocks: [...blocks] },
    gpu: { device: { queue: { writeBuffer: (...args: unknown[]) => sent.push(args) } } },
  }
  holdDeformationRanks(rt as never)
  const none = renumberingOf(0, () => true)
  renumberHeld(layout, { roots: without(3, 1), packed: none, items: none })
  assert.deepEqual(rt.setup.deformationBlocks, [blocks[0], blocks[2]], 'given back')
  assert.deepEqual(sent, [[pool, session.base * 4, session.frame.block]], 'the records sent')
})
