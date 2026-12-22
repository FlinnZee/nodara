//! Turns the pages the interface has laid out for print into a PDF, with the engine that
//! already shows them. Nothing leaves the computer.

use std::sync::mpsc;
use std::time::Duration;

use base64::prelude::{Engine, BASE64_STANDARD};
use serde::Deserialize;
use tauri::WebviewWindow;
use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
use windows_core::{w, HSTRING};

use crate::error::{Error, Result};

/// The pages carry their own size and margins, and their headings become the PDF's bookmarks.
const OPTIONS: &str = r#"{
    "preferCSSPageSize": true, "printBackground": true, "displayHeaderFooter": false,
    "marginTop": 0, "marginBottom": 0, "marginLeft": 0, "marginRight": 0,
    "generateTaggedPDF": true, "generateDocumentOutline": true
}"#;
const TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Deserialize)]
struct Printed {
    data: String,
}

pub fn print_to_pdf(window: &WebviewWindow) -> Result<Vec<u8>> {
    let failed = |reason: String| Error::Invalid(format!("The PDF could not be made. {reason}"));
    let (sender, answer) = mpsc::channel();
    window
        .with_webview(move |webview| {
            let done = sender.clone();
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, json| {
                // Nobody waits any more once the time is up.
                let _ = done.send(status.map(|()| json).map_err(|error| error.to_string()));
                Ok(())
            }));
            // SAFETY: Tauri runs this on the thread that owns the webview, as WebView2 asks for.
            let started = unsafe {
                webview.controller().CoreWebView2().and_then(|core| {
                    core.CallDevToolsProtocolMethod(w!("Page.printToPDF"), &HSTRING::from(OPTIONS), &handler)
                })
            };
            if let Err(error) = started {
                let _ = sender.send(Err(error.to_string()));
            }
        })
        .map_err(|error| failed(error.to_string()))?;
    let json = answer.recv_timeout(TIMEOUT).map_err(|_| failed("It took too long.".into()))?.map_err(failed)?;
    let printed: Printed = serde_json::from_str(&json)?;
    BASE64_STANDARD.decode(printed.data).map_err(|error| failed(error.to_string()))
}
