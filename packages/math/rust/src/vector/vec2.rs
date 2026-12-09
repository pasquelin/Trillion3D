//! Plane vectors on `[T; 2]`, generic over their precision (`Real`): what only the plane has. Their difference and length are `vecn`'s
//! (the length the plain root of the two squares; `js::hypot` scales first and rounds apart).

use crate::scalar::real::Real;
use crate::vector::vecn::sub;

/// The plane cross product `a₀b₁ − a₁b₀`: twice the signed area of the triangle `a` and `b` close
/// with the origin.
#[inline]
pub fn cross<T: Real>(a: [T; 2], b: [T; 2]) -> T {
    a[0] * b[1] - a[1] * b[0]
}

/// Twice the signed area of the triangle `a, b, c`, `cross(b − a, c − a)`: positive when it turns
/// counter-clockwise, so the side of the line `a → b` that `c` falls on.
#[inline]
pub fn double_area<T: Real>(a: [T; 2], b: [T; 2], c: [T; 2]) -> T {
    cross(sub(b, a), sub(c, a))
}

/// The barycentric weights `(v, w)` of `b` and `c` at `p` in the triangle `a, b, c`, whose
/// `double_area` is `area`: `cross(p − a, c − a) / area` and `cross(b − a, p − a) / area`. The
/// weight of `a` is `1 − v − w`.
#[inline]
pub fn barycentric<T: Real>(a: [T; 2], b: [T; 2], c: [T; 2], p: [T; 2], area: T) -> [T; 2] {
    [
        cross(sub(p, a), sub(c, a)) / area,
        cross(sub(b, a), sub(p, a)) / area,
    ]
}

#[cfg(test)]
mod tests;
