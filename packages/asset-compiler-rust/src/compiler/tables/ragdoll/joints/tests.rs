use super::super::roles::UP;
use super::*;

/// The body's facing, `+Z`, and its left, `+X`.
const BODY: ([f64; 3], [f64; 3]) = ([0.0, 0.0, 1.0], [1.0, 0.0, 0.0]);

/// The joint of a part of `role` on `side` (−1 left) twisting along `twist`, under a part
/// twisting along `parent`, its whole range its own.
fn joint_of(role: Role, side: i8, twist: [f64; 3], parent: [f64; 3]) -> Joint {
    let at = Rest {
        role,
        side,
        twist,
        parent: Some(parent),
        palm: None,
        share: [1.0; 3],
        twisting: false,
        hinge: None,
    };
    joint(&at, BODY, &RagdollLaws::default())
}

/// How far inside its limits a rest pose is held as made (`restMargin`): a degree, radians.
const MARGIN: f64 = PI / 180.0;

/// `v` made unit.
fn along(v: [f64; 3]) -> [f64; 3] {
    unit(v).expect("a direction")
}

/// `v` turned by `angle` about the unit `axis`.
fn turned(axis: [f64; 3], angle: f64, v: [f64; 3]) -> [f64; 3] {
    let across = add(scale(v, angle.cos()), scale(cross(axis, v), angle.sin()));
    add(across, scale(axis, dot(axis, v) * (1.0 - angle.cos())))
}

/// How far out the direction `d` of the twist axis lies in the swing cone of `j`, as Jolt tests a
/// swing (`SwingTwistConstraintPart.h`): the shortest swing from the cone's middle onto `d` as a
/// quaternion, its parts about the middle's plane and normal axes over the sines of the half
/// cones' halves, squared and summed — 1 on the edge.
fn jolt(j: &Joint, d: [f64; 3]) -> f64 {
    let n = cross(j.twist, j.plane);
    let middle = |v| turned(j.plane, j.plane_centre, turned(n, j.normal_centre, v));
    let (x, d) = (middle(j.twist), along(d));
    let swing = scale(cross(x, d), 1.0 / (2.0 * (1.0 + dot(x, d))).sqrt());
    let part = |axis, half: f64| dot(swing, middle(axis)) / (half / 2.0).sin();
    part(j.plane, j.plane_cone).powi(2) + part(n, j.normal_cone).powi(2)
}

/// Whether the cone of `j` ends within a half turn of the rest, as the contract reads a cone, and
/// holds the rest as Jolt tests a swing — a billionth over for the rounding of another sum —, its
/// twist, counted from the cone's middle, within the twist limits.
fn sound(j: &Joint) -> bool {
    let centres = [j.plane_centre, j.normal_centre];
    let cones = [j.plane_cone, j.normal_cone];
    let within = (centres.iter().zip(cones)).all(|(c, h)| c.abs() + h <= PI);
    let (a, b) = (j.plane_centre / 2.0, j.normal_centre / 2.0);
    let rest = -2.0 * (a.sin() * b.sin()).atan2(a.cos() * b.cos());
    let twisted = (j.twist_min..=j.twist_max).contains(&rest);
    within && twisted && jolt(j, j.twist) <= 1.0 + 1e-9
}

/// The cones and the centres of `j`, in degrees.
fn degrees(j: &Joint) -> String {
    let d = [j.plane_cone, j.normal_cone, j.plane_centre, j.normal_centre].map(f64::to_degrees);
    format!(
        "cones {:.2}° and {:.2}° about {:.2}° and {:.2}°",
        d[0], d[1], d[2], d[3]
    )
}

#[test]
fn a_t_posed_shoulder_is_one_shoulder_whatever_noise_its_arm_carries() {
    // Arms straight out sideways, where a bend means nothing: exact, of signed zeros, or a
    // hundredth off, the shoulder a human's (an ellipse of 95° across and 120° up and down),
    // never one turning all round.
    let arms = [
        (-1, [1.0, 0.0, 0.0]),
        (-1, [1.0, 0.0, -0.0]),
        (1, [-1.0, 0.0, 0.0]),
        (1, [-1.0, -0.0, 0.0]),
        (-1, along([1.0, 0.01, -0.001])),
        (-1, along([1.0, 0.01, 0.001])),
    ];
    let joints = arms.map(|(side, t)| joint_of(Role::UpperArm, side, t, UP));
    let first = &joints[0];
    let near = |a: f64, b: f64| (a.abs() - b.abs()).abs() <= 1f64.to_radians();
    let degree = |angle: f64, want: f64| (angle.to_degrees() - want).abs() < 0.01;
    for ((_, t), j) in arms.iter().zip(&joints) {
        let what = format!("{t:?}: {}", degrees(j));
        let human = degree(j.plane_cone, 95.0) && degree(j.normal_cone, 120.0);
        assert!(human && sound(j), "{what}");
        let cones = near(j.plane_cone, first.plane_cone) && near(j.normal_cone, first.normal_cone);
        let centres =
            near(j.plane_centre, first.plane_centre) && near(j.normal_centre, first.normal_centre);
        assert!(cones && centres, "{what}, the first {}", degrees(first));
    }
}

#[test]
fn a_shoulder_an_elbow_a_hip_and_a_knee_are_a_persons_whatever_pose_the_model_rests_in() {
    // An arm in an A-pose or in a T-pose, its elbow straight: one shoulder — an ellipse of 95°
    // across and 120° up and down —, hanging the circle of 117° (`shoulderCone`); one elbow,
    // a hinge of 148° with 5° of side play, its cone's middle 71° into its flexion.
    let s = std::f64::consts::FRAC_1_SQRT_2;
    let degree = |angle: f64, want: f64| (angle.to_degrees() - want).abs() < 0.01;
    let (round, ellipse) = ((117.0, 117.0), (95.0, 120.0));
    for (t, cones) in [
        ([0.0, -1.0, 0.0], round),
        ([s, -s, 0.0], ellipse),
        ([1.0, 0.0, 0.0], ellipse),
    ] {
        let shoulder = joint_of(Role::UpperArm, -1, t, UP);
        let elbow = joint_of(Role::LowerArm, -1, t, t);
        let what = format!(
            "{t:?}: shoulder {}, elbow {}",
            degrees(&shoulder),
            degrees(&elbow)
        );
        let arm = degree(shoulder.plane_cone, cones.0) && degree(shoulder.normal_cone, cones.1);
        let hinge = degree(elbow.plane_cone, 74.0) && degree(elbow.normal_cone, 5.0);
        assert!(arm && hinge && sound(&shoulder) && sound(&elbow), "{what}");
        let middle = degree(elbow.plane_centre.abs(), 71.0) && elbow.normal_centre.abs() < 1e-9;
        assert!(middle, "{what}");
    }
    // A leg standing: a hip of 150° of bend and 75° sideways, a knee of 143° with 5° of play.
    let down = [0.0, -1.0, 0.0];
    let (hip, knee) = (
        joint_of(Role::Thigh, -1, down, UP),
        joint_of(Role::Calf, -1, down, down),
    );
    let what = format!("hip {}, knee {}", degrees(&hip), degrees(&knee));
    let hip_sound = degree(hip.plane_cone, 75.0) && degree(hip.normal_cone, 37.5) && sound(&hip);
    let knee_sound = degree(knee.plane_cone, 71.5) && degree(knee.normal_cone, 5.0);
    assert!(hip_sound && knee_sound && sound(&knee), "{what}");
}

#[test]
fn a_cone_ends_within_a_half_turn_of_the_rest_and_holds_it_wherever_the_arm_rests() {
    // An arm hanging, raised overhead, reaching forward, drawn back 50°, across the chest, on
    // either side: each cone one the contract reads, its middle moved toward the rest where a
    // human's cone about its own middle would turn past a half turn.
    let (c, s) = (50f64.to_radians().cos(), 50f64.to_radians().sin());
    let across = along([-0.5, -0.5, 0.7]);
    for t in [
        [0.0, -1.0, 0.0],
        [0.0, 1.0, 0.0],
        [0.0, 0.0, 1.0],
        [0.0, -c, -s],
        across,
    ] {
        for side in [-1, 1] {
            let t = if side < 0 { t } else { [-t[0], t[1], t[2]] };
            let j = joint_of(Role::UpperArm, side, t, UP);
            assert!(sound(&j), "{t:?}, side {side}: {}", degrees(&j));
        }
    }
}

#[test]
fn a_twist_part_is_held_straight_on_its_segment_turning_its_share_of_the_twist() {
    // An upper arm's twist part, its segment of two parts: locked a degree about its rest, half
    // the shoulder's 160° of twist, external and internal as the shoulder's own.
    let t = [1.0, 0.0, 0.0];
    let at = Rest {
        role: Role::UpperArm,
        side: -1,
        twist: t,
        parent: Some(t),
        palm: None,
        share: [0.0, 0.0, 0.5],
        twisting: true,
        hinge: None,
    };
    let j = joint(&at, BODY, &RagdollLaws::default());
    let twist = [j.twist_min, j.twist_max].map(f64::to_degrees);
    let what = format!("{}, twist {twist:?}°", degrees(&j));
    let locked = j.plane_cone <= 1.001 * MARGIN && j.normal_cone <= 1.001 * MARGIN;
    assert!(locked && sound(&j), "{what}");
    let shared = (twist[0] + 45.0).abs() < 1e-9 && (twist[1] - 35.0).abs() < 1e-9;
    assert!(shared, "{what}");
}

#[test]
fn a_cone_holds_its_rest_as_jolt_tests_a_swing_wherever_its_middle_lies() {
    // Middles 20° to 120° from the rest about either axis, cones long one way and short the
    // other: each cone, widened or moved toward the rest, holds it by Jolt's own sum, and ends
    // within a half turn of it.
    let turns = [-120.0, -60.0, -20.0, 20.0, 60.0, 120.0].map(f64::to_radians);
    let halves = [(150.0_f64, 40.0_f64), (40.0, 150.0), (100.0, 60.0)];
    for (alpha, beta) in turns.iter().flat_map(|&a| turns.map(|b| (a, b))) {
        for (plane, normal) in halves {
            let (a, b, p, n) = cone(
                alpha,
                beta,
                (plane.to_radians(), normal.to_radians()),
                MARGIN,
            );
            let j = Joint {
                twist: [1.0, 0.0, 0.0],
                plane: [0.0, 1.0, 0.0],
                twist_min: 0.0,
                twist_max: 0.0,
                plane_cone: p,
                normal_cone: n,
                plane_centre: a,
                normal_centre: b,
            };
            let reach = jolt(&j, j.twist);
            let within = a.abs() + p <= PI && b.abs() + n <= PI;
            let what = format!("{plane}° and {normal}° about {alpha} and {beta}: {reach}");
            assert!(within && reach <= 1.0 + 1e-9, "{what}, {}", degrees(&j));
        }
    }
    // A rest the ratio of its angle to the half cones holds (0.96) lies out of the cone by Jolt's
    // sum, as the fit reads it: about the centre (70.33°, 111.2°), half cones 150° and 40°, Jolt's
    // swing onto it `(0, −sin α, −cos α sin β) / √(2 (1 + cos α cos β))` =
    // `(0, −0.94165, −0.31382) / 1.32535` over `sin 75°` and `sin 20°`, squared: 0.5410 + 0.4793.
    let [alpha, beta, plane, normal] = [70.33, 111.2, 150.0, 40.0].map(f64::to_radians);
    let fit = swing::reach(alpha, beta, (plane, normal));
    assert!((fit - 1.0203).abs() < 1e-3, "{fit}");
}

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
