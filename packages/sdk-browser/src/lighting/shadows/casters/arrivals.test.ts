// What a placement's word and its arrival tell the shadows beyond its mobility: the lighting channels
// it carries (`castFlags.ts`), and the arrivals the diff's state per view clears (`mobilityArrivals.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MOBILITY_CAST_BITS,
  MOBILITY_CHANNELS_SHIFT,
  MOBILITY_MOVING,
  MOBILITY_OFTEN_MOVING,
} from '../mobilityBits.ts'
import { castFlagsOf } from './castFlags.ts'
import { rootWordsTwin } from './rootWords.fixture.ts'
import { createShadowMobility, type ShadowMobility } from './mobility.ts'
import { createChangedRuns } from '../../../geometry/residency/ranges.ts'
import { PLACEMENT_CHANNELS_SHIFT } from '../../../geometry/dag/info/placementInfoLayout.ts'
import {
  ALL_LIGHTING_CHANNELS_MASK,
  storedChannelsOf,
} from '../../../../../sdk-core/src/contracts/lightingChannelsAbi.ts'

/** The bits of the word the channels take (`MOBILITY_CHANNELS_SHIFT`). */
const MOBILITY_CHANNELS = ALL_LIGHTING_CHANNELS_MASK << MOBILITY_CHANNELS_SHIFT

/** An image ran the diff's state per view over the arrivals and was submitted: they are told. */
const tell = (mobility: ShadowMobility) => {
  mobility.carryArrivals()
  mobility.clearArrivals()
}

// The object's lighting channels reach the word as the object holds them (stored: zero is the
// default), in the three bits a light's maps read the placement's channels by; a change of them
// stales the pages the placement is drawn in.
test('a placement’s lighting channels reach its word, stored, apart from the other bits', () => {
  const channels = { channel0: false, channel1: true, channel2: true }
  const bits = storedChannelsOf(channels) << PLACEMENT_CHANNELS_SHIFT
  const word = castFlagsOf({}, { evaluate: true, bits } as never)
  assert.equal((word & MOBILITY_CHANNELS) >>> MOBILITY_CHANNELS_SHIFT, storedChannelsOf(channels))
  assert.equal(
    word & ~MOBILITY_CHANNELS,
    castFlagsOf({}, { evaluate: true } as never),
    'no other bit',
  )
  assert.equal(castFlagsOf({}, {} as never) & MOBILITY_CHANNELS, 0, 'the default: no bit')
  assert.equal(MOBILITY_CHANNELS & (1 << 11), 0, 'bit 11 is another’s')
  assert.equal(
    MOBILITY_CAST_BITS & MOBILITY_CHANNELS,
    MOBILITY_CHANNELS,
    'a change stales the pages',
  )
})

// The arrivals are one set of bits the diff's state per view reads, kept by the mobility until the
// state ran over them; no write of the diff's memory is made a rank.
test('the ranks that arrived are one set the diff reads, then clears', () => {
  const { rt, writes, upload } = rootWordsTwin(40)
  const { mobility } = rt.lights
  assert.equal(mobility.hasArrivals(), false, 'none before an upload')
  upload()
  assert.equal(mobility.hasArrivals(), true)
  assert.deepEqual(
    [...mobility.arrivals.subarray(0, 2)],
    [0xffffffff, 0xff],
    'every placement of the layout arrived',
  )
  const written = writes.length
  upload()
  assert.equal(writes.length, written, 'a still upload writes nothing')
  assert.equal(mobility.hasArrivals(), true, 'kept until the diff ran')
  tell(mobility)
  assert.equal(mobility.hasArrivals(), false)
  assert.ok(mobility.arrivals.every((word) => word === 0))
})

// The buffer the diff reads holds the words that changed alone: the whole set to a buffer made anew,
// then the words set or cleared since the last send.
test('the arrivals are sent by the words that changed', () => {
  const mobility = createShadowMobility()
  mobility.ensure(200, () => new Float64Array(16))
  const write = () => mobility.writeRoots(() => {}, { castFlags: () => 0 })
  const sent: [number, number[]][] = []
  const send = (whole: boolean) =>
    mobility.sendArrivals(whole, (first, words) => sent.push([first, [...words]]))
  write()
  send(true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0]![0], 0)
  assert.equal(sent[0]![1].length, 7, 'the words of 200 ranks')
  send(false)
  assert.equal(sent.length, 1, 'nothing changed: nothing sent')
  // The state ran: the words that held bits go down as zeros with the next send, and a rank that
  // returns lands in its own.
  tell(mobility)
  mobility.park(70)
  mobility.touch(70)
  write()
  send(false)
  assert.deepEqual(sent[1], [0, [0, 0, 0x40, 0, 0, 0, 0]])
})

// The diff walks the arrivals it has not told among the placements it lists (`castDiffList.ts`): read off the set's
// words where they stand, a word's last bit too, none once the state ran.
test('the ranks that arrived are marked for the diff’s walk, each once, until the state ran', () => {
  const mobility = createShadowMobility()
  mobility.ensure(100, () => new Float64Array(16))
  const write = () => mobility.writeRoots(() => {}, { castFlags: () => 0 })
  const marked = () => {
    const into = createChangedRuns()
    mobility.markArrivals(into)
    return [...into.take()]
  }
  write()
  assert.deepEqual(marked(), [...Array(100).keys()], 'every placement of the layout')
  tell(mobility)
  assert.deepEqual(marked(), [])
  for (const rank of [31, 32, 70, 95]) {
    mobility.park(rank)
    mobility.touch(rank)
  }
  write()
  assert.deepEqual(marked(), [31, 32, 70, 95])
  assert.deepEqual(marked(), [31, 32, 70, 95], 'kept until the state ran')
  tell(mobility)
  assert.deepEqual(marked(), [])
})

// An image carries the arrivals set when it is encoded and tells them once it is submitted
// (`mobilityArrivals.ts`): one dropped tells none, the next carries them again; a placement that
// arrives between an image's encoding and its submit — again, or new — is kept for the next.
test('the arrivals an image carries are told once it is submitted, none by one dropped, those marked since kept', () => {
  const mobility = createShadowMobility()
  mobility.ensure(40, () => new Float64Array(16))
  const write = () => mobility.writeRoots(() => {}, { castFlags: () => 0 })
  const marked = () => {
    const into = createChangedRuns()
    mobility.markArrivals(into)
    return [...into.take()]
  }
  write()
  mobility.carryArrivals()
  // That image dropped: the next carries every placement again.
  mobility.carryArrivals()
  mobility.park(3)
  mobility.touch(3)
  mobility.ensure(41, () => new Float64Array(16))
  write()
  mobility.clearArrivals()
  assert.deepEqual(marked(), [3, 40], 'the one arriving again, the new one')
  assert.equal(mobility.hasArrivals(), true)
  mobility.clearArrivals()
  assert.deepEqual(marked(), [3, 40], 'a submit that carried none tells none')
  tell(mobility)
  assert.equal(mobility.hasArrivals(), false)
})

// Roots a growth appends arrive as the reference's primitives added do — one often moving cached as
// dynamic from its first image —, past the room the state holds as within it, where the new ones
// alone are weighed and written: the kept ones are not touched.
test('roots appended within the room the state holds arrive, them alone', () => {
  const mobility = createShadowMobility()
  const cast = [MOBILITY_OFTEN_MOVING, 0, 0, 0, MOBILITY_OFTEN_MOVING, 0]
  const pushed: number[][] = []
  const write = () =>
    mobility.writeRoots((first, count) => pushed.push([first, count]), {
      castFlags: (rank) => cast[rank]!,
    })
  /** The ranks that arrived since the last call, which forgets them. */
  const arrived = () => {
    const ranks = [...Array(32 * mobility.arrivals.length).keys()].filter(
      (rank) => mobility.arrivals[rank >> 5]! & (1 << (rank & 31)),
    )
    tell(mobility)
    return ranks
  }
  const grow = (placements: number) => mobility.ensure(placements, () => new Float64Array(16))
  grow(3)
  write()
  assert.deepEqual(arrived(), [0, 1, 2])
  for (let frame = 0; frame < 3; frame++) mobility.settle(1)
  write()
  pushed.length = 0
  // Past the room: every word again, the new one arriving.
  grow(4)
  write()
  assert.deepEqual([arrived(), pushed.splice(0)], [[3], [[0, 4]]])
  // Within it (twice the three it held), two growths before a write: the new ones alone, one of
  // them often moving.
  grow(5)
  grow(6)
  write()
  assert.deepEqual([arrived(), pushed.splice(0)], [[4, 5], [[4, 1]]])
  assert.deepEqual(
    [...mobility.words.subarray(0, mobility.count)],
    [MOBILITY_OFTEN_MOVING, 0, 0, 0, MOBILITY_MOVING | MOBILITY_OFTEN_MOVING, 0],
    'the first settled to static, the new often moving one starts moving',
  )
  // Weighed once: touched again, they do not arrive again.
  mobility.touch(4)
  mobility.touch(5)
  write()
  assert.deepEqual(arrived(), [])
})
