use super::*;

fn file() -> Vec<u8> {
    let key = proof::new_key().unwrap();
    let sealed = proof::seal(&key, "https://example.com/", "a", 5, b"sayfa", b"resim").unwrap();
    pack(b"sayfa", b"resim", &sealed).unwrap()
}

#[test]
fn a_packed_proof_checks_out() {
    assert_eq!(unpack(&file()).unwrap().url, "https://example.com/");
}

#[test]
fn a_changed_or_added_file_is_refused() {
    let mut copy = zip::ZipArchive::new(Cursor::new(file())).unwrap();
    let rebuild = |copy: &mut zip::ZipArchive<Cursor<Vec<u8>>>, change: &str, extra: bool| {
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for i in 0..copy.len() {
            let mut entry = copy.by_index(i).unwrap();
            let name = entry.name().unwrap().into_owned();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            if name == change {
                bytes[0] ^= 1;
            }
            out.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            out.write_all(&bytes).unwrap();
        }
        if extra {
            out.start_file("ek.txt", zip::write::SimpleFileOptions::default()).unwrap();
        }
        out.finish().unwrap().into_inner()
    };
    assert!(unpack(&rebuild(&mut copy, "", false)).is_ok());
    for name in [PARTS[0], PARTS[1], MANIFEST] {
        assert_eq!(unpack(&rebuild(&mut copy, name, false)).unwrap_err().code, "proof_broken", "{name}");
    }
    assert_eq!(unpack(&rebuild(&mut copy, "", true)).unwrap_err().code, "proof_broken");
    assert_eq!(unpack(b"not a zip").unwrap_err().code, "proof_broken");
}
