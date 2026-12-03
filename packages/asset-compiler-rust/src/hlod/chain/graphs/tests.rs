//! What a graph tells of itself (`told`), read from the compile its surface is drawn by, from its
//! host's refusal, or from the device's.
use super::*;

/// The test graph `name` as the job translated it.
fn graph(name: &str) -> GraphBake {
    GraphBake::parse(&crate::tests::graphs::wire(name), "graph").expect("a graph")
}

// Behaviour: the graph `faded`, whose opacity alone reads the time: on a surface that blends, the
// transparent pass's compile reads its opacity, and the time it freezes is told; on an opaque one
// the opaque passes' compile reads no opacity, and nothing is told; its code left out of the bakes,
// it is told refused with the device's reason, whatever its surface.
#[test]
fn a_graph_whose_opacity_alone_reads_the_time_is_told_frozen_where_its_surface_blends() {
    let faded = graph("faded");
    let blended = json!({"alphaMode": "BLEND"});
    let (code, message) = told(&faded, ("Faded", &blended, None)).expect("told");
    assert_eq!(code, FROZEN);
    assert!(message.contains("(time)"), "{message}");
    for opaque in [json!({}), json!({"alphaMode": "OPAQUE"})] {
        assert_eq!(told(&faded, ("Faded", &opaque, None)), None, "{opaque}");
        let (code, message) = told(&faded, ("Faded", &opaque, Some("no adapter"))).expect("told");
        assert_eq!(code, REFUSED);
        let why = "its code does not compile for the bake: no adapter; its HLOD bakes it";
        assert!(message.contains(why), "{message}");
    }
}

// Behaviour: a graph its host refused is told refused whatever its surface and the device, naming
// the node the refusal names where it names one, as the host's message says it.
#[test]
fn a_graph_its_host_refused_is_told_with_its_node() {
    let at_node = GraphBake::Refused {
        node: Some(3),
        message: "a texture node names no image".into(),
    };
    for (surface, device) in [
        (json!({}), None),
        (json!({"alphaMode": "BLEND"}), Some("no")),
    ] {
        let (code, message) = told(&at_node, ("Rust", &surface, device)).expect("told");
        assert_eq!(code, REFUSED);
        assert_eq!(
            message,
            "material \"Rust\": node 3: a texture node names no image; its HLOD bakes it as its \
             glTF material holds it"
        );
    }
    let anywhere = GraphBake::Refused {
        node: None,
        message: "a bake reads no sparse volume".into(),
    };
    let (_, message) = told(&anywhere, ("Rust", &json!({}), None)).expect("told");
    assert_eq!(
        message,
        "material \"Rust\": a bake reads no sparse volume; its HLOD bakes it as its glTF material \
         holds it"
    );
}
