import { ready, type Build, type Fields, type LineOrder } from './fieldLine.ts'

/**
 * WHAT THE DEVICE TAKES NEXT OF A SESSION'S LINE OF RUN-TIME FIELD BUILDS (`runtimeFields.ts`): its order, and the plans asked ahead of it.
 */

/** Whether the view's traces reach a mesh `build` gives its field: its own, or a twin's (`Build.twins`). */
const reached = (order: LineOrder, { root, tree, twins }: Build) =>
  order.reaches(root, tree) || !!twins?.some((twin) => order.reaches(twin.root, twin.tree))

/** The builds of the line the device takes next, `count` at most, in that order: while the first image is not shown, those whose meshes
 *  its view's traces reach first (`LineOrder`), then the others, each in the order asked. */
export function upNext({ line, order }: Fields, count: number) {
  if (!order?.loading()) return line.slice(0, count)
  const [near, far]: Build[][] = [[], []]
  // Weighed no further than `count` builds the view reaches: a long line's tail is not read.
  for (const build of line) {
    if (!reached(order, build)) {
      if (far.length < count) far.push(build)
    } else if (near.push(build) === count) return near
  }
  return near.concat(far).slice(0, count)
}

/** The builds planned ahead of the device: one once the first image is shown — a world of a thousand meshes holds two plans, not a
 *  thousand —; while it is not, as many as the workers have room for (`RuntimeFieldTasks.cpuRoom`), one at least: the first image waits
 *  for the fields of its view, whose plans then run side by side, the device never idle behind one. */
export const plansAhead = ({ order, tasks }: Fields) =>
  order?.loading() ? Math.max(1, tasks.cpuRoom?.() ?? 1) : 1

/** The line's build the device takes next (`upNext`), taken out of the line. */
function takeNext(fields: Fields) {
  const [next] = upNext(fields, 1)
  if (next) fields.line.splice(fields.line.indexOf(next), 1)
  return next
}

/** The next build the device takes: once its program is ready, one the workers measure whole and that has not ended — the device races
 *  it —, else the line's next (`takeNext`). */
export function nextOf(fields: Fields) {
  for (;;) {
    const raced = ready(fields) ? fields.raced.shift() : undefined
    if (!raced?.closed) return raced ?? takeNext(fields)
  }
}
