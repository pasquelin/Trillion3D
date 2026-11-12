import { definePassStores, EffectPass } from './chain.ts'
import { Color, type ColorInput } from '../math/color.ts'
import { listen } from '../observed.ts'
import type { Object3D } from '../object/object3d.ts'
import { OUTLINE_COLOR, OUTLINE_RULES } from '../../contracts/outlineOptions.ts'

/** What a page may pass to `effect.outline`. */
export interface OutlineOptions {
  /** The objects outlined, each with its subtree; none outlines nothing and costs nothing. */
  objects?: readonly Object3D[]
  /** The line's colour, shown as it is: drawn over the display image, after tone mapping. */
  color?: ColorInput
  /** The line's width outside the silhouette, in CSS pixels. */
  thickness?: number
}

const checkObjects = (value: readonly Object3D[]) => {
  if (!Array.isArray(value)) throw new TypeError('OUTLINE_OBJECTS')
  return Object.freeze([...value])
}

/**
 * A line around the selected objects, as an editor draws its selection: the silhouette each
 * object, with its subtree, shows on screen — the parts hidden behind another surface are not
 * outlined —, widened by `thickness` CSS pixels and laid in `color` over the display image. It
 * follows the objects as they are drawn: a runtime mesh, or a loaded model through any node holding
 * it — that placement alone —, at whatever detail the cut holds. With no object, no pass runs and nothing is allocated.
 */
export class Outline extends EffectPass {
  readonly kind = 'outline'
  /** @internal */ readonly fieldType = 'Outline'
  readonly stage = 'after-tone-mapping'
  /** The line's colour; a write (`outline.color.set('#fff')`) shows on the next frame.
   *  @defaultValue [1, 0.346704056355, 0.0116122451797] */
  readonly color: Color
  private chosen: readonly Object3D[]
  private width: number
  constructor(options: OutlineOptions = {}) {
    super()
    const given = this.checked(options)
    this.chosen = checkObjects(given.objects ?? [])
    this.width = given.thickness ?? OUTLINE_RULES.thickness.default
    this.color = new Color(given.color ?? OUTLINE_COLOR)
    listen(this.color, () => this.changed())
  }
  /** The objects outlined, each with its subtree; a write replaces the list, kept as a copy. */
  get objects(): readonly Object3D[] {
    return this.chosen
  }
  set objects(value: readonly Object3D[]) {
    this.chosen = checkObjects(value)
    this.changed()
  }
  /** The line's width outside the silhouette, in CSS pixels; above 0, up to 32. @defaultValue 2 */
  get thickness() {
    return this.width
  }
  set thickness(value: number) {
    this.put(this.written({ thickness: value }))
  }
  /** Holds the line's width, checked already. */
  private put({ thickness }: { thickness: number }) {
    this.width = thickness
    this.changed()
  }
  // The width's unchecked store (`definePassStores`), its colour held in place: what a bound
  // animation writes.
  static {
    definePassStores(Outline.prototype, ['thickness'], function (this: Outline, f) {
      this.put(f as { thickness: number })
    })
  }
  /** No object to outline: the engine passes it by. @defaultValue true */
  override get idle() {
    return !this.chosen.length
  }
}
