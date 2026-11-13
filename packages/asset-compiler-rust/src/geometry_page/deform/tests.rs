//! A skinned, morphed page written by the compiler reads back through the shared decoder; the
//! joints' balls hold what its pages decode (`balls.rs`).
mod balls;

use super::declare_soft;
use super::reach::reach;
use trillion3d_page_codec::bits::grid::PageGrid;
use trillion3d_page_codec::cut::reach::Balls;
use trillion3d_page_codec::encode::deformation::{Deformation, MorphTarget};
use trillion3d_page_codec::encode::encode_deformed;

/// A grid of cells a sixteenth of a centimetre.
fn grid() -> PageGrid {
    PageGrid::at(4)
}

/// Two triangles on four vertices; vertices 1 and 3 stand at the same place with other joints.
const POSITIONS: [f32; 12] = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0];

fn deformation() -> Deformation {
    let joints = vec![3, 4, 0, 0, 5, 3, 0, 0, 4, 4, 4, 4, 7, 0, 0, 0];
    let weights = vec![
        0.5, 0.5, 0.0, 0.0, 0.7, 0.3, 0.0, 0.0, 0.25, 0.25, 0.25, 0.25, 1.0, 0.0, 0.0, 0.0,
    ];
    let lift = [0.0, 0.5, 0.0];
    Deformation {
        influences: 4,
        skin: Some((joints, weights)),
        soft_source: None,
        targets: vec![MorphTarget {
            position: lift.repeat(4),
            normal: None,
        }],
    }
}

#[test]
fn joints_weights_and_targets_read_back_and_keep_vertices_apart() {
    let indices = [0, 1, 2, 2, 3, 0];
    let page =
        encode_deformed(&indices, &POSITIONS, &[], (&deformation(), &[]), grid()).expect("encode");
    let decoded = trillion3d_page_codec::decode(&page.bytes, 1 << 24).expect("decode");
    // Vertex 3 deforms on other joints than vertex 1: it is not merged into it.
    assert_eq!(decoded.vertex_count, 4);
    let joints = decoded.attribute(12).expect("joints");
    assert_eq!(joints[4..8], [5.0, 3.0, 0.0, 0.0]);
    assert_eq!(joints[12..16], [7.0, 0.0, 0.0, 0.0]);
    let weights = decoded.attribute(13).expect("weights");
    let expected = [0.7, 0.3, 0.0, 0.0];
    assert_eq!(weights[4..8], expected);
    for vertex in weights.chunks(4) {
        assert!((vertex.iter().sum::<f32>() - 1.0).abs() < 1e-6);
    }
    let targets = decoded.attribute(14).expect("targets");
    assert_eq!(targets[6..12], [0.0, 0.5, 0.0, 0.0, 0.0, 0.0]);
}

#[test]
fn soft_ids_survive_welding_permutation_and_reduction_origins() {
    let mut deformation = Deformation::default();
    let source = serde_json::json!({"nodes":[{"mesh":0,"extras":{"physics":{"type":"cloth"}}}]});
    declare_soft(&mut deformation, &source, 0, &POSITIONS).expect("soft mapping");
    // The declared kind reaches the manifest: the runtime draws a cloth on both faces.
    assert_eq!(deformation.soft_source, Some("cloth"));
    let soft = reach(&deformation, &Balls::default());
    assert_eq!(soft["softKind"], "cloth");
    // Its simulation's vertices, the four positions welded to three, no ball and no still box.
    assert_eq!(soft["softVertices"], 3);
    assert_eq!(soft["joints"], serde_json::json!([]));
    assert_eq!(soft.get("still"), None);
    let mut positions = POSITIONS.to_vec();
    // A reduction's new point follows source vertex 2's displacement, not its absolute position.
    positions.extend([0.25, 1.0, 0.0]);
    let page = encode_deformed(
        &[4, 3, 0, 0, 1, 4],
        &positions,
        &[],
        (&deformation, &[2]),
        grid(),
    )
    .expect("encode");
    assert_ne!(
        page.header.flags & trillion3d_page_codec::FLAG_SOFT_SOURCE,
        0
    );
    let decoded = trillion3d_page_codec::decode(&page.bytes, 1 << 24).expect("decode");
    // The duplicate positions 1 and 3 weld to the same simulation ID, despite first-use order.
    assert_eq!(decoded.vertex_count, 3);
    assert_eq!(
        decoded.attribute(12).expect("source IDs"),
        &[2.0, 2.0, 2.0, 2.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0]
    );
    assert_eq!(
        decoded.attribute(13).expect("source weights"),
        &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0]
    );
    // Rest offset survives: applying a source displacement cannot snap the reduced vertex.
    let rest = &decoded.attribute(0).expect("positions")[..3];
    assert!(rest
        .iter()
        .zip([0.25, 1.0, 0.0])
        .all(|(p, s)| (p - s).abs() < 1e-6));
}

#[test]
fn all_influences_and_float_weights_survive_large_joint_separation() {
    let deform = Deformation {
        influences: 8,
        skin: Some(((0..8).cycle().take(24).collect(), vec![0.125; 24])),
        targets: vec![MorphTarget {
            position: vec![0.12345679; 9],
            normal: None,
        }],
        soft_source: None,
    };
    let page = encode_deformed(&[0, 1, 2], &POSITIONS[..9], &[], (&deform, &[]), grid()).unwrap();
    let decoded = trillion3d_page_codec::decode(&page.bytes, 1 << 24).unwrap();
    let weights = decoded.attribute(13).unwrap();
    assert_eq!(weights, &[0.125; 24]);
    let x: f32 = weights[..8]
        .iter()
        .enumerate()
        .map(|(j, w)| if j >= 4 { w * 8.0 } else { 0.0 })
        .sum();
    assert_eq!(x, 4.0);
    assert_eq!(decoded.attribute(14).unwrap()[0], 0.12345679);
    let mut half = deform;
    half.skin.as_mut().unwrap().1 = [0.5, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0].repeat(3);
    let page = encode_deformed(&[0, 1, 2], &POSITIONS[..9], &[], (&half, &[]), grid()).unwrap();
    let decoded = trillion3d_page_codec::decode(&page.bytes, 1 << 24).unwrap();
    assert_eq!(decoded.attribute(13).unwrap()[1] * 1000.0, 500.0);
    let reach = reach(&half, &Balls::default());
    let delta = decoded.attribute(14).unwrap();
    let radius =
        trillion3d_math::vector::vecn::length([0, 1, 2].map(|axis| f64::from(delta[axis])));
    assert!(reach["targets"][0].as_f64().unwrap() >= radius);
}

// Behaviour: a skin's record says the box of the vertices no joint moves, each bound read back to
// the float it was, and `[]` where every vertex has a weight — never absent, which the runtime
// reads as a record older than it; a primitive with morph targets alone says none.
#[test]
fn a_skin_publishes_its_still_box_and_a_morph_none() {
    let box_of = |still| Balls {
        joints: vec![[0.0, 0.0, 0.0, 1.0]],
        still,
    };
    let lo = 0.1f32;
    let still = reach(
        &deformation(),
        &box_of(Some([lo, 0.0, -2.0, 1.0, 0.5, 3.0])),
    );
    let bounds = still["still"].as_array().expect("a box");
    assert_eq!(bounds.len(), 6);
    assert_eq!(bounds[0].as_f64().map(|x| x as f32), Some(lo));
    let none = reach(&deformation(), &box_of(None));
    assert_eq!(none["still"], serde_json::json!([]));
    let mut morph = deformation();
    morph.skin = None;
    assert_eq!(reach(&morph, &Balls::default()).get("still"), None);
}
