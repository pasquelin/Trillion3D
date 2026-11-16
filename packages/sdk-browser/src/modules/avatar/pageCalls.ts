/** Where a controller of what the player drives tells what a page's callback threw — its `drive`,
 *  a vehicle's, `onLand`, `onJump` —: the world's `diagnostic.error`, which `world.controls` hands
 *  it (`AvatarHands.bind`), never the end of the step, the release or the dispose that called it. */
export type Report = (error: unknown) => void

/** A controller made alone throws what the page's callback threw on. */
export const rethrow: Report = (error) => {
  throw error
}
