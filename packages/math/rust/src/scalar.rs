//! Single numbers: interpolations, a range remapped, comparisons that keep NaN on their side, the
//! unit interval on a byte, Hermite's cubic and means. Two interpolations give different floats and keep apart: `lerp`, `a + (b − a)·t`,
//! exact at `t = 0`; `mix`, `a·(1 − t) + b·t`, exact at both ends.

use crate::scalar::real::Real;
use std::cmp::Ordering;

/// `a + (b − a) · t`.
#[inline]
pub fn lerp<T: Real>(a: T, b: T, t: T) -> T {
    a + (b - a) * t
}

/// `a · (1 − t) + b · t`.
#[inline]
pub fn mix<T: Real>(a: T, b: T, t: T) -> T {
    a * (T::ONE - t) + b * t
}

/// Where `value` falls between `low` and `high`, `(value − low) / (high − low)`: `0` at `low`, `1`
/// at `high`, not clamped.
#[inline]
pub fn remap<T: Real>(value: T, low: T, high: T) -> T {
    (value - low) / (high - low)
}

// The four comparisons below each write a negated test, `!(a > b)`, in the form a lint on partial
// orders accepts. NaN is neither above, below nor equal to anything: all four answer true for it,
// on either side, so a NaN takes the branch of the test that failed. Between numbers each is
// exactly the negation of its relation:
//
//   call                  a < b   a = b   a > b   NaN
//   not_above(a, b)       true    true    false   true
//   not_below(a, b)       false   true    true    true
//   not_at_least(a, b)    true    false   false   true
//   not_at_most(a, b)     false   false   true    true

/// `!(a > b)`: true when `a` is not above `b`, NaN included.
#[inline]
pub fn not_above<T: PartialOrd>(a: T, b: T) -> bool {
    a.partial_cmp(&b) != Some(Ordering::Greater)
}

/// `!(a < b)`: true when `a` is not below `b`, NaN included.
#[inline]
pub fn not_below<T: PartialOrd>(a: T, b: T) -> bool {
    a.partial_cmp(&b) != Some(Ordering::Less)
}

/// `!(a >= b)`: true when `a` is short of `b`, NaN included.
#[inline]
pub fn not_at_least<T: PartialOrd>(a: T, b: T) -> bool {
    matches!(a.partial_cmp(&b), None | Some(Ordering::Less))
}

/// `!(a <= b)`: true when `a` is past `b`, NaN included.
#[inline]
pub fn not_at_most<T: PartialOrd>(a: T, b: T) -> bool {
    matches!(a.partial_cmp(&b), None | Some(Ordering::Greater))
}

/// Half the diagonal of a `width` by `height` rectangle, `hypot(width, height) / 2`.
#[inline]
pub fn half_diagonal(width: f64, height: f64) -> f64 {
    width.hypot(height) / 2.0
}

/// `unit_to_byte` in the width `$float`, written once for both widths; each call carries its doc.
macro_rules! unit_to_byte {
    ($(#[$doc:meta])* $name:ident, $float:ty) => {
        $(#[$doc])*
        #[inline]
        pub fn $name(value: $float) -> u8 {
            (value.clamp(0.0, 1.0) * 255.0).round() as u8
        }
    };
}
unit_to_byte!(
    /// A value of the unit interval on a byte: clamped to `[0, 1]`, times 255, rounded half away
    /// from zero; NaN gives `0`.
    unit_to_byte,
    f64
);
unit_to_byte!(
    /// `unit_to_byte` in single precision, times 255 in that width.
    unit_to_byte_f32,
    f32
);

/// A byte on the unit interval, `b / 255`.
#[inline]
pub fn byte_to_unit(byte: u8) -> f64 {
    f64::from(byte) / 255.0
}

/// `byte_to_unit` in single precision.
#[inline]
pub fn byte_to_unit_f32(byte: u8) -> f32 {
    f32::from(byte) / 255.0
}

/// The least field a perspective camera opens, in degrees: a smaller one is read as this
/// (`perspectiveField`, `packages/math/src/projection/camera.ts`).
const MIN_FIELD_DEGREES: f64 = 0.001;

/// The slope `tan(fov / 2)` of a perspective camera's half field, `fov` in degrees, at least
/// `MIN_FIELD_DEGREES`: the half height of the image plane one unit ahead.
#[inline]
pub fn perspective_slope(fov_degrees: f64) -> f64 {
    (fov_degrees.max(MIN_FIELD_DEGREES).to_radians() * 0.5).tan()
}

/// Side of mip level `level` of an image whose base side is `size`: `size` halved `level` times by
/// integer division, one texel at least; a level past 31 gives one texel. The one rule of the
/// pyramids that halve by integer division (`mipSize`, `packages/math/src/scalar/integers.ts`; its
/// shader twin `mipSize`, `packages/math/src/wgsl/integer.ts`), held by `golden/mip_size.json`.
#[inline]
pub fn mip_size(size: u32, level: u32) -> u32 {
    (size >> level.min(31)).max(1)
}

/// The cubic Hermite basis at `w ∈ [0, 1]`, by `w² = w·w` and `w³ = w²·w`: the weights of the
/// start value `2w³ − 3w² + 1`, of the start tangent `w³ − 2w² + w`, of the end value
/// `−2w³ + 3w²` and of the end tangent `w³ − w²`.
#[inline]
pub fn hermite_basis(w: f64) -> [f64; 4] {
    let w2 = w * w;
    let w3 = w2 * w;
    [
        2.0 * w3 - 3.0 * w2 + 1.0,
        w3 - 2.0 * w2 + w,
        -2.0 * w3 + 3.0 * w2,
        w3 - w2,
    ]
}

/// The slope of `hermite_basis` at `w`, term by term: the weights `6w² − 6w`, `3w² − 4w + 1`,
/// `−6w² + 6w` and `3w² − 2w` that `hermite` takes — over a span of one — to the curve's
/// derivative, whose direction is the curve's tangent there.
#[inline]
pub fn hermite_slope_basis(w: f64) -> [f64; 4] {
    let w2 = w * w;
    [
        6.0 * w2 - 6.0 * w,
        3.0 * w2 - 4.0 * w + 1.0,
        -6.0 * w2 + 6.0 * w,
        3.0 * w2 - 2.0 * w,
    ]
}

/// The cubic Hermite spline of `hermite_basis` `[a, b, c, d]` over an interval `span` long, from
/// the start value and tangent to the end value and tangent:
/// `((a·p₀ + b·span·m₀) + c·p₁) + d·span·m₁`, each tangent per unit of the interval.
#[inline]
pub fn hermite([a, b, c, d]: [f64; 4], span: f64, [p0, m0, p1, m1]: [f64; 4]) -> f64 {
    a * p0 + b * span * m0 + c * p1 + d * span * m1
}

/// `mean` in the width `$float`, written once for both widths; each call carries its doc.
macro_rules! mean {
    ($(#[$doc:meta])* $name:ident, $float:ty) => {
        $(#[$doc])*
        #[inline]
        pub fn $name(values: impl IntoIterator<Item = $float>) -> $float {
            let (sum, count) = values
                .into_iter()
                .fold((-0.0, 0usize), |(sum, count), v| (sum + v, count + 1));
            sum / count as $float
        }
    };
}
mean!(
    /// The mean of `values`: their sum in order from `−0.0`, as an iterator's `sum` runs, divided by
    /// their count. No value gives NaN.
    mean,
    f64
);
mean!(
    /// `mean` in single precision.
    mean_f32,
    f32
);

/// The rank of the median of `len` values, the nearest rank at 0.5, `ceil(len / 2) − 1`: the lower
/// one of an even count, as `quantileOf(values, 0.5)` of `packages/math/src/scalar/quantile.ts`.
#[inline]
fn median_rank(len: usize) -> usize {
    len.saturating_sub(1) / 2
}

/// The median of `values` by its nearest rank at 0.5 in `total_cmp` order (the lower one of an even
/// count), found by a partial selection: `values` is left partitioned around it, the lower ranks
/// before it and the higher after, as a full sort would rank them. Panics when `values` is empty.
#[inline]
pub fn median_in_place(values: &mut [f64]) -> f64 {
    *values
        .select_nth_unstable_by(median_rank(values.len()), f64::total_cmp)
        .1
}

/// Minimum, median (`median_in_place`) and maximum of `values` in `total_cmp` order. Three order
/// statistics need no full sort: the selection puts at the median rank the exact element a sort
/// would have put there, and the two halves it leaves bound the minimum and the maximum, so the
/// three are bit-identical to a full sort's. Panics when `values` is empty.
pub fn min_median_max(values: &mut [f64]) -> (f64, f64, f64) {
    let median = median_in_place(values);
    let (lower, upper) = values.split_at(median_rank(values.len()));
    let min = (lower.iter().copied().chain([median]))
        .min_by(f64::total_cmp)
        .unwrap_or(median);
    let max = (upper[1..].iter().copied().chain([median]))
        .max_by(f64::total_cmp)
        .unwrap_or(median);
    (min, median, max)
}

/// The bits of `value`, `-0` written as `+0`: two coordinates that compare equal weld alike.
#[inline]
pub fn normalized_bits(value: f32) -> u32 {
    if value == 0.0 {
        0
    } else {
        value.to_bits()
    }
}

pub mod acos;
pub mod js;
pub mod real;
#[cfg(test)]
mod tests;
pub mod trig;
