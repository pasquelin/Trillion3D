/** An axis of a source mesh's own frame. */
export type SplineAxis = 'x' | 'y' | 'z'

/** One control point of a spline mesh, in the spline's own frame, metres and radians. */
export interface SplinePoint {
  /** Where the curve passes, `[x, y, z]`; with a `ground`, `y` is the height above it. */
  readonly position: readonly [number, number, number]
  /**
   * The curve's direction and speed at this point, `[x, y, z]`: the Hermite tangent of the
   * segments on either side, as Unreal's spline mesh `StartTangent` and `EndTangent` are, per
   * segment rather than per metre. Left out, Catmull-Rom's: half the step from the point before to
   * the point after, the step to its one neighbour at either end.
   * @defaultValue the Catmull-Rom tangent
   */
  readonly tangent?: readonly [number, number, number]
  /**
   * The metres the mesh spans across at this point, above 0: the source's extent along its side
   * axis is scaled to it — its length with it, and its height unless `scaleHeight` is `false` —,
   * as Unreal's landscape spline scales a mesh to its width. Left out, the source's own width.
   * Between two points the width eases from one to the other.
   * @defaultValue the source's own width
   */
  readonly width?: number
  /**
   * The radians the mesh turns about the curve at this point, right-handed about the way the curve
   * runs: a road's bank. Between two points the roll eases from one to the other.
   * @defaultValue 0
   */
  readonly roll?: number
}

/** The ground a spline mesh lies on (`SplineMesh.ground`): a terrain's height under each point. */
export interface SplineGround {
  /** The height of the ground at `x`, `z` of the spline's own frame, a finite number of metres. */
  heightAt(x: number, z: number): number
}

/** What a spline mesh is made with (`object.splineMesh`): its points, and every setting of
 *  `SplineMesh` it does not leave at its default. */
export interface SplineMeshOptions {
  /** The control points, in order: a segment between each one and the next. */
  points?: readonly SplinePoint[]
  /** The source's axis laid along the curve. @defaultValue 'x' */
  forwardAxis?: SplineAxis
  /** The source's axis kept up. @defaultValue 'y' */
  upAxis?: SplineAxis
  /** Copies of the source laid end to end along each segment, or one stretched over it.
   *  @defaultValue true */
  tile?: boolean
  /** Whether a point's width scales the source's height too. @defaultValue true */
  scaleHeight?: boolean
  /** Whether each segment is a static body of its triangles. @defaultValue true */
  collision?: boolean
  /** The ground the curve lies on, or none. @defaultValue null */
  ground?: SplineGround | null
}
