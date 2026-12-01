/**
 * GLASS (#1604): the hard chart of glass and transparency. A bright gallery under a sun, its floor
 * white so a coloured shadow reads, its back wall white striped with black bars, three black rails
 * across them and a band of saturated squares low down, so that whatever is seen through glass is
 * read against a pattern known by eye. Ten bays stand along the wall, left to right:
 *
 * 1. The stack: panes one behind another, clear and coloured, blended and transmissive, each
 *    adding its tint in its order from either side; their edges step aside to count the layers.
 *    The load deepens it: the most layers over one pixel, past what a pixel's list keeps.
 * 2. Surfaces that cross: three coloured planes through one another, and blended spheres swinging
 *    through each other and through a pane. Their order changes inside each surface, which no
 *    order of whole objects gives: only an order kept for each pixel draws it right.
 * 3. Frosted glass: six panes whose roughness climbs, over bars on a board that leans away behind
 *    them. The blur grows with the roughness and with the distance to what lies behind.
 * 4. Thick and thin: a solid ball, which turns the bars and their red and blue rails over; a hollow
 *    bubble, which does not; a thick slab, which shifts them; a thin sheet, which leaves them.
 * 5. One inside another: a tumbler holding a red liquid, a coloured ball inside a ball, a bottle
 *    with a red block inside, each seen through two surfaces and tinted by both.
 * 6. Coloured shadows: upright coloured panes, blended and transmissive in turn, each of the four
 *    hues in both, and bottles before them on the white floor in the sun: each shadow takes its
 *    glass's colour.
 * 7. Three kinds of see-through in one orange: blended by its opacity, transmissive, and cut out by
 *    a picture's alpha where a page makes the picture, by the holes of a lattice otherwise.
 * 8. What moves: a pane sliding before bars a centimetre apart, a glass ball rolling, panes turning
 *    on their axes till they are seen edge on.
 * 9. Glass and mirrors: a mirror on the wall behind a ball, a pane and a bottle of glass, and one
 *    standing aside turned toward them; seen faced, the glass and its image in the mirror, then
 *    from the bay's left along the wall, the mirror at a grazing angle.
 * 10. Glow behind glass: emissive bars half covered by a blended, a transmissive and a frosted pane,
 *    their glow passing tinted and blooming; a bright lamp in a glass globe behind a clear pane.
 *
 * The fog of a single alcove is left out: the engine's height fog fills the whole world, and the
 * fog's volumes need its volume switched on for the world, no corner of a few lines.
 *
 * The load, from 1 to 24, opening at 4, multiplies the panes of the stack (two, then three more a
 * step: 14 at the opening, 74 at the most), the crossing spheres (three a step) and the bottles of
 * the shadows' bay (two a step).
 *
 * One setting is written: the order kept for each pixel (`sortedTranslucentPixels`), a project
 * switch no quality preset writes, off by default; without it the crossing surfaces are blended in
 * the order of whole objects, and the bay that tests their order would show nothing but that.
 *
 * The stations: the whole gallery; square through the stack, the most layers over one pixel; close
 * on the crossing planes, at a slant; close on the frosted panes; a cut to above the coloured
 * shadows, gliding on from them; behind the sliding pane, the fine bars through it and the ball
 * rolling the whole of its way below it; the mirror bay faced, the glass and its image in the
 * wall's mirror; then from its left, along the wall, at a grazing angle to the mirror.
 */
import { hardChart, type Station } from './hard.ts'
import { glassStackBayX, glassStackGallery, type GlassStackPart } from './glassStackGallery.ts'
import {
  glassStackCrossing,
  glassStackFrosted,
  glassStackStack,
  glassStackThick,
} from './glassStackLayers.ts'
import { GLASS_STACK_MIRROR_Z, glassStackGlow, glassStackMirrors } from './glassStackLight.ts'
import { glassStackKinds, glassStackMoving } from './glassStackMotion.ts'
import { glassStackNested, glassStackShadows } from './glassStackVessels.ts'

const X = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(glassStackBayX)

/** The tour's stations, in the order the head names them. */
export const GLASS_STACK_STATIONS: readonly Station[] = [
  { eye: [0, 7, 30], target: [0, 1.2, -2], fov: 45 },
  { eye: [X[0]!, 1.25, 5.5], target: [X[0]!, 1.25, -3], fov: 30 },
  { eye: [X[1]! - 2.4, 2.1, 2.6], target: [X[1]!, 1.15, 0], fov: 40 },
  // The frosted panes are left on a cut: the camera is above the coloured shadows at once.
  { eye: [X[2]!, 1.0, 3.6], target: [X[2]!, 0.8, 0], fov: 45, glide: 0 },
  { eye: [X[5]!, 8, 4.5], target: [X[5]!, 0, 0.8], fov: 40 },
  // Back and up from the sliding pane, so that the ball's whole roll, 3.5 m along the floor before
  // it, stays in the frame under the pane, which holds its middle.
  { eye: [X[7]! - 0.5, 1.6, 5.5], target: [X[7]! - 0.5, 0.62, 0], fov: 45 },
  // The mirror bay faced, 24° from the mirror's normal: the ball, the pane and the bottle seen
  // directly and each in the wall's mirror behind them.
  { eye: [X[8]! - 2, 1.5, 3.8], target: [X[8]! + 0.3, 1.1, -1.5], fov: 42 },
  // Then close to the wall on the bay's left, aimed along it at the mirror: 75.5° from its normal.
  // The eye stands 2.3 m up, so that the glides to it and on from it pass over bay 8's turning
  // panes, the top one sweeping up to 1.9 m, half a metre clear.
  { eye: [X[8]! - 2.6, 2.3, -1.8], target: [X[8]! + 1.6, 1.15, GLASS_STACK_MIRROR_Z], fov: 42 },
]

export const glassStack = hardChart({
  id: 'glass-stack',
  title: 'Glass: panes, bottles and what lies behind',
  shows:
    'A sunlit gallery of glass before a striped wall: stacked and crossing panes, frosted, thick and nested glass, coloured shadows, mirrors and glow. The load deepens the stack and adds spheres and bottles.',
  right:
    'Each glass tints, bends and blurs the stripes behind it as its kind says, in the right order at every pixel. Coloured glass casts a coloured shadow, and glow passes tinted and blooms.',
  stations: GLASS_STACK_STATIONS,
  load: [1, 24, 4],
  build(world, engine) {
    world.orderIndependentTranslucency = { sortedTranslucentPixels: true }
    const kit = { engine, world }
    const { sun } = glassStackGallery(kit)
    const builders = [
      glassStackStack,
      glassStackCrossing,
      glassStackFrosted,
      glassStackThick,
      glassStackNested,
      glassStackShadows,
      glassStackKinds,
      glassStackMoving,
    ]
    const parts: GlassStackPart[] = builders.map((bay, k) => bay(kit, X[k]!))
    glassStackMirrors(kit, X[8]!)
    const { lamp } = glassStackGlow(kit, X[9]!)
    return {
      lights: [sun, lamp],
      lay: (load) => parts.forEach((part) => part.lay?.(load)),
      animate: (time) => parts.forEach((part) => part.animate?.(time)),
    }
  },
})
