//! What the ragdoll fits to the humanoid: capsules that hold their vertices, joints of the role
//! table bending about the axes a body bends about, and a human's mass.
use super::build::rotate;
use super::*;
use crate::compiler::source::node_transform::world_matrices;

/// The frame of `node` at rest: its origin and its unit axes, its scale left out.
fn frame(gltf: &Value, node: usize) -> ([f64; 3], [[f64; 3]; 3]) {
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
fn in_model((_, axes): ([f64; 3], [[f64; 3]; 3]), v: [f64; 3]) -> [f64; 3] {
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

#[test]
fn capsules_hold_most_of_their_vertices() {
    for rig in RIGS {
        let body = humanoid(rig);
        let parts = parts(&body);
        let (mut held, mut all, mut own) = (0, 0, Vec::new());
        for (owner, points) in &body.tubes {
            // The part holding a tube's vertices: its bone's, or the nearest above that is one.
            let mut key = owner.clone();
            let holder = loop {
                if let Some(found) = parts.iter().find(|(k, _)| *k == key) {
                    break found;
                }
                key = body::bones()
                    .into_iter()
                    .find(|b| b.key == key)
                    .expect("a bone")
                    .parent;
            };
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

/// Twist, plane and normal limits by role, in degrees: the table of `ragdoll/joints.rs`.
const LIMITS: [(&str, [f64; 3]); 11] = [
    ("spine", [10.0, 20.0, 15.0]),
    ("chest", [10.0, 20.0, 15.0]),
    ("neck", [30.0, 30.0, 30.0]),
    ("head", [30.0, 30.0, 20.0]),
    ("upperArm", [45.0, 80.0, 80.0]),
    ("lowerArm", [5.0, 70.0, 0.0]),
    ("hand", [10.0, 40.0, 25.0]),
    ("thigh", [20.0, 60.0, 40.0]),
    ("calf", [5.0, 70.0, 0.0]),
    ("foot", [10.0, 35.0, 20.0]),
    ("other", [15.0, 30.0, 30.0]),
];

#[test]
fn joints_follow_the_role_table_about_the_axes_a_body_bends_about() {
    for rig in RIGS {
        let body = humanoid(rig);
        for (k, (key, part)) in parts(&body).iter().enumerate() {
            let joint = &part["joint"];
            let read = ["twistMax", "planeHalfCone", "normalHalfCone"]
                .map(|f| joint[f].as_f64().expect(f));
            let expected = match k {
                0 => [0.0; 3],
                _ => LIMITS
                    .iter()
                    .find(|(r, _)| part["role"] == *r)
                    .expect("a role")
                    .1
                    .map(f64::to_radians),
            };
            for (got, want) in read.iter().zip(expected) {
                assert!(
                    (got - want).abs() < 1e-6,
                    "{rig:?} {key}: {read:?} not {expected:?}"
                );
            }
            assert_eq!(
                joint["twistMin"].as_f64(),
                joint["twistMax"].as_f64().map(|t| 0.0 - t)
            );
            let twist: [f64; 3] = numbers(&joint["twistAxis"]);
            let plane: [f64; 3] = numbers(&joint["planeAxis"]);
            let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
            assert!((dot(twist, twist) - 1.0).abs() < 1e-5 && dot(twist, plane).abs() < 1e-5);
            let frame = frame(&body.gltf, body.nodes[key]);
            let (twist, plane) = (in_model(frame, twist), in_model(frame, plane));
            // A knee bends about the body's left, an elbow in a T-pose about the up.
            match part["role"].as_str() {
                Some("calf") => assert!(plane[0].abs() > 0.99 && twist[1] < -0.99, "{rig:?} {key}"),
                Some("lowerArm") => assert!(
                    plane[1].abs() > 0.99 && twist[0].abs() > 0.99,
                    "{rig:?} {key}"
                ),
                Some("neck") => assert!(plane[0].abs() > 0.99 && twist[1] > 0.99, "{rig:?} {key}"),
                _ => {}
            }
        }
    }
}

#[test]
fn the_body_weighs_what_a_human_of_its_height_weighs() {
    for rig in RIGS {
        let parts = parts(&humanoid(rig));
        let mass = |key: &str| {
            parts.iter().find(|(k, _)| k == key).expect(key).1["mass"]
                .as_f64()
                .expect("mass")
        };
        let total: f64 = parts
            .iter()
            .map(|(_, p)| p["mass"].as_f64().expect("mass"))
            .sum();
        // 1.82 m tall: 75 × (1.82 / 1.8)³ kg.
        assert!((total - 77.5).abs() < 0.1, "{rig:?}: {total} kg");
        assert!(parts.iter().all(|(_, p)| p["mass"].as_f64() > Some(0.0)));
        assert!(mass("thigh_l") > 3.0 * mass("hand_l"), "{rig:?}");
    }
}
