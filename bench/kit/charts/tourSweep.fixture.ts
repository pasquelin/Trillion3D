// The sweep of what moves in a hard chart's world (`sweptBoxes`): each shape's box image after image
// as the world's clock runs on, a moving one's whole sweep and each step of it.
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { ChartWorld } from './chart.ts'
import { STEP_MS } from './charts.fixture.ts'
import {
  carried,
  where,
  type Box,
  type Corner,
  type Matrix,
  type Node,
  type Shape,
} from './tourSolids.fixture.ts'

/** A shape of the world over a sweep of its clock (`sweptBoxes`): its name and first place in
 *  words, the box it fills over the whole sweep, whether it moved, and — while it moves — the box
 *  it fills from each image to the next. */
export interface Swept extends Box {
  readonly name: string
  moves: boolean
  readonly steps: Box[]
}

/** Whether the sixteen numbers of `now` differ from `was`, which takes them. */
function moved(was: Float64Array, now: ArrayLike<number>) {
  let differs = false
  for (let i = 0; i < 16; i++)
    if (was[i] !== now[i]) {
      differs = true
      was[i] = now[i]!
    }
  return differs
}

/**
 * Every shape of `world` — each mesh, each copy of an instanced one — as its clock runs `seconds`
 * on, image after image (`Swept`): a still one's box once, a moving one's whole sweep and each
 * step of it. Read where a test must hold whatever instant meets it: the world's clock and a
 * tour's are not coupled (a speed, a pause), so every phase of a motion meets every place of the
 * eye. The sweep is longer than a motion takes to come round where it must hold all of it. Each
 * shape's own box is read once, at the first image: a rigid motion alone is swept — a shape whose
 * vertices are rewritten in place is not seen moving (none of the hard charts does so).
 */
export function sweptBoxes(world: ChartWorld, seconds: number): Swept[] {
  const frames = Math.ceil((seconds * 1000) / STEP_MS)
  const locals = new Map<Shape, [number[], number[]]>()
  const local = (shape: Shape) => {
    let box = locals.get(shape)
    if (!box) {
      const { min, max } = shape.computeBoundingBox()
      locals.set(shape, (box = [min.toArray(), max.toArray()]))
    }
    return box
  }
  type Entry = {
    node: Node
    copy: number
    local: [number[], number[]]
    was: Float64Array
    swept: Swept
    last: Box
  }
  const entries: Entry[] = []
  const matrix = math.matrix4(),
    copied = math.matrix4()
  const pose = (node: Node, copy: number) => {
    const shaped = node as unknown as {
      matrixWorld: Matrix
      getMatrixAt(k: number, target: Matrix): Matrix
    }
    if (copy < 0) return shaped.matrixWorld.elements
    return matrix.copy(shaped.matrixWorld).multiply(shaped.getMatrixAt(copy, copied)).elements
  }
  const frame = () => {
    world.render()
    world.scene.updateMatrixWorld(true)
  }
  frame()
  world.scene.traverse((node: Node) => {
    const shaped = node as unknown as {
      geometry?: Shape
      count?: number
      getMatrixAt?: unknown
      name?: string
    }
    if (!shaped.geometry?.computeBoundingBox) return
    const copies = shaped.getMatrixAt ? (shaped.count ?? 0) : 0
    for (let copy = shaped.getMatrixAt ? 0 : -1; copy < copies; copy++) {
      const now = pose(node, copy)
      const box = carried(...local(shaped.geometry), now)
      const name = `${shaped.name || 'mesh'}${copy < 0 ? '' : `, copy ${copy}`} at ${where(now)}`
      entries.push({
        node,
        copy,
        local: local(shaped.geometry),
        was: Float64Array.from(now),
        swept: { name, min: [...box.min], max: [...box.max], moves: false, steps: [] },
        last: box,
      })
    }
  })
  for (let k = 1; k <= frames; k++) {
    frame()
    for (const entry of entries) {
      const now = pose(entry.node, entry.copy)
      if (!moved(entry.was, now)) continue
      const box = carried(...entry.local, now)
      const { swept, last } = entry
      swept.moves = true
      const min: Corner = [0, 0, 0],
        max: Corner = [0, 0, 0]
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(last.min[a]!, box.min[a]!)
        max[a] = Math.max(last.max[a]!, box.max[a]!)
        swept.min[a] = Math.min(swept.min[a]!, min[a]!)
        swept.max[a] = Math.max(swept.max[a]!, max[a]!)
      }
      swept.steps.push({ min, max })
      entry.last = box
    }
  }
  return entries.map(({ swept }) => swept)
}
