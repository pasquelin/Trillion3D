// The one word of a load the pool refused for want of a place (`loadPlace.ts`, `refusal`), and who
// reads it: a module of its own, so a reader takes no part of the pool with it.

/** What a load refused for want of a place fails with. */
export const NO_PLACE = 'POOL_FULL'

/** Whether a load failed for want of a place: the pool had none free, or a page it depends on was
 *  not in yet. No failure for good: the page is asked again once room, or that page, comes — the
 *  streaming's next update (`../../residency/queueInstalls.ts`), the cover's own loading for a page
 *  the opening found no place for (`../../../frame/loop/bootstrap.ts`). */
export const forWantOfPlace = (error: unknown) => String(error).includes(NO_PLACE)
