import { length3 } from '../../../../math/src/vector/vector.ts'
import {
  LIGHT_FLAG,
  LIGHT_KIND,
  LIGHT_KIND_SPAN,
  LIGHT_PAYLOAD_MASK,
  LIGHT_UNDRAWN_SHIFT,
} from '../../../../sdk-core/src/scene/light/contracts.ts'
import { ATMOSPHERE_SLOT } from '../../../../sdk-core/src/scene/core/atmospherePack.ts'
import { LIGHT_FIELD, baseOf } from '../../../../sdk-core/src/scene/light/fields.ts'

/** The kinds of light the path tracer samples, as the shader's `PT_LIGHT_*` name them: the sky and the suns come first, at every point. */
export const PT_LIGHT = { sky: 0, directional: 1, point: 2, spot: 3, rect: 4 } as const

/** Floats of one light's record: seven `vec4f`. */
export const PT_LIGHT_FLOATS = 28

/** The most lights the path tracer picks among at a point (a light's number is kept in a table of this length per thread). */
export const PT_LIGHT_MAXIMUM = 256

/** @internal Where each part of a light's record lies, in floats (the shader's `PtLight`): the place in the eye's frame (`position`) and the kind in the fourth float,
 *  the axis the light shines along (a sun's, the direction toward it; a spot's cone; a rectangle's normal), the colour times the strength and the range,
 *  the tangent (a rectangle's height axis) and the radius (a lamp's source, a sun's disk sine), the sizes (a rectangle's width and height, a spot's
 *  outer cosine and the reciprocal of the gap to the inner; in those two a rectangle's barn doors, the cosine of their angle and their length,
 *  both 0 where they shade nothing, `LIGHT_FIELD.barnDoorCosine`), the shares of its diffuse and specular light, the exponent of a falloff that is not the
 *  inverse square, whether it casts a shadow, the factor on its light once the path has scattered (its indirect lighting factor), whether it casts the clouds' shadows, the factor on its light in a volume
 *  (`fogScattering`) and whether its shadow also shadows a volume (`shadowsFog`). */
export const PT_LIGHT_AT = {
  position: 0,
  kind: 3,
  axis: 4,
  colour: 8,
  range: 11,
  tangent: 12,
  radius: 15,
  width: 16,
  height: 17,
  cosOuter: 18,
  invCone: 19,
  barnDoorCosine: 18,
  barnDoorLength: 19,
  diffuse: 20,
  specular: 21,
  exponent: 22,
  shadow: 23,
  indirect: 24,
  cloudShadow: 25,
  scattering: 26,
  volumeShadow: 27,
} as const

/** The lights of an image as the path tracer reads them: their records, how many there are, how many are at infinity (the sky and the suns
 *  come first), and the box that holds the spheres of influence of the others. */
export interface PathTracingLights {
  readonly data: Float32Array<ArrayBuffer>
  readonly count: number
  readonly infinite: number
  readonly boundMin: readonly [number, number, number]
  readonly boundMax: readonly [number, number, number]
}

/** The light store's table as the path tracer needs it. */
export interface LightTableView {
  readonly packed: Float32Array
  readonly count: number
}

type Vector = [number, number, number]

/** Which light of the air (0 the sun, 1 the second) the light buffer's slot `slot` is, -1 for none. */
const airLightOf = (air: Float32Array, slot: number) => {
  const at = ATMOSPHERE_SLOT.lightSlots * 4
  return air[at] === slot ? 0 : air[at + 1] === slot ? 1 : -1
}

const lanes = (p: Float32Array, at: number): Vector => [p[at]!, p[at + 1]!, p[at + 2]!]
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

/** The lanes of light slot `slot` of the table `p` (its words `words`) every kind holds, into its record at `at` of `data`: its colour times its
 *  strength — a light of the traced air's (`air`) the colour the air's block holds outside the air, and whether it casts the clouds' shadows
 *  (`cloudShadows`) —, its shares, its shadows, its indirect and volume factors. */
function writeLightCommon(
  data: Float32Array,
  at: number,
  [p, words]: readonly [Float32Array, Uint32Array],
  slot: number,
  [air, cloudShadows]: readonly [Float32Array | undefined, readonly [boolean, boolean]],
) {
  const base = baseOf(slot)
  const bits = words[base + LIGHT_FIELD.kind]! & LIGHT_PAYLOAD_MASK
  const strength = p[base + LIGHT_FIELD.intensity]!
  const colour = lanes(p, base + LIGHT_FIELD.color).map((c) => c * strength)
  // Where the air is traced the sun comes in without the air's transmittance, which the paths apply themselves: its colour times its strength is read from the air's block as it stands outside the air (the buffer's colour is tinted already, and zero at the horizon).
  if (air) {
    const light = airLightOf(air, slot)
    data[at + PT_LIGHT_AT.cloudShadow] = light !== -1 && cloudShadows[light] ? 1 : 0
    if (light >= 0) {
      const from =
        (light === 0 ? ATMOSPHERE_SLOT.sunIlluminance : ATMOSPHERE_SLOT.secondIlluminance) * 4
      for (let c = 0; c < 3; c++) colour[c] = air[from + c]!
    }
  }
  const shares =
    bits % LIGHT_KIND_SPAN === LIGHT_KIND.rect ? LIGHT_FIELD.rectShares : LIGHT_FIELD.shares
  data.set(colour, at + PT_LIGHT_AT.colour)
  data[at + PT_LIGHT_AT.diffuse] = p[base + shares]!
  data[at + PT_LIGHT_AT.specular] = p[base + shares + 1]!
  data[at + PT_LIGHT_AT.shadow] = bits & LIGHT_FLAG.castsShadow ? 1 : 0
  data[at + PT_LIGHT_AT.indirect] = p[base + LIGHT_FIELD.contactGi + 3]!
  data[at + PT_LIGHT_AT.scattering] = p[base + LIGHT_FIELD.fogScattering]!
  data[at + PT_LIGHT_AT.volumeShadow] = bits & LIGHT_FLAG.shadowsFog ? 1 : 0
}

/** A rect's own lanes from the table `p` at `base`, shining along `direction`: its height axis, across its normal and its width, its sizes, and
 *  its barn doors (`LIGHT_FIELD.barnDoorCosine`, both 0 where they shade nothing). */
function writeRectShape(
  data: Float32Array,
  at: number,
  p: Float32Array,
  base: number,
  direction: Vector,
) {
  data[at + PT_LIGHT_AT.kind] = PT_LIGHT.rect
  const right = lanes(p, base + LIGHT_FIELD.halfWidth)
  const width = 2 * length3(right[0], right[1], right[2])
  data.set(
    cross(direction, right.map((c) => c / Math.max(width / 2, 1e-12)) as Vector),
    at + PT_LIGHT_AT.tangent,
  )
  data[at + PT_LIGHT_AT.width] = width
  data[at + PT_LIGHT_AT.height] = 2 * p[base + LIGHT_FIELD.halfHeight]!
  data[at + PT_LIGHT_AT.barnDoorCosine] = p[base + LIGHT_FIELD.barnDoorCosine]!
  data[at + PT_LIGHT_AT.barnDoorLength] = p[base + LIGHT_FIELD.barnDoorLength]!
}

/** A point or spot's own lanes from the table `p` at `base`: its source's radius, and a spot's outer cosine and the reciprocal of the gap to
 *  its inner. */
function writeLampShape(
  data: Float32Array,
  at: number,
  p: Float32Array,
  base: number,
  spot: boolean,
) {
  data[at + PT_LIGHT_AT.kind] = spot ? PT_LIGHT.spot : PT_LIGHT.point
  data[at + PT_LIGHT_AT.radius] = p[base + LIGHT_FIELD.emitterRadius]!
  if (!spot) return
  const outer = p[base + LIGHT_FIELD.cosCone]!
  data[at + PT_LIGHT_AT.cosOuter] = outer
  data[at + PT_LIGHT_AT.invCone] = 1 / Math.max(p[base + LIGHT_FIELD.cosInner]! - outer, 1e-6)
}

/** The lanes of slot `slot`'s kind, of `kind`, into its record at `at`: a sun's direction toward it and its disk's sine; a lamp's or a rect's
 *  place taken to the eye `eye`, its axis, range and falloff, and its shape's. Returns the lamp's place and range, which bound the lamps' box;
 *  none for a sun. */
function writeLightShape(
  data: Float32Array,
  at: number,
  p: Float32Array,
  [slot, kind]: readonly [number, number],
  eye: readonly [number, number, number],
) {
  const base = baseOf(slot)
  const direction = lanes(p, base + LIGHT_FIELD.direction)
  if (kind === LIGHT_KIND.directional) {
    data[at + PT_LIGHT_AT.kind] = PT_LIGHT.directional
    data.set(
      direction.map((c) => -c),
      at + PT_LIGHT_AT.axis,
    )
    data[at + PT_LIGHT_AT.radius] = p[base + LIGHT_FIELD.sourceTerm]!
    return undefined
  }
  const position = lanes(p, base + LIGHT_FIELD.position).map((c, axis) => c - eye[axis]!) as Vector
  const range = p[base + LIGHT_FIELD.range]!
  data.set(position, at + PT_LIGHT_AT.position)
  data.set(direction, at + PT_LIGHT_AT.axis)
  data[at + PT_LIGHT_AT.range] = range
  data[at + PT_LIGHT_AT.exponent] = p[base + LIGHT_FIELD.radialExponent]!
  if (kind === LIGHT_KIND.rect) writeRectShape(data, at, p, base, direction)
  else writeLampShape(data, at, p, base, kind === LIGHT_KIND.spot)
  return { position, range }
}

/**
 * THE LIGHTS OF AN IMAGE, in the records the path tracer's shader reads (`lightsWgsl.ts`), from the store's table: each light's place taken to the eye
 * `eye` (the scene trace works relative to it), its colour times its strength (a sun's irradiance, a lamp's intensity, a rectangle's radiance), its
 * axis, its range, the size of its source and its cones, its shares; the sky first when `sky` (the sky light's cube is ready), then the suns, then the
 * lamps and rectangles; `cloudShadows` says which of the air's two lights cast the clouds' shadows (the clouds the paths trace shade a light that does). A light the view leaves out (`LIGHT_UNDRAWN_SHIFT`) is left out. The strength is the one the table holds, without its blend with
 * the exposure's inverse (`SceneLight.inverseExposureBlend`): the path tracer holds the exposure it was started at (`PathTracingView.baseExposure`).
 * The box is that of the spheres of influence (position ± range) of the lamps and rectangles, which the light grid divides.
 */
export function buildPathTracingLights(
  table: LightTableView,
  eye: readonly [number, number, number],
  sky: boolean,
  air?: Float32Array,
  cloudShadows: readonly [boolean, boolean] = [false, false],
): PathTracingLights {
  const { packed: p } = table
  const words = new Uint32Array(p.buffer, p.byteOffset, p.length)
  const suns: number[] = []
  const lamps: number[] = []
  for (let slot = 0; slot < table.count; slot++) {
    const bits = words[baseOf(slot) + LIGHT_FIELD.kind]! & LIGHT_PAYLOAD_MASK
    if ((bits >>> LIGHT_UNDRAWN_SHIFT) & 1) continue
    ;(bits % LIGHT_KIND_SPAN === LIGHT_KIND.directional ? suns : lamps).push(slot)
  }
  const first = sky ? 1 : 0
  // The buffer and the shader's table hold `PT_LIGHT_MAXIMUM` lights at most (the sky included): the suns first, then the lamps in the store's order.
  const slots = [...suns, ...lamps].slice(0, PT_LIGHT_MAXIMUM - (sky ? 1 : 0))
  const total = slots.length + first
  const data = new Float32Array(Math.max(total, 1) * PT_LIGHT_FLOATS)
  const boundMin: Vector = [Infinity, Infinity, Infinity]
  const boundMax: Vector = [-Infinity, -Infinity, -Infinity]
  if (sky) data[PT_LIGHT_AT.kind] = PT_LIGHT.sky
  slots.forEach((slot, rank) => {
    const at = (rank + first) * PT_LIGHT_FLOATS
    const kind = (words[baseOf(slot) + LIGHT_FIELD.kind]! & LIGHT_PAYLOAD_MASK) % LIGHT_KIND_SPAN
    writeLightCommon(data, at, [p, words], slot, [air, cloudShadows])
    const lamp = writeLightShape(data, at, p, [slot, kind], eye)
    if (!lamp) return
    for (let c = 0; c < 3; c++) {
      boundMin[c] = Math.min(boundMin[c]!, lamp.position[c]! - lamp.range)
      boundMax[c] = Math.max(boundMax[c]!, lamp.position[c]! + lamp.range)
    }
  })
  return {
    data,
    count: total,
    infinite: suns.length + first,
    boundMin,
    boundMax,
  }
}
