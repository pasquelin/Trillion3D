//! Chain curves: the one that brings an sRGB byte back to linear, the neutral
//! table of a linear byte, and the one that turns a linear value into an sRGB
//! byte. They depend only on the atlas format, never on the geometry of the levels.
use std::sync::OnceLock;
use trillion3d_math::color::{linear_to_srgb_f32, srgb_to_linear_f32};
use trillion3d_math::scalar::{byte_to_unit_f32, unit_to_byte_f32};

/// The 256 linear-byte values, at their scale: the neutral table.
pub(crate) fn linear_table() -> &'static [f32; 256] {
    static TABLE: OnceLock<[f32; 256]> = OnceLock::new();
    TABLE.get_or_init(|| byte_table(|unit| unit))
}

/// The 256 sRGB-byte values in linear, built once for the whole compilation: the `f32` curve
/// (`srgb_to_linear_f32`), whose rounding the box average accumulates in `f32` then in `f64`.
pub(crate) fn srgb_table() -> &'static [f32; 256] {
    static TABLE: OnceLock<[f32; 256]> = OnceLock::new();
    TABLE.get_or_init(|| byte_table(srgb_to_linear_f32))
}

/// The curve `of` at each of the 256 byte values, each at its unit scale.
fn byte_table(of: impl Fn(f32) -> f32) -> [f32; 256] {
    std::array::from_fn(|value| of(byte_to_unit_f32(value as u8)))
}

/// A linear value as an sRGB byte: the `f32` curve, clamped to `[0, 1]`, times 255, rounded.
fn curve_byte(value: f32) -> u8 {
    unit_to_byte_f32(linear_to_srgb_f32(value))
}

/// Per byte, the least `f32` of `[0, 1]` the curve brings to it or above, by bisection on the
/// floats' bits: the curve never falls there (`tests`). The first is the floor of nothing.
fn byte_floors() -> &'static [f32; 256] {
    static TABLE: OnceLock<[f32; 256]> = OnceLock::new();
    TABLE.get_or_init(|| {
        std::array::from_fn(|byte| {
            if byte == 0 {
                return f32::NEG_INFINITY;
            }
            let (mut low, mut high) = (0u32, 1.0f32.to_bits());
            while high - low > 1 {
                let middle = low + (high - low) / 2;
                if usize::from(curve_byte(f32::from_bits(middle))) >= byte {
                    high = middle;
                } else {
                    low = middle;
                }
            }
            f32::from_bits(high)
        })
    })
}

/// [`curve_byte`] of `value`, by eight comparisons against the bytes' floors: every texel of a
/// colour level passes here, and the curve is a power. A NaN passes no floor, and is 0 either way.
pub(crate) fn linear_to_srgb(value: f32) -> u8 {
    let floors = byte_floors();
    let mut byte = 0usize;
    for step in [128, 64, 32, 16, 8, 4, 2, 1] {
        if value >= floors[byte + step] {
            byte += step;
        }
    }
    byte as u8
}

#[cfg(test)]
mod tests {
    use super::*;
    use rayon::prelude::*;

    // The curve: the search and the power agree on floats spread over `[0, 1]`, at either side of
    // every floor, and on what lies outside. Every float of `[0, 1]` was checked once by hand.
    #[test]
    fn the_floors_give_the_curves_bytes() {
        (0..=1.0f32.to_bits() / 251)
            .into_par_iter()
            .for_each(|step| {
                let value = f32::from_bits(step * 251);
                assert_eq!(linear_to_srgb(value), curve_byte(value), "at {value}");
            });
        for &floor in &byte_floors()[1..] {
            for value in [floor, floor.next_down(), floor.next_up()] {
                assert_eq!(linear_to_srgb(value), curve_byte(value), "at {value}");
            }
        }
        for value in [
            f32::NAN,
            -f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -0.0,
            -1.0,
            1.5,
        ] {
            assert_eq!(linear_to_srgb(value), curve_byte(value), "at {value}");
        }
    }
}
