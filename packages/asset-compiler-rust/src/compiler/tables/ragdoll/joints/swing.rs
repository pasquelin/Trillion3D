//! A joint's swing cone held about the rest pose, as Jolt holds a part in it
//! (`SwingTwistConstraintPart.h`): the shortest swing from the cone's middle as a quaternion, its
//! parts about the plane and the normal axes over the sines of the half cones' halves, the sum of
//! their squares 1 on the cone's edge. A rest the cone leaves out widens it; each half cone ends
//! within a half turn of the rest, its middle moved toward the rest where the cone must.
use super::super::angles::{asin, cos, sin};
use std::f64::consts::PI;

/// How far short of a half turn from the rest a cone ends: more than the rounding of the `f32`
/// numbers it is written in.
const SLACK: f64 = 1e-6;
/// The halvings of the step that moves a cone's centre toward the rest.
const STEPS: usize = 24;

/// Whether the half cones `(plane, normal)` about the centre `(α, β)` each end within a half turn
/// of the rest, `SLACK` short of it, as the contract reads a cone.
pub(super) fn fits(alpha: f64, beta: f64, (plane, normal): (f64, f64)) -> bool {
    alpha.abs() + plane <= PI - SLACK && beta.abs() + normal <= PI - SLACK
}

/// How far out the rest lies in the cone of the half cones `(plane, normal)` about the centre
/// `(α, β)`, as Jolt tests a swing: 1 on the edge.
pub(super) fn reach(alpha: f64, beta: f64, (plane, normal): (f64, f64)) -> f64 {
    // The rest seen from the centre's frame: `(cos α cos β, −cos α sin β, sin α)`.
    let (vp, vn) = (-cos(alpha) * sin(beta), sin(alpha));
    if vp * vp + vn * vn <= 0.0 {
        return 0.0;
    }
    // The shortest swing onto it, `(0, −vn, vp) / √(2 (1 + cos α cos β))`; none for the rest
    // half a turn from the centre.
    let half = (2.0 * (1.0 + cos(alpha) * cos(beta))).sqrt();
    if half <= 0.0 {
        return f64::INFINITY;
    }
    let (sp, sn) = (-vn / half / sin(plane / 2.0), vp / half / sin(normal / 2.0));
    sp * sp + sn * sn
}

/// The half cones `(plane, normal)` about the centre `(α, β)`: where the rest lies outside the
/// cone they make, their half sines widened by the factor that holds it, and `margin`, radians;
/// each ending within a half turn of the rest, `SLACK` short of it.
fn inside(alpha: f64, beta: f64, (plane, normal): (f64, f64), margin: f64) -> (f64, f64) {
    let k = reach(alpha, beta, (plane, normal)).sqrt();
    let held = |half: f64, centre: f64| {
        let wide = if k > 1.0 {
            2.0 * asin((k * sin(half / 2.0)).min(1.0)) + margin
        } else {
            half
        };
        wide.min(PI - SLACK - centre.abs()).max(0.0)
    };
    (held(plane, alpha), held(normal, beta))
}

/// The swing cone, `(α, β)` and its half cones: the centre `(α, β)` with the half cones `halves`
/// held about the rest `margin` inside, radians (`inside`); where they then miss it, the centre
/// moved toward the rest — its turns scaled down by halving steps — no farther than the cone needs
/// to hold it.
pub(super) fn cone(
    alpha: f64,
    beta: f64,
    halves: (f64, f64),
    margin: f64,
) -> (f64, f64, f64, f64) {
    let held = |f: f64| {
        let (a, b) = (alpha * f, beta * f);
        let (plane, normal) = inside(a, b, halves, margin);
        (reach(a, b, (plane, normal)) <= 1.0, (a, b, plane, normal))
    };
    let (holds, mut found) = held(1.0);
    if holds {
        return found;
    }
    // The rest at the centre holds: the step only ever moves toward a cone holding it.
    found = held(0.0).1;
    let (mut near, mut far) = (0.0, 1.0);
    for _ in 0..STEPS {
        let middle = (near + far) / 2.0;
        match held(middle) {
            (true, wider) => (near, found) = (middle, wider),
            (false, _) => far = middle,
        }
    }
    found
}
