// The session's side of a world's partition (`partitionFrame.ts`): every partition it follows is
// framed with the world's feed — its sources, its listener —, and the session gives the world its
// word on the streaming's completion — every partition followed streamed what the sources wish, the
// camera where it stands now, a read the streamer refused for good waiting for nothing — and says
// again what its cells told to a listener added; once the session is gone the feed holds none of
// it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type {
  CellTold,
  PartitionFeed,
  SourceRecord,
  SourceView,
} from '../../geometry/partition/sourceFeed.ts'
import { frameInputs, frameOn, recording, standIn, streamer } from './partitionFrame.fixture.ts'

test("each partition is framed with the world's feed, and the session answers its completion", () => {
  const feed: PartitionFeed = { revision: 3 }
  const { cells, seen } = recording()
  const asked: [number, readonly SourceRecord[] | undefined, boolean, boolean][] = []
  let done = true
  const replayed: CellTold[] = []
  const other = standIn({
    streamed: (
      revision: number,
      records: readonly SourceRecord[] | undefined,
      failed: (url: string) => boolean,
      view?: SourceView,
    ) => (asked.push([revision, records, failed('x.json'), view?.eye.length === 3]), done),
    replay: (tell: CellTold) => void replayed.push(tell),
  })
  const own = streamer()
  own.port.failed = (url: string) => url === 'x.json'
  const frame = frameOn([other], frameInputs({ partition: feed, streamer: own.port }))
  frame.follow([cells])
  frame()
  assert.equal(seen[0].io.partition, feed, 'the frame reads the world feed')
  ;(cells as unknown as { streamed: () => boolean }).streamed = () => true
  assert.equal(feed.complete!(), true)
  const records = [{} as SourceRecord]
  done = false
  assert.equal(feed.complete!(records), false, 'one partition not done: not complete')
  assert.deepEqual(asked, [
    [3, undefined, true, true],
    [3, records, true, false],
  ])
  // A listener added hears what each partition followed told.
  const tell: CellTold = () => {}
  feed.replay!(tell)
  assert.deepEqual(replayed, [tell])
})

test("a session gone: the world's feed holds none of it, its answers none", async () => {
  const feed: PartitionFeed = { revision: 0 }
  const held: { engine?: WeakRef<object> } = {}
  ;(() => {
    const inputs = frameInputs({ partition: feed })
    held.engine = new WeakRef(inputs.engine)
    frameOn([recording().cells], inputs)()
  })()
  assert.ok(await collectUntil(() => held.engine!.deref() === undefined), 'the session collected')
  assert.equal(feed.complete!(), undefined, 'no word')
  feed.replay!(() => assert.fail('told nothing'))
})
