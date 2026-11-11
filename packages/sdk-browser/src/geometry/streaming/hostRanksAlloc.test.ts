// A moved frame of the retained ranks reserves no block of the arena and makes no list (#1580): the
// kernel reads the tables and lists where they live, and the difference writes into lists it holds.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`scaleControlAlloc.fixture.ts`, imported first): a block reserved, a view or a list made a frame
// weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Ranked } from './rankClosures.ts'
import { kernelRanks, packedList } from './hostRanks.fixture.ts'
import { arenaInts } from '../../wasm/arenaInts.ts'

test('a moved frame of the kernel reserves no block and makes no list', () => {
  // 256 packed pages over 64 ranks, each rank installed after two lower ones; one page of rank 9
  // names none, which takes rank 9 out of the table.
  const records: Ranked[] = Array.from({ length: 256 }, (_, page) => ({ requestIndex: page % 64 }))
  const bundles = Array.from({ length: 64 }, (_, rank) =>
    rank < 2 ? [] : [records[rank - 1], records[rank >> 1]],
  )
  records.forEach((rec, page) => (rec.dependencies = page === 64 * 3 + 9 ? [] : bundles[page % 64]))
  const kernel = kernelRanks(64, records, records.slice(0, 8))
  // Two moved frames, written once into lists of the arena and taken in turn: each frame's cut is
  // another than the last, so the difference moves every frame.
  const list = (pages: number[]) => packedList({ ints: arenaInts(), count: 0 }, pages)
  const span = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i)
  const frames = [
    { shown: list(span(0, 90)), cut: list(span(20, 160)) },
    { shown: list(span(60, 120)), cut: list(span(100, 256)) },
  ]
  const frame = (i: number) => {
    const { shown, cut } = frames[i & 1]
    kernel.delta.retain(shown, cut)
  }
  const bytes = grown(frame, [kernel.delta.retain])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
  kernel.release()
})
