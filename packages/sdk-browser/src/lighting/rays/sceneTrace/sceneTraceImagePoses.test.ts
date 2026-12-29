// Review #6 (#1867): an image's poses read the placements that may have one alone — the roots with a record of their own or playing a
// bank's track, of a run-time tree —, the list kept until the roots grow, are compacted or the records change, and their room measured
// once an image whatever the traces that read it (the surface lighting's fit, its trace, the path tracer's). Mutants, each red: every
// root walked for the poses; the list made again each image; the room measured again by each trace.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { SessionDeformation } from '../../../modules/deformation/engine.ts'
import { imagePoseRoom, posedRanks, roomedPoses } from './sceneTraceImage.ts'

/** `count` roots, those of `trees` placing a run-time tree, every read of a root's tree counted. */
function rootsOf(count: number, trees: readonly number[]) {
  const reads = { count: 0 }
  const roots = Array.from({ length: count }, (_, rank) => ({
    get rayTracing() {
      reads.count++
      return trees.includes(rank) ? { deformation: undefined } : undefined
    },
  }))
  return { roots, reads }
}

/** A session's deformation whose roots `records` have a record of their own and `played` play a bank's track; none moves anything. */
function deformationOf(records: number[], played: number[]) {
  return {
    any: true,
    recordRanks: records,
    entryOf: () => -1,
    base: 0,
    frame: {
      block: new Float32Array(0),
      words: new Uint32Array(0),
      bases: new Uint32Array(0),
      reach: new Float64Array(0),
    },
    tracks: { playing: played.map((rank) => ({ rank })), named: () => undefined, reachOf: () => 0 },
  } as unknown as SessionDeformation
}

test('the placements that may have a pose are read off the records and the banked roots, once while they hold', () => {
  const { roots, reads } = rootsOf(1000, [3, 7, 900])
  const layout = { selectionRoots: roots, ranksEpoch: 0 }
  const deformation = deformationOf([7, 3, 500], [900, 3])
  assert.deepEqual(posedRanks({ layout } as never, deformation), [3, 7, 900])
  assert.equal(reads.count, 5, 'the five roots named, not the thousand')
  posedRanks({ layout } as never, deformation)
  assert.equal(reads.count, 5, 'kept while nothing moved')
  roots.push(rootsOf(1, []).roots[0])
  posedRanks({ layout } as never, deformation)
  assert.equal(reads.count, 10, 'read again once the roots grew')
  layout.ranksEpoch++
  posedRanks({ layout } as never, deformation)
  assert.equal(reads.count, 15, 'and once they were compacted')
})

test('an image measures the room of its poses once, whatever the traces that read it', () => {
  const { roots, reads } = rootsOf(10, [1, 2])
  const deformation = deformationOf([1, 2], [])
  const rt = {
    gpu: { device: { limits: { maxStorageBufferBindingSize: 2 ** 27 } } },
    // Its file still read: no structure takes a part of the table.
    context: { rayTracingFile: 'read' },
    vis: { deformation },
    run: { frame: 1 },
    layout: { selectionRoots: roots, ranksEpoch: 0 },
  } as unknown as WebgpuPagesRuntime
  assert.equal(imagePoseRoom(rt), 0)
  const once = reads.count
  imagePoseRoom(rt)
  imagePoseRoom(rt)
  assert.equal(reads.count, once, 'the same image reads nothing again')
  ;(rt.run as { frame: number }).frame++
  imagePoseRoom(rt)
  assert.equal(reads.count, once + 2, 'the next image reads the two posed roots alone')
})

test('the poses past the room of the table are the farthest from the eye, said once', () => {
  const said: unknown[] = []
  const at = (x: number) => ({
    rayTracing: {},
    world: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1] },
  })
  const rt = {
    gpu: { device: { limits: { maxStorageBufferBindingSize: 256 * 4 } } },
    context: { rayTracingFile: 'read' },
    vis: {},
    run: { frame: 1, gate: { cam: { eye: [0, 0, 0] } } },
    layout: { selectionRoots: [at(30), at(10), at(40), at(20)] },
    diag: { engineDiagnostic: (_code: string, _text: string, more: unknown) => said.push(more) },
  } as unknown as WebgpuPagesRuntime
  const source = { trackOf: () => undefined, poseWords: () => 100, writePose: () => -1 }
  assert.deepEqual(roomedPoses(rt, [0, 1, 2, 3], source), { ranks: [1, 3], room: 200 })
  assert.deepEqual(roomedPoses(rt, [0, 2], source), { ranks: [0, 2], room: 200 })
  roomedPoses(rt, [0, 1, 2, 3], source)
  assert.deepEqual(said, [{ posed: 2, asked: 4 }])
  // The views of a session share the choice, by the nearest of their eyes; a view that jumps is followed at once, one that draws no more counts no more.
  const all = [0, 1, 2, 3]
  const main = rt.gpu
  const side = { ...main, viewKey: {} }
  const drawnAt = (frame: number, gpu: object, eye: number[]) => {
    Object.assign(rt, { gpu })
    Object.assign(rt.run, { frame, gate: { cam: { eye } } })
    return roomedPoses(rt, all, source).ranks
  }
  assert.deepEqual(drawnAt(2, main, [0, 0, 0]), [1, 3])
  assert.deepEqual(drawnAt(3, side, [50, 0, 0]), [1, 3], 'a capture, once, chooses nothing')
  assert.deepEqual(drawnAt(4, main, [0, 0, 0]), [1, 3])
  drawnAt(20, side, [50, 0, 0])
  const both = drawnAt(30, main, [0, 0, 0])
  for (let turn = 0; turn < 6; turn++) {
    assert.deepEqual(drawnAt(40 + 12 * turn, side, [50, 0, 0]), both, 'the same for the two')
    assert.deepEqual(drawnAt(46 + 12 * turn, main, [0, 0, 0]), both)
  }
  assert.deepEqual(drawnAt(170, main, [0, 0, 0]), [1, 3], 'the side view gone')
  assert.deepEqual(drawnAt(171, main, [50, 0, 0]), [0, 2], 'a jump followed at once')
  assert.deepEqual(drawnAt(172, main, [49.9, 0, 0]), [0, 2])
})
