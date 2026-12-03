import { stampRecord, type StampKind } from './stampOnSubmit.ts'

/** A history in two turns: the turn that holds its last image and the image it was written in. */
type Turned<T extends number> = { turn: T; lastFrame: number }

/** What an image wrote of a history in two turns: its turn and its image, none written yet (-1). */
type Turn = { turn: number; image: number }

const TURN: StampKind<Turned<number>, Turn> = {
  make: () => ({ turn: 0, image: -1 }),
  clear: (record) => void (record.image = -1),
  apply(state, record) {
    if (record.image < 0) return
    state.turn = record.turn
    state.lastFrame = record.image
  },
}

/**
 * The history `encoder` writes is `state`'s last once that encoder is submitted, in turn `turn`,
 * written in image `image`; never where it is dropped, nor where the history was reset since
 * (`stampRecord`, `resetHistory`). Each encoder's values its own, its record pooled.
 */
export function turnOnSubmit<T extends number>(
  encoder: GPUCommandEncoder,
  state: Turned<T>,
  turn: T,
  image: number,
) {
  const next = stampRecord(encoder, state as Turned<number>, TURN)
  next.turn = turn
  next.image = image
}
