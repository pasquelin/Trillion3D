// A cut shared by the page workers (`sharedCut.ts`) finishes as the leader's cut alone would: every
// level's groups reduced once, by whoever was dealt them, every climb taking each level in its
// groups' order — with no helper, helpers that join late, one that fails, one dismissed unbegun.
import test from 'node:test'
import assert from 'node:assert/strict'
import { helpSharedCut, leadSharedCut, type ShareClimb } from './sharedCut.ts'

/** Groups per level of the fake source. */
const LEVELS = [7, 4, 2, 1]

/** A climb whose reductions read the state its levels left: a helper out of step writes other
 *  bytes, and the leader's finished state says so. `reduced` counts this climb's reductions. */
function fakeClimb(fail?: number) {
  let state = 17,
    level = -1,
    planned = false,
    dropped = false
  const climb: ShareClimb<number> & { reduced: number; dropped: () => boolean } = {
    reduced: 0,
    plan() {
      assert.ok(!planned, 'a level planned twice')
      level++
      planned = level < LEVELS.length
      return planned ? LEVELS[level] : 0
    },
    reduce(group) {
      assert.ok(planned && group < LEVELS[level])
      if (group === fail) throw new Error('MEMORY_REFUSED')
      climb.reduced++
      return new Uint8Array([level, group, (state * 31 + group) & 255])
    },
    take(written) {
      assert.ok(planned)
      assert.equal(written.length, LEVELS[level] * 3, 'a level taken whole')
      for (const byte of written) state = (state * 131 + byte) % 1_000_003
      planned = false
    },
    finish: () => state,
    drop: () => void (dropped = true),
    dropped: () => dropped,
  }
  return climb
}

const alone = () => leadSharedCut(fakeClimb, [], new ArrayBuffer(8))

/** The helpers on the leader's `ports` that answered `failed`, by port, counted as they answer. */
function failures(ports: readonly MessagePort[]) {
  const failed: number[] = []
  ports.forEach((port, h) =>
    port.addEventListener('message', ({ data }: MessageEvent<{ kind: string }>) => {
      if (data.kind === 'failed') failed.push(h)
    }),
  )
  return failed
}

test('a cut led with no helper is the cut alone', async () => {
  const climb = fakeClimb()
  const state = await leadSharedCut(() => climb, [], new ArrayBuffer(8))
  assert.equal(
    climb.reduced,
    LEVELS.reduce((a, b) => a + b),
  )
  assert.equal(state, await alone())
})

test('helpers reduce some groups and the leader finishes the same cut', async () => {
  const leader = fakeClimb()
  const channels = [new MessageChannel(), new MessageChannel(), new MessageChannel()]
  const helpers = channels.map(() => fakeClimb())
  const helping = channels.map(({ port2 }, h) => helpSharedCut(() => helpers[h], port2))
  const failed = failures(channels.map(({ port1 }) => port1))
  const state = await leadSharedCut(
    () => leader,
    channels.map(({ port1 }) => port1),
    new ArrayBuffer(8),
  )
  await Promise.all(helping)
  assert.equal(state, await alone())
  const reduced = [leader, ...helpers].map((climb) => climb.reduced)
  assert.equal(
    reduced.reduce((a, b) => a + b),
    LEVELS.reduce((a, b) => a + b),
    'every group reduced once',
  )
  assert.ok(
    helpers.some((climb) => climb.reduced > 0),
    `no helper reduced a group: ${reduced}`,
  )
  assert.ok(helpers.every((climb) => climb.dropped()))
  assert.deepEqual(failed, [], 'a helper failed')
})

test('a helper that joins late takes the levels already taken, one that fails hands its group back', async () => {
  const late = new MessageChannel(),
    failing = new MessageChannel()
  const lateClimb = fakeClimb(),
    failingClimb = fakeClimb(0)
  const helping = [helpSharedCut(() => failingClimb, failing.port2)]
  const leader = fakeClimb()
  const reduce = leader.reduce
  // Starts once the leader took its first level: it joins in the second.
  leader.reduce = (group) => {
    if (leader.reduced === LEVELS[0]) helping.push(helpSharedCut(() => lateClimb, late.port2))
    return reduce(group)
  }
  const ports = [late.port1, failing.port1]
  const failed = failures(ports)
  assert.equal(await leadSharedCut(() => leader, ports, new ArrayBuffer(8)), await alone())
  await Promise.all(helping)
  assert.deepEqual(failed, [1], 'only the failing helper failed')
  assert.equal(helping.length, 2)
  assert.ok(lateClimb.reduced > 0, 'the late helper reduced no group')
  assert.ok(failingClimb.dropped())
})

test('a helper begins over the source it is handed, and one dismissed first never begins', async () => {
  const handed = new MessageChannel()
  let got: ArrayBuffer | undefined
  const helping = helpSharedCut((source) => ((got = source), fakeClimb()), handed.port2)
  const source = new Uint8Array([1, 2, 3]).buffer
  assert.equal(await leadSharedCut(fakeClimb, [handed.port1], source), await alone())
  await helping
  assert.deepEqual([...new Uint8Array(got!)], [1, 2, 3])
  const { port1, port2 } = new MessageChannel()
  let begun = false
  assert.equal(await leadSharedCut(fakeClimb, [port1], new ArrayBuffer(8)), await alone())
  await helpSharedCut(() => {
    begun = true
    return fakeClimb()
  }, port2)
  assert.equal(begun, false)
})

// Where the thread shares memory, the leader hands the source before its own level 0, which the
// module cuts in one call that answers no message: a helper that starts meanwhile begins at once,
// as it did before it asked (#1677). Mutant: the source handed only to a helper that asks — none
// comes to a port that does not ask; a helper started after the cut begins all the same.
test('sharing memory, the source goes to every helper before the leader begins, and one started after the cut begins nothing', async () => {
  const { port1, port2 } = new MessageChannel()
  const heard: { kind: string; source?: SharedArrayBuffer; bytes?: number }[] = []
  const dismissed = new Promise<void>((resolve) => {
    port2.onmessage = ({ data }) => {
      heard.push(data)
      if (data.kind === 'done') resolve()
    }
  })
  const source = new Uint8Array([4, 5, 6]).buffer
  // A port that never asks: what it hears was handed unasked.
  assert.equal(await leadSharedCut(fakeClimb, [port1], source, true), await alone())
  await dismissed
  port2.close()
  const [first] = heard
  assert.equal(first.kind, 'shared', 'handed without being asked')
  assert.deepEqual([...new Uint8Array(first.source!, 4, first.bytes)], [4, 5, 6])

  const helped = new MessageChannel()
  const helper = fakeClimb()
  let got: ArrayBuffer | undefined
  const helping = helpSharedCut((own) => ((got = own), helper), helped.port2)
  const state = await leadSharedCut(fakeClimb, [helped.port1], source, true)
  await helping
  assert.equal(state, await alone())
  assert.deepEqual([...new Uint8Array(got!)], [4, 5, 6], 'its own copy of the shared bytes')

  const late = new MessageChannel()
  assert.equal(await leadSharedCut(fakeClimb, [late.port1], source, true), await alone())
  let begun = false
  await helpSharedCut(() => ((begun = true), fakeClimb()), late.port2)
  assert.equal(begun, false, 'the flag says the cut is made')
})
