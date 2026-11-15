// A frame that lacks no page asks nothing anew: the head it hands the asker and the reads the
// asker hands back are the same held empty lists frame after frame, made once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPageAsks } from './draw.ts'
import { createViewAsks } from '../../scene/drive/viewAsks.ts'

// Behaviour: two frames lacking nothing hand the asker the same list, and the asker hands back the
// same reads. Mutant: `const head: string[] = []` made each frame, or `const reads = []` at each ask.
test('a frame that lacks no page makes no list to ask it', () => {
  const asked: (readonly string[])[] = []
  const reads = createViewAsks({
    readBytes: () => Promise.resolve(new ArrayBuffer(0)),
    pin() {},
    unpin() {},
  })
  const streaming = {
    queueCached() {},
    ask: (urls: readonly string[]) => void asked.push(urls),
  } as unknown as Parameters<typeof createPageAsks>[0]['streaming']
  const engine = { pendingUrls: () => [] } as unknown as Parameters<
    typeof createPageAsks
  >[0]['engine']
  const streamer = { has: () => false, failed: () => false } as unknown as Parameters<
    typeof createPageAsks
  >[0]['streamer']
  const ask = createPageAsks({ streamer, streaming, engine })
  ask()
  ask()
  assert.equal(asked[0], asked[1], 'the same head, made once')
  assert.equal(reads.ask([]), reads.ask([]), 'the same reads, made once')
})

// Behaviour: a frame that lacks pages asks the head of them not held nor failed, at most a batch,
// in the list the frames before wrote, nothing of theirs left in it. Mutant: the list not cleared
// at a frame asks the pages the last frame lacked again.
test('a frame asks the head of the pages it lacks, in the one list, nothing of the frame before', () => {
  const asked: string[][] = []
  let missing = ['a', 'held', 'b', 'failed']
  const streaming = {
    queueCached() {},
    ask: (urls: readonly string[]) => void asked.push([...urls]),
  } as unknown as Parameters<typeof createPageAsks>[0]['streaming']
  const engine = { pendingUrls: () => missing } as unknown as Parameters<
    typeof createPageAsks
  >[0]['engine']
  const streamer = {
    has: (url: string) => url === 'held',
    failed: (url: string) => url === 'failed',
  } as unknown as Parameters<typeof createPageAsks>[0]['streamer']
  const ask = createPageAsks({ streamer, streaming, engine })
  ask()
  missing = ['c']
  ask()
  missing = []
  ask()
  assert.deepEqual(asked, [['a', 'b'], ['c'], []])
})
