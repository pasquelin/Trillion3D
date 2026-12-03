// What the crate's self-shadow proof reads of its images (`crateSelfShadowPage.ts`): the points of
// the crate the farthest view shows, found by a ray through every fourth pixel; each point's shadow
// in each view that sees it — the sun's light gone from it, its pixel lit and shaded otherwise than
// its neighbours' within two pixels or not —; and, for each two views, the points whose shadow
// differs away from every shadow edge, with the clipmap level their distance to each camera falls
// in: an arc is a level's sphere round the eye, `2^(level+1)` centimetres (`clipmap.ts`).
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import { pixelLuminance } from './shadowScene.ts'
import { crateCamera, firstHit, SIZE, type Box } from './crateScene.ts'

type Camera = ReturnType<typeof crateCamera>
/** A view's two images, bottom row first (`Engine.capture`): the sun casting, and not. */
export type ViewImages = { lit: Uint8Array; open: Uint8Array; camera: Camera }

/** Every this many pixels across and up, a ray. */
const STRIDE = 4
/** How near the point a camera's ray must first meet the crate for the camera to see it, metres. */
const SEEN = 0.002
/** How far, in pixels, a shadow edge makes a point's state uncertain. */
const EDGE = 2
/** The luminance under which a pixel of the image without the shadow shows no sunlit crate. */
const SUNLIT = 8
/** How near a level's radius, as a share of it, a point's distance counts as on its sphere. */
const ON_SPHERE = 0.05

/** Whether pixel `i` of `view` shows sunlit crate the shadow takes at least half the light of. */
const shaded = (view: ViewImages, i: number) => {
  const open = pixelLuminance(view.open, i)
  return open > SUNLIT && pixelLuminance(view.lit, i) < open / 2
}

/** Whether a pixel within `EDGE` of pixel `i` of `view` shades otherwise than it. */
function nearEdge(view: ViewImages, i: number) {
  const [width, height] = SIZE,
    x = i % width,
    y = (i - x) / width,
    own = shaded(view, i)
  for (let dy = -EDGE; dy <= EDGE; dy++)
    for (let dx = -EDGE; dx <= EDGE; dx++) {
      const nx = x + dx,
        ny = y + dy
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && shaded(view, ny * width + nx) !== own)
        return true
    }
  return false
}

/** The points of the crate `camera` shows at every `STRIDE`th pixel. */
function shownPoints(camera: Camera, boxes: readonly Box[]) {
  const [width, height] = SIZE,
    tanY = perspectiveSlope(camera.fov),
    tanX = tanY * camera.aspect
  const points: Vector3[] = []
  for (let y = 0; y < height; y += STRIDE)
    for (let x = 0; x < width; x += STRIDE) {
      const along = new Vector3(
        (((x + 0.5) / width) * 2 - 1) * tanX,
        (((y + 0.5) / height) * 2 - 1) * tanY,
        -1,
      )
        .normalize()
        .applyQuaternion(camera.quaternion)
      const t = firstHit(camera.position, along, boxes)
      if (Number.isFinite(t)) points.push(camera.position.clone().addScaledVector(along, t))
    }
  return points
}

/** The pixel of `view` that shows `point`, bottom row first; -1 off the image or hidden. */
function pixelOf({ camera }: ViewImages, point: Vector3, boxes: readonly Box[]) {
  const toward = point.clone().sub(camera.position),
    distance = toward.length()
  if (Math.abs(firstHit(camera.position, toward.divideScalar(distance), boxes) - distance) > SEEN)
    return -1
  const q = point
    .clone()
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4(camera.projectionMatrix)
  if (!(Math.abs(q.x) < 1 && Math.abs(q.y) < 1)) return -1
  const [width, height] = SIZE
  return Math.floor(((q.y + 1) / 2) * height) * width + Math.floor(((q.x + 1) / 2) * width)
}

/** The clipmap level whose sphere round `eye` first holds `point`, and whether it lies on that
 *  sphere (`ON_SPHERE`): where a level's arc is drawn. */
function levelOf(eye: Vector3, point: Vector3) {
  const centimetres = point.distanceTo(eye) * 100,
    level = Math.ceil(Math.log2(centimetres)) - 1
  const radius = 2 ** (level + 1),
    inner = 2 ** level
  const onSphere =
    radius - centimetres < ON_SPHERE * radius || centimetres - inner < ON_SPHERE * inner
  return { level, onSphere }
}

/** Each point's state in `view`: shaded or not, near a shadow edge; none where it does not show. */
const statesIn = (view: ViewImages, points: readonly Vector3[], boxes: readonly Box[]) =>
  points.map((point) => {
    const i = pixelOf(view, point, boxes)
    return i < 0 || pixelLuminance(view.open, i) <= SUNLIT
      ? undefined
      : { shaded: shaded(view, i), edge: nearEdge(view, i) }
  })

/** What a view shows of the crate: its sunlit pixels and those the shadow takes, the points it
 *  sees and those shaded. */
function viewReading(view: ViewImages, states: ReturnType<typeof statesIn>) {
  let sunlit = 0,
    shadedPixels = 0
  for (let i = 0; i < SIZE[0] * SIZE[1]; i++)
    if (pixelLuminance(view.open, i) > SUNLIT) {
      sunlit++
      if (shaded(view, i)) shadedPixels++
    }
  const seen = states.filter((s) => s !== undefined)
  return {
    ...{ sunlitPixels: sunlit, shadedPixels, shadedShare: shadedPixels / Math.max(1, sunlit) },
    ...{ points: seen.length, pointsShaded: seen.filter((s) => s.shaded).length },
  }
}

/** The points two views both see off every shadow edge, those whose shadow differs, by the levels
 *  their distances fall in, and how many of those lie on a level's sphere in either view. */
function pairReading(
  views: readonly ViewImages[],
  states: readonly ReturnType<typeof statesIn>[],
  points: readonly Vector3[],
  [a, b]: [number, number],
) {
  let compared = 0,
    flipped = 0,
    onSphere = 0
  const byLevels: Record<string, number> = {}
  points.forEach((point, k) => {
    const sa = states[a]![k],
      sb = states[b]![k]
    if (!sa || !sb || sa.edge || sb.edge) return
    compared++
    if (sa.shaded === sb.shaded) return
    flipped++
    const la = levelOf(views[a]!.camera.position, point),
      lb = levelOf(views[b]!.camera.position, point)
    const key = `${la.level}->${lb.level}`
    byLevels[key] = (byLevels[key] ?? 0) + 1
    if (la.onSphere || lb.onSphere) onSphere++
  })
  return {
    views: [a, b],
    compared,
    flipped,
    share: flipped / Math.max(1, compared),
    byLevels,
    onSphere,
  }
}

/** The reading of the views, the first the farthest: what each shows, and each two compared. */
export function crateShadowReading(views: readonly ViewImages[], boxes: readonly Box[]) {
  const points = shownPoints(views[0]!.camera, boxes)
  const states = views.map((view) => statesIn(view, points, boxes))
  const levels = views.map(({ camera }) => {
    const histogram: Record<number, number> = {}
    for (const point of points) {
      const { level } = levelOf(camera.position, point)
      histogram[level] = (histogram[level] ?? 0) + 1
    }
    return histogram
  })
  return {
    sampled: points.length,
    views: views.map((view, k) => ({ ...viewReading(view, states[k]!), levels: levels[k] })),
    pairs: (
      [
        [0, 1],
        [0, 2],
        [1, 2],
      ] as [number, number][]
    ).map((pair) => pairReading(views, states, points, pair)),
  }
}
