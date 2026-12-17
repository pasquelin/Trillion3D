//! Triangles and polygons in space: the edge cross product, unit normal and area, the side a moved corner
//! leaves it facing, an edge's key, the centroid, the interior angle at a corner, the barycentric
//! weights, the closest point to a query, a ray's hit, and Newell's polygon normal.

use crate::scalar::real::Real;
use crate::vector::vec3::{cross, normalized_or};
use crate::vector::vecn::{dot, length, sub};
use core::ops::{Add, Rem, Sub};

/// `(b − a) × (c − a)`: the normal of the triangle by its winding, twice its area long.
#[inline]
pub fn triangle_cross(a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> [f64; 3] {
    cross(sub(b, a), sub(c, a))
}

/// The unit normal of the triangle by its winding (`triangle_cross`), `+y` for a triangle too
/// small to give one (`normalized_or`).
#[inline]
pub fn face_normal(a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> [f64; 3] {
    normalized_or(triangle_cross(a, b, c), [0.0, 1.0, 0.0])
}

/// How triangle `corners` keeps its side once corner `k` moves to `p`, in the caller's precision:
/// the dot of its normal, `(b − a) × (c − a)`, and the same normal with corner `k` at `p`. Positive
/// while it faces the same way; zero or negative once it folds over.
#[inline]
pub fn facing<T: Real>(corners: [[T; 3]; 3], k: usize, p: [T; 3]) -> T {
    let normal = |[a, b, c]: [[T; 3]; 3]| cross(sub(b, a), sub(c, a));
    let mut moved = corners;
    moved[k] = p;
    dot(normal(corners), normal(moved))
}

/// The corner `step` places after `corner` in its triangle, corners numbered three to a triangle.
#[inline]
fn corner_step<T>(corner: T, step: u8) -> T
where
    T: Copy + From<u8> + Add<Output = T> + Sub<Output = T> + Rem<Output = T>,
{
    let three = T::from(3);
    corner - corner % three + (corner + T::from(step)) % three
}

/// The corner after `corner` in its triangle, corners numbered three to a triangle, so the edge
/// from `corner` to it is the corner's own.
#[inline]
pub fn next_corner<T>(corner: T) -> T
where
    T: Copy + From<u8> + Add<Output = T> + Sub<Output = T> + Rem<Output = T>,
{
    corner_step(corner, 1)
}

/// The corner before `corner` in its triangle (`next_corner`).
#[inline]
pub fn prev_corner<T>(corner: T) -> T
where
    T: Copy + From<u8> + Add<Output = T> + Sub<Output = T> + Rem<Output = T>,
{
    corner_step(corner, 2)
}

/// The key of the undirected edge `a`–`b`: its lower corner in the high word, its higher in the
/// low, so keys sort by lower corner, then higher.
#[inline]
pub fn edge_key(a: u32, b: u32) -> u64 {
    let (lo, hi) = if a < b { (a, b) } else { (b, a) };
    (u64::from(lo) << 32) | u64::from(hi)
}

/// The centroid of the triangle of `corners`: their `mean`, axis by axis.
#[inline]
pub fn centroid(corners: [[f64; 3]; 3]) -> [f64; 3] {
    [0, 1, 2].map(|k| crate::scalar::mean(corners.map(|p| p[k])))
}

/// The area of the triangle, `length(triangle_cross) / 2`.
#[inline]
pub fn triangle_area(a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> f64 {
    length(triangle_cross(a, b, c)) / 2.0
}

/// The interior angle of the triangle of `corners` at corner `k`, radians: between its two edges
/// from there, its cosine held in `[−1, 1]`, its arc cosine fdlibm's (`scalar::acos`, the same bits
/// on every host); zero when one of them has no length.
#[inline]
pub fn corner_angle(corners: [[f64; 3]; 3], k: usize) -> f64 {
    let (e1, e2) = (
        sub(corners[(k + 1) % 3], corners[k]),
        sub(corners[(k + 2) % 3], corners[k]),
    );
    let (l1, l2) = (length(e1), length(e2));
    if l1 > 0.0 && l2 > 0.0 {
        crate::scalar::acos::acos((dot(e1, e2) / (l1 * l2)).clamp(-1.0, 1.0))
    } else {
        0.0
    }
}

/// The three barycentric weights of a point given by the weights `v` and `w` of the second and
/// third corners: `[1 − v − w, v, w]`.
#[inline]
pub fn barycentric_weights(v: f64, w: f64) -> [f64; 3] {
    [1.0 - v - w, v, w]
}

/// The point of the triangle `a, b, c` closest to `p`, by its Voronoi regions tested in turn
/// (Ericson, Real-Time Collision Detection, pp. 136–142): corner `a`, corner `b`, edge `ab`,
/// corner `c`, edge `ac`, edge `bc`, else the face, `a + ab·v + ac·w`.
pub fn closest_point(p: [f64; 3], a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> [f64; 3] {
    let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
    let (d1, d2) = (dot(ab, ap), dot(ac, ap));
    if d1 <= 0.0 && d2 <= 0.0 {
        return a;
    }
    let bp = sub(p, b);
    let (d3, d4) = (dot(ab, bp), dot(ac, bp));
    if d3 >= 0.0 && d4 <= d3 {
        return b;
    }
    let vc = d1 * d4 - d3 * d2;
    let lerp = crate::vector::vecn::lerp::<f64, 3>;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        return lerp(a, b, d1 / (d1 - d3));
    }
    let cp = sub(p, c);
    let (d5, d6) = (dot(ab, cp), dot(ac, cp));
    if d6 >= 0.0 && d5 <= d6 {
        return c;
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        return lerp(a, c, d2 / (d2 - d6));
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0 {
        return lerp(b, c, (d4 - d3) / ((d4 - d3) + (d5 - d6)));
    }
    let denom = 1.0 / (va + vb + vc);
    let (v, w) = (vb * denom, vc * denom);
    [0, 1, 2].map(|k| a[k] + ab[k] * v + ac[k] * w)
}

/// A ray made ready for `TriangleRay::hit`, once for every triangle it is tested against (Woop,
/// Benthin and Wald, "Watertight Ray/Triangle Intersection", JCGT 2013): the axis its direction is
/// longest along, the first of equals, becomes the frame's depth, the two others before it in their
/// cyclic order (`axes`); `origin` is turned to that frame, and `shear` takes the direction onto the
/// depth axis — its two other components over it, then its reciprocal. The twin of `triangleRay` of
/// `packages/math/src/geometry/rayTriangle.ts` and of `packages/math/src/wgsl/geometry.ts`.
#[derive(Clone, Copy, Debug)]
pub struct TriangleRay {
    origin: [f64; 3],
    shear: [f64; 3],
    axes: [usize; 3],
}

impl TriangleRay {
    /// The ray from `origin` along `ray`, made ready.
    pub fn new(origin: [f64; 3], ray: [f64; 3]) -> Self {
        let [mx, my, mz] = ray.map(f64::abs);
        let z = if mx >= my && mx >= mz {
            0
        } else if my >= mz {
            1
        } else {
            2
        };
        let axes = [(z + 1) % 3, (z + 2) % 3, z];
        let dz = ray[z];
        Self {
            origin: axes.map(|k| origin[k]),
            shear: [ray[axes[0]] / dz, ray[axes[1]] / dz, 1.0 / dz],
            axes,
        }
    }

    /// Where the ray meets the triangle `[a, b, c]`, either face, for `near < t < far`: `t` and the
    /// barycentric weights `(u, v)` of `b` and `c`. Watertight: a ray through an edge two triangles
    /// share meets one of them, never neither (`edge_side`). A triangle seen edge-on, or a hit
    /// outside it or the range, misses; so does a NaN. Term by term and in the order of
    /// `rayTriangleWithin` of `packages/math/src/geometry/rayTriangle.ts`; `rayTriangleDistance` of
    /// `packages/math/src/wgsl/geometry.ts` is its shader twin (`packages/math/golden/ray_triangle.json`).
    pub fn hit(&self, corners: [[f64; 3]; 3], (near, far): (f64, f64)) -> Option<(f64, [f64; 2])> {
        let [x, y, z] = self.axes;
        let [ox, oy, oz] = self.origin;
        let [sx, sy, sz] = self.shear;
        // Each corner from the origin, sheared: its two coordinates across the ray, and its depth.
        let [a, b, c] = corners.map(|p| {
            let depth = p[z] - oz;
            [p[x] - ox - sx * depth, p[y] - oy - sy * depth, depth]
        });
        // Each corner's weight, unscaled: the origin's side of the edge across from it.
        let wa = edge_side(b, c);
        let wb = edge_side(c, a);
        let wc = edge_side(a, b);
        if (wa < 0.0 || wb < 0.0 || wc < 0.0) && (wa > 0.0 || wb > 0.0 || wc > 0.0) {
            return None;
        }
        let sum = wa + wb + wc;
        if sum == 0.0 {
            return None;
        }
        let distance = (wa * a[2] + wb * b[2] + wc * c[2]) * sz / sum;
        if !(distance > near && distance < far) {
            return None;
        }
        Some((distance, [wb / sum, wc / sum]))
    }
}

/// The side of the edge from `p` to `q` the origin lies on, in the plane across the ray: twice the
/// signed area of the origin and the two corners, taken with the corners in one order whichever way
/// the edge is walked — the two triangles that share it read the one magnitude, each with its own
/// sign, so no rounding leaves a point of the edge out of both.
#[inline]
fn edge_side(p: [f64; 3], q: [f64; 3]) -> f64 {
    if p[0] > q[0] || (p[0] == q[0] && p[1] > q[1]) {
        -(q[0] * p[1] - q[1] * p[0])
    } else {
        p[0] * q[1] - p[1] * q[0]
    }
}

/// Where the ray `origin + t·ray` meets the triangle `[a, b, c]`, either face, for `near < t <
/// far`: `TriangleRay::hit` of the ray made ready for this one triangle.
pub fn ray_triangle(
    origin: [f64; 3],
    ray: [f64; 3],
    corners: [[f64; 3]; 3],
    range: (f64, f64),
) -> Option<(f64, [f64; 2])> {
    TriangleRay::new(origin, ray).hit(corners, range)
}

/// One edge `here → next` of a polygon added to its Newell sum: axis `i` gains
/// `(hereⱼ − nextⱼ)·(hereₖ + nextₖ)`, `j = i + 1` and `k = i + 2` modulo 3.
#[inline]
pub fn newell_step<T: Real>(sum: &mut [T; 3], here: [T; 3], next: [T; 3]) {
    for (axis, part) in sum.iter_mut().enumerate() {
        let (u, v) = ((axis + 1) % 3, (axis + 2) % 3);
        *part = *part + (here[u] - next[u]) * (here[v] + next[v]);
    }
}

/// Newell's normal of a closed ring of corners, from `+0.0`, edge by edge in ring order
/// (`newell_step`): normal to any polygon, planar or not, convex or not, twice its area long.
#[inline]
pub fn newell<T: Real>(ring: &[[T; 3]]) -> [T; 3] {
    let mut sum = [T::ZERO; 3];
    for (rank, &here) in ring.iter().enumerate() {
        newell_step(&mut sum, here, ring[(rank + 1) % ring.len()]);
    }
    sum
}

#[cfg(test)]
mod tests;
