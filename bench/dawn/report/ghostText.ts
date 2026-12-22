// The ghost section of a bench report (#1598): what the live image keeps of what moved, per path —
// its frames' error against the reference of the same instant, the error inside what each window
// uncovered over the frames after it, the still views' flicker —, the thresholds, the pictures
// kept, and the floor two plays of one path stand on.
import { table } from '../../core/table.ts'
import type { AaNumber } from './ghostJudge.ts'
import type { GhostBlock } from './ghostRun.ts'
import { spread } from './summary.ts'

const digits = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(4)

/** The plays' values of a number, `a · b · c`. */
const plays = (values: readonly (number | null | undefined)[]) => values.map(digits).join(' · ')

/** The median of the plays' values that exist, `null` for none. */
const middle = (values: readonly (number | null | undefined)[]) =>
  spread(values.filter((value): value is number => typeof value === 'number'))?.median ?? null

/** What the run was held to, and whether its plays reached one world. */
function heldTo(block: GhostBlock) {
  const { reference, poses, voids = [] } = block
  return [
    reference
      ? `Held to the references of \`${reference.dir}\` (commit ${reference.commit.slice(0, 10)}, ${reference.samples} samples a pixel, quality ${reference.quality ?? 'the page’s'}): the same instant, the world standing, no history of the image.`
      : 'Two live plays held to each other (A/A), no reference.',
    poses.length
      ? `**The plays did not reach one world** at ${poses.length} captures: ${poses.slice(0, 6).join('; ')}`
      : 'The plays reached the same world at every capture (poses digest).',
    ...(voids.length
      ? [
          `**${voids.length} captures void**, left out, and no threshold held: ${voids.slice(0, 6).join('; ')}`,
        ]
      : []),
    '',
  ]
}

/** The thresholds the run was held to: set, held, failed, lowered. */
function thresholdLines(block: GhostBlock) {
  const held = block.thresholds
  if (!held) return []
  const { file, set, tightened, failures } = held
  const said = set
    ? `Thresholds set from this run (the path had none): \`${file}\`.`
    : failures.length
      ? `**${failures.length} thresholds passed** (\`${file}\`):`
      : `Thresholds held (\`${file}\`)${tightened ? ', lowered to this run' : ''}.`
  return [said, ...failures.map((failure) => `- ${failure}`), '']
}

/** A path's frames, windows and kept pictures. */
function pathLines({ segment, plays: judged, kept }: GhostBlock['paths'][number]) {
  const frames = judged[0]?.frames.map(({ frame }) => frame) ?? []
  const at = (k: number) => judged.map(({ frames: own }) => own[k]?.error)
  const windows = (key: 'mean' | 'worst', offset: number) =>
    digits(middle(judged.map(({ windows: own }) => own[key][offset])))
  return [
    `### ${segment}`,
    '',
    table(
      ['frame', 'mean (plays)', 'p95 (median)', 'worst (median)', 'in mask (median)'],
      frames.map((frame, k) => [
        String(frame),
        plays(at(k).map((error) => error?.mean)),
        digits(middle(at(k).map((error) => error?.p95))),
        digits(middle(at(k).map((error) => error?.worst))),
        digits(middle(at(k).map((error) => error?.inMask))),
      ]),
    ),
    '',
    `Windows (${judged[0]?.windows.windows.length ?? 0} in the first play), the error inside what each uncovered, frame by frame from its first:`,
    '',
    table(
      ['', ...Array.from({ length: 8 }, (_, offset) => `+${offset}`)],
      (['mean', 'worst'] as const).map((key) => [
        key,
        ...Array.from({ length: 8 }, (_, offset) => windows(key, offset)),
      ]),
    ),
    '',
    ...(kept.length
      ? ['Worst frames kept (first play):', ...kept.map((file) => `- ${file}`), '']
      : []),
  ]
}

/** The captures of the A/A floor listed, the worst first. */
const AA_ROWS = 8

/** Where a number of the floor is at its largest: its capture and its play. */
const at = ({ shot, play }: AaNumber) => `\`${shot}\`, play ${play}`

/** The A/A floor: what the plays past the first differ from the first by over every capture — how
 *  many, how many pixels, and the size of it, the image error's mean and 95th percentile, each its
 *  mean over the captures and its largest, named —; then the captures that differ most. */
function floorLines({ floor, aa }: GhostBlock) {
  if (!floor) return ['A/A floor: one play, none read (`--repeat 2` or `--ghost-aa`).', '']
  const { captures, differing, pixels, mean, p95 } = floor
  const worst = aa
    .flatMap(({ shot, differing: held, mean: means, p95: highs }) =>
      held.map((count, k) => ({ shot, play: k + 2, count, mean: means[k], p95: highs[k] })),
    )
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.mean - a.mean)
    .slice(0, AA_ROWS)
  return [
    `A/A floor: ${differing} of ${captures} captures differ from the first play’s (0 expected), ${pixels} pixels at most. Their image error, the floor every other number stands on: mean ${digits(mean.mean)} over the captures, ${digits(mean.worst)} at most (${at(mean)}); 95th percentile ${digits(p95.mean)} over them, ${digits(p95.worst)} at most (${at(p95)}).`,
    '',
    ...(worst.length
      ? [
          table(
            ['capture', 'play', 'pixels', 'mean', 'p95'],
            worst.map((row) => [
              row.shot,
              String(row.play),
              String(row.count),
              digits(row.mean),
              digits(row.p95),
            ]),
          ),
          '',
        ]
      : []),
  ]
}

/** The Markdown lines of a run's ghost block; none for a run that is no ghost run. */
export function ghostSection(block: GhostBlock | null | undefined) {
  if (!block) return []
  return [
    '## Ghost',
    '',
    ...heldTo(block),
    ...thresholdLines(block),
    table(
      ['number', 'plays', 'median', 'spread'],
      Object.entries(block.numbers).map(([name, number]) => [
        name,
        plays(number.plays),
        digits(number.median),
        digits(number.spread),
      ]),
    ),
    '',
    ...block.paths.flatMap(pathLines),
    ...(block.stills.length
      ? [
          '### Still views',
          '',
          table(
            ['segment', 'frames', 'over 3 (plays)', 'over 10', 'over 25'],
            block.stills.map(({ segment, plays: shares }) => [
              segment,
              String(shares[0]?.frames ?? 0),
              plays(shares.map(({ over3 }) => over3)),
              plays(shares.map(({ over10 }) => over10)),
              plays(shares.map(({ over25 }) => over25)),
            ]),
          ),
          '',
        ]
      : []),
    ...floorLines(block),
    'How to read: each error is the LDR-FLIP of a pixel of the live image against the reference of the same instant, 0 identical to 1. A frame’s mean, 95th percentile and worst pixel; over the path, `frame.<number>.<mean|p95|worst>` spreads each over the frames. `in mask`: the mean error inside what the frame uncovered since the one before (the references’ depths, a window’s first frame); `window.<mean|worst>.<k>`: that error k frames later, over the windows — what the image still remembers of what moved. `still.overN`: the share of pixels of a still view whose second difference over three frames passes N levels of 255 — flicker. The spread is the most the plays differ by; the A/A floor is what two plays of one path differ by — each capture of a play past the first held to the first play’s, its pixels and its image error read as a live image’s against its reference: an error under the floor is no measure.',
    '',
  ]
}
