// An event track's keys told as the head sweeps over them, and its repeaters at every frame within
// them: Unreal's `FMovieSceneEventSectionTemplate::EvaluateSwept` and its Event Repeater section,
// the swept range Unreal's `CalculateEvaluationRange` — `(previous, current]` forwards,
// `[current, previous)` backwards, the previous time included where playing starts from it.
import type { Listeners } from '../../runtime/listeners.ts'
import { finite, invalidSequence, timeOrder } from './keys.ts'
import { FROM, registers, TIME, TO } from './registers.ts'
import { span } from './trackRun.ts'
import type { EventTrack, SequenceEventRepeater } from './sequenceTypes.ts'

/** What hears the events: the sequence's listeners. */
export type EventEmitter = Listeners<[name: string, payload: unknown, time: number]>

/** How many of `times`, in order, lie below `x` — or at it too, unless `strict`. */
function countBelow(times: Float64Array, x: number, strict: boolean) {
  let lo = 0,
    hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (strict ? times[mid] < x : times[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** An event track compiled: its keys in time order. */
export class EventRun {
  private readonly times: Float64Array
  private readonly names: string[]
  private readonly payloads: unknown[]
  private readonly forwards: boolean
  private readonly backwards: boolean
  private readonly repeaters: readonly SequenceEventRepeater[]
  constructor(track: EventTrack, repeaters: readonly SequenceEventRepeater[]) {
    this.repeaters = repeaters
    const order = timeOrder(track.keys)
    this.times = Float64Array.from(order, (at) => finite(track.keys[at].time, 'an event time'))
    this.names = order.map((at) => String(track.keys[at].name))
    this.payloads = order.map((at) => track.keys[at].payload)
    this.forwards = track.fireForwards ?? true
    this.backwards = track.fireBackwards ?? true
  }
  /**
   * Tells `emit` each key the head swept going from `registers[FROM]` to `registers[TO]`, in the
   * order it passed them: `(from, to]` forwards, `[to, from)` backwards, `from` itself too where
   * `inclusive`.
   */
  sweep(inclusive: boolean, emit: EventEmitter) {
    const { times, names, payloads } = this,
      from = registers[FROM],
      to = registers[TO]
    if (to >= from) {
      if (!this.forwards) return
      for (let i = countBelow(times, from, inclusive); i < times.length && times[i] <= to; i++)
        emit.emit(names[i], payloads[i], times[i])
      return
    }
    if (!this.backwards) return
    for (let i = countBelow(times, from, !inclusive) - 1; i >= 0 && times[i] >= to; i--)
      emit.emit(names[i], payloads[i], times[i])
  }
  /** Tells `emit` each repeater the head stands within at `registers[TIME]`. */
  repeat(emit: EventEmitter) {
    const repeaters = this.repeaters,
      time = registers[TIME]
    for (let i = 0; i < repeaters.length; i++) {
      const repeater = repeaters[i]
      if (time >= repeater.start && time <= repeater.end)
        emit.emit(repeater.name, repeater.payload, time)
    }
  }
}

/** An event track compiled, its repeaters checked. */
export function eventRun(track: EventTrack, what: string) {
  if (!Array.isArray(track.keys)) throw invalidSequence(`${what} needs its keys`)
  const repeaters = (track.repeaters ?? []).map((repeater, at) => {
    span(repeater, `${what}'s repeater ${at}`)
    return { ...repeater, name: String(repeater.name) }
  })
  return new EventRun(track, repeaters)
}
