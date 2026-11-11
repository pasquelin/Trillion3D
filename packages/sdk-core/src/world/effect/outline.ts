import { EffectPass, written } from './chain.ts'
import { Color, type ColorInput } from '../math/color.ts'
import { listen } from '../observed.ts'
import type { Object3D } from '../object/object3d.ts'
import { resolveSetting } from '../../contracts/settingRules.ts'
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

/** `value` as the line's width (`OUTLINE_RULES`), its default where it is none. */
const checkThickness = (value: number | undefined) => resolveSetting(OUTLINE_RULES.thickness, value)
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
  readonly stage = 'after-tone-mapping'
  /** The line's colour; a write (`outline.color.set('#fff')`) shows on the next frame.
   *  @defaultValue [1, 0.3467040563550296, 0.011612245179743885] */
  readonly color: Color
  private chosen: readonly Object3D[]
  private width: number
  constructor(options: OutlineOptions = {}) {
    super()
    this.chosen = checkObjects(options.objects ?? [])
    this.width = checkThickness(options.thickness)
    this.color = new Color(options.color ?? OUTLINE_COLOR)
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
    this.width = checkThickness(written(this.kind, { thickness: value }).thickness)
    this.changed()
  }
  /** No object to outline: the engine passes it by. @defaultValue true */
  override get idle() {
    return !this.chosen.length
  }
}
