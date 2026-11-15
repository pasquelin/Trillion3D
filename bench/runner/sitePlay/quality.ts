// The quality each read of a site play ran at (`path.ts`, `report.ts`): what the stats panel's
// report says its world draws at (`quality`, schema `trillion3d-stats/3`) as a path begins and as
// it ends. The passes of a path are compared only where they ran at one level: passes at different
// levels, or whose levels changed while they played, are refused by name, never taken as one
// median nor their spread as noise. The levels a play ran at are written as the Node bench's
// environment (`BENCH_QUALITY`, `BENCH_QUALITY_GROUPS`: `bench/dawn/runs/benchQuality.ts`), a line
// to paste.
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/index.ts'
import { QUALITY_PRESETS } from '../../../packages/sdk-core/src/runtime/qualityNames.ts'
import { countBy, entryOf } from '../../../packages/math/src/sequence/counts.ts'

/** What the panel's report says of the quality: its schema, and the quality, `null` where it says
 *  none — a world with no quality, or an engine whose report holds none (`trillion3d-stats/2` and
 *  before). */
interface QualitySaid {
  readonly schema: string | null
  readonly quality: DrawnQuality | null
}

/** What a read ran at: what the panel's report said as its path began, and as it ended. */
interface PassQuality {
  readonly begin: QualitySaid
  readonly end: QualitySaid
}

/** The panel's report (`report`), or the page side's read of it (`qualityNow`), as what it says
 *  of the quality (`QualitySaid`). */
export function qualitySaid(report: unknown): QualitySaid {
  const { schema, quality } = (report ?? {}) as { schema?: unknown; quality?: unknown }
  return {
    schema: typeof schema === 'string' ? schema : null,
    quality: quality && typeof quality === 'object' ? (quality as DrawnQuality) : null,
  }
}

/** The levels reads are compared by: each group's level and the resolution asked — not the preset
 *  nor what the benchmark found, two of which giving one set of levels draw one image; `null`
 *  where unsaid. */
const levelsOf = (quality: DrawnQuality | null) =>
  quality && JSON.stringify({ groups: quality.groups, resolution: quality.resolution })

/** Reads that ran at one level: their names, what the first of them ran at, whether their levels
 *  changed while they played, whether they are unread. */
interface LevelSet {
  readonly reads: string[]
  readonly at: PassQuality
  readonly changed: boolean
  readonly unread: boolean
}

/** `reads` set by the levels each ran at as its path began and ended (`levelsOf`), in their order:
 *  a read whose levels changed while it played is in a set of that change. */
function levelSets(reads: readonly { name: string; quality: PassQuality }[]) {
  const sets = new Map<string, LevelSet>()
  for (const { name, quality } of reads) {
    const begin = levelsOf(quality.begin.quality)
    const end = levelsOf(quality.end.quality)
    const key = begin === end ? String(end) : `${begin} → ${end}`
    const make = (): LevelSet => ({ reads: [], at: quality, changed: begin !== end, unread: !end })
    entryOf(sets, key, make).reads.push(name)
  }
  return [...sets.values()]
}

/** The resolution a page asked, in words: the engine's own, a mode, or a mode at a scale. */
export const resolutionAsked = ({ mode, scale, standard }: DrawnQuality['resolution']) =>
  standard ? "the engine's own" : scale === null ? mode : `${mode}, scale ${scale}`

/** A quality in words: the preset and what the benchmark found, each group's level, the resolution
 *  asked, the last image's size and render scale; unread, the report's schema. */
export function qualityWords({ schema, quality }: QualitySaid) {
  if (!quality) return `unread (the panel's report, ${schema ?? 'no schema'}, says none)`
  const { preset, hardware, groups, resolution, render } = quality
  const found = hardware
    ? `benchmark gpu ${hardware.gpuIndex ?? '—'}, cpu ${hardware.cpuIndex ?? '—'}`
    : 'no benchmark known'
  const levels = groups
    ? Object.entries(groups)
        .map(([group, level]) => `${group} ${level}`)
        .join(', ')
    : 'no group read'
  const drawn = render ? `${render.width} × ${render.height} at ${render.scale ?? '—'}` : 'none'
  const moving = resolution.dynamic ? ', dynamic' : ''
  const asked = resolutionAsked(resolution)
  return `preset ${preset} (${found}); ${levels}; resolution ${asked}${moving}; last image ${drawn}`
}

/** A set's words: its reads, then their quality, or its change while they played. */
const setWords = ({ reads, at, changed }: LevelSet) =>
  `${reads.join(', ')}: ` +
  (changed
    ? `CHANGED while playing, from ${qualityWords(at.begin)} to ${qualityWords(at.end)}`
    : qualityWords(at.end))

/** A read's name: `pass <k>` within its path, `pass <k> <path>` or `pictures <view> <path>` within
 *  its play (`play`). */
const readName = (
  { pass, view, path }: { pass: number | null; view: string | null; path: string },
  play: boolean,
) => (pass === null ? `pictures ${view} ${path}` : play ? `pass ${pass} ${path}` : `pass ${pass}`)

/** What a path's reads, or a play's, carry here: where each was read, and its quality. */
type Read = { pass: number | null; view: string | null; path: string; quality: PassQuality }

/**
 * The passes of a path set by the levels they ran at (`sets`), and why they are not compared
 * (`refused`, `null` where they all ran at one level all through): `SITE_PLAY_LEVELS` where they
 * ran at several levels or a pass changed its levels while it played. Levels unread are compared,
 * said `unread`: the engine's report says none.
 */
export function levelsAcross(passes: readonly Read[]) {
  const sets = levelSets(
    passes.map((read) => ({ name: readName(read, false), quality: read.quality })),
  )
  const several = sets.length > 1
  const refused =
    several || sets.some((set) => set.changed)
      ? `SITE_PLAY_LEVELS: ${sets.map(({ reads }) => reads.join(', ')).join(' | ')} ran at ` +
        `${several ? 'different levels' : 'levels that changed while playing'}: neither ` +
        'compared nor taken as one median — play the path again at one level'
      : null
  return { sets, refused, unread: sets.some((set) => set.unread) }
}

/** A path's lines of its levels: each set's, then its refusal or that they are unread. */
export function pathLevelLines({ sets, refused, unread }: ReturnType<typeof levelsAcross>) {
  return [
    ...sets.map((set) => `- levels of ${setWords(set)}`),
    ...(refused ? ['', `**REFUSED**: ${refused}.`] : []),
    ...(unread && !refused
      ? ['', '**LEVELS UNREAD**: a spread between these passes may be a change of levels.']
      : []),
  ]
}

/**
 * The Node bench's environment that draws `groups` (`bench/dawn/runs/benchQuality.ts`): the level
 * most groups are at as the preset (`BENCH_QUALITY`, the coarsest among equals), each other group
 * over it (`BENCH_QUALITY_GROUPS`, none where every group is at the preset's). Every group then
 * draws the browser's level whatever the benchmark finds in Node, and a group at the preset's level
 * keeps what the page set of its settings: a group set over the preset writes all of its own.
 */
export function benchEnvironment(groups: Readonly<Record<string, string>>) {
  const counts = new Map<string, number>()
  for (const level of Object.values(groups)) countBy(counts, level, 1)
  const preset = QUALITY_PRESETS.reduce((best, level) =>
    (counts.get(level) ?? 0) > (counts.get(best) ?? 0) ? level : best,
  )
  const over = Object.entries(groups).filter(([, level]) => level !== preset)
  const asked = `BENCH_QUALITY=${preset}`
  return over.length
    ? `${asked} BENCH_QUALITY_GROUPS='${JSON.stringify(Object.fromEntries(over))}'`
    : asked
}

/** The levels a play ran at, every read of it set by set (`levelSets`), each with the Node bench's
 *  environment that draws them (`bench`, `null` where they are unread or changed while playing). */
export function playLevels(reads: readonly Read[]) {
  const sets = levelSets(
    reads.map((read) => ({ name: readName(read, true), quality: read.quality })),
  )
  return sets.map((set) => {
    const groups = set.changed ? null : (set.at.end.quality?.groups ?? null)
    return { ...set, bench: groups && benchEnvironment(groups) }
  })
}

/** A play's lines of its levels: each set's reads and quality, then the Node bench's environment
 *  that draws them, ready to paste before its command. */
export function playLevelLines(sets: ReturnType<typeof playLevels>) {
  if (!sets.length) return ['No path was read.']
  const head =
    "Each set's line, pasted before `node bench/dawn/run.ts …`, draws its levels in the Node " +
    "bench; the resolution there is the bench's own (`--scale`, `--display`)."
  return [
    head,
    ...sets.flatMap((set) => [
      '',
      setWords(set),
      '',
      set.bench ? `    ${set.bench}` : 'No line: its levels are unread or changed while playing.',
    ]),
  ]
}
