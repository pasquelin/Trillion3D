//! The swing-twist joint holding a part to its parent part, at its bone's origin, its limits the
//! human ranges of `anatomy.rs` placed from the body's frame, whatever pose the model rests in.
//! All in the model with the parent part at rest; the caller turns the axes into the bone's frame.
//!
//! 1. The twist axis `t`: toward the part's one child part's joint; for a part with no child part
//!    or several, toward its vertices' mean; for a part holding no vertex, its capsule's axis.
//! 2. The neutral direction `t₀` of the twist axis (`Neutral`): `t` (rest), straight down,
//!    along the parent's twist axis `d` turned sideways as `t` is (the bend taken out), or `t`
//!    turned by the arc from straight down to `d`. A part continuing its parent part's segment (a
//!    twist part kept apart, `twisting`) has `t` for its neutral, its bend and side turn locked by
//!    their nil share, its share of the segment's twist signed as the segment's first part's.
//! 3. The bend axis `b = unit(t₀ × D)`, `D` the direction a bend turns the part toward (`Toward`):
//!    a turn about `b` by the right hand moves `t₀` toward `D`; the body's left across `t₀` where
//!    `t₀ × D` is under `bendAcross`. The normal `n = t₀ × b`: a turn about `n` moves `t₀` toward
//!    `b`, outward where `b` points outward (the sign `σ`, so abduction is outward on both sides).
//!    The twist's sign `τ`: a turn about `t₀` moves `inward`'s face toward the middle.
//! 4. The rest pose in that frame: its side angle `asin(t·b)`, its bend `atan2(−t·n, t·t₀)` taken
//!    a whole turn round where that lies nearer its range; each range widened to hold it
//!    `restMargin` (a degree) inside (a model drawn past the human range keeps its rest, never
//!    kicked by its joints). A bend past its range by less than that margin once weighed by the
//!    cosine of the side angle — the arc it makes near the poles `±b`, where a T-pose arm lies and
//!    its bend tells nothing — is held at the range's end instead. Half cone `(max − min) / 2`,
//!    centre `(max + min) / 2`: the centre direction `c = R(b, bend)·R(n, side)·t₀`. A shoulder's
//!    swing is no box but a cone fixed in the trunk (`shoulderCone`, `trunk.rs`): an ellipse about
//!    the arm raised from straight down toward its side turned toward the front, the same in the
//!    trunk whatever pose the arm rests in; a circle for an arm resting near hanging.
//! 5. The written frame: `t`, and `planeAxis` the bend axis carried back by the arc from `t₀` to
//!    `t` — for a T- or an A-pose arm, an arc about the normal, so the frames are the same joint
//!    —, a shoulder's turned about `t` as its cone needs (`trunk.rs`). The contract's centre
//!    `Q = R(planeAxis, planeCentre)·R(n, normalCentre)`, `n = twistAxis × planeAxis` at rest,
//!    so `Q·t = c`: `normalCentre = asin(c·planeAxis)`, `planeCentre = atan2(−c·n, c·t)`. The
//!    twist limits are measured from `Q`'s frame, as Jolt measures a twist from the parent's
//!    constraint frame: shifted by `Q`'s own twist about `t`, `2·atan2(sin(α/2) sin(β/2),
//!    cos(α/2) cos(β/2))`, so the rest's twist stays 0 of the human range; a shoulder's 0 is the
//!    arm held straight out to its side, however it rests (`trunk.rs`).
//! 6. The rest inside the elliptic cone, as Jolt tests a swing (`swing.rs`): where the shortest
//!    swing from `c` to `t` lies outside the ellipse of the half cones' half sines, both half
//!    sines are widened by the same factor, and `restMargin`. Each half cone ends within a half
//!    turn of the rest, `|centre| + half ≤ π`, as the contract reads a cone; where that leaves the
//!    rest outside, the centre moves toward the rest, no farther than the cone needs to hold it.
//!
//! The root's limits are zero: no joint holds it. Every angle is fdlibm's (`angles.rs`).
use super::anatomy::{range, trunk_cone, Hinge, Inward, Neutral, Range};
use super::angles::{asin, atan2, cos, sin};
use super::names::Role;
use super::roles::DOWN;
use crate::compiler::args::RagdollLaws;
use std::f64::consts::{PI, TAU};
use swing::cone;
use trillion3d_math::vector::vec3::{cross, frame_across, frame_around, unit};
use trillion3d_math::vector::vecn::{add, dot, scale, sub};

mod swing;
mod trunk;

/// A joint's frame and limits, its axes in the model, angles in radians.
pub(super) struct Joint {
    pub twist: [f64; 3],
    pub plane: [f64; 3],
    pub twist_min: f64,
    pub twist_max: f64,
    pub plane_cone: f64,
    pub normal_cone: f64,
    pub plane_centre: f64,
    pub normal_centre: f64,
}

/// What a part's joint is made of, in the model: its role and side, its twist axis at rest, its
/// parent part's (none for the root), its palm (a hand's) and its share of its range — of the
/// bend, the side turn and the twist — where several parts share one (a spine, a neck, a segment
/// and its twist part).
pub(super) struct Rest {
    pub role: Role,
    pub side: i8,
    pub twist: [f64; 3],
    pub parent: Option<[f64; 3]>,
    pub palm: Option<[f64; 3]>,
    pub share: [f64; 3],
    /// Whether it continues its parent part's segment (a twist part kept apart): held straight
    /// on it, turning about its bone alone.
    pub twisting: bool,
    /// The hinge its joint is along a creature's wing or leg, its shoulder, elbow or wrist
    /// (`hinges.rs`); none for any other part.
    pub hinge: Option<Hinge>,
}

/// `v` turned by the shortest arc taking the unit `from` onto the unit `to`.
fn carried(from: [f64; 3], to: [f64; 3], v: [f64; 3]) -> [f64; 3] {
    let (a, c) = (cross(from, to), dot(from, to));
    if c <= -1.0 + 1e-12 {
        let k = frame_across(from);
        return sub(scale(k, 2.0 * dot(k, v)), v);
    }
    add(
        add(scale(v, c), cross(a, v)),
        scale(a, dot(a, v) / (1.0 + c)),
    )
}

/// The unit axis across `t` a turn about which moves `t` toward `toward`, where `t × toward` is
/// `across` long or longer (`bendAcross`); else the body's left across `t`.
fn bend_axis(t: [f64; 3], (toward, left): ([f64; 3], [f64; 3]), across: f64) -> [f64; 3] {
    let bends = cross(t, toward);
    let axis = match dot(bends, bends).sqrt() >= across {
        true => unit(bends),
        false => unit(sub(left, scale(t, dot(left, t)))),
    };
    axis.unwrap_or_else(|| frame_across(t))
}

/// The palm's normal of a hand whose bone points along `t`: the direction across `t` its
/// vertices `points` spread least along; none for a hand under `flatness` as wide as it is thick
/// (`palmFlatness`).
pub(super) fn palm(
    points: &[[f64; 3]],
    (centre, t): ([f64; 3], [f64; 3]),
    flatness: f64,
) -> Option<[f64; 3]> {
    let (e1, e2) = frame_around(t);
    let (mut a, mut b, mut c) = (0.0, 0.0, 0.0);
    for &p in points {
        let d = sub(p, centre);
        let (u, v) = (dot(d, e1), dot(d, e2));
        (a, b, c) = (a + u * u, b + u * v, c + v * v);
    }
    let gap = ((a - c) * (a - c) + 4.0 * b * b).sqrt();
    let (wide, thin) = ((a + c + gap) / 2.0, (a + c - gap) / 2.0);
    let turn = 0.5 * atan2(2.0 * b, a - c);
    let flat = flatness * flatness * thin;
    (wide > flat).then(|| add(scale(e1, -sin(turn)), scale(e2, cos(turn))))
}

/// `range` (degrees) times `share`, in radians, its sign flipped where `sign` is negative.
fn signed([low, high]: [f64; 2], share: f64, sign: f64) -> [f64; 2] {
    let [low, high] = [low, high].map(|v| (v * share).to_radians());
    match sign < 0.0 {
        true => [-high, -low],
        false => [low, high],
    }
}

/// `[low, high]` widened to hold `rest` `margin` inside, radians — `rest` taken whole turns round
/// to where it lies nearest the range —: its middle and its half width. A rest past the range by
/// less than the margin once weighed by `weight` is held at the range's nearest end instead.
fn holding([low, high]: [f64; 2], rest: f64, (weight, margin): (f64, f64)) -> (f64, f64) {
    let past = |r: f64| (low - r).max(r - high).max(0.0);
    let turns = [rest - TAU, rest + TAU].into_iter();
    let rest = turns.fold(rest, |near, r| if past(r) < past(near) { r } else { near });
    let held = match weight * past(rest) < margin {
        true => rest.clamp(low, high),
        false => rest,
    };
    let (low, high) = (low.min(held - margin), high.max(held + margin));
    ((low + high) / 2.0, (high - low) / 2.0)
}

/// Where the twist axis stands unbent (`kind`), `t` its rest, `parent` the parent part's twist
/// axis, `ways` the way a bend turns it and the body's left, `across` as `bend_axis` reads it.
fn unbent(
    kind: Neutral,
    (t, parent): ([f64; 3], [f64; 3]),
    ways: ([f64; 3], [f64; 3]),
    across: f64,
) -> [f64; 3] {
    match kind {
        Neutral::Rest => t,
        Neutral::Down => DOWN,
        Neutral::Along => {
            let across = bend_axis(parent, ways, across);
            let s = dot(t, across).clamp(-1.0, 1.0);
            add(scale(parent, (1.0 - s * s).sqrt()), scale(across, s))
        }
        Neutral::Carried => carried(DOWN, parent, t),
    }
}

/// The centre direction and the half cones of a swing that is its range's box, the twist axis
/// unbent along `neutral` bending about `bend`, `out` the side `at` hangs on: each turn's range —
/// its share of it — held about the rest `margin` inside (`holding`), its middle the centre, its
/// half width the half cone.
fn boxed(
    (range, margin): (&Range, f64),
    at: &Rest,
    (neutral, bend, out): ([f64; 3], [f64; 3], [f64; 3]),
) -> ([f64; 3], (f64, f64)) {
    let (t, normal) = (at.twist, cross(neutral, bend));
    let side = asin(dot(t, bend).clamp(-1.0, 1.0));
    let rest = atan2(-dot(t, normal), dot(t, neutral));
    let (bc, hb) = holding(
        signed(range.bend, at.share[0], 1.0),
        rest,
        (cos(side), margin),
    );
    let side_range = signed(range.side, at.share[1], dot(bend, out));
    let (sc, hs) = holding(side_range, side, (1.0, margin));
    let swung = sub(scale(neutral, cos(bc)), scale(normal, sin(bc)));
    (add(scale(swung, cos(sc)), scale(bend, sin(sc))), (hb, hs))
}

/// The written plane axis of the rest `t`: the bend axis carried from `t₀` onto `t`.
fn written(t: [f64; 3], (neutral, bend): ([f64; 3], [f64; 3])) -> [f64; 3] {
    let plane = carried(neutral, t, bend);
    unit(sub(plane, scale(t, dot(plane, t)))).unwrap_or(plane)
}

/// The turns `(α, β)` taking the rest `t` onto the centre direction `c`, about the plane axis
/// `plane` and about the normal `t × plane`.
fn seen(t: [f64; 3], plane: [f64; 3], c: [f64; 3]) -> (f64, f64) {
    let n = cross(t, plane);
    let beta = asin(dot(c, plane).clamp(-1.0, 1.0));
    (atan2(-dot(c, n), dot(c, t)), beta)
}

/// The root's joint, twisting along `t` and bending about `plane`: no limits, no joint holding it.
fn root(t: [f64; 3], plane: [f64; 3]) -> Joint {
    Joint {
        twist: t,
        plane,
        twist_min: 0.0,
        twist_max: 0.0,
        plane_cone: 0.0,
        normal_cone: 0.0,
        plane_centre: 0.0,
        normal_centre: 0.0,
    }
}

/// The joint of part `at` by the laws `laws`, the body facing `facing`, its left `left`.
pub(super) fn joint(at: &Rest, (facing, left): ([f64; 3], [f64; 3]), laws: &RagdollLaws) -> Joint {
    let range = range(at.role, at.hinge, laws);
    let margin = laws.rest_margin.to_radians();
    let (t, across) = (at.twist, laws.bend_across);
    let ways = (range.toward.way(facing, at.palm), left);
    let Some(parent) = at.parent else {
        return root(t, bend_axis(t, ways, across));
    };
    let neutral = unbent(range.neutral, (t, parent), ways, across);
    let out = scale(left, if at.side > 0 { -1.0 } else { 1.0 });
    let face = match range.inward {
        Inward::Front => facing,
        Inward::Sole => DOWN,
    };
    // The twist's sign from the role's neutral: a twist part's as its segment's first part's.
    let tau = -dot(cross(neutral, face), out);
    let neutral = if at.twisting { t } else { neutral };
    let bend = bend_axis(neutral, ways, across);
    let twist = signed(range.twist, at.share[2], tau);
    let plane = written(t, (neutral, bend));
    // A shoulder's swing fixed in the trunk; a twist part's, as any other's, its range's box.
    let fixed = trunk_cone(at.role, laws).filter(|_| !at.twisting);
    let (centre, halves, plane) = match fixed {
        Some(fixed) => trunk::placed(fixed, t, plane, (out, facing)),
        None => {
            let (centre, halves) = boxed((&range, margin), at, (neutral, bend, out));
            (centre, halves, plane)
        }
    };
    let (alpha, beta) = seen(t, plane, centre);
    let (alpha, beta, plane_cone, normal_cone) = cone(alpha, beta, halves, margin);
    let (a, b) = (alpha / 2.0, beta / 2.0);
    let spin = 2.0 * atan2(sin(a) * sin(b), cos(a) * cos(b));
    // A shoulder's twist counted from the arm held straight out to its side, however it rests.
    let shift = match fixed {
        Some(_) => trunk::shift(t, plane, (alpha, beta), out),
        None => 0.0,
    };
    Joint {
        twist: t,
        plane,
        twist_min: (twist[0] - spin + shift).max(-PI),
        twist_max: (twist[1] - spin + shift).min(PI),
        plane_cone,
        normal_cone,
        plane_centre: alpha,
        normal_centre: beta,
    }
}

#[cfg(test)]
mod tests;
