// A partition left is let go whatever a close throws: one left at once whose close throws stays
// followed, one left inside a step is closed once its walk is over — asked again at the next step
// if its close throws, never stepped again —, and a walk a frame cuts short leaves the reads and
// what blocks as they stood (`partitionFrame.ts`, `createFollowed`, `endStep`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blockingEngine,
  frameInputs,
  frameRef,
  recording,
  standIn,
  streamer,
  frameOn,
} from './partitionFrame.fixture.ts'

test('a partition whose close throws stays followed', () => {
  const { cells, seen } = recording()
  const failing = standIn({
    ...cells,
    close: () => {
      throw new Error('device lost')
    },
  })
  const step = frameOn([failing], frameInputs())
  assert.throws(() => step.leave([failing]), /device lost/)
  step()
  assert.equal(seen.length, 1, 'stepped still: its next leave closes it')
})

test('a partition left inside a step whose close throws is closed at the next step, never stepped again', async () => {
  const frame = frameRef()
  const { engine, told } = blockingEngine()
  const { cells: bad, seen } = recording()
  const closed: string[] = []
  let fails = 1
  const failing = standIn({
    ...bad,
    close: () => {
      if (fails-- > 0) throw new Error('device lost')
      closed.push('failing')
    },
  })
  let turns = 1
  const host = standIn({
    frame: () => (turns-- > 0 && frame.step!.leave([failing]), false),
    blocking: true,
  })
  const step = (frame.step = frameOn([host, failing], frameInputs({ engine })))
  assert.throws(step, /device lost/)
  assert.deepEqual(told, [true], 'the step ended: what blocks told')
  assert.equal(await step.pending(), true, 'a step is drawn for its close')
  step()
  assert.deepEqual([seen.length, closed], [0, ['failing']], 'closed, and never stepped')
})

test('partitions left together are each let go, whatever one close throws', () => {
  const closed: string[] = []
  const failing = standIn({
    close: () => {
      throw new Error('device lost')
    },
  })
  const after = standIn({ close: () => void closed.push('after') })
  const step = frameOn([failing, after], frameInputs())
  assert.throws(() => step.leave([failing, after]), /device lost/)
  assert.deepEqual(closed, ['after'], 'the one after is closed all the same')
})

test('a walk a frame cuts short lets no read go and leaves what blocks as told', () => {
  const unpinned: string[] = []
  const port = {
    ...streamer().port,
    readBytes: () => new Promise(() => {}),
    unpin: (url: string) => void unpinned.push(url),
  } as ReturnType<typeof streamer>['port']
  let throws = false
  const thrower = standIn({
    frame: () => {
      if (throws) throw new Error('refused page')
      return false
    },
  })
  const asking = standIn({
    frame: (_eye: unknown, io: { request(urls: string[]): void }) => (
      io.request(['kept.bin']),
      false
    ),
  })
  const step = frameOn([thrower, asking], frameInputs({ streamer: port }))
  step()
  throws = true
  assert.throws(step, /refused page/)
  assert.deepEqual(unpinned, [], 'the read the walk never reached is kept')
})
