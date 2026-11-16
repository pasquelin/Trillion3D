import type { SoundConcurrency } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { CONCURRENCY, read } from './defaults.ts'
import { HOLD, type Voice } from './voice.ts'

/** What the concurrency reads of a voice, playing or about to: its start's rank, its metres to the
 *  listener, its priority and its loudness. */
type Rival = Pick<Voice, 'order' | 'distance' | 'weight' | 'loudness'>

/** The rival ranked first by `worse` (the one that gives way); ties go to the oldest. */
function first<T extends Rival>(rivals: readonly T[], worse: (a: T, b: T) => number) {
  let pick = rivals[0]
  for (const rival of rivals) {
    const order = worse(rival, pick)
    if (order > 0 || (order === 0 && rival.order < pick.order)) pick = rival
  }
  return pick
}

/**
 * Which sound gives way when `newcomer` would start in a group already playing its most
 * (`EMaxConcurrentResolutionRule`): a rival to stop, `'newcomer'` when the newcomer does not start.
 * The farthest and the lowest priority are looked for among the rivals and the newcomer: a newcomer
 * that is the farthest, the lowest or the quietest does not start; a tie among rivals stops the
 * oldest, or keeps the newcomer out under the `…ThenPreventNew` rules.
 */
function evicted<T extends Rival>(
  rule: Required<SoundConcurrency>['rule'],
  rivals: readonly T[],
  newcomer: Rival,
): T | 'newcomer' {
  if (rule === 'preventNew' || !rivals.length) return 'newcomer'
  if (rule === 'stopOldest') return first(rivals, () => 0)
  const by: (a: Rival, b: Rival) => number =
    rule === 'stopQuietest'
      ? (a, b) => b.loudness - a.loudness
      : rule === 'stopLowestPriority' || rule === 'stopLowestPriorityThenPreventNew'
        ? (a, b) => b.weight - a.weight
        : (a, b) => a.distance - b.distance
  const pick = first(rivals, by)
  const against = by(newcomer, pick)
  if (against > 0) return 'newcomer'
  if (against < 0 || rule === 'stopQuietest') return pick
  // The newcomer ties the rival that would go: the rule's second half decides.
  const tied = rivals.filter((rival) => by(rival, pick) === 0)
  const prevent =
    rule === 'stopFarthestThenPreventNew' || rule === 'stopLowestPriorityThenPreventNew'
  return prevent ? 'newcomer' : first(tied, () => 0)
}

/** The audio time each group last started a sound at, per context, on that context's clock: what
 *  its `retriggerTime` reads. A context made again — the audio module stopped then started — runs
 *  a clock of its own from 0, so a start dated on a closed one never counts on it. */
const startedAt = new WeakMap<BaseAudioContext, WeakMap<SoundConcurrency, number>>()

/** The groups' last starts dated on `context`'s clock. */
function startsOn(context: BaseAudioContext) {
  let starts = startedAt.get(context)
  if (!starts) startedAt.set(context, (starts = new WeakMap()))
  return starts
}

/**
 * Whether `newcomer` starts in its concurrency group among `voices` (every voice still playing) on
 * `context`, at its audio time now: the rival its rule names stopped to make room, or the newcomer
 * refused — too soon after the group's last start on that context, or the rule keeping it out. A
 * sound in no group starts. One the audio module's stop `kept` goes on: no new start of its
 * group, it reads no retrigger time and leaves the group's last start, but counts as a rival.
 */
export function admitted(
  voices: readonly Voice[],
  newcomer: Voice,
  context: BaseAudioContext,
  kept = false,
) {
  const group = newcomer.sound.concurrency
  if (!group) return true
  const now = context.currentTime,
    starts = startsOn(context)
  const last = starts.get(group)
  if (!kept && last !== undefined && now - last < read(group, CONCURRENCY, 'retriggerTime'))
    return false
  const owner = read(group, CONCURRENCY, 'limitToOwner') ? newcomer.sound.parent : undefined
  const rivals = voices.filter(
    (voice) =>
      voice !== newcomer &&
      !voice.ended &&
      voice.sound.concurrency === group &&
      (owner === undefined || voice.sound.parent === owner),
  )
  if (rivals.length >= Math.max(1, read(group, CONCURRENCY, 'maxCount'))) {
    const gone = evicted(read(group, CONCURRENCY, 'rule'), rivals, newcomer)
    if (gone === 'newcomer') return false
    gone.finish()
  }
  if (!kept) starts.set(group, now)
  return true
}

/** How much a voice matters when there are more than the world's voices: its priority by its
 *  loudness, as the reference weighs a sound's volume by its priority. */
const weighed = (voice: Voice) => voice.weight * voice.loudness

/**
 * The world's voices given out (`world.listener.maxVoices`): `voices` ranked by priority and
 * loudness in place, the first `max` of those heard play, the rest and every one out of earshot
 * held virtual — its time running on, given its source back once it ranks again. Sorts in place,
 * by insertion: a list mostly in last frame's order costs one pass.
 */
export function rankVoices(voices: Voice[], max: number) {
  for (let k = 1; k < voices.length; k++) {
    const voice = voices[k]
    let at = k
    while (at > 0 && weighed(voices[at - 1]) < weighed(voice)) {
      voices[at] = voices[at - 1]
      at--
    }
    voices[at] = voice
  }
  let given = 0
  for (const voice of voices) {
    const heard = voice.loudness > 0 && given < max
    if (heard && !(voice.holds & ~HOLD.virtual)) given++
    voice.hold(HOLD.virtual, !heard)
  }
}
