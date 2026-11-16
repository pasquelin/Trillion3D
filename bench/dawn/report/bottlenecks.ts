// The passes ranked by what they really cost — their work, never their wait — each set against the
// least the machine could do it in: the floor. What a pass encoded and what the machine can do are
// facts; the cause named is the one the numbers prove, and "to dissect" where they cannot say.
import { MIB } from '../../../packages/math/src/constants.ts'
import type { BenchPass } from '../passes/benchPasses.ts'
import type { Machine } from '../machine/machine.ts'
import type { PassSource } from '../passes/passSource.ts'
import { IDLE_COUNTERS } from '../page/watched.ts'

/** The causes a pass's time can have. `unproven`: the numbers rule the others out but do not name
 *  one — `--dissect` cuts the shader to find it. */
type Cause = 'wait' | 'bandwidth' | 'launch' | 'occupancy' | 'wasted work' | 'unproven'

/** One pass of the ranking. Floors in ms: `floorMs` the least a pass of this encoded work needs
 *  (its attachments stored, its threads launched, its fixed cost); `floorMaxMs` if every byte it
 *  binds were moved. `gainMs` is the most the pass could give back (its work less its floor);
 *  `unexplainedMs` the part of its time that neither moving every bound byte nor launching its threads
 *  can explain — time that is compute or latency, which only the shader's own cost accounts for. */
export type Bottleneck = {
  name: string
  stage: string
  kind: string
  /** The time booked to the pass (`passSpans.ts`), the mean per frame: what the floor, the gain
   *  and the cause are read on. */
  workMs: number
  /** Its own span and the part of it other passes ran in, the means per frame (`benchPasses.ts`). */
  spanMs: number
  sharedMs: number
  /** How its booked time misreads it (`misreadOf`), '' when it does not. */
  misread: string
  waitMs: number
  share: number
  encoded: BenchPass['encoded']
  floorMs: number
  floorMaxMs: number
  gainMs: number
  unexplainedMs: number
  cause: Cause
  evidence: string
  source: PassSource | null
}

/** A pass waits when the GPU idles before it for this share of its work, and at least `WAIT_MIN`. */
const WAIT_SHARE = 0.3
const WAIT_MIN_MS = 0.1
/** Under this many workgroups a compute pass cannot fill a GPU. */
const FEW_GROUPS = 64
/** A floor this share of the time makes the pass bound by it. */
const BOUND = 0.7
const inMs = (value: number) => `${value.toFixed(2)} ms`
/** Past this share, a row's booked time misreads its pass. */
const MISREAD_SHARE = 0.2
/** A difference under this is under the tables' two decimals. */
const MISREAD_MIN_MS = 0.01

/** How a pass's booked time misreads it, by the means per frame; '' when it does not.
 *  `span ≠ booked`: its own span differs from its booked time by more than 20 % of the booked time —
 *  a pass encoded before it ran beside it and holds that part, or none does (it ran in an idle an
 *  earlier end left). `shared`: more than 20 % of its own span ran beside other passes — its span,
 *  and its booked time, may hold their work. Either way the row sizes no lead: its floor, gain and
 *  cause are read on a time that is not its own. */
export function misreadOf(pass: Pick<BenchPass, 'mean' | 'spanMeanMs' | 'sharedMs'>) {
  const heldBefore = pass.spanMeanMs - pass.mean
  return [
    heldBefore >= MISREAD_MIN_MS && heldBefore > MISREAD_SHARE * pass.mean ? 'span ≠ booked' : '',
    pass.sharedMs >= MISREAD_MIN_MS && pass.sharedMs > MISREAD_SHARE * pass.spanMeanMs
      ? 'shared'
      : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** A table's rows ranked by own span (`spanOf`): the first `count` of `bySpan` by own span, and
 *  every one of the first `count` of `byBooked` (ranked by booked time, the rows the table printed
 *  before own spans), so an older report's rows all stay. A run file older than own spans holds
 *  none: `spanOf` reads no number there, `bySpan` keeps no row and the booked order stands. */
export function keptRows<T>(
  byBooked: readonly T[],
  bySpan: readonly T[],
  count: number,
  spanOf: (row: T) => number,
) {
  const longest = (a: T, b: T) => spanOf(b) - spanOf(a)
  const first = [...bySpan].sort(longest).slice(0, count)
  return [...new Set([...byBooked.slice(0, count), ...first])].sort(longest)
}

/** The floor of a pass on `machine`: the larger of its fixed cost, its threads' launch and its
 *  attachments' stores; and the one with every bound byte moved at the slowest read rate. */
export function floorsOf(pass: Pick<BenchPass, 'encoded' | 'kind'>, machine: Machine) {
  const { encoded } = pass
  const launch = encoded.invocations / machine.threadsPerMs
  const stores = encoded.attachBytes / machine.attachmentGBs / 1e6
  // A pass of many batches (`pagedShadow.raster *`) pays each batch's fixed cost.
  const fixed =
    machine.passMs * Math.max(1, encoded.batches) +
    (pass.kind === 'compute' ? encoded.calls * machine.dispatchMs : 0)
  const floorMs = Math.max(fixed, launch, stores)
  const moved = encoded.boundBytes / Math.min(machine.readGBs, machine.textureReadGBs) / 1e6
  return { floorMs, floorMaxMs: Math.max(floorMs, moved + stores), launch, stores, moved }
}

/** The programs a compute pass ran, past one (`PassWork.programs`), its time theirs together: the
 *  steps of a run timed as one pass under its first step's label, or a module's kernels; 0 for a
 *  pass of one, a render pass, and a run file older than the count, which holds none. */
const programsOf = (pass: Pick<BenchPass, 'encoded' | 'kind'>) => {
  const programs = Math.round(pass.encoded.programs)
  return pass.kind === 'compute' && programs > 1 ? programs : 0
}

/** The cause the numbers prove, and the numbers that prove it. A cause is named only when its floor
 *  alone is most of the pass's time; the others a floor rules out are said, so what is left to
 *  find — the shader's own cost — is told as such. A pass of several programs sizes no shader: the
 *  bytes it binds count once though several of them read them, so it rules nothing out, and its
 *  steps are to be timed apart before one is dissected. */
function causeOf(
  pass: BenchPass,
  floors: ReturnType<typeof floorsOf>,
  counters: Record<string, number | undefined>,
): [Cause, string] {
  const work = pass.mean
  // A pass that took no time has nothing to gain, and a floor of zero is not most of zero.
  if (work < 0.001) return ['unproven', 'under 1 µs measured: nothing to gain']
  const idle = IDLE_COUNTERS[pass.name]
  if (idle && counters[idle[0]] === 0 && work > 0.02)
    return ['wasted work', `${inMs(work)} with ${idle[1]} on every frame (${idle[0]} = 0)`]
  if (pass.waitMs >= WAIT_MIN_MS && pass.waitMs >= WAIT_SHARE * work)
    return ['wait', `the GPU idles ${inMs(pass.waitMs)} before it, ${inMs(work)} of work`]
  if (floors.stores >= BOUND * work)
    return [
      'bandwidth',
      `its attachments' ${(pass.encoded.attachBytes / MIB).toFixed(0)} MiB take ${inMs(floors.stores)} to store, ${inMs(work)} measured`,
    ]
  if (floors.launch >= BOUND * work)
    return [
      'launch',
      `${pass.encoded.invocations.toExponential(2)} threads take ${inMs(floors.launch)} to launch, ${inMs(work)} measured`,
    ]
  // An encoding the bench cannot size (indirect work, a bundle, an unread format) proves nothing of
  // what it does not hold: no cause is ruled out.
  if (pass.encoded.unsized > 0)
    return [
      'unproven',
      `${pass.encoded.unsized} calls or bindings the bench cannot size (indirect, bundle or unread format): the floors are lower bounds, nothing is ruled out. Dissect the shader.`,
    ]
  if (pass.kind === 'compute' && pass.encoded.groups > 0 && pass.encoded.groups < FEW_GROUPS)
    return [
      'occupancy',
      `${pass.encoded.groups} workgroups cannot fill the GPU, ${inMs(work)} measured`,
    ]
  const programs = programsOf(pass)
  if (programs)
    return [
      'unproven',
      `${programs} programs in one pass: floor ${inMs(floors.floorMs)} to ${inMs(floors.floorMaxMs)} against ${inMs(work)} for them all, each binding counted once though several may read it; nothing is ruled out. Time each apart (BENCH_SPLIT_DISPATCH=1) before dissecting one.`,
    ]
  const ruled = [
    floors.launch < 0.5 * work ? 'launch' : '',
    floors.stores < 0.5 * work ? 'stores' : '',
    floors.moved < 0.5 * work ? 'bandwidth' : '',
  ].filter(Boolean)
  const possible =
    floors.moved >= 0.5 * work
      ? ' bandwidth is possible (bound bytes alone would take ' + inMs(floors.moved) + ').'
      : ''
  return [
    'unproven',
    `floor ${inMs(floors.floorMs)} to ${inMs(floors.floorMaxMs)} against ${inMs(work)}; ruled out: ${ruled.join(', ') || 'none'}.${possible} Dissect the shader.`,
  ]
}

/** The ranking: every pass by its work, largest first, with its floor, its gain and its cause. */
export function rankBottlenecks(
  passes: readonly BenchPass[],
  machine: Machine,
  counters: Record<string, number | undefined>,
  sources: ReadonlyMap<string, PassSource>,
): Bottleneck[] {
  return passes
    .map((pass) => {
      const floors = floorsOf(pass, machine)
      const [cause, evidence] = causeOf(pass, floors, counters)
      return {
        name: pass.name,
        stage: pass.stage,
        kind: pass.kind,
        workMs: pass.mean,
        spanMs: pass.spanMeanMs,
        sharedMs: pass.sharedMs,
        misread: misreadOf(pass),
        waitMs: pass.waitMs,
        share: pass.share,
        encoded: pass.encoded,
        floorMs: floors.floorMs,
        floorMaxMs: floors.floorMaxMs,
        gainMs: Math.max(0, pass.mean - floors.floorMs),
        // What cannot be said of an unsized encoding, or of several programs' bytes counted once,
        // is nothing: its time is not explained either.
        unexplainedMs:
          pass.encoded.unsized > 0 || programsOf(pass)
            ? 0
            : Math.max(0, pass.mean - floors.floorMaxMs),
        cause,
        evidence,
        source: sources.get(pass.name) ?? null,
      }
    })
    .sort((a, b) => b.workMs - a.workMs)
}

/** What a pass could give back, at most: its gain, or, for a wait, the idle it costs — the ms one
 *  removes by feeding the GPU, not by speeding the pass. */
export const gainOf = (b: Bottleneck) => (b.cause === 'wait' ? b.waitMs : b.gainMs)

/** The `count` biggest gains the ranking holds. */
export function topGains(ranking: readonly Bottleneck[], count = 5) {
  return [...ranking].sort((a, b) => gainOf(b) - gainOf(a)).slice(0, count)
}
