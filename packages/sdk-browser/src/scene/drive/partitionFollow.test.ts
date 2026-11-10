// The partitions a session follows are not those it was opened with alone: one followed joins the
// frames' step, one left gives its rows and holds back (`partitionFrame.ts`, `PartitionCells.close`).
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
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { PartitionCells } from '../../geometry/partition/cells.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

test('a step over no partition asks nothing; a partition followed is stepped, one left is closed and stepped no more', () => {
  const { cells, seen, closed } = recording()
  const { port, asked } = streamer()
  const step = frameOn([], frameInputs({ streamer: port }))
  step()
  assert.deepEqual([seen.length, asked.length], [0, 0], 'nothing followed, nothing asked')
  step.follow([cells, cells])
  step()
  assert.equal(seen.length, 1, 'followed once however often it is told')
  step.leave([cells])
  assert.deepEqual(closed, [cells], 'it gives its rows and holds back')
  step()
  assert.equal(seen.length, 1, 'stepped no more')
  // One a join primed, no frame following it yet, is closed all the same.
  const primed = recording()
  step.leave([primed.cells])
  assert.deepEqual(primed.closed, [primed.cells], 'a partition left is closed, followed or not')
})

test('a cell left then followed again while the step walks joins after it: stepped once', () => {
  const stepped: string[] = []
  const frame = frameRef()
  const again = standIn({ frame: () => (stepped.push('again'), false) })
  // Its frame leaves the one before it, then follows it again, as a callback of the frame might.
  let turns = 1
  const turning = standIn({
    frame: () => {
      stepped.push('turning')
      if (turns-- > 0) {
        frame.step!.leave([again])
        frame.step!.follow([again])
      }
      return false
    },
  })
  const step = (frame.step = frameOn([again, turning], frameInputs()))
  step()
  assert.deepEqual(stepped, ['again', 'turning'], 'once in the step it was left and followed in')
  stepped.length = 0
  step()
  assert.deepEqual(stepped, ['turning', 'again'], 'followed after the walk: it joined last')
})

/** A frame opened on one bare cell, and a weak reference to it: the list it opened with dies with
 *  the opening, so the frame alone could keep the cell. */
function openedOnOne() {
  const opening = standIn()
  return { step: frameOn([opening], frameInputs()), left: new WeakRef(opening) }
}

test('a cell followed then left while the step walks never joins', () => {
  const stepped: string[] = []
  const frame = frameRef()
  const passing = standIn({ frame: () => (stepped.push('passing'), false) })
  let turns = 1
  const host = standIn({
    frame: () => {
      stepped.push('host')
      if (turns-- > 0) {
        frame.step!.follow([passing])
        frame.step!.leave([passing])
      }
      return false
    },
  })
  const step = (frame.step = frameOn([host], frameInputs()))
  step()
  step()
  assert.deepEqual(stepped, ['host', 'host'], 'left before it joined: never stepped')
})

test('a partition joining inside a step is not weighed in it: it blocks from the step after', () => {
  const { engine, told } = blockingEngine()
  const frame = frameRef()
  // Its load blocked at a frame of an earlier session: not weighed yet in this one.
  const stale = standIn({ blocking: true })
  const gone = standIn()
  const host = standIn({
    frame: () => (frame.step!.leave([gone]), frame.step!.follow([stale]), false),
  })
  const step = (frame.step = frameOn([host, gone], frameInputs({ engine })))
  step()
  assert.deepEqual(told, [], 'nothing stepped blocks')
  step()
  assert.deepEqual(told, [true], 'stepped, it blocks')
})

test('a partition left lets the files no placement holds any more go of the session’s streamer', () => {
  const forgotten: string[] = []
  const port = {
    ...streamer().port,
    forget: (urls: readonly string[]) => void appendAll(forgotten, urls),
  } as ReturnType<typeof streamer>['port']
  const leaving = standIn({
    close: (io: { forget(urls: string[]): void }) => io.forget(['page.bin']),
  })
  frameOn([leaving], frameInputs({ streamer: port })).leave([leaving])
  assert.deepEqual(forgotten, ['page.bin'])
})

test('a partition the session opened with, left, is kept by no closure of the frame', async () => {
  const { step, left } = openedOnOne()
  step()
  step.leave([left.deref()!])
  step()
  assert.ok(await collectUntil(() => left.deref() === undefined), 'the cell left is collected')
})

test('a frame waits for no cell left, whatever it left for a later frame', async () => {
  const late = standIn({ frame: () => true })
  const step = frameOn([late], frameInputs())
  step()
  assert.equal(await step.pending(), true, 'followed: drawn again')
  step()
  step.leave([late])
  assert.equal(await step.pending(), false, 'left: no frame for it')
})

test('a partition joining inside a step is drawn for at the next, the camera still', async () => {
  const frame = frameRef()
  const joining = standIn()
  let turns = 1
  const host = standIn({
    frame: () => (turns-- > 0 && frame.step!.follow([joining]), false),
  })
  const step = (frame.step = frameOn([host], frameInputs()))
  step()
  assert.equal(await step.pending(), true, 'a frame for the one joining')
})

test('a partition followed again, already followed, asks no frame', async () => {
  const { cells } = recording()
  const step = frameOn([cells], frameInputs())
  step()
  step.follow([cells])
  assert.equal(await step.pending(), false)
})

test('a cell its own frame left is waited for no more', async () => {
  const frame = frameRef()
  const leaving: PartitionCells = standIn({
    frame: () => (frame.step!.leave([leaving]), true),
  })
  const step = (frame.step = frameOn([leaving], frameInputs()))
  step()
  assert.equal(await step.pending(), false)
})

test('a cell left while the step runs is not stepped; one left then followed again joins last, once', () => {
  const stepped: string[] = []
  const frame = frameRef()
  const cell = (name: string, onFrame = () => {}) =>
    standIn({
      frame: () => (stepped.push(name), onFrame(), false),
      close: () => void stepped.push(`close ${name}`),
    })
  const later = cell('later')
  // The first cell's frame leaves the one after it, as a callback of the frame might.
  const first = cell('first', () => frame.step!.leave([later]))
  const step = (frame.step = frameOn([first, later], frameInputs()))
  step()
  assert.deepEqual(stepped, ['first', 'close later'], 'closed, and never stepped after')
  stepped.length = 0
  step.leave([first])
  step.follow([later, first, first])
  step()
  assert.deepEqual(stepped, ['close first', 'later', 'first', 'close later'])
})

test('a cell left keeps the reads of those still followed, between steps or inside one', () => {
  const unpinned: string[] = []
  // Reads that never land: whether each is let go is all the proof reads.
  const port = {
    ...streamer().port,
    readBytes: () => new Promise(() => {}),
    unpin: (url: string) => void unpinned.push(url),
  } as ReturnType<typeof streamer>['port']
  const frame = frameRef()
  const asking = (url: string, onFrame = () => {}) =>
    standIn({
      frame: (_eye: unknown, io: { request(urls: string[]): void }) => (
        io.request([url]),
        onFrame(),
        false
      ),
    })
  const kept = asking('kept.bin'),
    gone = asking('gone.bin'),
    // Its frame lets the third go while the step runs.
    leaving = asking('leaving.bin', () => frame.step!.leave([third]))
  const third = asking('third.bin')
  const step = (frame.step = frameOn([kept, gone], frameInputs({ streamer: port })))
  step()
  step.leave([gone])
  assert.deepEqual(unpinned, [], 'between steps, no read let go')
  step()
  assert.deepEqual(unpinned, ['gone.bin'], 'the step after: the read of the cell left alone')
  // The third steps first and asks its read; the next lets it go inside the same step.
  step.follow([third, leaving])
  step()
  assert.deepEqual(unpinned, ['gone.bin'], 'a cell left inside the step cuts no read it asked')
  step()
  assert.deepEqual(unpinned, ['gone.bin', 'third.bin'])
})

test('a frame waits on the reads its last step asked alone, and on no cell once none is followed', async () => {
  const landings: (() => void)[] = []
  const port = {
    ...streamer().port,
    readBytes: () =>
      new Promise<Uint8Array>((land) => void landings.push(() => land(new Uint8Array()))),
  } as ReturnType<typeof streamer>['port']
  let later = true
  const once = standIn({
    frame: (_eye: unknown, io: { request(urls: string[]): void }) => (
      io.request([`page${landings.length}.bin`]),
      later
    ),
  })
  const step = frameOn([once], frameInputs({ streamer: port }))
  step()
  later = false
  step()
  // The second step's read alone is waited on: the first one's never lands.
  const pending = step.pending()
  landings[1]()
  assert.equal(await pending, false, 'nothing left for a later frame')
  // A cell left for a later frame, then left: the step after waits for none.
  later = true
  step()
  step.leave([once])
  step()
  assert.equal(await step.pending(), false, 'a cell left waits for no frame')
})

test('only the cells still followed block: one left inside the step blocks no more', () => {
  const { engine, told } = blockingEngine()
  const cell = (blocking: boolean, onFrame = () => {}) =>
    standIn({ frame: () => (onFrame(), false), blocking })
  const slow = cell(true)
  const step = frameOn([slow], frameInputs({ engine }))
  step()
  assert.deepEqual(told, [true], 'a slow partition blocks')
  // A later cell's frame lets the slow one go, after it was stepped.
  step.follow([cell(false, () => step.leave([slow]))])
  step()
  assert.deepEqual(told, [true, false], 'left inside the step: nothing blocks')
})
