// Where the bench's clock stands, a world on a fixed time step stands with it: its clock paused for
// those frames, run again after; a pause the page made is the page's, never undone by the bench.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixedStep, settleBefore, standWorld, type Owed } from './stand.ts'

/** A device owing `owed` answers whose settling asks the page a file, and a page whose settling
 *  makes the device ask one more answer, `chain` times in all: the waits each logged. */
function chained(owed: number, chain: number) {
  const log: string[] = []
  let asked = owed,
    activity = 0,
    left = chain
  const device: Owed = { owed: () => owed, asked: () => asked }
  const answers = async () => {
    log.push(`device ${owed}`)
    if (owed && left-- > 0) activity++ // a landed map asks a file
    owed = 0
  }
  const page = {
    activity: () => activity,
    async settle(whole: boolean) {
      log.push(`page ${whole}`)
      // A landed file asks a program.
      if (activity && left-- > 0) {
        owed++
        asked++
      }
    },
  }
  return { log, device, answers, page }
}

test('the bench pauses the world while its clock stands and gives back its own pause alone', () => {
  const world = { clock: { paused: false } }
  const seen: boolean[] = []
  for (const frozen of [true, true, false, false]) {
    standWorld(world, frozen)
    seen.push(world.clock.paused)
  }
  assert.deepEqual(seen, [true, true, false, false])
  const page = { clock: { paused: true } }
  standWorld(page, true)
  standWorld(page, false)
  assert.equal(page.clock.paused, true, 'the page paused it: it stays paused')
  assert.deepEqual([fixedStep({ BENCH_FIXED_STEP_MS: '8.3' }), fixedStep({})], [true, false])
})

test("a deterministic play's frame waits for the device and the page in rounds until one asked nothing more (#1598)", async () => {
  const { log, device, answers, page } = chained(1, 3)
  await settleBefore(device, true, page, answers)
  assert.equal(device.owed(), 0, 'the program a landed file asked is answered too')
  assert.deepEqual(log, ['device 1', 'page true', 'device 1', 'page true', 'device 0', 'page true'])
})

test("a timed play's frame waits for the page alone: its device answers in its own time (#1598)", async () => {
  const { log, device, answers, page } = chained(1, 0)
  await settleBefore(device, false, page, answers)
  assert.equal(device.owed(), 1, 'the compile still owed holds the frame as a browser’s does')
  assert.deepEqual(log, ['page false'])
})
