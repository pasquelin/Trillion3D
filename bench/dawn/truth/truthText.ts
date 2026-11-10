// The truth section of a bench report (#1553): per camera, the plays' FLIP against its truth.
import { table } from '../../core/table.ts'
import type { ShotTruth } from './judge.ts'

const digits = (value: number) => value.toFixed(5)

/** The Markdown lines of the truths `segments` were judged against, under `title`; none for a run
 *  given none. A spread of one play is none: `n/a`, never a 0 that would read as stable. */
export function truthSection(
  segments: readonly { name: string; truth?: readonly ShotTruth[] }[],
  title = '## Truth',
) {
  const rows = segments.flatMap(({ name, truth }) => (truth ?? []).map((shot) => ({ name, shot })))
  if (!rows.length) return []
  return [
    title,
    '',
    table(
      [
        'segment',
        'camera',
        'mean FLIP (plays)',
        'median',
        'spread',
        'truth commit',
        'samples',
        'seconds',
        'frames to hold',
      ],
      rows.map(({ name, shot }) => [
        name,
        shot.shot,
        shot.flip.map(digits).join(' · '),
        digits(shot.median),
        shot.spread === null ? 'n/a' : digits(shot.spread),
        shot.commit.slice(0, 10),
        String(shot.samples),
        shot.seconds.toFixed(1),
        String(shot.framesToHold),
      ]),
    ),
    '',
    'Mean LDR-FLIP of each play’s capture against the camera’s truth image, 0 identical to 1; the spread is the most the plays’ means differ, n/a with one play. A camera whose spread passes 0.002 is frozen or replaced.',
    '',
  ]
}
