//! The fit's angles in fdlibm's arithmetic, the same bits native and in the WebAssembly compiler
//! whatever the platform's own library gives: the maths crate's sine (`scalar::trig::sin`) and arc
//! cosine (`scalar::acos::acos`), the cosine `sin(π/2 − x)` as that crate takes it
//! (`max_stretch`), and the arc sine and the angle of a pair made of them.
use std::f64::consts::{FRAC_PI_2, PI};
pub(super) use trillion3d_math::scalar::acos::acos;
pub(super) use trillion3d_math::scalar::trig::sin;

/// cos x, as `sin(π/2 − x)`.
pub(super) fn cos(x: f64) -> f64 {
    sin(FRAC_PI_2 - x)
}

/// The arc sine of `x`, in `[−π/2, π/2]`: `π/2 − acos(x)`.
pub(super) fn asin(x: f64) -> f64 {
    FRAC_PI_2 - acos(x)
}

/// The angle of `(x, y)` from `+x`, in `[−π, π]`, of `y`'s sign — `atan2(y, x)` —, 0 for the
/// origin: the arc cosine of the smaller of its two cosines, never of one near ±1, where an arc
/// cosine loses its digits.
pub(super) fn atan2(y: f64, x: f64) -> f64 {
    let r = (x * x + y * y).sqrt();
    if r <= 0.0 {
        return 0.0;
    }
    let (c, s) = (x / r, y.abs() / r);
    let angle = if c.abs() <= s {
        acos(c)
    } else if c > 0.0 {
        asin(s)
    } else {
        PI - asin(s)
    };
    if y.is_sign_negative() {
        -angle
    } else {
        angle
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The platform's own functions, within a few units of the last place on the angles the fit
    /// reads: every quadrant, the axes, the origin.
    #[test]
    fn the_angles_are_the_platforms_to_the_last_digits() {
        let near = |a: f64, b: f64| (a - b).abs() <= 4.0 * f64::EPSILON * b.abs().max(1.0);
        for k in -40..=40 {
            let x = f64::from(k) * 0.1;
            assert!(near(cos(x), x.cos()) && near(sin(x), x.sin()), "{x}");
            let u = f64::from(k) / 40.0;
            assert!(near(asin(u), u.asin()), "{u}");
            for (y, x) in [
                (u, 1.0),
                (u, -1.0),
                (1.0, u),
                (-1.0, u),
                (u, 1e-9),
                (1e-12, -u),
            ] {
                assert!(near(atan2(y, x), y.atan2(x)), "atan2({y}, {x})");
            }
        }
        assert_eq!(atan2(0.0, 0.0), 0.0);
        assert_eq!(atan2(-0.0, -1.0), -PI);
    }
}
