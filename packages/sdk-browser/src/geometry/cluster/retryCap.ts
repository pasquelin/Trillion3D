/** The longest wait a `Retry-After` gets, in ms: the floor of `checked`'s next quick try
 *  (`readBackoff.ts`), carried on its refusal (`retryAfterOf`) for a caller that keeps a read alive
 *  longer — the streamer's waits never end sooner (`../streaming/failures.ts`). Past ten seconds a
 *  quick try is no longer quick: the read's longer waits are its owner's. */
export const RETRY_AFTER_CAP_MS = 10_000
