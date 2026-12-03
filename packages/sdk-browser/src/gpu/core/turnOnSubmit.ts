import { commitOnSubmit } from './frameRetire.ts'

/** A history in two turns: the turn that holds its last image and the image it was written in. */
type Turned<T extends number> = { turn: T; lastFrame: number }

/** What a state's commit writes, set by each image before its encoder is submitted. */
type Pending<T extends number> = { turn: T; image: number; readonly commit: () => void }

/** The commit of each state (`turnOnSubmit`), made at its first image: no closure an image. */
const pendings = new WeakMap<Turned<number>, Pending<number>>()

/**
 * The history `encoder` writes is `state`'s last once that encoder is submitted (`commitOnSubmit`),
 * in turn `turn`, written in image `image`; never where it is dropped. One commit a state, its
 * values those of the image encoded last: the images of a view are submitted in order.
 */
export function turnOnSubmit<T extends number>(
  encoder: GPUCommandEncoder,
  state: Turned<T>,
  turn: T,
  image: number,
) {
  let pending = pendings.get(state) as Pending<T> | undefined
  if (!pending) {
    const made: Pending<T> = {
      turn,
      image,
      commit: () => {
        state.turn = made.turn
        state.lastFrame = made.image
      },
    }
    pendings.set(state, (pending = made))
  }
  pending.turn = turn
  pending.image = image
  commitOnSubmit(encoder, pending.commit)
}
