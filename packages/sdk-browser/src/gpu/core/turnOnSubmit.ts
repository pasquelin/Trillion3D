import { commitEncoderOnSubmit } from './frameRetire.ts'

/** A history in two turns: the turn that holds its last image and the image it was written in. */
type Turned<T extends number> = { turn: T; lastFrame: number }

/** What an encoder's submit writes into a state: the turn and the image it wrote. */
type Written<T extends number> = { turn: T; image: number }

/** Each state's commit and what each encoder wrote of it, made at its first image: no closure an
 *  image, and the values of the encoder submitted whatever order the images are submitted in. */
type Commits<T extends number> = {
  readonly byEncoder: WeakMap<GPUCommandEncoder, Written<T>>
  readonly commit: (encoder: GPUCommandEncoder) => void
}
const commits = new WeakMap<Turned<number>, Commits<number>>()

/** `state`'s commit: the turn and the image the submitted encoder wrote. */
function commitsOf<T extends number>(state: Turned<T>) {
  let made = commits.get(state) as Commits<T> | undefined
  if (made) return made
  const byEncoder = new WeakMap<GPUCommandEncoder, Written<T>>()
  made = {
    byEncoder,
    commit(encoder) {
      const written = byEncoder.get(encoder)
      if (!written) return
      state.turn = written.turn
      state.lastFrame = written.image
    },
  }
  commits.set(state, made)
  return made
}

/**
 * The history `encoder` writes is `state`'s last once that encoder is submitted (`commitEncoderOnSubmit`),
 * in turn `turn`, written in image `image`; never where it is dropped. One commit a state, the
 * values of each encoder its own.
 */
export function turnOnSubmit<T extends number>(
  encoder: GPUCommandEncoder,
  state: Turned<T>,
  turn: T,
  image: number,
) {
  const { byEncoder, commit } = commitsOf(state)
  byEncoder.set(encoder, { turn, image })
  commitEncoderOnSubmit(encoder, commit)
}
