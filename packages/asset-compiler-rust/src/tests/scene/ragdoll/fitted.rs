//! What the ragdoll fits to the humanoid: capsules that hold their vertices, joints bending about
//! the axes a body bends about within a human's ranges, and a human's mass shared as a human's.
use super::build::{humanoid_wearing, rotate};
use super::*;
use crate::compiler::source::node_transform::world_matrices;

/// The frame of `node` at rest: its origin and its unit axes, its scale left out.
pub(super) fn frame(gltf: &Value, node: usize) -> ([f64; 3], [[f64; 3]; 3]) {
    let m = world_matrices(gltf).expect("worlds")[node];
    let unit = |v: [f64; 3]| v.map(|e| e / (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt());
    let x = unit([m[0], m[1], m[2]]);
    let y = unit([m[4], m[5], m[6]]);
    let z = [
        x[1] * y[2] - x[2] * y[1],
        x[2] * y[0] - x[0] * y[2],
        x[0] * y[1] - x[1] * y[0],
    ];
    ([m[12], m[13], m[14]], [x, y, z])
}

/// The direction `v` of the bone frame `frame`, in the model.
pub(super) fn in_model((_, axes): ([f64; 3], [[f64; 3]; 3]), v: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|e| axes[0][e] * v[0] + axes[1][e] * v[1] + axes[2][e] * v[2])
}

/// Whether the model's point `p` lies in `part`'s capsule, its bone's frame `frame`.
fn inside(part: &Value, (origin, axes): ([f64; 3], [[f64; 3]; 3]), p: [f64; 3]) -> bool {
    let d: [f64; 3] = std::array::from_fn(|e| p[e] - origin[e]);
    let q = axes.map(|a| a[0] * d[0] + a[1] * d[1] + a[2] * d[2]);
    let centre: [f64; 3] = numbers(&part["center"]);
    let axis = rotate(numbers(&part["rotation"]), [0.0, 1.0, 0.0]);
    let r: [f64; 3] = std::array::from_fn(|e| q[e] - centre[e]);
    let h = part["halfHeight"].as_f64().expect("half height");
    let t = (r[0] * axis[0] + r[1] * axis[1] + r[2] * axis[2]).clamp(-h, h);
    let off: f64 = (0..3)
        .map(|e| (r[e] - t * axis[e]).powi(2))
        .sum::<f64>()
        .sqrt();
    off <= part["radius"].as_f64().expect("radius") + 1e-4
}

/// The part among `parts` holding the vertices of the tube `owner`'s: its bone's, or the nearest
/// above that is one.
pub(super) fn holder<'a>(parts: &'a [(String, Value)], owner: &str) -> &'a (String, Value) {
    let mut key = owner.to_string();
    loop {
        if let Some(found) = parts.iter().find(|(k, _)| *k == key) {
            return found;
        }
        key = (body::bones().into_iter())
            .find(|b| b.key == key)
            .expect("a bone")
            .parent;
    }
}

#[test]
fn capsules_hold_most_of_their_vertices() {
    for rig in RIGS {
        let body = humanoid(rig);
        let parts = parts(&body);
        let (mut held, mut all, mut own) = (0, 0, Vec::new());
        for (owner, points) in &body.tubes {
            let holder = holder(&parts, owner);
            // A foot's capsule rests on its sole, its round section leaving the flat sole's edges
            // out: `a_foots_capsule_rests_on_its_sole_and_holds_its_foot` holds it.
            if holder.1["role"] == "foot" {
                continue;
            }
            let frame = frame(&body.gltf, body.nodes[&holder.0]);
            let within = points
                .iter()
                .filter(|&&p| inside(&holder.1, frame, p))
                .count();
            held += within;
            all += points.len();
            // A segment's own bone's capsule holds most of it; a finger's, an eye's or a toe's
            // vertices count in the whole.
            if *owner == holder.0 {
                own.push((owner.clone(), within as f64 / points.len() as f64));
            }
        }
        let share = held as f64 / all as f64;
        let least = own.iter().map(|(_, s)| *s).fold(1.0, f64::min);
        assert!(
            share >= 0.85 && least >= 0.55,
            "{rig:?}: {share} of the vertices in their capsules, by segment {own:?}"
        );
    }
}

#[test]
fn a_foots_capsule_rests_on_its_sole_and_holds_its_foot() {
    // The humanoid's foot, 9 cm wide and 8 cm deep with its toes, fits a capsule whose round
    // section hangs 1.3 cm below the sole: grounded, the capsule's lowest point at rest is the
    // sole, the lowest of the foot's and the toes' vertices, so the body stands on its soles.
    for rig in RIGS {
        let body = humanoid(rig);
        let parts = parts(&body);
        for (key, part) in parts.iter().filter(|(_, p)| p["role"] == "foot") {
            let frame = frame(&body.gltf, body.nodes[key]);
            let centre = in_model(frame, numbers(&part["center"]));
            let axis = in_model(frame, rotate(numbers(&part["rotation"]), [0.0, 1.0, 0.0]));
            let read = |field: &str| part[field].as_f64().expect(field);
            let bottom = frame.0[1] + centre[1] - read("radius");
            let lowest = bottom - read("halfHeight") * axis[1].abs();
            let foot: Vec<[f64; 3]> = (body.tubes.iter())
                .filter(|(owner, _)| holder(&parts, owner).0 == *key)
                .flat_map(|(_, points)| points.iter().copied())
                .collect();
            let sole = foot.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
            assert!(
                (lowest - sole).abs() < 1e-5,
                "{rig:?} {key}: {lowest} m, its sole {sole} m"
            );
            // Its round section wider than the foot is deep leaves the sole's edges out; it still
            // holds the foot it stands on.
            let within = foot.iter().filter(|&&p| inside(part, frame, p)).count();
            let share = within as f64 / foot.len() as f64;
            assert!(
                share >= 0.4,
                "{rig:?} {key}: {share} of its vertices in its capsule"
            );
        }
    }
}

#[test]
fn joints_bend_about_the_axes_a_body_bends_about_within_human_ranges() {
    for rig in RIGS {
        let body = humanoid(rig);
        for (k, (key, part)) in parts(&body).iter().enumerate() {
            let joint = &part["joint"];
            let read = |f: &str| joint[f].as_f64().unwrap_or(0.0);
            let (min, max) = (read("twistMin"), read("twistMax"));
            // The rest's twist counted from the cone's middle: the middle's own twist undone.
            let (a, b) = (read("planeCentre") / 2.0, read("normalCentre") / 2.0);
            let rest = -2.0 * (a.sin() * b.sin()).atan2(a.cos() * b.cos());
            // Every part's rest twist within its limits, the rounding of `f32` aside.
            let within = min - 1e-6 <= rest && rest <= max + 1e-6;
            assert!(within, "{rig:?} {key}: rest twist {rest} in {min} to {max}");
            if k > 0 {
                assert!(read("planeHalfCone") > 0.0 && read("normalHalfCone") > 0.0);
            }
            let twist: [f64; 3] = numbers(&joint["twistAxis"]);
            let plane: [f64; 3] = numbers(&joint["planeAxis"]);
            let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
            assert!((dot(twist, twist) - 1.0).abs() < 1e-5 && dot(twist, plane).abs() < 1e-5);
            let frame = frame(&body.gltf, body.nodes[key]);
            let (twist, plane) = (in_model(frame, twist), in_model(frame, plane));
            let (cone, centre) = (read("planeHalfCone"), read("planeCentre"));
            // A knee bends about the body's left, 140° back and 3° past straight: a cone of 71.5°
            // whose middle is 68.5° into its bend; an elbow in a T-pose about the up, 145°.
            let near = |got: f64, want: f64| (got - want.to_radians()).abs() < 0.02;
            match part["role"].as_str() {
                Some("calf") => assert!(
                    plane[0].abs() > 0.99
                        && twist[1] < -0.99
                        && near(cone, 71.5)
                        && near(centre.abs(), 68.5),
                    "{rig:?} {key}: {cone} about {centre}"
                ),
                Some("lowerArm") => assert!(
                    plane[1].abs() > 0.99
                        && twist[0].abs() > 0.99
                        && near(cone, 74.0)
                        && near(centre.abs(), 71.0),
                    "{rig:?} {key}: {cone} about {centre}"
                ),
                Some("neck") => assert!(plane[0].abs() > 0.99 && twist[1] > 0.99, "{rig:?} {key}"),
                // A shoulder in a T-pose, whatever rounding its arm carries: an ellipse of 95°
                // across and 120° up and down (`anatomy::SHOULDER`), the arm turning from its rest
                // 90° out and 70° in — out the left's way on the left.
                Some("upperArm") => {
                    let out = if part["side"].as_i64() < Some(0) {
                        90.0
                    } else {
                        70.0
                    };
                    let turns = [min - rest, max - min].map(f64::to_degrees);
                    let twists = (turns[0] + out).abs() < 1e-3 && (turns[1] - 160.0).abs() < 1e-3;
                    assert!(
                        near(cone, 95.0) && near(read("normalHalfCone"), 120.0) && twists,
                        "{rig:?} {key}: {cone} about {centre}, twist {turns:?}°"
                    );
                }
                _ => {}
            }
        }
    }
}

/// The humanoid's height as its skeleton gives it (`mass.rs`'s `height`): its shoulders' joints
/// 1.40 m above its ankles', 0.818 − 0.039 of a human's height; its skin reaches 1.82 m.
pub(super) const TALL: f64 = (1.48 - 0.08) / (0.818 - 0.039);

/// The mass of each part of `parts`, by its bone's key, and their sum.
fn masses(parts: &[(String, Value)]) -> (BTreeMap<String, f64>, f64) {
    let each: BTreeMap<String, f64> = (parts.iter())
        .map(|(key, p)| (key.clone(), p["mass"].as_f64().expect("a mass")))
        .collect();
    let total = each.values().sum();
    (each, total)
}

#[test]
fn the_body_weighs_what_a_human_of_its_height_weighs() {
    for rig in RIGS {
        let parts = parts(&humanoid(rig));
        let (each, total) = masses(&parts);
        let mass = |key: &str| each[key];
        // 1.797 m tall by its skeleton: 75 × (1.797 / 1.8)³ kg.
        let human = 75.0 * (TALL / 1.8).powi(3);
        assert!((total - human).abs() < 0.01, "{rig:?}: {total} kg");
        assert!(parts.iter().all(|(_, p)| p["mass"].as_f64() > Some(0.0)));
        // Each segment its human share (Winter), an `other` clavicle aside: a thigh 10 %, a hand
        // 0.6 %.
        assert!((mass("thigh_l") / total - 0.1).abs() < 0.003, "{rig:?}");
        assert!((mass("hand_l") / total - 0.006).abs() < 0.0005, "{rig:?}");
    }
}

#[test]
fn a_hat_or_a_staff_held_never_makes_the_body_heavier() {
    // A top hat 40 cm tall skinned to the head, then a staff from the knee to 2.4 m skinned to the
    // left hand: the body weighs what it weighs bare, every segment its share — the head and the
    // neck together, the hat's vertices growing the head's capsule within their share.
    let hat = (
        "head".to_string(),
        [0.0, 1.82, 0.01],
        [0.0, 2.22, 0.01],
        [0.11, 0.11],
    );
    let staff = (
        "hand_l".to_string(),
        [0.76, 0.6, 0.0],
        [0.76, 2.4, 0.0],
        [0.015, 0.015],
    );
    for rig in [Rig::Namespaced, Rig::Mannequin] {
        let (bare, total) = masses(&parts(&humanoid(rig)));
        for worn in [hat.clone(), staff.clone()] {
            let key = worn.0.clone();
            let (dressed, worn_total) = masses(&parts(&humanoid_wearing(rig, &[worn])));
            assert!(
                (worn_total - total).abs() < 1e-3,
                "{rig:?} {key}: {worn_total} kg"
            );
            let head = |m: &BTreeMap<String, f64>| m["head"] + m["neck"];
            assert!((head(&dressed) - head(&bare)).abs() < 1e-4, "{rig:?} {key}");
            let rest = bare
                .iter()
                .filter(|(part, _)| !matches!(part.as_str(), "head" | "neck"));
            for (part, mass) in rest {
                assert!((dressed[part] - mass).abs() < 1e-4, "{rig:?} {key}: {part}");
            }
        }
    }
}
