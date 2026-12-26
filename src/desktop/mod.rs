mod hid;
mod profiles;

use hid::Devices;
use mkod::{Command, MODELS, Result, preview};
use serde_json::{Value, json};

pub fn start() -> Result<()> {
    let mut devices = Devices::default();
    let args = std::env::args().collect::<Vec<_>>();
    if args.iter().any(|a| a == "--help" || a == "-h") {
        println!(
            "MKOD {}\n  mkod              открыть окно настройки\n  mkod --inspect    проверить подключение без записи\n  mkod --no-open    запустить локальный интерфейс без открытия окна",
            env!("CARGO_PKG_VERSION")
        );
        return Ok(());
    }
    if args.iter().any(|a| a == "--inspect") {
        let boards = devices.list()?;
        if boards.is_empty() {
            return Err("Поддерживаемые устройства не найдены.".into());
        }
        for hid::Choice { id, board } in boards {
            let state = devices.connect(id)?;
            let rate = state["hz"]
                .as_u64()
                .filter(|v| *v > 0)
                .map_or_else(|| "частота неизвестна".into(), |v| format!("USB {v} Гц"));
            println!(
                "{} [{:04X}:{:04X}] · {} · {} · {} клавиш · профиль {}/{} · прошивка {}",
                board.name,
                board.vendor_id,
                board.product_id,
                state["protocol"].as_str().unwrap_or_default(),
                rate,
                state["keys"].as_array().unwrap().len(),
                state["profile"].as_u64().unwrap() + 1,
                state["profiles"].as_array().unwrap().len(),
                state["firmware"].as_str().unwrap_or_default()
            );
            if state["rates"].as_array().is_some_and(|r| !r.is_empty()) {
                println!("Частоты опроса, Гц: {}", state["rates"]);
            }
            let live = devices.run(id, Command::Depth)?;
            if devices.run(id, Command::Read)? != state {
                return Err("Данные изменились.".into());
            }
            println!(
                "Повторное чтение совпало. Датчиков опрошено: {}",
                live.as_array().unwrap().len()
            );
        }
        return Ok(());
    }
    serve(devices, !args.iter().any(|a| a == "--no-open"))
}

use std::{
    process::{Command as Process, Stdio},
    time::{Duration, Instant},
};
use tiny_http::{Header, Method, Request, Response, Server};

fn open_window(url: &str) {
    // Use a local app window where available. HID stays in Rust even when the
    // user's default browser does not have WebHID.
    let app = format!("--app={url}");
    let launch = |name: &str, args: &[&str]| {
        Process::new(name)
            .args(args)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .stdin(Stdio::null())
            .spawn()
            .is_ok()
    };
    #[cfg(target_os = "linux")]
    {
        for bin in [
            "chromium",
            "chromium-browser",
            "google-chrome",
            "google-chrome-stable",
            "microsoft-edge",
            "brave-browser",
        ] {
            if launch(bin, &[&app]) {
                return;
            }
        }
        for id in [
            "org.chromium.Chromium",
            "com.google.Chrome",
            "io.github.ungoogled_software.ungoogled_chromium",
        ] {
            if Process::new("flatpak")
                .args(["info", id])
                .output()
                .is_ok_and(|o| o.status.success())
                && launch("flatpak", &["run", id, &app])
            {
                return;
            }
        }
        launch("xdg-open", &[url]);
    }
    #[cfg(target_os = "windows")]
    {
        for root in ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"] {
            if let Some(base) = std::env::var_os(root) {
                for name in [
                    r"Microsoft\Edge\Application\msedge.exe",
                    r"Google\Chrome\Application\chrome.exe",
                ] {
                    let path = std::path::Path::new(&base).join(name);
                    if path.exists() && launch(&path.to_string_lossy(), &[&app]) {
                        return;
                    }
                }
            }
        }
        launch("rundll32.exe", &["url.dll,FileProtocolHandler", url]);
    }
}

fn dispatch(devices: &mut Devices, body: &str) -> Result<Value> {
    let request: Value = serde_json::from_str(body).map_err(|_| "Некорректный запрос.")?;
    let device_id = || {
        request["id"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or("Выберите устройство.")
    };
    match request["op"].as_str().unwrap_or_default() {
        "catalog" => Ok(json!(MODELS.map(preview))),
        "list" => Ok(json!(devices.list()?)),
        "connect" => devices.connect(device_id()?),
        "disconnect" => {
            devices.disconnect();
            Ok(Value::Null)
        }
        "settingsList" => profiles::list(),
        "settingsPut" => profiles::put(&request),
        "ping" => Ok(Value::Null),
        "run" => devices.run(
            device_id()?,
            serde_json::from_value(request["command"].clone())
                .map_err(|_| "Неизвестная команда MKOD.")?,
        ),
        _ => Err("Неизвестная команда MKOD.".into()),
    }
}

fn header<'a>(request: &'a Request, name: &'static str) -> &'a str {
    request
        .headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map_or("", |h| h.value.as_str())
}

fn respond(req: Request, code: u16, mime: &str, data: &[u8]) {
    let mut response = Response::from_data(data).with_status_code(code);
    for (k, v) in [
        ("Content-Type", mime),
        ("Cache-Control", "no-store"),
        ("Referrer-Policy", "no-referrer"),
        ("X-Content-Type-Options", "nosniff"),
        (
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        ),
    ] {
        response.add_header(Header::from_bytes(k, v).unwrap());
    }
    let _ = req.respond(response);
}

fn serve(mut devices: Devices, open: bool) -> Result<()> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    // Some Linux packet filters drop very large loopback segments. Limit
    // the MSS for this listener only, before the first client connects.
    #[cfg(target_os = "linux")]
    let _ = nix::sys::socket::setsockopt(&listener, nix::sys::socket::sockopt::TcpMaxSeg, &4096);
    let server = Server::from_listener(listener, None).map_err(|e| e.to_string())?;
    let host = server.server_addr().to_string();
    let origin = format!("http://{host}");
    let mut seed = [0; 24];
    getrandom::fill(&mut seed).map_err(|e| e.to_string())?;
    let token = seed.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let url = format!("{origin}/#mkod={token}");
    println!("MKOD  {url}");
    if open {
        open_window(&url);
    }
    let mut alive = Instant::now();
    while !open || alive.elapsed() < Duration::from_secs(150) {
        let Some(mut req) = server
            .recv_timeout(Duration::from_secs(1))
            .map_err(|e| e.to_string())?
        else {
            continue;
        };
        if header(&req, "Host") != host {
            respond(req, 403, "text/plain", b"Forbidden");
            continue;
        }
        if req.method() == &Method::Get {
            let (mime, data): (&str, &[u8]) = match req.url() {
                "/" | "/index.html" => (
                    "text/html; charset=utf-8",
                    include_bytes!("../../ui/index.html"),
                ),
                "/style.css" => ("text/css", include_bytes!("../../ui/style.css")),
                "/boards.js" => ("text/javascript", include_bytes!("../../ui/boards.js")),
                "/library.js" => ("text/javascript", include_bytes!("../../ui/library.js")),
                "/app.js" => ("text/javascript", include_bytes!("../../ui/app.js")),
                "/bridge.js" => ("text/javascript", include_bytes!("../../ui/bridge.js")),
                "/geometry.js" => ("text/javascript", include_bytes!("../../ui/geometry.js")),
                "/glb.js" => ("text/javascript", include_bytes!("../../ui/glb.js")),
                "/art.js" => ("text/javascript", include_bytes!("../../ui/art.js")),
                "/switches.js" => ("text/javascript", include_bytes!("../../ui/switches.js")),
                "/keycodes.js" => ("text/javascript", include_bytes!("../../ui/keycodes.js")),
                "/icons.js" => ("text/javascript", include_bytes!("../../ui/icons.js")),
                "/mkod.svg" => ("image/svg+xml", include_bytes!("../../ui/mkod.svg")),
                "/manrope.woff2" => ("font/woff2", include_bytes!("../../ui/manrope.woff2")),
                "/manrope-ru.woff2" => ("font/woff2", include_bytes!("../../ui/manrope-ru.woff2")),
                "/OFL.txt" => ("text/plain", include_bytes!("../../ui/OFL.txt")),
                _ => {
                    respond(req, 404, "text/plain", b"Not found");
                    continue;
                }
            };
            respond(req, 200, mime, data);
        } else if req.method() == &Method::Post
            && req.url() == "/api"
            && header(&req, "Origin") == origin
            && header(&req, "X-MKOD") == token
            && req.body_length().is_some_and(|n| n <= 320 * 1024)
        {
            let mut body = String::new();
            if req.as_reader().read_to_string(&mut body).is_err() {
                respond(req, 400, "text/plain", b"Invalid body");
                continue;
            }
            alive = Instant::now();
            let result = match dispatch(&mut devices, &body) {
                Ok(data) => json!({"data":data}),
                Err(message) => json!({"error":message}),
            };
            respond(req, 200, "application/json", result.to_string().as_bytes());
        } else {
            respond(req, 403, "text/plain", b"Forbidden");
        }
    }
    Ok(())
}
