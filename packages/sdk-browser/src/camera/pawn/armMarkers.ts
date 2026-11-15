import { engineGuide, type Guides, type GuideShapeHandle } from '../../modules/guides/guideSet.ts'

/** Unreal's lag markers' colours, linear: the origin green, the lagged origin yellow, the line
 *  between green or, held by the lag's max distance, red (`bDrawDebugLagMarkers`). */
const GREEN = [0, 1, 0] as const,
  YELLOW = [1, 1, 0] as const,
  RED = [1, 0, 0] as const

/** Side of each marker's dot, CSS pixels: Unreal's sphere of 5 cm seen from an arm's length. */
const DOT = 8

/**
 * A spring arm's lag markers drawn through the world's guides (`world.guides`, the engine's one
 * place for lines over a scene), never a box of their own: two dots and the line between, written
 * in place each frame they show, taken out of the guides when they stop: the engine's own, a page's
 * `world.guides.clear()` leaves them.
 */
export function createLagMarkers(guides: () => Guides | null | undefined) {
  const ends = new Float64Array(6),
    dotColours = new Float64Array([...GREEN, ...YELLOW])
  let dots: GuideShapeHandle | null = null,
    line: GuideShapeHandle | null = null
  const hide = () => {
    dots?.remove()
    line?.remove()
    dots = line = null
  }
  return {
    /** Shows the markers at the arm's `origin` and its `lagged` origin, the line red when `held`;
     *  `on` false takes them out. */
    show(on: boolean, origin: ArrayLike<number>, lagged: ArrayLike<number>, held: boolean) {
      if (!on && !dots) return
      const set = on ? guides() : null
      if (!set) return hide()
      ends.set(origin)
      ends.set(lagged, 3)
      if (dots && line) {
        dots.setPositions(ends)
        line.setPositions(ends).setColor(held ? RED : GREEN)
        return
      }
      // The engine's own guides, which a page clearing its guides leaves (`engineGuide`).
      dots = engineGuide(set.points({ positions: ends, colors: dotColours, size: DOT }))
      line = engineGuide(set.lines({ positions: ends, color: held ? RED : GREEN }))
    },
    hide,
  }
}
