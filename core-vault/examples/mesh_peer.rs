//! The other device, for the window tests: join the bridge behind a link, ask
//! for a summary, send a board, then wait for one copied text. Prints what comes.

use core_vault::boards::Board;
use core_vault::mesh::{self, Message};
use std::io::Write;
use std::net::TcpStream;
use std::time::Duration;

fn say(line: String) {
    println!("{line}");
    let _ = std::io::stdout().flush();
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let link = std::env::args().nth(1).ok_or("usage: mesh_peer <link>")?;
    let (address, code) = mesh::parse_target(&link, "")?;
    let mut stream = TcpStream::connect(address)?;
    stream.set_read_timeout(Some(Duration::from_secs(60)))?;
    let (mut out, mut back) = mesh::join(&mut stream, &code)?;
    out.send(&mut stream, &Message::Task { id: 1, text: "Uzun bir yazı".into() })?;
    if let Message::Done { ok, text, .. } = back.receive(&mut stream)? {
        say(format!("DONE {ok} {text}"));
    }
    let board: Board = serde_json::from_str(r#"{"id":"kopru1","name":"Köprü panosu","cards":[],"links":[],"updated_ms":1}"#)?;
    out.send(&mut stream, &Message::Board { board })?;
    say("SENT".into());
    loop {
        match back.receive(&mut stream)? {
            Message::Clip { text } => {
                say(format!("CLIP {text}"));
                return Ok(());
            }
            other => say(format!("OTHER {other:?}")),
        }
    }
}
