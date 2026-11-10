// The truth section of a bench report (#1553): per camera, the plays' FLIP against its truth.
import { table } from '../../core/table.ts'
import type { SegmentTruth } from './judge.ts'

const digits = (value: number) => value.toFixed(5)

/** The Markdown lines of the truths a report was judged against; none for a run given none. */
export function truthSection(report: {
  segments: { name: string; truth?: SegmentTruth | null }[]
}) {
  const rows = report.segments.filter((s): s is typeof s & { truth: SegmentTruth } => !!s.truth)
  if (!rows.length) return []
  return [
    '## Truth',
    '',
    table(
      [
        'segment',
        'mean FLIP (plays)',
        'median',
        'spread',
        'truth commit',
        'samples',
        'seconds',
        'frames to hold',
      ],
      rows.map(({ name, truth }) => [
        name,
        truth.flip.map(digits).join(' · '),
        digits(truth.median),
        digits(truth.spread),
        truth.commit.slice(0, 10),
        String(truth.samples),
        truth.seconds.toFixed(1),
        String(truth.framesToHold),
      ]),
    ),
    '',
    'Mean LDR-FLIP of each play’s capture against the camera’s truth image, 0 identical to 1; the spread is the most the plays’ means differ. A camera whose spread passes 0.002 is frozen or replaced.',
    '',
  ]
}
