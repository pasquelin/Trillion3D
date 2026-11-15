// THE LOOP'S OWN ACCOUNT OF THE DEVICE (`interactiveFrame.ts`), beside the device's answers
// (`../render/encoder.ts` `countInFlight`, `gpuFramesInFlight`): when each main image the device
// took ends — from its frame's tick, the script the pace reads high, then the GPU time it reads
// high, begun once the device ran the image before it by its mean and its own time between two
// images (`../framePaceLaw.ts` `readBeside`) —, and how long past that end the
// answers are seen still to come. The device answers an image some time after its work ends,
// through the browser's process and the page's main thread: 4.7 ms at the median on the wall page,
// 20 ms past its 95th percentile (`TimeWindow.cadence.answerLateMs`). An image the account has
// ended is on its way, no longer on the device, while its answer is no later than answers come
// (`lateness`); one awaited past that is what a device behind the account looks like, and every
// image awaited is on it then. Where the pace reads no cost of the loop's own images
// (`interactiveFrame.ts` `ownCosts`), an image's end is not known:
// it is on the device till its answer, as the answers alone say. No clock is read and no
// answer timed: ticks, the pace's reading and the count of answers at each tick — an answer seen
// still to come only at a tick the browser gave a refresh after the one before, the main thread
// holding the answers no longer than it held that tick. The GPU timer's reading of an image, where
// it lands while the account keeps it, says how long the device really ran it: an image that ran
// past the high reading moves that image's end and those of the images behind it on, at once
// (`deviceTimed`); an image so read is never taken for a device behind the account: its end is the
// device's own, and its answer, however late, the browser's way back. A device read behind begins a
// spell (`spell`) in which the answers alone say when it ran out, till the image read first is read
// by the timer or the device answered every image it held then: a spike the account cannot know is
// drained as the answers say, and one it reads is drained as the account says, no answer awaited
// (`drains`). Without a timer the pace reads no GPU time and the account knows no end: the answers
// alone bound it. State in fields and typed arrays: a tick makes no object.
import { DAG_READBACK_SLOTS } from '../../geometry/dag/layout.ts'
import { cpuClockResolutionMs } from '../../diagnostic/time/stopwatch.ts'
import { readBeside } from '../framePaceLaw.ts'
import type { Reading } from '../framePaceWindow.ts'

/** The main images the account keeps, in the order the device took them: the loop's two on the
 *  device and as many on their way (`saturated`), a held one and explicit renders. */
const KEPT = 8
/** The answers whose lateness the account keeps — two seconds of images at 60 a second —, and the
 *  rank of the one it reads as their lateness, the fourth latest: an answer late one time in
 *  thirty-two sets it; the three or so a device behind makes late, the late image and those begun
 *  behind it before it is seen, do not. */
const ANSWERS = 128,
  RANK = 4
/** How long a filed lag counts, ms — the 128 answers' two seconds —: the lateness is read of those
 *  filed within it, at each tick, so a lateness no answer files again — a hitch, a busy spell —
 *  leaves it, and under four of them the answers alone say the device is behind. */
const LAG_MS = 2000

/** @internal Read by deviceAccount.test.ts and timing.test.ts. */
export function createDeviceAccount() {
  return {
    /** Each kept image: the tick it was taken at (`frameStart`), the GPU timer's round it opened
     *  in, whether its work was sent at that tick itself (1) — a part held for its slot, its script
     *  run when its frame was drawn —, whether the device still ran an image before it as it took
     *  it (1), when it begins and ends by the account — Infinity where its cost is not known —,
     *  whether it began on a device the account had run out (1), the last tick its answer was
     *  seen still to come at, NaN before one, and whether the GPU timer's reading of it landed
     *  (1, `deviceTimed`). */
    begun: new Float64Array(KEPT),
    rounds: new Float64Array(KEPT),
    sent: new Uint8Array(KEPT),
    queued: new Uint8Array(KEPT),
    starts: new Float64Array(KEPT),
    ends: new Float64Array(KEPT),
    idle: new Uint8Array(KEPT),
    seen: new Float64Array(KEPT),
    timed: new Uint8Array(KEPT),
    /** The images the device took, those the account placed (`place`), those it read answered. */
    took: 0,
    placed: 0,
    answered: 0,
    /** When the device has run the images placed, by their mean GPU time and its own time between
     *  two images, ms; that time, as the pace reads it (`readBeside`), and the script and the GPU
     *  time read high the images were placed on, ms, written by `place`. */
    free: -Infinity,
    beside: 0,
    lead: 0,
    high: 0,
    /** The spell a device read behind begins (`readDevice`): the images taken by the last tick that
     *  read it so — the spell holds while the account read fewer answered —, 0 for none; and the
     *  image it read behind first, whose timer reading ends it (`deviceTimed`), −1 for one no
     *  reading can end. */
    spell: 0,
    spellAt: -1,
    /** How long past its end the answer of each of the last `ANSWERS` images begun on an idle
     *  device was last seen still to come, ms, and the tick it was filed at, the `filed`-th next;
     *  and the answers' lateness, the `RANK`-th longest of those filed within `LAG_MS`, −Infinity
     *  under `RANK`. */
    lags: new Float64Array(ANSWERS),
    filedAt: new Float64Array(ANSWERS),
    filed: 0,
    lateness: -Infinity,
    /** At the last tick read, ms: the images whose answers are awaited, and of them those the
     *  device runs by the account (`readDevice`). */
    read: Number.NaN,
    awaited: 0,
    running: 0,
  }
}

export type DeviceAccount = ReturnType<typeof createDeviceAccount>

/** The account of `run`'s device, made at its first image. */
export const accountOf = (run: { deviceAccount?: DeviceAccount }) =>
  (run.deviceAccount ??= createDeviceAccount())

/** A main image the device took now (`../render/encoder.ts` `countInFlight`), at the tick `at`,
 *  opened in the GPU timer's `round`, the device still running an image before it or not
 *  (`queued`): its frame's own submit, sent once its script ran from that tick, or a part held for
 *  its slot and `sent` at that tick (`../loop/slot.ts` `sendPart`), its script run a tick or more
 *  before. Placed at the next tick the loop reads, by the pace as it then stands — as at the
 *  submit, no frame begun between. */
export function deviceTook(
  a: DeviceAccount,
  at: number,
  round: number,
  queued: boolean,
  sent: boolean,
) {
  const slot = a.took % KEPT
  a.begun[slot] = at
  a.rounds[slot] = round
  a.sent[slot] = sent ? 1 : 0
  a.queued[slot] = queued ? 1 : 0
  a.seen[slot] = Number.NaN
  a.timed[slot] = 0
  a.took++
}

/** What the account reads of the pace's reading (`../framePace.ts` `reading`): the script and the
 *  GPU time read high, the GPU time's mean, and what the device runs between two images beside
 *  their timed work — the chained gaps' `untimed`, the work outside the images, `between`. */
type Costs = Pick<Reading, 'cpu' | 'gpu' | 'gpuMean' | 'untimed' | 'between'>

/** The images taken since the last read placed, in turn: each begins once its script read high has
 *  run from its tick — a part sent at its slot's tick, at that tick — and, where the device still
 *  ran an image before it, once the device ran that one by its mean and its own time between two
 *  images (`readBeside`: the presents, copies and work outside the images a queued image's first
 *  timed pass waits for, 1.9 ms on the boss's page), which a run of queued images otherwise begins
 *  early by, each one more, and their answers read later than they come; it ends its GPU time read
 *  high on. Where the pace reads no cost of the loop's images (`spaced` false), none is known:
 *  Infinity. An
 *  image queued behind a run the account does not
 *  know — placed unspaced, before any GPU time was read, or past those kept — begins at its own
 *  ready, the account's run of the device begun again from it: its end may come early, its answer
 *  then past the answers' lateness, the device behind (`readDevice`); no lag of it is filed, its
 *  idle start not known. Where answers come late every image is taken behind one awaited, and a run
 *  never begun again would leave every later end unknown. */
function place(a: DeviceAccount, spaced: boolean, costs: Costs) {
  const known = spaced && costs.gpuMean > 0
  readBeside(costs, a)
  a.lead = costs.cpu
  a.high = costs.gpu
  if (a.took - a.placed > KEPT) {
    a.placed = a.took - KEPT
    a.free = Infinity
  }
  for (; a.placed < a.took; a.placed++) {
    const slot = a.placed % KEPT,
      ready = a.sent[slot] ? a.begun[slot] : a.begun[slot] + costs.cpu,
      after = a.queued[slot] ? a.free : -Infinity,
      begins = after === Infinity ? ready : Math.max(ready, after)
    a.idle[slot] = after <= ready ? 1 : 0
    a.starts[slot] = begins
    a.ends[slot] = known ? begins + costs.gpu : Infinity
    a.free = known ? begins + costs.gpuMean + a.beside : Infinity
  }
}

/** The GPU timer's reading of the main image opened in `round`: the device ran it `gpuMs`. Where
 *  the account keeps it placed and it ran past the end the account gave it — its GPU time read
 *  high, past the reading's noise —, the account was short by that much: that image's end, and the
 *  device's run of the images placed behind it and their ends, move on by it at once, so an image
 *  still awaited past its new end is on the device at the next tick, the loop's frames held and
 *  the device drained where it is due (`interactiveFrame.ts` `waitsForDevice`). The image is read
 *  (`timed`): never a device behind the account from now on, and where a spell began at it
 *  (`spellAt`), the spell ends — the account knows the device's run from it on. */
export function deviceTimed(a: DeviceAccount, round: number, gpuMs: number) {
  for (let k = Math.max(0, a.took - KEPT); k < a.placed; k++) {
    const slot = k % KEPT
    if (a.rounds[slot] !== round) continue
    a.timed[slot] = 1
    if (k === a.spellAt) a.spell = 0
    const short = a.starts[slot] + gpuMs - a.ends[slot]
    if (!(short > 0)) return
    for (let later = k; later < a.placed; later++) a.ends[later % KEPT] += short
    a.free += short
    return
  }
}

/** The `RANK` longest lags read, longest first, filled in place (`latenessOf`). */
const longest = new Float64Array(RANK)

/** The `RANK`-th longest of `a`'s lags filed at `since` or after: −Infinity under `RANK`. */
function latenessOf(a: DeviceAccount, since: number) {
  const { lags, filedAt } = a,
    count = Math.min(a.filed, ANSWERS)
  let counted = 0
  longest.fill(-Infinity)
  for (let i = 0; i < count; i++) {
    if (!(filedAt[i] >= since)) continue
    counted++
    let lag = lags[i]
    for (let j = 0; j < RANK; j++)
      if (lag > longest[j]) {
        const shorter = longest[j]
        longest[j] = lag
        lag = shorter
      }
  }
  return counted < RANK ? -Infinity : longest[RANK - 1]
}

/** The answer of the image kept at `slot` come, read at the tick `at`: how long past its end it
 *  was last seen still to come, filed where the image began on a device the account had run out —
 *  the answer's own lateness, no queue in it — and was seen awaited at a tick. */
function fileLag(a: DeviceAccount, slot: number, at: number) {
  const lag = a.seen[slot] - a.ends[slot]
  if (!a.idle[slot] || !Number.isFinite(lag)) return
  a.lags[a.filed % ANSWERS] = lag
  a.filedAt[a.filed % ANSWERS] = at
  a.filed++
}

/**
 * THE DEVICE AT THE TICK `at`, `awaited` of its main images' answers still to come
 * (`gpuFramesInFlight`), the device answering in the order it took them: the images taken since
 * placed (`place`), on `costs` where the pace reads them of the loop's images (`spaced`); the answers come
 * since filed (`fileLag`) and the answers' lateness read of the last `LAG_MS`; the images awaited
 * seen at `at` where the browser gave it a refresh (`period`) after the last tick read — under one
 * and a half: a tick it gave later, the main thread held it, and the answers with it, so an answer
 * seen awaited there is no answer's own lateness —; and the images on the device (`running`) —
 * every one awaited where the oldest, its GPU time not read (`timed`), is awaited past its end by
 * more than the answers' lateness and the clock's step (the device behind the account: a spell
 * begun or kept, `readBehind`), or where the account does not hold them all (an answer counted
 * that it never took, more than it keeps: a spell no reading ends); else those whose end is still
 * to come — an image the timer read is on its way once its end passed, however late its answer.
 */
export function readDevice(
  a: DeviceAccount,
  awaited: number,
  at: number,
  period: number,
  spaced: boolean,
  costs: Costs,
) {
  const onTime = at - a.read < 1.5 * period
  a.read = at
  place(a, spaced, costs)
  const first = a.took - awaited
  for (; a.answered < first; a.answered++)
    if (a.took - a.answered <= KEPT) fileLag(a, a.answered % KEPT, at)
  a.lateness = latenessOf(a, at - LAG_MS)
  a.awaited = awaited
  if (awaited > KEPT || first < a.answered) {
    a.running = awaited
    a.spell = a.took
    a.spellAt = -1
    return
  }
  let running = 0
  for (let k = first; k < a.took; k++) {
    const slot = k % KEPT
    if (onTime) a.seen[slot] = at
    if (a.ends[slot] > at) running++
  }
  const oldest = first % KEPT,
    late = at - a.ends[oldest] > a.lateness + cpuClockResolutionMs(),
    behind = awaited > 0 && !a.timed[oldest] && late
  if (behind) readBehind(a, first)
  a.running = behind ? awaited : running
}

/** The device read behind the account at its oldest awaited image, `first`: a spell begun at it
 *  where none holds, and kept to the images taken by now — the account's ends and run of them may
 *  all be short (`drains`). */
function readBehind(a: DeviceAccount, first: number) {
  if (!(a.answered < a.spell)) a.spellAt = first
  a.spell = a.took
}

/**
 * Whether a frame begun at the tick `at`, its image due on the display at `due`, would wait for the
 * device and be late (`interactiveFrame.ts` `waitsForDevice`), by the account as `readDevice` read
 * it at that tick: none once the device answered every image; while a spell holds (`spell`) or
 * the account knows no end, the answers alone say — a spike it cannot know drained as they say,
 * every image answered; else where its work, begun once its script read high ran from the tick and
 * the device ran the images placed (`free`), would end its GPU time read high past its due. The
 * images whose ends the account knows — read by the timer, or placed on the pace's costs — are
 * awaited no longer than a frame begun behind them would be late: the device's answer, 4.7 ms
 * after the work at the median and 20 past its 95th percentile, is no wait of the loop's.
 */
export function drains(a: DeviceAccount, at: number, due: number) {
  if (a.awaited === 0) return false
  if (a.answered < a.spell || !(a.free < Infinity)) return true
  return Math.max(at + a.lead, a.free) + a.high > due
}

/**
 * Whether the device runs `DAG_READBACK_SLOTS` of the loop's images by its account (`readDevice`),
 * or the answers of twice as many are awaited: the CPU of one image hides behind the GPU of the one
 * before, a further one would only queue; an image the account has ended is no longer on the
 * device while its answer is on its way — one the timer read, however late its answer: its end is
 * the device's —, and as many answers again may be — past them the device's
 * queue is bounded whatever the account says. The display's own pacing is no bound: a GPU slower
 * than the refresh would otherwise pile frames up on the device, and every readback behind them.
 * Admission, not cadence.
 */
export const saturated = ({ running, awaited }: DeviceAccount) =>
  running >= DAG_READBACK_SLOTS || awaited >= 2 * DAG_READBACK_SLOTS
