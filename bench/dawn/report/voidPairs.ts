// The captures taken while a program compiled (#1710): an object that waits for it may be missing
// from the image, so no comparison with such an image says anything. The pair is void, said so and
// left out of every number; the play goes on — `BENCH_LATE_PROGRAMS` photographs that very state.
import { programsText } from '../capture/programWait.ts'

/** An image as its record tells it: the programs compiling as it ended, none for a whole one or a
 *  record older than them. */
export type Compiled = { compiling?: readonly string[] } | null | undefined

/** Why a comparison of `sides` is void, `null` where every one is whole. */
export function voidOf(...sides: Compiled[]) {
  const flying = [...new Set(sides.flatMap((side) => side?.compiling ?? []))]
  return flying.length ? `void: programs compiling ${programsText(flying)}` : null
}

/** A segment's captures, play by play. */
type Captured = {
  name: string
  captures?: readonly (readonly ({ shot: string } & Compiled)[] | undefined)[]
}

/**
 * `segments` without the captures whose comparison is void — in a play, or in the reference
 * `references` holds a moving one to —, taken out of every play; a segment left with none is out.
 * `voids` names each, with why.
 */
export function wholeSegments<Taken extends { shot: string } & Compiled>(
  segments: readonly {
    name: string
    stand?: boolean
    captures: readonly (readonly Taken[] | undefined)[]
  }[],
  references: ReadonlyMap<string, Compiled> | null,
) {
  const voids: string[] = []
  const whole = segments.flatMap((segment) => {
    const out = new Set<string>()
    for (const shot of new Set(segment.captures.flatMap((play) => play ?? []).map((c) => c.shot))) {
      const taken = segment.captures.map((play) => play?.find((capture) => capture.shot === shot))
      const why = voidOf(...taken, segment.stand ? null : references?.get(shot))
      if (!why) continue
      out.add(shot)
      voids.push(`${shot}: ${why}`)
    }
    if (!out.size) return [segment]
    const captures = segment.captures.map((play) => play?.filter(({ shot }) => !out.has(shot)))
    return captures.some((play) => play?.length) ? [{ ...segment, captures }] : []
  })
  return { segments: whole, voids }
}

/** The Markdown lines of the captures of `segments` taken while a program compiled; none where
 *  every image is whole. */
export function voidSection(segments: readonly Captured[]) {
  const lines = segments.flatMap(({ name, captures = [] }) =>
    captures.flatMap((play, at) =>
      (play ?? []).flatMap((capture) => {
        const why = voidOf(capture)
        return why ? [`- ${name}, play ${at + 1}, ${capture.shot}: ${why}`] : []
      }),
    ),
  )
  if (!lines.length) return []
  return [
    '## Captured while programs compiled',
    '',
    'An object waiting for one may be missing from the image: every comparison with it is void.',
    '',
    ...lines,
    '',
  ]
}
