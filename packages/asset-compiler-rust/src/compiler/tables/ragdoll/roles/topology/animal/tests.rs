//! A creature's parts read from its tree (`animal.rs`, `roles.rs`) and its ragdoll written
//! (`write.rs`): a dog — its hind and fore legs, its tail, its trunk, neck and head no person's —
//! and a bird — its legs, its tail, its wings —, each facing the way it goes; each limb's joints
//! its kind's (`anatomy.rs`): its stifles, hocks, elbows and carpi hinges bending their kind's
//! way, never straight where its kind's never are, its tail of cones, its wings folding at the
//! elbow forward and at the wrist back.
use super::super::super::super::anatomy::Hinge;
use super::super::super::super::hinges::hinges;
use super::super::super::super::write::table;
use super::super::super::assign;
use super::super::tests::Skeleton;
use super::*;
use crate::compiler::args::RagdollSettings;
use serde_json::Value;
use trillion3d_math::vector::vec3::cross;
use trillion3d_math::vector::vecn::lerp;

/// A dog's left hind leg, its joints from its hip to its paw: its stifle forward, its hock back.
const HIND: [[f64; 3]; 4] = [
    [0.08, 0.51, -0.25],
    [0.08, 0.34, -0.19],
    [0.08, 0.17, -0.27],
    [0.08, 0.0, -0.22],
];
/// A dog's left fore leg, from its shoulder to its paw: its elbow back.
const FORE: [[f64; 3]; 4] = [
    [0.08, 0.51, 0.25],
    [0.08, 0.34, 0.2],
    [0.08, 0.17, 0.22],
    [0.08, 0.0, 0.27],
];
/// A bird's left leg, from its hip to its foot: its knee forward, its ankle back.
const LEG: [[f64; 3]; 4] = [
    [0.04, 0.27, -0.05],
    [0.04, 0.2, 0.02],
    [0.04, 0.1, -0.03],
    [0.04, 0.0, 0.0],
];
/// A bird's left wing, spread, from its shoulder to its tip.
const WING: [[f64; 3]; 4] = [
    [0.05, 0.34, 0.1],
    [0.17, 0.34, 0.1],
    [0.29, 0.34, 0.1],
    [0.41, 0.34, 0.1],
];

/// A part from the joint `from` to `to` under `parent`, its vertices along it: its rank.
fn bone(body: &mut Skeleton, [from, to]: [[f64; 3]; 2], parent: Option<usize>) -> usize {
    let at = body.part(from, parent);
    let points = (0..=8).map(|k| lerp(from, to, f64::from(k) / 8.0));
    body.parts[at].mean = lerp(from, to, 0.5);
    body.parts[at].points = points.collect();
    at
}

/// A chain of parts through `joints` under `parent`, the last ending at `joints`' last: their
/// ranks, from the body out.
fn chain(body: &mut Skeleton, joints: &[[f64; 3]], parent: usize) -> Vec<usize> {
    let mut above = parent;
    let parts = joints.windows(2).map(|pair| {
        above = bone(body, [pair[0], pair[1]], Some(above));
        above
    });
    parts.collect()
}

/// `joints` on the body's left (`+X`), then on its right.
fn both(joints: &[[f64; 3]]) -> [Vec<[f64; 3]>; 2] {
    [1.0, -1.0].map(|side| joints.iter().map(|&[x, y, z]| [side * x, y, z]).collect())
}

/// A body's limbs: its hind legs, its fore legs or its wings — left, then right —, and its tail.
struct Limbs {
    hind: [Vec<usize>; 2],
    front: [Vec<usize>; 2],
    tail: Vec<usize>,
}

/// A dog facing `+Z`, its hips 0.56 m high: hips, spine, chest, neck and head; a hind leg each
/// side from the hips through the joints `hind` lists (`HIND`: three parts down to the ground), a
/// fore leg from the chest through those `fore` lists (`FORE`); a tail of three parts behind.
fn dog(hind: &[[f64; 3]], fore: &[[f64; 3]]) -> (Skeleton, Limbs) {
    let mut body = Skeleton::default();
    let hips = bone(&mut body, [[0.0, 0.56, -0.25], [0.0, 0.56, 0.0]], None);
    let spine = bone(&mut body, [[0.0, 0.56, 0.0], [0.0, 0.56, 0.25]], Some(hips));
    let chest = bone(&mut body, [[0.0, 0.56, 0.25], [0.0, 0.6, 0.4]], Some(spine));
    let neck = bone(&mut body, [[0.0, 0.6, 0.4], [0.0, 0.66, 0.55]], Some(chest));
    bone(&mut body, [[0.0, 0.66, 0.55], [0.0, 0.7, 0.75]], Some(neck));
    let tail = [
        [0.0, 0.58, -0.37],
        [0.0, 0.58, -0.49],
        [0.0, 0.57, -0.61],
        [0.0, 0.55, -0.73],
    ];
    let limbs = Limbs {
        hind: both(hind).map(|leg| chain(&mut body, &leg, hips)),
        front: both(fore).map(|leg| chain(&mut body, &leg, chest)),
        tail: chain(&mut body, &tail, hips),
    };
    (body, limbs)
}

/// A bird facing `+Z`, its hips 0.3 m high: hips, chest, neck and head; a leg each side from the
/// hips through the joints `leg` lists (`LEG`: three parts down to the ground); a wing each side
/// from the chest through those `wing` lists (`WING`: three parts); a tail of one part behind.
fn bird(leg: &[[f64; 3]], wing: &[[f64; 3]]) -> (Skeleton, Limbs) {
    let mut body = Skeleton::default();
    let hips = bone(&mut body, [[0.0, 0.3, -0.05], [0.0, 0.32, 0.07]], None);
    let chest = bone(
        &mut body,
        [[0.0, 0.32, 0.07], [0.0, 0.36, 0.17]],
        Some(hips),
    );
    let neck = bone(
        &mut body,
        [[0.0, 0.36, 0.17], [0.0, 0.46, 0.17]],
        Some(chest),
    );
    bone(
        &mut body,
        [[0.0, 0.46, 0.17], [0.0, 0.48, 0.23]],
        Some(neck),
    );
    let limbs = Limbs {
        hind: both(leg).map(|leg| chain(&mut body, &leg, hips)),
        front: both(wing).map(|wing| chain(&mut body, &wing, chest)),
        tail: chain(&mut body, &[[0.0, 0.31, -0.11], [0.0, 0.31, -0.25]], hips),
    };
    (body, limbs)
}

/// A spider: a body on eight legs, each of three parts up to its knee and down to the ground, an
/// abdomen behind.
fn spider() -> Skeleton {
    let mut body = Skeleton::default();
    let root = bone(&mut body, [[0.0, 0.1, 0.0], [0.0, 0.1, 0.05]], None);
    bone(
        &mut body,
        [[0.0, 0.1, -0.03], [0.0, 0.1, -0.15]],
        Some(root),
    );
    for k in 0..8 {
        let (x, z) = (
            if k < 4 { 0.02 } else { -0.02 },
            0.03 - 0.02 * f64::from(k % 4),
        );
        let leg = [
            [x, 0.1, z],
            [2.0 * x, 0.16, 1.5 * z],
            [2.5 * x, 0.03, 1.8 * z],
            [2.6 * x, 0.0, 1.9 * z],
        ];
        chain(&mut body, &leg, root);
    }
    body
}

/// What a body compiles to: each part's role, its side, the body's facing, its ragdoll's parts as
/// the tables write them, and the hinge each part's joint is along its limb (`hinges.rs`).
struct Compiled {
    roles: Vec<Role>,
    sides: Vec<i8>,
    facing: [f64; 3],
    rows: Vec<Value>,
    hinges: Vec<Option<Hinge>>,
}

/// What `body` compiles to.
fn compiled(body: Skeleton) -> Compiled {
    let s = RagdollSettings::default();
    let (parts, made) = assign(&body.bones, body.parts, &s);
    let written = table(&body.bones, &parts, &made, &s);
    let rows = written["parts"].as_array().expect("parts").clone();
    let hinges = hinges(&body.bones, &parts, &made, &s.laws);
    Compiled {
        roles: made.roles,
        sides: made.sides,
        facing: made.facing,
        rows,
        hinges,
    }
}

/// A number a row holds.
fn number(row: &Value, key: &str) -> f64 {
    row["joint"][key].as_f64().unwrap_or(0.0)
}

/// A vector a row's joint holds.
fn vector(row: &Value, key: &str) -> [f64; 3] {
    std::array::from_fn(|e| row["joint"][key][e].as_f64().expect("a number"))
}

/// Part `at`'s hinge: whether its cone aside is no wider than a hinge's play, 10° and the degree
/// a rest is held in by, the way a turn about its plane axis takes it at rest — the bones' frames
/// the model's —, and the least and the most it turns about that axis from its rest, radians.
fn hinge(rows: &[Value], at: usize) -> (bool, [f64; 3], [f64; 2]) {
    let row = &rows[at];
    let way = cross(vector(row, "planeAxis"), vector(row, "twistAxis"));
    let (centre, half) = (number(row, "planeCentre"), number(row, "planeHalfCone"));
    let play = number(row, "normalHalfCone") <= 11f64.to_radians();
    (play, way, [centre - half, centre + half])
}

/// Whether a row's joint swings 30° each way about its rest, a degree and a half either side: a
/// tail's part, or a limb's part that is none of its hinges, as an `other` part.
fn swings_30(row: &Value) -> bool {
    let cones = [number(row, "planeHalfCone"), number(row, "normalHalfCone")];
    cones.iter().all(|c| (c.to_degrees() - 30.0).abs() < 1.5)
}

/// The angle between the bones from `a` to `b` and from `b` to `c`: how far a joint at `b` is bent
/// at rest, radians.
fn bent(a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> f64 {
    let (u, v) = (sub(b, a), sub(c, b));
    (dot(u, v) / (length(u) * length(v)))
        .clamp(-1.0, 1.0)
        .acos()
}

#[test]
fn a_dogs_legs_tail_and_trunk_are_read_from_its_tree_its_legs_bending_a_dogs_way() {
    let (body, limbs) = dog(&HIND, &FORE);
    let Compiled {
        roles,
        sides,
        facing,
        rows,
        ..
    } = compiled(body);
    assert!(facing[2] > 0.99, "it faces where it goes: {facing:?}");
    for (side, s) in [(0, -1), (1, 1)] {
        for (legs, role) in [(&limbs.hind, Role::HindLeg), (&limbs.front, Role::ForeLeg)] {
            for &at in &legs[side] {
                assert_eq!((roles[at], sides[at]), (role, s), "part {at}");
            }
        }
        let [hip, stifle, hock] = [0, 1, 2].map(|k| hinge(&rows, limbs.hind[side][k]));
        let [_, elbow, carpus] = [0, 1, 2].map(|k| hinge(&rows, limbs.front[side][k]));
        // A turn about the plane axis that flexes: a stifle and a carpus back, a hock and an
        // elbow forward; each a hinge, its thigh and its forearm swinging wide.
        assert!(
            stifle.0 && hock.0 && elbow.0 && carpus.0,
            "hinges, side {s}"
        );
        assert!(
            stifle.1[2] < 0.0 && carpus.1[2] < 0.0,
            "flexing back, side {s}"
        );
        assert!(
            hock.1[2] > 0.0 && elbow.1[2] > 0.0,
            "flexing forward, side {s}"
        );
        assert!(
            hip.2[1] - hip.2[0] > 100f64.to_radians(),
            "a hip's arc: {:?}",
            hip.2
        );
        // Bent 45° at rest, a stifle flexes 95° more and straightens 35°, short of straight.
        let rest = bent(HIND[0], HIND[1], HIND[2]);
        assert!(
            stifle.2[1] > 80f64.to_radians(),
            "a stifle's flexion: {:?}",
            stifle.2
        );
        assert!(
            stifle.2[0] > -rest,
            "never straight: {:?} from {rest} bent",
            stifle.2
        );
    }
    for &at in &limbs.tail {
        assert_eq!((roles[at], sides[at]), (Role::Tail, 0), "tail part {at}");
        assert!(
            swings_30(&rows[at]),
            "tail part {at}: {}",
            rows[at]["joint"]
        );
    }
    assert!(roles[..5].iter().all(|&r| r == Role::Other), "{roles:?}");
    for row in &rows {
        let mass = row["mass"].as_f64().expect("a mass");
        assert!(mass > 0.0 && mass.is_finite(), "{row}");
    }
}

#[test]
fn a_birds_legs_tail_and_wings_are_read_from_its_tree_its_wings_folding_on_hinges() {
    let (body, limbs) = bird(&LEG, &WING);
    let Compiled {
        roles,
        sides,
        facing,
        rows,
        ..
    } = compiled(body);
    assert!(facing[2] > 0.95, "it faces where it goes: {facing:?}");
    assert_eq!(roles[limbs.tail[0]], Role::Tail);
    for (side, s) in [(0, -1), (1, 1)] {
        for &at in &limbs.front[side] {
            assert_eq!((roles[at], sides[at]), (Role::Wing, s), "wing part {at}");
        }
        let [knee, ankle] = [1, 2].map(|k| hinge(&rows, limbs.hind[side][k]));
        assert!(
            knee.1[2] < 0.0 && ankle.1[2] > 0.0,
            "its knee back, its ankle forward"
        );
        let [elbow, wrist] = [1, 2].map(|k| hinge(&rows, limbs.front[side][k]));
        assert!(elbow.0 && wrist.0, "hinges, side {s}");
        assert!(
            elbow.1[2] > 0.0 && wrist.1[2] < 0.0,
            "folding forward, then back, side {s}"
        );
        let folds = [elbow.2[1], wrist.2[1]];
        assert!(
            folds.iter().all(|f| *f > 140f64.to_radians()),
            "folding flat: {folds:?}"
        );
    }
}

#[test]
fn a_wing_whose_first_part_lies_on_the_middle_is_one_side_its_three_hinges_along_it() {
    // Each wing's first part from 2 cm one side of the chest's middle to 2 cm the other, its mean
    // on the middle: the wing is the side its farthest part lies on, whole, its shoulder, elbow
    // and wrist its first three parts — never a second shoulder on its second part.
    let wing = [
        [-0.02, 0.34, 0.1],
        [0.02, 0.34, 0.1],
        [0.3, 0.34, 0.1],
        [0.42, 0.34, 0.1],
    ];
    let (body, limbs) = bird(&LEG, &wing);
    let Compiled {
        roles,
        sides,
        hinges,
        ..
    } = compiled(body);
    for (side, s) in [(0, -1), (1, 1)] {
        let parts = &limbs.front[side];
        let sided = parts
            .iter()
            .all(|&at| (roles[at], sides[at]) == (Role::Wing, s));
        let found: Vec<Option<Hinge>> = parts.iter().map(|&at| hinges[at]).collect();
        let three = [Some(Hinge::Root), Some(Hinge::Middle), Some(Hinge::Lower)];
        assert!(sided && found == three, "side {s}: {found:?}");
    }
}

#[test]
fn a_spider_on_eight_legs_is_no_creature_read_every_part_other() {
    let Compiled { roles, rows, .. } = compiled(spider());
    assert_eq!(rows.len(), 2 + 8 * 3, "every part kept");
    assert!(roles.iter().all(|&r| r == Role::Other), "{roles:?}");
}

mod limbs;
