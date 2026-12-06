//! Release helper for the serverless update channel (run on the maintainer's
//! machine, never shipped to users).
//!
//! ```text
//! cargo run -p core-vault --example release_tool -- keygen
//! cargo run -p core-vault --example release_tool -- hash  <file>
//! cargo run -p core-vault --example release_tool -- sign  <latest.json> <secret_b64>
//! ```
//!
//! `keygen` prints a base64 secret seed (keep it private, e.g. as a GitHub
//! Actions secret) and the base64 public key to embed in the client.
//! `sign` prints the base64 detached signature to publish as `latest.json.sig`.

use base64::Engine;
use ed25519_dalek::{Signer, SigningKey};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let b64 = base64::engine::general_purpose::STANDARD;
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["keygen"] => {
            let seed = core_vault::crypto::random_bytes::<32>().expect("OS randomness");
            let key = SigningKey::from_bytes(&seed);
            println!("secret: {}", b64.encode(seed));
            println!("public: {}", b64.encode(key.verifying_key().to_bytes()));
        }
        ["hash", path] => {
            let bytes = std::fs::read(path).expect("cannot read file");
            println!("{}  {}", core_vault::crypto::blake3_hex(&bytes), bytes.len());
        }
        ["sign", path, secret] => {
            let bytes = std::fs::read(path).expect("cannot read file");
            let seed: [u8; 32] = b64
                .decode(secret.trim())
                .expect("secret is not base64")
                .try_into()
                .expect("secret must be 32 bytes");
            println!("{}", b64.encode(SigningKey::from_bytes(&seed).sign(&bytes).to_bytes()));
        }
        _ => {
            eprintln!("usage: release_tool keygen | hash <file> | sign <file> <secret_b64>");
            std::process::exit(2);
        }
    }
}
