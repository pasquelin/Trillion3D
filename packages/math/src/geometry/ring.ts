/** Twice the signed area of the closed ring of 2D points `ring`, the shoelace sum taken in order:
 *  positive for a counter-clockwise ring. */
export function ringArea2(ring: readonly (readonly [number, number])[]) {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i],
      [nx, ny] = ring[(i + 1) % ring.length]
    sum = sum + x * ny - nx * y
  }
  return sum
}
