//! Axis-aligned boxes, as a low and a high corner, grown by points and by boxes, and measured:
//! every compiler stage that bounds geometry grows its boxes here, with the same bits on every
//! machine. A ray crosses them in `ray_box.rs`.

use crate::scalar::js::{lower, lower_f32, upper, upper_f32};
use crate::scalar::real::Real;

/// Extends bounding box by another box, axis by axis in axis order, by `lower` and `upper`: NaN
/// in the read box leaves the bound as is, NaN in the bound is replaced by the coordinate. Min
/// corner compared only to min corner and max to max corner.
#[inline]
pub fn merge_aabb<const N: usize>(
    low: &mut [f64; N],
    high: &mut [f64; N],
    other_low: [f64; N],
    other_high: [f64; N],
) {
    for axis in 0..N {
        low[axis] = lower(low[axis], other_low[axis]);
        high[axis] = upper(high[axis], other_high[axis]);
    }
}

/// A box grown by points in the width `$float`, written once for both widths: a site accumulating
/// `f32` does not go through `f64`. Each call carries the doc of its two functions.
macro_rules! point_boxes {
    (
        $(#[$extend_doc:meta])* $extend:ident,
        $(#[$of_doc:meta])* $of:ident,
        $float:ty, $lower:ident, $upper:ident
    ) => {
        $(#[$extend_doc])*
        #[inline]
        pub fn $extend<const N: usize>(
            low: &mut [$float; N],
            high: &mut [$float; N],
            point: [$float; N],
        ) {
            for axis in 0..N {
                low[axis] = $lower(low[axis], point[axis]);
                high[axis] = $upper(high[axis], point[axis]);
            }
        }

        $(#[$of_doc])*
        #[inline]
        pub fn $of<const N: usize>(
            points: impl IntoIterator<Item = [$float; N]>,
        ) -> ([$float; N], [$float; N]) {
            let (mut low, mut high) = ([<$float>::INFINITY; N], [<$float>::NEG_INFINITY; N]);
            for point in points {
                $extend(&mut low, &mut high, point);
            }
            (low, high)
        }
    };
}
point_boxes!(
    /// Extends bounding box by point: box reduced to point (`merge_aabb` of the point with itself).
    extend_aabb,
    /// The box of `points`: low bounds at `+∞` and high at `−∞` when there is none, each point taken
    /// in order by `extend_aabb`.
    aabb_of,
    f64,
    lower,
    upper
);
point_boxes!(
    /// `extend_aabb` in single precision: a site accumulating `f32` does not go through `f64`.
    extend_aabb_f32,
    /// `aabb_of` in single precision, by `extend_aabb_f32`.
    aabb_of_f32,
    f32,
    lower_f32,
    upper_f32
);

/// The box of `boxes`, each merged in order by `merge_aabb`: low bounds at `+∞` and high at `−∞`
/// when there is none.
#[inline]
pub fn aabb_of_boxes<const N: usize>(
    boxes: impl IntoIterator<Item = ([f64; N], [f64; N])>,
) -> ([f64; N], [f64; N]) {
    let (mut low, mut high) = ([f64::INFINITY; N], [f64::NEG_INFINITY; N]);
    for (other_low, other_high) in boxes {
        merge_aabb(&mut low, &mut high, other_low, other_high);
    }
    (low, high)
}

/// A box laid out flat, the low corner then the high one, `[x, y, z, X, Y, Z]`, no point is in yet.
pub const EMPTY_FLAT: [f64; 6] = [
    f64::INFINITY,
    f64::INFINITY,
    f64::INFINITY,
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
];

/// `merge_aabb` of boxes laid out flat (`EMPTY_FLAT`).
#[inline]
pub fn grow_flat(into: &mut [f64; 6], other: &[f64; 6]) {
    for axis in 0..3 {
        into[axis] = lower(into[axis], other[axis]);
        into[axis + 3] = upper(into[axis + 3], other[axis + 3]);
    }
}

/// `extend_aabb` of a box laid out flat (`EMPTY_FLAT`): the box reduced to the point.
#[inline]
pub fn extend_flat(into: &mut [f64; 6], point: [f64; 3]) {
    let [x, y, z] = point;
    grow_flat(into, &[x, y, z, x, y, z]);
}

/// The centre of the box, `(low + high) · 0.5` axis by axis.
#[inline]
pub fn centre<const N: usize>(low: [f64; N], high: [f64; N]) -> [f64; N] {
    core::array::from_fn(|axis| (low[axis] + high[axis]) * 0.5)
}

/// The box about the same centre whose half-extent on each axis is the box's grown by `margin`,
/// and at least `least`: `max(0.5 · (high − low) + margin, least)`. A flat box thus has a depth.
#[inline]
pub fn padded_about_centre<const N: usize>(
    low: [f64; N],
    high: [f64; N],
    (margin, least): (f64, f64),
) -> ([f64; N], [f64; N]) {
    let middle = centre(low, high);
    let half: [f64; N] =
        core::array::from_fn(|axis| (0.5 * (high[axis] - low[axis]) + margin).max(least));
    (
        core::array::from_fn(|axis| middle[axis] - half[axis]),
        core::array::from_fn(|axis| middle[axis] + half[axis]),
    )
}

/// Corner `index` of the box: on each axis `a`, the high bound when bit `a` of `index` is set, the
/// low one otherwise. `0` is the low corner, `2ᴺ − 1` the high one.
#[inline]
pub fn corner<const N: usize>(low: [f64; N], high: [f64; N], index: usize) -> [f64; N] {
    core::array::from_fn(|axis| {
        if index & (1 << axis) == 0 {
            low[axis]
        } else {
            high[axis]
        }
    })
}

/// The eight corners of a box in space, `corner` 0 to 7.
#[inline]
pub fn corners(low: [f64; 3], high: [f64; 3]) -> [[f64; 3]; 8] {
    core::array::from_fn(|index| corner(low, high, index))
}

/// The longest side of the box, `high − low` axis by axis, from `0.0` by `f64::max` in axis order:
/// a NaN side is passed over, and an empty box gives `0.0`.
#[inline]
pub fn longest_side<const N: usize>(low: [f64; N], high: [f64; N]) -> f64 {
    (0..N).fold(0.0f64, |best, axis| best.max(high[axis] - low[axis]))
}

/// The axis the box is longest on, `high − low` compared by `f64::total_cmp`: the last of equal
/// sides, axis 0 for a box of no axis.
#[inline]
pub fn longest_axis<const N: usize>(low: [f64; N], high: [f64; N]) -> usize {
    (0..N)
        .max_by(|&a, &b| (high[a] - low[a]).total_cmp(&(high[b] - low[b])))
        .unwrap_or(0)
}

/// The length of the box's diagonal, `vecn::length(high − low)`: the root of its squared sides
/// summed in axis order.
#[inline]
pub fn diagonal<const N: usize>(low: [f64; N], high: [f64; N]) -> f64 {
    crate::vector::vecn::length(crate::vector::vecn::sub(high, low))
}

/// The squared distance from `point` to the box, in either precision: per axis how far it lies
/// below `low` or above `high`, zero within or where a side is not a number, squared and summed in
/// axis order.
#[inline]
pub fn point_box_distance2<T: Real + PartialOrd, const N: usize>(
    low: [T; N],
    high: [T; N],
    point: [T; N],
) -> T {
    (0..N).fold(T::ZERO, |sum, axis| {
        let below = low[axis] - point[axis];
        let above = point[axis] - high[axis];
        let d = if below > T::ZERO { below } else { T::ZERO };
        let d = if above > d { above } else { d };
        sum + d * d
    })
}

/// Half the surface of the box, `xy + yz + zx` of its sides `high − low`, in either precision:
/// what a tree compares its boxes by. A side neither positive nor a number (an empty or flat box)
/// counts `+0`.
#[inline]
pub fn half_area<T: Real + PartialOrd>(low: [T; 3], high: [T; 3]) -> T {
    let [x, y, z] = [0, 1, 2].map(|axis| {
        let side = high[axis] - low[axis];
        if side > T::ZERO {
            side
        } else {
            T::ZERO
        }
    });
    x * y + y * z + z * x
}

#[cfg(test)]
mod tests;
