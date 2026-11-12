//! A swing cone fixed in the trunk (`anatomy::Cone`, a shoulder's), the same in the body whatever
//! pose the part rests in, and its twist's zero.
//!
//! - Its middle `c`: the part raised `r` from straight down toward the side it hangs on, turned
//!   toward the front (`level`); `u = UP·sin r + level·cos r` the way from `c` toward overhead.
//! - An ellipse, `up` toward overhead and toward hanging, `across` across the body: the written
//!   plane axis turned about the twist axis `t` so that the cone's own plane axis points from `c`
//!   along `u`, `p = unit(u (t·c) − c (t·u))` — the rest then turned onto `c` by
//!   `β = atan2(−t·u, t·c)` about the normal and `α = asin(t·(c × u))` about `p` —, the one of
//!   `±p` nearer the bend axis carried onto the rest. Each half cone ends within a half turn of
//!   the rest, as the contract reads a cone, else:
//! - a circle, `round` every way, for a rest along the ellipse's long axis and far from `c` (an
//!   arm hanging): the plane axis turned so that the two turns are even, `tan δ = √(t·c)` from
//!   the arc toward `c`, the most room a circle keeps within a half turn of the rest; the carried
//!   bend axis for a rest a quarter turn or more from `c`.
//! - The twist's zero: the rest carried by the shortest arc to the part straight out to its side
//!   `out`, where AAOS measures a shoulder's rotation, then to `c`. Jolt counts a twist from the
//!   middle's frame carried by the shortest arc, where the rest carried straight to `c` stands
//!   (`joints.rs`); the two differ by the turn about `c` the triangle of the rest, `out` and `c`
//!   makes, its area `E = 2·atan2(t·(out × c), 1 + t·out + out·c + c·t)`, added to the twist
//!   limits: 0 for a rest straight out, as a T-pose arm.
use super::super::anatomy::Cone;
use super::super::angles::{atan2, cos, sin};
use super::super::roles::UP;
use super::swing::fits;
use super::{seen, DOWN};
use trillion3d_math::vector::vec3::{cross, unit};
use trillion3d_math::vector::vecn::{add, dot, scale, sub};

/// `p` or its opposite, the one nearer `near`.
fn nearer(p: [f64; 3], near: [f64; 3]) -> [f64; 3] {
    match dot(p, near) < 0.0 {
        true => scale(p, -1.0),
        false => p,
    }
}

/// The plane axis across the rest `t` that turns it onto the middle `c` by even turns about the
/// axis and about its normal, the one nearer `plane`; `plane` for a middle a quarter turn or more
/// from the rest.
fn balanced(t: [f64; 3], c: [f64; 3], plane: [f64; 3]) -> [f64; 3] {
    let near = dot(t, c);
    if near <= 0.0 {
        return plane;
    }
    let (along, about) = (sub(c, scale(t, near)), scale(cross(t, c), near.sqrt()));
    let even = [add(along, about), sub(along, about)]
        .into_iter()
        .filter_map(unit);
    even.max_by(|a, b| dot(*a, plane).abs().total_cmp(&dot(*b, plane).abs()))
        .map_or(plane, |p| nearer(p, plane))
}

/// The cone `fixed` of the part resting along `t`, `plane` the bend axis carried onto it, `out`
/// the side it hangs on, `facing` the body's front: its middle, its half cones `(plane, normal)`
/// and its plane axis.
pub(super) fn placed(
    fixed: Cone,
    t: [f64; 3],
    plane: [f64; 3],
    (out, facing): ([f64; 3], [f64; 3]),
) -> ([f64; 3], (f64, f64), [f64; 3]) {
    let (raised, forward) = (fixed.raised.to_radians(), fixed.forward.to_radians());
    let level = add(scale(out, cos(forward)), scale(facing, sin(forward)));
    let c = add(scale(DOWN, cos(raised)), scale(level, sin(raised)));
    let up = add(scale(UP, sin(raised)), scale(level, cos(raised)));
    let ellipse = (fixed.across.to_radians(), fixed.up.to_radians());
    let upright = unit(sub(scale(up, dot(t, c)), scale(c, dot(t, up))));
    if let Some(p) = upright.map(|p| nearer(p, plane)) {
        let (alpha, beta) = seen(t, p, c);
        if fits(alpha, beta, ellipse) {
            return (c, ellipse, p);
        }
    }
    let round = fixed.round.to_radians();
    (c, (round, round), balanced(t, c, plane))
}

/// How far the twist's zero turns about the cone's middle `(α, β)`, of the plane axis `plane`,
/// from the rest `t` carried straight to it: the area of the triangle of the rest, the part
/// straight out to its side `out` and the middle.
pub(super) fn shift(t: [f64; 3], plane: [f64; 3], (alpha, beta): (f64, f64), out: [f64; 3]) -> f64 {
    let swung = sub(scale(t, cos(alpha)), scale(cross(t, plane), sin(alpha)));
    let c = add(scale(swung, cos(beta)), scale(plane, sin(beta)));
    let (x, w) = (
        dot(t, cross(out, c)),
        1.0 + dot(t, out) + dot(out, c) + dot(c, t),
    );
    // The turn as the quaternion `(w, x·c)`, taken the short way round.
    2.0 * atan2(x * w.signum(), w.abs())
}
