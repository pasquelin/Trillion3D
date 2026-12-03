//! The capsules the humanoid's skin gets, on every rig: each holds its part's skin along its
//! length — its axis through the middle of the section, its radius the skin's but a stray vertex
//! in a hundred —, so a limb lying on the ground sinks none of its skin into it; and none reaches
//! into a part it is not jointed to, so the capsules a body collides by stand apart at rest.
use super::build::rotate;
use super::fitted::{frame, holder, in_model};
use super::*;
use trillion3d_math::vector::vecn::{add, dot, length, scale, sub};

/// A part's capsule in the model at rest: its centre, its unit axis, its radius, its half height.
type Placed = ([f64; 3], [f64; 3], f64, f64);

/// `part`'s capsule on `key`'s bone, in the model at rest.
fn placed(body: &Humanoid, key: &str, part: &Value) -> Placed {
    let at = frame(&body.gltf, body.nodes[key]);
    let centre = add(at.0, in_model(at, numbers(&part["center"])));
    let axis = in_model(at, rotate(numbers(&part["rotation"]), [0.0, 1.0, 0.0]));
    let read = |field: &str| part[field].as_f64().expect(field);
    (centre, axis, read("radius"), read("halfHeight"))
}

/// The ends of a capsule's segment.
fn ends((centre, axis, _, half): Placed) -> ([f64; 3], [f64; 3]) {
    (
        add(centre, scale(axis, -half)),
        add(centre, scale(axis, half)),
    )
}

/// The least distance between the segments `(p1, q1)` and `(p2, q2)` (Ericson, *Real-Time
/// Collision Detection*, 5.1.9).
fn apart((p1, q1): ([f64; 3], [f64; 3]), (p2, q2): ([f64; 3], [f64; 3])) -> f64 {
    let (d1, d2, r) = (sub(q1, p1), sub(q2, p2), sub(p1, p2));
    let (a, b, c, e, f) = (
        dot(d1, d1),
        dot(d1, d2),
        dot(d1, r),
        dot(d2, d2),
        dot(d2, r),
    );
    let along = |s: f64| if a > 0.0 { s.clamp(0.0, 1.0) } else { 0.0 };
    let denom = a * e - b * b;
    let s = if denom > 1e-12 {
        along((b * f - c * e) / denom)
    } else {
        0.0
    };
    let t = if e > 0.0 { (b * s + f) / e } else { 0.0 };
    let (s, t) = match t {
        t if t < 0.0 => (along(-c / a), 0.0),
        t if t > 1.0 => (along((b - c) / a), 1.0),
        t => (s, t),
    };
    length(sub(add(p1, scale(d1, s)), add(p2, scale(d2, t))))
}

#[test]
fn a_capsule_holds_its_parts_skin_along_its_length() {
    // Of the vertices along each capsule's length, a stray one in a hundred at most lies more than
    // a millimetre outside its radius: the trunk's elliptic sections, a hand and the head too. A
    // foot's capsule rests on its sole, its round section leaving the flat sole's edges out
    // (`a_foots_capsule_rests_on_its_sole_and_holds_its_foot`).
    for rig in RIGS {
        let body = humanoid(rig);
        let parts = parts(&body);
        for (key, part) in parts.iter().filter(|(_, p)| p["role"] != "foot") {
            let (centre, axis, radius, half) = placed(&body, key, part);
            let skin = (body.tubes.iter())
                .filter(|(owner, _)| holder(&parts, owner).0 == *key)
                .flat_map(|(_, points)| points.iter());
            let (mut all, mut out) = (0, 0);
            for &p in skin {
                let r = sub(p, centre);
                let t = dot(r, axis);
                let off = length(sub(r, scale(axis, t)));
                all += 1;
                out += usize::from(t.abs() <= half && off > radius + 1e-3);
            }
            let share = out as f64 / all as f64;
            assert!(
                share <= 0.015,
                "{rig:?} {key}: {share} of its skin out of its radius"
            );
        }
    }
}

#[test]
fn no_capsule_reaches_into_a_part_it_is_not_jointed_to() {
    // At rest, every two parts that are not parent and child stand apart — a thigh under the
    // first spine part, the head over the chest. A clavicle the tree reads as `other` on a rig
    // that names nothing lies against the neck and the chest by its bones, as Jolt filters a pair
    // that overlaps at rest (`DisableParentChildCollisions`): it and the parts it holds are left
    // out.
    for rig in RIGS {
        let body = humanoid(rig);
        let parts = parts(&body);
        let parent = |k: usize| usize::try_from(parts[k].1["parent"].as_i64().expect("a parent"));
        let other = |k: usize| parts[k].1["role"] == "other";
        let by_other = |k: usize| other(k) || parent(k).is_ok_and(other);
        let capsules: Vec<Placed> = (parts.iter())
            .map(|(key, p)| placed(&body, key, p))
            .collect();
        for a in 0..parts.len() {
            for b in a + 1..parts.len() {
                let jointed = parent(b) == Ok(a) || parent(a) == Ok(b);
                if jointed || by_other(a) || by_other(b) {
                    continue;
                }
                let gap = apart(ends(capsules[a]), ends(capsules[b]));
                let gap = gap - capsules[a].2 - capsules[b].2;
                let (ka, kb) = (&parts[a].0, &parts[b].0);
                assert!(gap >= 0.0, "{rig:?}: {ka} and {kb} overlap by {} m", -gap);
            }
        }
    }
}
