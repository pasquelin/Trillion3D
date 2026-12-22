// The images of an A/B's two sides held to each other (#1598): both sides play on the deterministic
// mode, their sequences restarted at the scenario's start, so a pair drawn at one phase and one
// residency differs by what the sides change and nothing else. Per image, the pixels apart, those
// apart by more than 3 levels and the worst level, and the two phases; sides drawn at two phases end
// by name (`BENCH_AB_PHASE`), their numbers written first.
import { readFileSync } from 'node:fs'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { firstDiffering } from '../capture/phase.ts'
import { censusMoves, censusText, newRefusals, type Census } from '../ghost/census.ts'
import { voidOf } from './voidPairs.ts'

/** A capture as the pairs read it (`Capture`). */
type Shot = { shot: string; path: string; phase?: string; incomplete?: string }
/** An image as decoded: RGBA8 rows, top first. */
type Rgba = { width: number; height: number; rgba: Uint8Array }

/** How far two images of one size are apart, on their colour channels: the pixels with any channel
 *  apart, those apart by more than 3 levels, the worst level, of how many pixels. */
export function pixelsApart(a: Rgba, b: Rgba) {
  if (a.width !== b.width || a.height !== b.height)
    throw new Error(`BENCH_AB_SIZE: ${a.width}×${a.height} against ${b.width}×${b.height}`)
  let differing = 0,
    over3 = 0,
    worst = 0
  for (let at = 0; at < a.rgba.length; at += 4) {
    let apart = 0
    for (let c = 0; c < 3; c++) apart = Math.max(apart, Math.abs(a.rgba[at + c] - b.rgba[at + c]))
    if (apart > 0) differing++
    if (apart > 3) over3++
    if (apart > worst) worst = apart
  }
  return { differing, over3, worst, pixels: a.width * a.height }
}

/** The images of `a` and `b` of one name, in `a`'s order, each pair apart (`pixelsApart`) with the
 *  two phases and the first index where they differ (`null` the same, or a side that read none),
 *  and why it is void where one may miss an object (`voidOf`). */
export function abPairs(
  a: readonly Shot[],
  b: readonly Shot[],
  read: (path: string) => Rgba = (path) => decodePng(readFileSync(path)),
) {
  const theirs = new Map(b.map((shot) => [shot.shot, shot]))
  return a.flatMap((mine) => {
    const other = theirs.get(mine.shot)
    if (!other) return []
    const phases = mine.phase && other.phase ? firstDiffering(mine.phase, other.phase) : null
    return [
      {
        shot: mine.shot,
        void: voidOf(mine, other),
        ...pixelsApart(read(mine.path), read(other.path)),
        phases: { a: mine.phase ?? '—', b: other.phase ?? '—', differs: phases },
      },
    ]
  })
}

/** The rows of the pairs' table: the image, its pixels apart, over 3 levels, the worst level, A's
 *  phase and B's (`=` where the same); a void pair says why, and no number. */
export const pairRows = (pairs: ReturnType<typeof abPairs>) =>
  pairs.map(({ shot, void: why, differing, over3, worst, pixels, phases }) => [
    shot,
    ...(why
      ? [why, '—', '—']
      : [
          `${differing} (${((100 * differing) / pixels).toFixed(2)} %)`,
          String(over3),
          String(worst),
        ]),
    phases.a,
    phases.differs ? phases.b : '=',
  ])

/** A play as the census check reads it: its segments and what each drew at its end. */
type Drawn = {
  segments: readonly { name: string; census?: Census; refusals?: string[]; incomplete?: string }[]
}

/**
 * What each side drew, segment by segment (`../ghost/census.ts`): the lines a report says — a frame
 * time or an image of an A/B is never read without the scene each side drew — and the segments
 * whose census moved from A to B; one whose last image may miss an object says why and moves
 * nothing (`voidOf`). Two sides that both draw the page's scene draw one census.
 */
export function sideCensus(a: Drawn, b: Drawn) {
  const lines = ['## What each side drew', '']
  const moved: string[] = [],
    refused: string[] = []
  for (const segment of a.segments) {
    const other = b.segments.find(({ name }) => name === segment.name)
    const why = voidOf(segment, other)
    const words =
      !why && segment.census && other?.census ? censusMoves(segment.census, other.census) : []
    lines.push(
      `- ${segment.name}: A ${censusText(segment.census)}; B ${censusText(other?.census)}${why ? ` (${why})` : ''}`,
    )
    // What either side could not draw: no A/B has an anchor to excuse it, and two sides that both
    // miss a mesh compare alike a scene that is not the page's.
    for (const [side, said] of [
      ['A', newRefusals([], segment.refusals ?? [])],
      ['B', newRefusals([], other?.refusals ?? [])],
    ] as const)
      if (said.length) {
        lines.push(`  - ${side} could not draw: ${said.join('; ')}`)
        refused.push(`${segment.name}: ${side} could not draw ${said.join('; ')}`)
      }
    if (words.length) moved.push(`${segment.name}: ${words.join(', ')}`)
  }
  return { lines: [...lines, ''], moved, refused }
}

/** Refuses by name sides one of which could not draw what the other drew (`BENCH_WORLD_REFUSED`),
 *  their report written first. */
export function refuseSideRefusals(refused: readonly string[]) {
  if (refused.length) throw new Error(`BENCH_WORLD_REFUSED: ${refused.slice(0, 4).join('\n')}`)
}

/** Refuses by name sides that drew two scenes (`BENCH_AB_CENSUS`), their report written first. */
export function refuseAbCensus(moved: readonly string[]) {
  if (moved.length)
    throw new Error(
      `BENCH_AB_CENSUS: the two sides drew two scenes in ${moved.length} segments:\n${moved.join('\n')}`,
    )
}

/** Refuses by name sides drawn at two phases, a void pair aside: the count, and the first pair with
 *  its first index. */
export function refuseAbPhases(pairs: ReturnType<typeof abPairs>) {
  const apart = pairs.filter(({ phases, void: why }) => phases.differs && !why)
  if (!apart.length) return
  const [{ shot, phases }] = apart
  const { key, value, other } = phases.differs!
  throw new Error(
    `BENCH_AB_PHASE: ${apart.length} of ${pairs.length} images drawn at two phases; the first, ${shot}: ${key} ${value} on A, ${other} on B`,
  )
}
