//! The root Unreal forces (`ForcedRootBoneIndex`): when several kept bones have none kept above
//! them, the bone above them all is held as the root, its body built from its own vertices.
use super::*;
use trillion3d_math::vector::vecn::{length, sub};

/// The pelvis's vertices — the mannequin's first tube, first in the mesh's positions, the
/// binary's first accessor — drawn toward `to` by `factor`, in the binary and in `body.tubes`:
/// where the file now holds them.
fn drawn_in(body: &mut Humanoid, to: [f64; 3], factor: f64) -> Vec<[f64; 3]> {
    let (owner, points) = &mut body.tubes[0];
    assert_eq!(owner.as_str(), "pelvis");
    for (k, p) in points.iter_mut().enumerate() {
        *p = std::array::from_fn(|e| to[e] + (p[e] - to[e]) * factor);
        for (e, &v) in p.iter().enumerate() {
            let at = 12 * k + 4 * e;
            body.bin[at..at + 4].copy_from_slice(&(v as f32).to_le_bytes());
        }
    }
    (points.iter())
        .map(|p| p.map(|e| f64::from(e as f32)))
        .collect()
}

#[test]
fn a_root_held_for_its_children_keeps_its_own_vertices() {
    // The pelvis drawn in to a tenth, its size 2 cm, under `minBoneSize`: it joins the root bone
    // above it, and its spine and thighs, kept, have no part above them. The pelvis is held as the
    // root, as Unreal forces it, its capsule fitted to its own vertices: no sphere sized by its
    // children, wider than they lie.
    let mut body = humanoid(Rig::Mannequin);
    let origin = [0.0, 1.0, 0.0];
    let own = drawn_in(&mut body, origin, 0.1);
    let parts = parts(&body);
    assert_eq!(parts[0].0, "pelvis", "the pelvis is the root");
    let reach = (own.iter())
        .map(|&p| length(sub(p, origin)))
        .fold(0.0, f64::max);
    let radius = parts[0].1["radius"].as_f64().expect("a radius");
    assert!(radius <= reach, "{radius} m, its vertices within {reach} m");
}
