import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { TileSchedule } from './tileSchedule.ts'
import { placedOf, type Model, type Placed } from './tilePlace.ts'
import { compiledModel, cooked, modelStreamer, sharedShapes } from './tiles.fixture.ts'

/** The bodies and cooked objects of a session (`sharedShapes`), the calls of their `hold`
 *  counted, and a model at the origin. */
export function session() {
  const { bodies } = modelStreamer()
  const shapes = sharedShapes(new CommandWriter(), bodies)
  const calls = { hold: 0 }
  const hold = shapes.hold.bind(shapes)
  shapes.hold = (...args) => (calls.hold++, hold(...args))
  const model = compiledModel()
  model.updateMatrixWorld(true)
  return { bodies, shapes, calls, model }
}

/** A schedule over the placements of `file`'s tiles in a model at the origin, the bodies the
 *  models declare and the resident tiles stand-ins: the schedule, the opening, the tiles, the
 *  calls of `hold` and the placements built and removed, and `remove`, which takes one out for
 *  good; `holds` throws on its `throwAt`-th call, and holds the nodes `declaredHolds` names. */
export function scheduled(
  file: ReturnType<typeof cooked>,
  declaredHolds = (_node: number) => false,
) {
  const { bodies, shapes, calls: held, model } = session()
  const calls = Object.assign(held, { built: [] as Placed[], removed: 0, throwAt: 0 })
  const opening = { placed: placedOf(model, file as never, shapes) }
  const tiles = new Set(opening.placed.map((p) => p.shape))
  const holds = (_model: Model, node: number) => {
    if (--calls.throwAt === 0) throw new Error('refused')
    return declaredHolds(node)
  }
  const remove = (p: Placed) => {
    calls.removed++
    p.out = true
    shapes.letGo(p.shape)
  }
  const schedule = new TileSchedule({
    bodies,
    declared: { holds } as never,
    shapes,
    resident: { evict() {}, remove, build: (p: Placed) => calls.built.push(p) } as never,
    invalidate() {},
    failed() {},
  })
  const want = () => schedule.want(new Map([[model, opening]]), [0, 0, 0], 100)
  want()
  return { schedule, opening, tiles, calls, want, remove, shapes, model }
}
