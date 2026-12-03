//! A shoulder's cone and twist against the ranges a person's arm keeps (AAOS): which directions the
//! cone holds and how far the arm turns held out, whatever pose the model rests in.
use super::*;

/// The left arm raised `up` degrees from hanging in the plane turned `plane` degrees from its side
/// toward the front: out to its side at 0, forward at 90, behind at −90.
fn raised(up: f64, plane: f64) -> [f64; 3] {
    let (r, p) = (up.to_radians(), plane.to_radians());
    [r.sin() * p.cos(), -r.cos(), r.sin() * p.sin()]
}

/// The right arm the left's mirror: its side is the body's right, `-X`.
fn mirrored(side: i8, [x, y, z]: [f64; 3]) -> [f64; 3] {
    [if side < 0 { x } else { -x }, y, z]
}

#[test]
fn a_shoulder_lets_the_arm_rise_overhead_and_draw_back_50_degrees_never_swing_straight_back() {
    // An arm hanging, hanging 10° back, in an A- and a T-pose, either side, as Jolt tests a swing:
    // within the cone up, forward, out, hanging, drawn back 50°; out straight back, back and up
    // 45°. In an A- or a T-pose the ellipse (AAOS: extension 50 to 60, horizontal abduction 45,
    // adduction 130) holds the hand behind the back (drawn back 40°, 10° in), on the other
    // shoulder (30° past forward) and behind the head (raised 120°, 20° back), never the arm drawn
    // back 60°, 60° behind the frontal plane or 50° past forward. Jolt's sums: 0.89, 0.36, 0.25,
    // 0.44, 0.94, 0.85, 0.77, 0.62; 1.44, 1.34, 1.07, 1.07, 1.07. Hanging, the whole circle of
    // 117°, its two turns even (61° at most 10° back): up 0.92, back 50° 0.86, straight back 1.10.
    let within = [
        (180.0, 0.0),
        (90.0, 90.0),
        (90.0, 0.0),
        (0.0, 0.0),
        (50.0, -90.0),
    ];
    let beyond = [(90.0, -90.0), (135.0, -90.0)];
    let ellipse = [(40.0, -100.0), (90.0, 120.0), (120.0, -20.0)];
    let narrow = [(60.0, -90.0), (90.0, -60.0), (90.0, 140.0)];
    let s = std::f64::consts::FRAC_1_SQRT_2;
    for (rest, whole) in [
        ([0.0, -1.0, 0.0], false),
        (raised(10.0, -90.0), false),
        ([s, -s, 0.0], true),
        ([1.0, 0.0, 0.0], true),
    ] {
        let mut ways = within.map(|d| (d, true)).to_vec();
        ways.extend(beyond.map(|d| (d, false)));
        if whole {
            ways.extend(ellipse.map(|d| (d, true)));
            ways.extend(narrow.map(|d| (d, false)));
        }
        for side in [-1, 1] {
            let j = joint_of(Role::UpperArm, side, mirrored(side, rest), UP);
            for &((up, plane), held) in &ways {
                let reach = jolt(&j, mirrored(side, raised(up, plane)));
                let what = format!("{rest:?} side {side}, {up}° in {plane}°: {reach:.4}");
                assert_eq!(reach <= 1.0, held, "{what} of {}", degrees(&j));
            }
        }
    }
}

#[test]
fn a_shoulder_turns_the_arm_held_out_90_degrees_out_and_70_in_however_it_rests() {
    // AAOS measures a shoulder's rotation with the arm held out to its side. An arm hanging, in an
    // A-pose or in a T-pose, carried there by the shortest arc, as Jolt counts its twist — from
    // the cone's middle's frame carried onto it by the shortest arc —, lies 90° above its least
    // twist on the left, external, and 70° on the right, internal, its twist's sign mirrored.
    let s = std::f64::consts::FRAC_1_SQRT_2;
    for rest in [[0.0, -1.0, 0.0], [s, -s, 0.0], [1.0, 0.0, 0.0]] {
        for side in [-1, 1] {
            let (t, out) = (mirrored(side, rest), mirrored(side, [1.0, 0.0, 0.0]));
            let j = joint_of(Role::UpperArm, side, t, UP);
            let n = cross(j.twist, j.plane);
            let middle = |v| turned(j.plane, j.plane_centre, turned(n, j.normal_centre, v));
            let from = carried(middle(j.twist), out, middle(j.plane));
            let to = carried(t, out, j.plane);
            let twist = dot(cross(from, to), out).atan2(dot(from, to));
            let above = (twist - j.twist_min).to_degrees();
            let want = if side < 0 { 90.0 } else { 70.0 };
            let what = format!(
                "{rest:?} side {side}: {above}° above the least, {}",
                degrees(&j)
            );
            assert!((above - want).abs() < 1e-6, "{what}");
        }
    }
}
