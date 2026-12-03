//! The graph a material is drawn by, as the job names it (`materials.<name>.graph`): the host's
//! translation of the runtime's own compiles of the graph (`graphBakeAbi.ts`,
//! `sdk-browser/src/materials/graph/bake`), which the HLOD bakes run where they read the material
//! (`hlod/flatten/bake/sources/graphs.rs`): whether it wires a mask and the clip value its
//! material cuts that mask at where it names one, and per compile — the opaque passes' and a
//! blended surface's — its WGSL, the function the bake calls, the words of its values, the image
//! each of its texture slots reads and how, whether its look needs the mesh wearing it, and the
//! nodes it reads at a fixed value; or the host's refusal of the graph, its node named. The command
//! line takes the translation, never the graph: `prepare`, `prepareMany` and `prepareInBrowser`
//! translate it.
use super::name_match::present;
use super::*;
use crate::compiler::validate::OPTIONS;
use crate::hlod::flatten::bake::sources::{CLAMP, MIRROR, REPEAT};

/// A texture a graph's bake reads: its image's path from the source's folder, whether its colours
/// are sRGB, how it wraps along `u` then `v` (`sources::REPEAT`, `CLAMP`, `MIRROR`), whether its
/// rows are read from the last (`Texture.flipY`), and its UV transform — the affine 2 × 3 part of
/// `Texture.transform` by columns, the linear part's two then the offset.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct GraphTexture {
    pub image: String,
    pub srgb: bool,
    pub wraps: [u32; 2],
    pub flip: bool,
    pub transform: [f32; 6],
}

/// A node a graph's bake reads at a fixed value, by its rank in the graph, and what it reads.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct FrozenNode {
    pub node: u64,
    pub kind: String,
}

/// One compile of a graph for the bake: its WGSL, the function the bake calls, the words of its
/// values, what each of its texture slots reads, whether its look needs the mesh wearing it, and
/// the nodes it reads at a fixed value.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct GraphVariant {
    pub code: String,
    pub entry: String,
    pub values: Vec<u32>,
    pub textures: Vec<GraphTexture>,
    pub mesh: bool,
    pub frozen: Vec<FrozenNode>,
}

/// A graph as the bakes read it — whether it wires a mask, the clip value its material cuts that
/// mask at where it names one (`opacityMaskClipValue`, `clip`), its compile for the opaque passes
/// (`drawn`) and for a blended surface (`blended`), each held apart as a refusal is small —, or
/// the host's refusal of it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum GraphBake {
    Baked {
        masked: bool,
        clip: Option<f32>,
        drawn: Box<GraphVariant>,
        blended: Box<GraphVariant>,
    },
    Refused {
        node: Option<u64>,
        message: String,
    },
}

/// The wrap `value` names, `what` naming it: the bake's code of it (`sources::REPEAT`, `CLAMP`,
/// `MIRROR`), each of `GRAPH_WRAPS` named.
fn wrap(value: Option<&Value>, what: &str) -> Result<u32> {
    match OPTIONS.text(value, what)? {
        "repeat" => Ok(REPEAT),
        "clamp" => Ok(CLAMP),
        "mirror" => Ok(MIRROR),
        _ => Err(OPTIONS.bad(format!("{what} must be one of {}", GRAPH_WRAPS.join(", ")))),
    }
}

/// The texture `value` names, `what` naming it.
fn texture(value: &Value, what: &str) -> Result<GraphTexture> {
    let map = OPTIONS.known(value, &GRAPH_TEXTURE_KEYS, what)?;
    let image = OPTIONS.text(map.get("image"), &format!("{what}.image"))?;
    if image.is_empty() {
        return Err(OPTIONS.bad(format!("{what}.image names no file")));
    }
    let transform = OPTIONS.numbers::<6>(map.get("transform"), &format!("{what}.transform"))?;
    Ok(GraphTexture {
        image: image.to_owned(),
        srgb: OPTIONS.boolean(map.get("srgb"), &format!("{what}.srgb"))?,
        wraps: [
            wrap(map.get("wrapS"), &format!("{what}.wrapS"))?,
            wrap(map.get("wrapT"), &format!("{what}.wrapT"))?,
        ],
        flip: OPTIONS.boolean(map.get("flipY"), &format!("{what}.flipY"))?,
        transform: transform.map(|n| n as f32),
    })
}

/// The frozen node `value` names, `what` naming it.
fn frozen(value: &Value, what: &str) -> Result<FrozenNode> {
    let map = OPTIONS.object(value, what)?;
    Ok(FrozenNode {
        node: OPTIONS.index(map.get("node"), &format!("{what}.node"))? as u64,
        kind: OPTIONS
            .text(map.get("kind"), &format!("{what}.kind"))?
            .to_owned(),
    })
}

/// Each item of the list `value` names, read by `read`, `what` naming it.
fn list<T>(
    value: Option<&Value>,
    what: &str,
    read: impl Fn(&Value, &str) -> Result<T>,
) -> Result<Vec<T>> {
    let Some(value) = value else {
        return Err(OPTIONS.bad(format!("{what} is not an array")));
    };
    let items = OPTIONS.array(value, what)?;
    (items.iter().enumerate())
        .map(|(at, item)| read(item, &format!("{what}[{at}]")))
        .collect()
}

/// The compile `value` names, `what` naming it.
fn variant(value: Option<&Value>, what: &str) -> Result<GraphVariant> {
    let value = value.ok_or_else(|| OPTIONS.bad(format!("{what} is not an object")))?;
    let map = OPTIONS.known(value, &GRAPH_VARIANT_KEYS, what)?;
    let entry = OPTIONS.text(map.get("entry"), &format!("{what}.entry"))?;
    if entry.is_empty() || !entry.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(OPTIONS.bad(format!("{what}.entry must be a WGSL function's name")));
    }
    let word = |item: &Value, at: &str| -> Result<u32> {
        let n = OPTIONS.whole(item, at, (0, i64::from(u32::MAX)), "a 32-bit word")?;
        Ok(n as u32)
    };
    Ok(GraphVariant {
        code: OPTIONS
            .text(map.get("code"), &format!("{what}.code"))?
            .to_owned(),
        entry: entry.to_owned(),
        values: list(map.get("values"), &format!("{what}.values"), word)?,
        textures: list(map.get("textures"), &format!("{what}.textures"), texture)?,
        mesh: OPTIONS.boolean(map.get("mesh"), &format!("{what}.mesh"))?,
        frozen: list(map.get("frozen"), &format!("{what}.frozen"), frozen)?,
    })
}

impl GraphBake {
    /// The graph `value` names, `what` naming it; refused (`INVALID_OPTIONS`) where it does not
    /// read, a graph the host did not translate among them.
    pub(crate) fn parse(value: &Value, what: &str) -> Result<Self> {
        if value.get("graph").is_some() {
            return Err(OPTIONS.bad(format!(
                "{what} is translated by the job's host (prepare, prepareInBrowser) before the \
                 compiler reads it"
            )));
        }
        let map = OPTIONS.known(value, &GRAPH_BAKE_KEYS, what)?;
        if let Some(refused) = present(map.get("refused")) {
            let node = OPTIONS.optional(
                refused.get("node"),
                &format!("{what}.refused.node"),
                |f, v, w| f.index(v, w),
            )?;
            return Ok(Self::Refused {
                node: node.map(|n| n as u64),
                message: OPTIONS
                    .text(refused.get("message"), &format!("{what}.refused.message"))?
                    .to_owned(),
            });
        }
        let clip = OPTIONS.optional(map.get("clip"), &format!("{what}.clip"), |f, v, w| {
            f.number(v, w)
        })?;
        Ok(Self::Baked {
            masked: OPTIONS.boolean(map.get("masked"), &format!("{what}.masked"))?,
            clip: clip.map(|clip| clip as f32),
            drawn: Box::new(variant(map.get("drawn"), &format!("{what}.drawn"))?),
            blended: Box::new(variant(map.get("blended"), &format!("{what}.blended"))?),
        })
    }

    /// Its compile a surface reads: the blended one where the surface `blends`, the opaque passes'
    /// otherwise; none for a refused graph.
    pub(crate) fn variant(&self, blends: bool) -> Option<&GraphVariant> {
        match self {
            Self::Baked { blended, .. } if blends => Some(&**blended),
            Self::Baked { drawn, .. } => Some(&**drawn),
            Self::Refused { .. } => None,
        }
    }

    /// The images its compiles read, each once, in the order their slots first name them: none for
    /// a refused graph.
    pub(crate) fn images(&self) -> Vec<&str> {
        let mut images: Vec<&str> = Vec::new();
        let variants = [self.variant(false), self.variant(true)];
        for texture in variants.into_iter().flatten().flat_map(|v| &v.textures) {
            if !images.contains(&texture.image.as_str()) {
                images.push(&texture.image);
            }
        }
        images
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A compile of the wire, its texture's `wrapS` and `transform` as given.
    fn compile(wrap: &str, transform: Value) -> Value {
        json!({"code": "fn bake_a(){}", "entry": "bake_a", "values": [0, 1065353216],
            "textures": [{"image": "a.png", "srgb": true, "wrapS": wrap, "wrapT": "mirror",
                "flipY": true, "transform": transform}],
            "mesh": false, "frozen": [{"node": 4, "kind": "time"}]})
    }

    /// A translation reads whole, the clip value its material names with it; a refusal reads
    /// alone; a graph the host did not translate, a field the wire has not, an entry that is no
    /// function's name, a wrap the engine has not, a transform of other than six numbers or a clip
    /// value that is no number is refused.
    #[test]
    fn a_graph_reads_as_its_host_translated_it() {
        let identity = json!([1, 0, 0, 1, 0.5, 0]);
        let wire = json!({"masked": true, "clip": 0.6,
            "drawn": compile("clamp", identity.clone()), "blended": compile("repeat", identity)});
        let graph = GraphBake::parse(&wire, "materials.a.graph").expect("a translation");
        let GraphBake::Baked {
            masked,
            clip,
            drawn,
            ..
        } = &graph
        else {
            panic!("a translation reads as one")
        };
        assert!(masked);
        assert_eq!(*clip, Some(0.6), "the clip value its material names");
        assert_eq!(drawn.values, [0, 1065353216]);
        assert_eq!(drawn.textures[0].wraps, [CLAMP, MIRROR]);
        assert!(drawn.textures[0].flip);
        assert_eq!(drawn.textures[0].transform[4], 0.5);
        assert_eq!(
            graph.variant(true).expect("blended").textures[0].wraps[0],
            REPEAT
        );
        assert_eq!(graph.images(), ["a.png"]);
        assert_eq!(
            drawn.frozen,
            [FrozenNode {
                node: 4,
                kind: "time".into()
            }]
        );
        let refusal = json!({"refused": {"node": 3, "message": "no"}});
        assert!(matches!(
            GraphBake::parse(&refusal, "g"),
            Ok(GraphBake::Refused { node: Some(3), .. })
        ));
        let with = |drawn: Value| {
            json!({"masked": false, "drawn": drawn,
            "blended": compile("repeat", json!([1, 0, 0, 1, 0, 0]))})
        };
        let mut bad_entry = compile("repeat", json!([1, 0, 0, 1, 0, 0]));
        bad_entry["entry"] = json!("bake a");
        let mut bad_word = compile("repeat", json!([1, 0, 0, 1, 0, 0]));
        bad_word["values"] = json!([-1]);
        let mut bad_clip = with(compile("repeat", json!([1, 0, 0, 1, 0, 0])));
        bad_clip["clip"] = json!("half");
        for wrong in [
            json!({"graph": {"domain": "surface"}}),
            with(bad_entry),
            with(bad_word),
            with(compile("border", json!([1, 0, 0, 1, 0, 0]))),
            with(compile("repeat", json!([1, 0, 0, 1]))),
            json!({"masked": false, "drawn": {}, "blended": {}, "x": 1}),
            bad_clip,
        ] {
            assert!(GraphBake::parse(&wrong, "g").is_err(), "{wrong} is refused");
        }
    }
}
