//! A surface a graph draws is cut as the runtime cuts it (`graph_cut`): masked where the opaque
//! passes draw it and its graph wires a mask — at the clip value its material names, else at its
//! glTF cutoff, else at the runtime's default clip —, never otherwise, whatever its glTF material
//! says; and a graph's compile is compiled on the device once in the program it joins
//! (`compiles`), one it refuses with the device's reason.
use super::*;
use serde_json::json;

/// The surface of the glTF material `material`.
fn surface(material: Value) -> Surface {
    Surface::with(&json!({ "materials": [material] }), Some(0), &|_, _| None)
}

// Behaviour: a surface the opaque passes draw, its graph wiring a mask, is cut at the clip value
// its material names — whatever it is, zero or below too, as `maskClipValue` takes it —, else at
// its glTF cutoff above zero, else at the default clip; a surface whose graph wires no mask, a
// blended or a transmitting one, is never cut.
#[test]
fn a_graph_surface_is_cut_as_the_runtime_cuts_it() {
    let masked = json!({"alphaMode": "MASK", "alphaCutoff": 0.6});
    let cut =
        |material: &Value, read: (bool, Option<f32>)| graph_cut(&surface(material.clone()), read);
    assert_eq!(cut(&masked, (true, None)), Some((0.6, 1.0)));
    for clip in [0.25, 0.0, -0.5] {
        let named = Some((clip, 1.0));
        assert_eq!(
            cut(&masked, (true, Some(clip))),
            named,
            "its material's {clip}"
        );
        assert_eq!(
            cut(&json!({}), (true, Some(clip))),
            named,
            "{clip}, opaque in glTF"
        );
    }
    let default = Some((DEFAULT_OPACITY_MASK_CLIP as f32, 1.0));
    assert_eq!(cut(&json!({}), (true, None)), default, "opaque in glTF");
    let zero = json!({"alphaMode": "MASK", "alphaCutoff": 0.0});
    assert_eq!(cut(&zero, (true, None)), default, "a cutoff of none");
    assert_eq!(cut(&masked, (false, Some(0.25))), None, "no mask wired");
    let blended = json!({"alphaMode": "BLEND"});
    assert_eq!(cut(&blended, (true, Some(0.25))), None);
    let transmits = json!({"extensions": {"KHR_materials_transmission":
        {"transmissionFactor": 0.5}}});
    assert_eq!(cut(&transmits, (true, None)), None);
}

// Behaviour: a graph's compile is compiled on the device in the program it joins once, then known
// by its text; one the device refuses is refused at every ask, never kept, with the device's reason
// naming what does not compile.
#[test]
fn a_graph_is_compiled_on_the_device_once_and_a_refused_one_at_every_ask() {
    let graph = GraphBake::parse(&crate::tests::graphs::wire("clock"), "graph").expect("a graph");
    let mut variant = graph.variant(false).expect("a baked graph").clone();
    variant.code += "\n// compiled once";
    let first = compiles(&variant).expect("the device");
    assert!(matches!(first, Checked::Compiled), "compiled");
    let again = compiles(&variant).expect("the device");
    assert!(matches!(again, Checked::Known), "known");
    variant.code += "\nfn broken()->f32{return nope;}";
    for ask in 0..2 {
        let refused = compiles(&variant).expect("the device");
        let Checked::Refused(reason) = refused else {
            panic!("refused, ask {ask}")
        };
        assert!(reason.contains("did not compile"), "ask {ask}: {reason}");
    }
}
