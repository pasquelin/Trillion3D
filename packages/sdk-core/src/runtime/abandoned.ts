/**
 * THE REASONS A SIGNAL IS ABORTED WITH when what owns it lets it go, each made once, as this module
 * loads. An `abort()` given none makes a `DOMException` at each call, and an error made holds the
 * frames of the stack it was made on — their functions and receivers, a world's dispose and every
 * closure it ran — for as long as anything keeps the signal it aborted: a kept signal would keep a
 * disposed world. These hold the frames of a module's load alone.
 */

/** What its owner let go: a read, a wait, a hold no one asks any more. */
export const ABANDONED = new DOMException('Abandoned: its owner let it go', 'AbortError')

/** What a closed session was reading or waiting for. */
export const SESSION_CLOSED_REASON = new DOMException('The session closed', 'AbortError')

/** What a page streamer refuses its requests with once it is let go or cancels them. */
export const PAGE_REQUEST_CANCELLED = new DOMException('Page request cancelled', 'AbortError')
