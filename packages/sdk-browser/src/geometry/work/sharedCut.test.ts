// A cut shared by the page workers (`sharedCut.ts`) finishes as the leader's cut alone would: every
// level's groups reduced once, by whoever was dealt them, every climb taking each level in its
// groups' order — with no helper, helpers that join late, one that fails, one dismissed unbegun.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { helpSharedCut, leadSharedCut, type ShareClimb } from './sharedCut.ts'

setFlagsFromString('--expose-gc')
/** The collector, run now: what nothing holds any more is gone. */
const collect = runInNewContext('gc') as () => void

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

// A finish the arena refuses before it takes the handle rejects with the handle still open: the
// leader drops it (#1677). Mutant: the finish returned unawaited, its rejection past the catch.
test('a finish that rejects is dropped by the leader, once', async () => {
  const climb = fakeClimb()
  let drops = 0
  climb.finish = () => Promise.reject(new Error('RUNTIME_CUT_MEMORY')) as never
  climb.drop = () => void drops++
  await assert.rejects(
    leadSharedCut(() => climb, [], new ArrayBuffer(8)),
    /RUNTIME_CUT_MEMORY/,
  )
  assert.equal(drops, 1)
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

// Where the thread shares memory, the source is copied once into it at a helper's first ask and that
// one copy given to every helper that asks; a port that never asks — a helper still queued — holds
// no source while it waits, nor does a cut that never begins one (#1677). Mutant: the shared copy
// handed to every port before the leader begins — it waits in the queues of helpers not started.
test('sharing memory, the helpers that ask share one copy; a port that never asks holds none, and one started after the cut begins nothing', async () => {
  const source = new Uint8Array([4, 5, 6]).buffer
  /** What `port` hears till it is dismissed. */
  const hearing = (port: MessagePort) => {
    const heard: { kind: string }[] = []
    const done = new Promise<typeof heard>((resolve) => {
      port.onmessage = ({ data }) => {
        heard.push(data)
        if (data.kind === 'done') resolve(heard)
      }
    })
    return done.finally(() => port.close())
  }
  const quiet = new MessageChannel()
  const heard = hearing(quiet.port2)
  assert.equal(await leadSharedCut(fakeClimb, [quiet.port1], source, true), await alone())
  assert.deepEqual(
    (await heard).map(({ kind }) => kind),
    ['done'],
    'no source unasked',
  )
  const none = new MessageChannel()
  const told = hearing(none.port2)
  assert.equal(await leadSharedCut(() => undefined, [none.port1], source, true), undefined)
  assert.deepEqual(
    (await told).map(({ kind }) => kind),
    ['done'],
    'no climb, no copy',
  )

  const channels = [new MessageChannel(), new MessageChannel()]
  const memories: SharedArrayBuffer[] = []
  const got: number[][] = []
  for (const { port2 } of channels)
    port2.addEventListener('message', ({ data }) => {
      if (data.kind === 'shared') memories.push(data.source)
    })
  const helping = channels.map(({ port2 }) =>
    helpSharedCut((own) => (got.push([...new Uint8Array(own)]), fakeClimb()), port2),
  )
  const ports = channels.map(({ port1 }) => port1)
  assert.equal(await leadSharedCut(fakeClimb, ports, source, true), await alone())
  await Promise.all(helping)
  assert.deepEqual(got, [
    [4, 5, 6],
    [4, 5, 6],
  ])
  assert.equal(memories.length, 2, 'shared memory, to each helper that asked')

  const late = new MessageChannel()
  assert.equal(await leadSharedCut(fakeClimb, [late.port1], source, true), await alone())
  let begun = false
  await helpSharedCut(() => ((begun = true), fakeClimb()), late.port2)
  assert.equal(begun, false, 'started after the cut')
})

// The leader keeps the levels it took only for a helper that may still join: once every helper
// joined or failed, none is kept to the finish, at the module's peak (#1677). Mutant: every level
// kept to the finish — about the cut's size, in the leader's heap.
test('once every helper joined or failed, the leader keeps no level it took', async () => {
  const channels = [new MessageChannel(), new MessageChannel()]
  const helping = channels.map(({ port2 }) => helpSharedCut(() => fakeClimb(), port2))
  const leader = fakeClimb()
  const taken: WeakRef<Uint8Array>[] = []
  const take = leader.take
  leader.take = (written) => (taken.push(new WeakRef(written)), take(written))
  let kept = -1
  leader.finish = () => {
    collect()
    // The last level's bytes are this turn's: the collector keeps them whatever holds them.
    kept = taken.slice(0, -1).filter((level) => level.deref()).length
    return 0
  }
  const ports = channels.map(({ port1 }) => port1)
  await leadSharedCut(() => leader, ports, new ArrayBuffer(8))
  await Promise.all(helping)
  assert.equal(taken.length, LEVELS.length)
  assert.equal(kept, 0, 'levels kept after every helper settled')
})
