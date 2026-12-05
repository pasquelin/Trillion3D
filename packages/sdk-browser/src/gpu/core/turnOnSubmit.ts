import { stampFor } from './stampOnSubmit.ts'

/** A history in two turns: the turn that holds its last image and the image it was written in. */
type Turned<T extends number> = { turn: T; lastFrame: number }

/**
 * The history `encoder` writes is `state`'s last once that encoder is submitted, in turn `turn`,
 * written in image `image`; never where it is dropped, nor where the history was reset since
 * (`stampFor`, `resetHistory`). Each encoder's values its own, its record pooled.
 */
export function turnOnSubmit<T extends number>(
  encoder: GPUCommandEncoder,
  state: Turned<T>,
  turn: T,
  image: number,
) {
  const next = stampFor(encoder, state)
  next.set('turn', turn)
  next.set('lastFrame', image)
}
