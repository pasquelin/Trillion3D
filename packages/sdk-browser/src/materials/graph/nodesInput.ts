import type { GraphNode } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import type { MaterialDomain } from '../../../../sdk-core/src/contracts/volumeMaterial.ts'
import type { NodeKind } from '../../../../sdk-core/src/world/material/graph/nodeSpecs.ts'
import { graphError, vectorType } from '../../../../sdk-core/src/world/material/graph/valueType.ts'
import { arithmetic } from './arith.ts'
import { componentwise, COMPONENT_FUNCTIONS, append, dot, mask } from './vector.ts'
import { constantOf, type Value } from './value.ts'
import type { State, StateOutput } from './state.ts'

type Handler = (s: State, node: GraphNode) => Value

/** The smallest difference of two tilings the coordinate treats as different. */
const TINY_TOLERANCE = 1e-8

/** The texture coordinate set `index` of the point `s` reads. */
export const coordinate = (s: State, index: number): Value => {
  s.uses.sets |= 1 << index
  return { type: 'f2', code: `${s.context}.uvs[${index}]` }
}
const flex = (x: number) => constantOf('flex', [x])
const gameTime = (s: State): Value => {
  s.uses.time = true
  return { type: 'flex', code: `${s.context}.time` }
}

/** The texture coordinate set `index` times the tiling: a product only where the tiling is not 1. */
function texCoord(s: State, n: GraphNode) {
  const { index, uTiling, vTiling } = n.props as Record<string, number>
  const base = coordinate(s, index)
  if (Math.abs(uTiling - vTiling) > TINY_TOLERANCE)
    return arithmetic(s.e, '*', base, constantOf('f2', [uTiling, vTiling]))
  if (Math.abs(1 - uTiling) > TINY_TOLERANCE) return arithmetic(s.e, '*', base, flex(uTiling))
  return base
}

function time(s: State, n: GraphNode): Value {
  const { ignorePause, overridePeriod, period } = n.props as Record<string, number | boolean>
  const clock = ignorePause ? 'realTime' : 'time'
  s.uses[clock] = true
  if (!overridePeriod) return { type: 'flex', code: `${s.context}.${clock}` }
  if (period === 0) return flex(0)
  return s.e.local('flex', `(${s.context}.${clock}%${constantOf('flex', [period as number]).code})`)
}

/** `coordinate` slid by the speed times the time, along u and then v. */
function panner(s: State, n: GraphNode) {
  const t = s.input(n, 'time') ?? gameTime(s)
  const speed = s.input(n, 'speed')
  const x = speed ? mask(s.e, speed, 'r') : flex(n.props.speedX as number)
  const y = speed ? mask(s.e, speed, 'g') : flex(n.props.speedY as number)
  const slide = (v: Value) => {
    const moved = arithmetic(s.e, '*', t, v)
    return n.props.fractionalPart ? componentwise(s.e, COMPONENT_FUNCTIONS.frac, moved) : moved
  }
  const at = s.input(n, 'coordinate') ?? coordinate(s, n.props.constCoordinate as number)
  return arithmetic(s.e, '+', append(s.e, slide(x), slide(y)), at)
}

/** `coordinate` turned about the centre by the speed times the time. */
function rotator(s: State, n: GraphNode) {
  const t = s.input(n, 'time') ?? gameTime(s)
  const angle = arithmetic(s.e, '*', t, flex(n.props.speed as number))
  const cos = componentwise(s.e, COMPONENT_FUNCTIONS.cosine, angle)
  const sin = componentwise(s.e, COMPONENT_FUNCTIONS.sine, angle)
  const rowX = append(s.e, cos, arithmetic(s.e, '*', flex(-1), sin))
  const rowY = append(s.e, sin, cos)
  const origin = constantOf('f2', [n.props.centerX as number, n.props.centerY as number])
  const base = s.input(n, 'coordinate') ?? coordinate(s, n.props.constCoordinate as number)
  const flat = arithmetic(s.e, '-', mask(s.e, base, 'rg'), origin)
  const turned = append(s.e, dot(s.e, rowX, flat), dot(s.e, rowY, flat))
  if (base.type === 'f3')
    return append(s.e, arithmetic(s.e, '+', turned, origin), mask(s.e, base, 'b'))
  const around = arithmetic(s.e, '-', base, origin)
  return arithmetic(s.e, '+', append(s.e, dot(s.e, rowX, around), dot(s.e, rowY, around)), origin)
}

function parameter(s: State, n: GraphNode): Value {
  const scalar = n.kind === 'scalarParameter'
  const initial = scalar ? [n.props.value as number] : (n.props.value as number[])
  const at = s.slots.vector(n.props.name as string, scalar, initial)
  return scalar ? { type: 'flex', code: `g.v[${at}].x` } : { type: 'f4', code: `g.v[${at}]` }
}

/** What a domain has at its points: a post-process material's pixel has the colour 1 of a vertex
 *  and no position in the world; a light pattern's atlas slot is drawn once for every light and
 *  view, so it has no world position, camera or normal, and its light's position reads as zero;
 *  a decal's pixel is a point of a surface it is projected on, read from the depth: a world
 *  position, a camera and its box's centre, no vertex. */
const WORLD_DOMAINS: Record<MaterialDomain, readonly NodeKind[]> = {
  lightPattern: ['objectPosition'],
  volume: ['worldPosition', 'cameraPosition', 'objectPosition', 'cameraVector'],
  postProcess: ['vertexColor'],
  deferredDecal: ['worldPosition', 'cameraPosition', 'objectPosition', 'cameraVector', 'viewFocal'],
  surface: [
    'worldPosition',
    'cameraPosition',
    'objectPosition',
    'cameraVector',
    'viewFocal',
    'vertexNormal',
    'pixelNormal',
    'vertexColor',
  ],
}

function assertWorld(s: State, n: GraphNode, kind: NodeKind) {
  if (!WORLD_DOMAINS[s.domain].includes(kind))
    throw graphError(`${kind} has no value in the ${s.domain} domain`, { node: n.id })
}

/** Refuses `kind` read for one of `outputs`, where what it reads is not yet known. */
function refuseFor(s: State, n: GraphNode, kind: NodeKind, outputs: readonly StateOutput[]) {
  if (outputs.includes(s.output))
    throw graphError(`Invalid node ${kind} used for the ${s.output} output.`, { node: n.id })
}

const world =
  (field: string, kind: NodeKind, normal: boolean): Handler =>
  (s, n) => {
    assertWorld(s, n, kind)
    if (s.domain === 'lightPattern') return constantOf('f3', [0, 0, 0])
    // The pixel's normal is not yet known where the normal is computed, nor where a vertex is placed.
    if (kind === 'pixelNormal') refuseFor(s, n, kind, ['normal', 'worldPositionOffset'])
    s.uses[normal ? 'normal' : 'position'] = true
    return n.props.cameraRelative
      ? s.e.local('f3', `(${s.context}.${field}-${s.context}.eye)`)
      : { type: 'f3', code: `${s.context}.${field}` }
  }

/** The focal length of the view drawing the point, in pixels at a unit depth (`mgViewFocal`): the
 *  host's, from its view. */
const viewFocal: Handler = (s, n) => {
  assertWorld(s, n, 'viewFocal')
  // A vertex is placed once for every view, the shadow maps' among them: no view's focal length.
  refuseFor(s, n, 'viewFocal', ['worldPositionOffset'])
  // The camera's, as the camera's vector: an output a raster reads blind refuses it.
  s.uses.position = true
  return { type: 'flex', code: `${s.context}.viewFocal` }
}

/** The world position of the point, absolute or relative to the camera by the node's flag. */
export const worldPosition = world('world', 'worldPosition', false)

/** The position of the camera, in the world. */
export const cameraPosition = world('eye', 'cameraPosition', false)

/** The normal of the pixel, in the world. */
export const pixelNormal = world('pixelNormal', 'pixelNormal', true)

/** The unit vector from the point to the camera: the opposite of the direction an orthographic view
 *  looks along (`viewForward`, zero for a perspective view). */
export const cameraVector: Handler = (s, n) => {
  assertWorld(s, n, 'cameraVector')
  s.uses.position = true
  const c = s.context
  return s.e.local(
    'f3',
    `select(normalize(${c}.eye-${c}.world),-${c}.viewForward,any(${c}.viewForward!=vec3f(0.0)))`,
  )
}

/** The colour painted on the vertices, where the pass carries it. */
const vertexColor: Handler = (s, n) => {
  assertWorld(s, n, 'vertexColor')
  if (!s.vertexColor) throw graphError('vertexColor is not carried by this pass', { node: n.id })
  s.uses.colour = true
  return { type: 'f4', code: `${s.context}.vertexColor` }
}

/** What the placement gives a copy of a model's instances, `lane` of `mgInstance`
 *  (`GRAPH_INSTANCE_WGSL`, its host sets it): in a surface alone, which a copy draws, `absent` in any
 *  other domain. The fade is held as the share it took away, so a host that names no copy, zero,
 *  leaves all of it. */
const perInstance =
  (lane: 'x' | 'y', absent: number): Handler =>
  (s) => {
    if (s.domain !== 'surface') return flex(absent)
    s.uses.instance = true
    return lane === 'x'
      ? { type: 'flex', code: 'mgInstance.x' }
      : s.e.local('flex', '(1.0-mgInstance.y)')
  }

/** The nodes that bring a value in, by kind. */
export const INPUT_HANDLERS: Partial<Record<NodeKind, Handler>> = {
  constant: (s, n) => {
    const value = n.props.value as number[]
    return constantOf(value.length === 1 ? 'flex' : vectorType(value.length), value)
  },
  scalarParameter: parameter,
  vectorParameter: parameter,
  texCoord,
  time,
  panner,
  rotator,
  worldPosition,
  cameraPosition,
  objectPosition: world('origin', 'objectPosition', false),
  perInstanceRandom: perInstance('x', 0),
  perInstanceFadeAmount: perInstance('y', 1),
  vertexNormal: world('vertexNormal', 'vertexNormal', true),
  pixelNormal,
  vertexColor,
  cameraVector,
  viewFocal,
}
