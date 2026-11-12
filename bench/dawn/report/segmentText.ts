// A segment's detail in a bench report: its frame, its doubts, its passes, its hitches and commands.
import type { BenchReport } from './merge.ts'
import { heldCell, heldEmpty, heldOf, mib, ms, percent, programsOf } from './reportText.ts'
import { table } from '../../core/table.ts'
import { keptRows, misreadOf } from './bottlenecks.ts'
import { countBy } from '../../../packages/math/src/sequence/counts.ts'

type Segment = BenchReport['segments'][number]

/** The labels shown at most of a segment's programs asked. */
const PROGRAMS_SHOWN = 40

/** The programs a play asked, each label once with how many times (`×n`), in the order first
 *  asked: `none` without, `not recorded` for a play of a run file older than them, the labels past
 *  `PROGRAMS_SHOWN` counted. */
function programsText(labels: readonly string[] | undefined) {
  if (!labels) return 'not recorded'
  if (!labels.length) return 'none'
  const counts = new Map<string, number>()
  for (const label of labels) countBy(counts, label, 1)
  const named = [...counts].map(([label, n]) => (n > 1 ? `${label} ×${n}` : label))
  const more = named.length - PROGRAMS_SHOWN
  return `${labels.length}: ${named.slice(0, PROGRAMS_SHOWN).join(', ')}${more > 0 ? `, and ${more} more` : ''}`
}

/** The passes the middle play's union left out (`droppedPasses`), each by label and why, with the
 *  frames it missed; none for a report older than them. */
function droppedText(segment: Segment) {
  const dropped = segment.dropped ?? []
  if (!dropped.length) return 'No pass left out of the frame time.'
  const why = (reason: string) =>
    reason === 'no-work' ? 'encoded nothing' : 'encoded work, no timestamp of its frame'
  return (
    'Passes left out of the frame time (the union):\n' +
    dropped
      .map(({ label, reason, frames }) => `- "${label}": ${why(reason)}, ${frames} frames`)
      .join('\n')
  )
}

/** One measured segment's GPU by pass on the bench's timer, the engine's own stages, and its
 *  commands per frame. */
export function segmentDetail(segment: Segment) {
  const { passes, benchPasses, counts, passTotals } = segment
  return [
    `### ${segment.name}`,
    '',
    heldEmpty(segment)
      ? `HELD EMPTY, its times not to be read: ${heldOf(segment).map(heldCell).join(' · ')} frames held, per play.`
      : 'Held empty: none.',
    '',
    `Programs asked (first play): ${programsText(programsOf(segment)[0])}.`,
    '',
    `TAA textures: ${
      Object.entries(segment.taaFormats)
        .map(([label, format]) => `${label.replace('Trillion3D TAA ', '')} ${format}`)
        .join(' · ') || 'none made'
    }.`,
    '',
    `GPU by kind of pass: compute shaders ${ms(segment.computeMs?.median)} ms · drawing ${ms(segment.renderMs?.median)} ms.`,
    '',
    segment.frame
      ? `Frame over all ${segment.frame.n} timed frames: mean ${ms(segment.frame.mean)} · median ${ms(segment.frame.median)} · p95 ${ms(segment.frame.p95)} · min ${ms(segment.frame.min)} · max ${ms(segment.frame.max)} · middle half ${ms(segment.frame.iqr)} · std ${ms(segment.frame.std)} ms. GPU idle between passes ${ms(segment.idleMs?.median)} ms.`
      : '',
    '',
    segment.doubts.length
      ? 'TIMER DOUBTFUL:\n' + segment.doubts.map((doubt) => `- ${doubt}`).join('\n')
      : 'Timers coherent: no pass reads zero or lost, the passes add up to the frame, the engine agrees.',
    '',
    droppedText(segment),
    '',
    'Booked: the time the bench books to a pass — its span less what passes encoded before it already covered, so a stretch two passes share goes to the one encoded first; the booked times add up to the frame (totals below the table). Own span: its begin to its end by its own timestamps, whatever ran beside it. Shared: the part of its own span other passes ran in; overlapped by: those passes, with the time each shared (means per frame). Misread: its booked time is not its own (`span ≠ booked`, `shared`: more than 20 %). Ranked by own span.',
    '',
    table(
      [
        'pass (bench timer, every pass)',
        'kind',
        'stage',
        'booked mean ms',
        'booked median ms',
        'booked p95 ms',
        'booked max ms',
        'booked share',
        'wait before ms',
        'own span median ms',
        'own span mean ms',
        'shared mean ms',
        'overlapped by (mean ms)',
        'misread',
        'timer',
      ],
      keptRows(
        benchPasses.filter((pass) => pass.median >= 0.01 || pass.p95 >= 0.05 || pass.doubtful),
        benchPasses.filter((pass) => pass.spanMeanMs >= 0.01),
        40,
        (pass) => pass.spanMeanMs,
      ).map((pass) => [
        pass.name,
        pass.kind,
        pass.stage,
        ms(pass.mean, 3),
        ms(pass.median, 3),
        ms(pass.p95, 3),
        ms(pass.max, 3),
        percent(pass.share),
        ms(pass.waitMs, 3),
        ms(pass.spanMs, 3),
        ms(pass.spanMeanMs, 3),
        ms(pass.sharedMs, 3),
        // A run file older than own spans names no overlap.
        (pass.overlaps ?? []).map((other) => `${other.name} ${ms(other.ms)}`).join(' · ') || '—',
        misreadOf(pass) || '—',
        pass.lost
          ? `LOST ${pass.lost}`
          : pass.unknown
            ? `unknown ${pass.unknown}`
            : pass.empty
              ? `empty ${pass.empty}`
              : 'ok',
      ]),
    ),
    '',
    passTotals
      ? `Passes against the frame, median per frame: frame GPU ${ms(passTotals.frameMs, 3)} ms · booked times added ${ms(passTotals.bookedMs, 3)} ms (frame less booked ${ms(passTotals.unbookedMs, 3)}: a pass encoded late ran in an idle left before an earlier end, booked to none) · own spans added ${ms(passTotals.spanMs, 3)} ms (own spans less frame ${ms(passTotals.overlapMs, 3)}: passes running beside one another).`
      : '',
    '',
    `Engine timer by stage (${passes.samples} sampled images): ` +
      passes.stages.map((stage) => `${stage.stage} ${ms(stage.median)}`).join(' · '),
    '',
    ...(segment.hitches.length
      ? [
          table(
            [
              'hitch (first play)',
              'frame ms',
              'CPU ms',
              'GPU ms',
              'pipelines made',
              'buffers made',
              'textures made',
              'uploaded',
            ],
            segment.hitches
              .slice(0, 12)
              .map((h) => [
                `frame ${h.frame}`,
                ms(h.wallMs),
                ms(h.cpuMs),
                ms(h.gpuMs),
                h.pipelinesMade,
                `${h.buffersMade} (${mib(h.bufferBytesMade, 2)} MiB)`,
                h.texturesMade,
                `${mib(h.writtenBytes, 2)} MiB`,
              ]),
          ),
          '',
        ]
      : []),
    'Commands per frame: ' +
      Object.entries(counts)
        .map(([key, value]) =>
          key.endsWith('Bytes') ? `${key} ${mib(value, 3)} MiB` : `${key} ${value}`,
        )
        .join(' · '),
    '',
  ]
}
