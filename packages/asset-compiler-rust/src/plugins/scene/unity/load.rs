//! The one loader of the YAML this driver reads — a document body (`yaml.rs`), a `.meta`
//! (`meta.rs`) —, which refuses anchors and aliases.
//!
//! Unity writes neither inside a document: its own `&fileID` lives in the `--- !u!` header, read
//! apart. The loader, though, copies an aliased node whole at each use, so a few hundred bytes of
//! nested aliases grow to gigabytes, past any budget and any size ceiling on the file. A text that
//! names one is refused before it is loaded. Only a text carrying `&` or `*`, the characters that
//! open them, is scanned first: an ordinary file is loaded exactly as before.
use yaml_rust2::{parser::Parser, yaml::Yaml, Event, YamlLoader};

/// The documents of `text`, or why it does not read.
pub(super) fn documents(text: &str) -> Result<Vec<Yaml>, String> {
    if aliased(text) {
        return Err("a YAML anchor or alias, which Unity never writes".into());
    }
    YamlLoader::load_from_str(text).map_err(|error| error.to_string())
}

/// Whether `text` names an anchor or an alias. A text that does not scan is left to the loader,
/// which names its error.
fn aliased(text: &str) -> bool {
    if !text.contains(['&', '*']) {
        return false;
    }
    let mut parser = Parser::new_from_str(text);
    loop {
        match parser.next_token() {
            Ok((Event::Alias(_), _)) => return true,
            Ok((
                Event::Scalar(_, _, anchor, _)
                | Event::SequenceStart(anchor, _)
                | Event::MappingStart(anchor, _),
                _,
            )) if anchor > 0 => return true,
            Ok((Event::StreamEnd, _)) | Err(_) => return false,
            Ok(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::documents;

    // Behaviour: an anchor or an alias, which Unity never writes, is refused by name instead of
    // being loaded.
    #[test]
    fn an_anchor_or_an_alias_is_refused_by_name() {
        let error = documents("a: &a [1, 2]\nb: *a\n").expect_err("an alias is not loaded");
        assert!(error.contains("anchor or alias"), "{error}");
        assert!(
            documents("a: &a 1\n").is_err(),
            "a lone anchor is refused too"
        );
    }

    // Behaviour: `&` and `*` inside a scalar are text, not YAML: such a body still loads.
    #[test]
    fn an_ampersand_or_a_star_inside_a_scalar_still_loads() {
        let loaded = documents("m_Name: Rock & Roll *2\nm_Tag: '*&'\n").expect("loads");
        assert_eq!(loaded[0]["m_Name"].as_str(), Some("Rock & Roll *2"));
        assert_eq!(loaded[0]["m_Tag"].as_str(), Some("*&"));
    }
}
