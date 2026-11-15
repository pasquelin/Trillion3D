import { cross2 } from '../vector/vector.ts'

/** A point of the plane. */
type Point2 = readonly [number, number]

/** The convex hull of `points` in the plane (the monotone chain): its corners in order round it,
 *  counter-clockwise where y goes up, each once; a point inside it or on an edge is left out. The
 *  corners are the points handed in, not copies. */
export function convexHull<Point extends Point2>(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: Point2, a: Point2, b: Point2) =>
    cross2(a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1])
  // One half of the hull, along `list`: its last corner, the next half's first, left out.
  const half = (list: readonly Point[]) => {
    const kept: Point[] = []
    for (const p of list) {
      while (kept.length >= 2 && turn(kept.at(-2)!, kept.at(-1)!, p) <= 0) kept.pop()
      kept.push(p)
    }
    kept.pop()
    return kept
  }
  return [...half(sorted), ...half(sorted.toReversed())]
}
