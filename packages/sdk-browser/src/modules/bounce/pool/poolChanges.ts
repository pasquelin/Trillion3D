/** What the world changed since a pool's last pass: the lights (`restart`), the cache discarded (`discard`, a full update; where the pool
 *  is worked again after a rest it keeps to the image's budget, `budgeted`; where every image is one by a setting, `forced`, it says nothing of the light), what the traces read with no
 *  restart said (`inputs`), and that they settle by themselves, image after image (`settling`): traced again, waited for by no view. */
type WorldChange = {
  restart: boolean
  discard: boolean
  budgeted: boolean
  forced: boolean
  inputs: boolean
  settling: boolean
}
/** What a view changed since its own last pass in a pool: its eye (`moved`), what it frames about its eye (`turned`). */
type ViewChange = { moved: boolean; turned: boolean }
/** A view as a pool's passes know it: what it asks of its next one, and the frame of its last (`poolWaits.ts`), none at zero. */
export type PoolView = ViewChange & { last: number }

const NONE: Readonly<WorldChange> = {
  restart: false,
  discard: false,
  budgeted: false,
  forced: false,
  inputs: false,
  settling: false,
}
const KEYS = Object.keys(NONE) as (keyof WorldChange)[]
const STILL: Readonly<ViewChange> = { moved: false, turned: false }

/**
 * WHAT A POOL'S NEXT PASS IS TOLD (#1598): what the world `asked` since the last pass — the first a full update — and what the view it
 * is encoded for asked, taken whole by the pass that encodes them (`take`), and asked again, each of whom it came from, where the
 * encoder that carried that pass is dropped: it never ran, so no probe was traced since, and the view was not drawn by it.
 * What each encoder took is its own (`flight`): two encoded before the first settles forget nothing of each other's. A record is
 * used again once its encoder settled, so an image makes none.
 */
export function createPoolChanges() {
  const asked: WorldChange = { ...NONE, discard: true }
  const makeFlight = () => {
    const sent = { ...NONE, ...STILL, view: undefined as PoolView | undefined }
    const forget = () => void Object.assign(sent, NONE, STILL, { view: undefined })
    const flight = {
      sent,
      /** The encoder that carried the pass submitted: it keeps what it took. */
      submitted: forget,
      /** The encoder settled, after `submitted` where the queue took it: what a dropped one took is asked again. */
      settled() {
        const { view } = sent
        for (const key of KEYS) asked[key] ||= sent[key]
        if (view) {
          view.moved ||= sent.moved
          view.turned ||= sent.turned
          view.last = 0
        }
        forget()
        free.push(flight)
      },
    }
    return flight
  }
  const free: ReturnType<typeof makeFlight>[] = []
  let current = makeFlight()
  return {
    asked,
    /** The record of the next encoder, before its pass: told once it is submitted, then once it settled. */
    flight: () => (current = free.pop() ?? makeFlight()),
    /** What this pass encodes, for `view` where one is named, taken: asked no more. Valid till its encoder settles. */
    take(view?: PoolView): Readonly<WorldChange & ViewChange> {
      const { sent } = current
      Object.assign(sent, asked)
      Object.assign(asked, NONE)
      sent.view = view
      if (view) {
        sent.moved = view.moved
        sent.turned = view.turned
        view.moved = view.turned = false
      }
      return sent
    },
  }
}
