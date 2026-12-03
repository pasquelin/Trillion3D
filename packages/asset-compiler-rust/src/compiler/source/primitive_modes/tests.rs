use super::*;
use crate::support::le::{f32_bytes, u32_bytes};

fn budget(cancelled: &AtomicBool) -> Budget<'_> {
    Budget {
        limit: 1 << 20,
        cancelled,
    }
}

// A document of one mesh whose primitives all share five positions; `modes` names each
// primitive's mode, `indices` its index list, left unindexed when none.
fn document(modes: &[(usize, Option<&[u32]>)]) -> (Value, Binary) {
    let mut bytes = f32_bytes(&[0.0; 15]);
    let mut accessors = vec![json!({"bufferView":0,"componentType":5126,"count":5,"type":"VEC3"})];
    let mut views = vec![json!({"buffer":0,"byteOffset":0,"byteLength":60})];
    let mut primitives = Vec::new();
    for (mode, indices) in modes {
        let mut p = json!({"attributes":{"POSITION":0},"mode":mode});
        if let Some(indices) = indices {
            views.push(json!({"buffer":0,"byteOffset":bytes.len(),"byteLength":indices.len() * 4}));
            bytes.extend(u32_bytes(indices));
            accessors.push(json!({"bufferView":views.len() - 1,"componentType":5125,"count":indices.len(),"type":"SCALAR"}));
            p["indices"] = json!(accessors.len() - 1);
        }
        primitives.push(p);
    }
    let g = json!({
        "buffers":[{"byteLength":bytes.len()}], "bufferViews":views, "accessors":accessors,
        "meshes":[{"primitives":primitives}],
    });
    (g, Binary::Owned(bytes))
}

fn indices_of(g: &Value, bin: &Binary, primitive: usize) -> Vec<u32> {
    let p = &g["meshes"][0]["primitives"][primitive];
    assert_eq!(p["mode"], json!(4));
    let id = p["indices"].as_u64().expect("indices") as usize;
    accessor(g, bin.bytes(), id, None)
        .expect("accessor")
        .collect_u32()
        .expect("indices")
}

// Behaviour: a strip alternates its winding, a fan keeps its first vertex, indexed or not.
#[test]
fn strips_and_fans_become_triangle_lists() {
    let (mut g, bin) = document(&[
        (5, Some(&[0, 1, 2, 3, 4])),
        (6, Some(&[4, 0, 1, 2])),
        (5, None),
        (6, None),
    ]);
    let cancelled = AtomicBool::new(false);
    let (bin, left_out) = triangulate_primitives(&mut g, bin, &budget(&cancelled)).expect("pass");
    assert_eq!(left_out, 0);
    assert_eq!(indices_of(&g, &bin, 0), [0, 1, 2, 2, 1, 3, 2, 3, 4]);
    assert_eq!(indices_of(&g, &bin, 1), [4, 0, 1, 4, 1, 2]);
    assert_eq!(indices_of(&g, &bin, 2), [0, 1, 2, 2, 1, 3, 2, 3, 4]);
    assert_eq!(indices_of(&g, &bin, 3), [0, 1, 2, 0, 2, 3, 0, 3, 4]);
    assert_eq!(g["buffers"][0]["byteLength"], json!(bin.bytes().len()));
}

// Behaviour: points and lines are left out and counted, a strip of two vertices too, and a
// part's remap loses the entries of the primitives gone; the triangle lists stay as they were.
#[test]
fn points_and_lines_are_left_out_and_counted() {
    let (mut g, bin) = document(&[
        (0, None),
        (4, Some(&[0, 1, 2])),
        (1, None),
        (5, Some(&[0, 1])),
        (4, Some(&[2, 3, 4])),
    ]);
    g["meshes"].as_array_mut().expect("meshes").push(json!({
        "primitives":[], "extras":{"assembly":{"parts":[{"mesh":0,"materialRemap":[0, 1, 2, 3, 4]}]}},
    }));
    let cancelled = AtomicBool::new(false);
    let (bin, left_out) = triangulate_primitives(&mut g, bin, &budget(&cancelled)).expect("pass");
    assert_eq!(left_out, 3);
    assert_eq!(
        g["meshes"][0]["primitives"]
            .as_array()
            .expect("primitives")
            .len(),
        2
    );
    assert_eq!(indices_of(&g, &bin, 1), [2, 3, 4]);
    assert_eq!(
        g["meshes"][1]["extras"]["assembly"]["parts"][0]["materialRemap"],
        json!([1, 4])
    );
}

// Behaviour: a document of triangle lists is returned untouched, its binary not copied.
#[test]
fn a_document_of_triangle_lists_is_untouched() {
    let (mut g, bin) = document(&[(4, Some(&[0, 1, 2]))]);
    let before = g.clone();
    let cancelled = AtomicBool::new(false);
    let (bin, left_out) = triangulate_primitives(&mut g, bin, &budget(&cancelled)).expect("pass");
    assert_eq!((left_out, g), (0, before));
    assert_eq!(bin.bytes().len(), 60 + 12);
}
