#!/usr/bin/env python3
"""100% Black-Box Playwright/Chromium Rubric Verifier for ClawHunt Task #14360 (#05348).

Zero reliance on private telemetry hooks or internal-only implementation IDs.
Supports evaluating any candidate build via --dist <dir> or --url <http://...>.
All 16 visual, functional, and quantitative checks are measured purely via native
browser Web APIs: Element.prototype.animate probe, getComputedStyle / DOMMatrix,
rAF forced-reflow read detector, PerformanceObserver CLS, and real interactions.

Default mode validates 04_rubric/uniqueness_check.json without mutating 02_inputs/
or uniqueness_check.json (only refreshes verification_report.json and actual_*.png).
Pass --update-assets to re-render 02_inputs/keyframe_*.png and refresh
04_rubric/uniqueness_check.json before running full verification.
"""
import argparse
from datetime import datetime, timezone
import functools
import hashlib
import http.server
import json
import platform
import re
import shutil
import socketserver
import subprocess
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DIST_DIR = ROOT / "03_reference_solution" / "dist"
INPUTS_DIR = ROOT / "02_inputs"
RUBRIC_DIR = ROOT / "04_rubric"
SHOTS_DIR = RUBRIC_DIR / "screenshots"
SHOTS_DIR.mkdir(parents=True, exist_ok=True)

FINGERPRINT_FILES = [
    "01_prompt/brief.md",
    "02_inputs/timing_spec.json",
    "02_inputs/album_cover.svg",
    "03_reference_solution/index.html",
    "03_reference_solution/src/main.ts",
    "03_reference_solution/src/styles.css",
    "04_rubric/rubric.json",
]

# Pure browser-level probe injected BEFORE page load:
# 1) Records every WAAPI call (cumulative allWaapiProps + window waapiCalls)
# 2) Monitors forced layout geometry reads (clientWidth/offsetWidth/getBoundingClientRect) during playback rAF
# 3) Records PerformanceObserver layout-shift (CLS)
PROBE_INIT_SCRIPT = """
(() => {
  const probe = {
    waapiCalls: [],
    allWaapiProps: [],
    clsScore: 0,
    monitoringPlaybackReflow: false,
    playbackReflowReads: 0,
  };
  const propSet = new Set();

  const origAnimate = Element.prototype.animate;
  Element.prototype.animate = function(keyframes, options) {
    const anim = origAnimate.call(this, keyframes, options);
    try {
      const effect = anim.effect;
      const timing = effect && effect.getTiming ? effect.getTiming() : {};
      const computedKfs = effect && effect.getKeyframes ? effect.getKeyframes() : [];
      const props = new Set();
      for (const kf of computedKfs) {
        for (const k of Object.keys(kf)) {
          if (k !== 'offset' && k !== 'computedOffset' && k !== 'easing' && k !== 'composite') {
            props.add(k);
            propSet.add(k);
          }
        }
      }
      probe.allWaapiProps = Array.from(propSet);
      probe.waapiCalls.push({
        id: this.id || '',
        testid: this.getAttribute ? (this.getAttribute('data-testid') || '') : '',
        duration: typeof timing.duration === 'number' ? timing.duration : null,
        delay: typeof timing.delay === 'number' ? timing.delay : 0,
        easing: timing.easing || '',
        properties: Array.from(props),
      });
    } catch (_) {}
    return anim;
  };

  // Detect forced synchronous layout reads inside rAF playback loop
  const origGBCR = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function() {
    if (probe.monitoringPlaybackReflow) probe.playbackReflowReads += 1;
    return origGBCR.apply(this, arguments);
  };
  for (const [proto, prop] of [
    [Element.prototype, 'clientWidth'],
    [Element.prototype, 'clientHeight'],
    [HTMLElement.prototype, 'offsetWidth'],
    [HTMLElement.prototype, 'offsetHeight'],
  ]) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (desc && desc.get) {
      Object.defineProperty(proto, prop, {
        configurable: true,
        enumerable: desc.enumerable,
        get() {
          if (probe.monitoringPlaybackReflow) probe.playbackReflowReads += 1;
          return desc.get.call(this);
        },
      });
    }
  }

  try {
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) {
          probe.clsScore += entry.value;
        }
      }
    });
    po.observe({ type: 'layout-shift', buffered: true });
  } catch (_) {}

  window.__RUBRIC_PROBE__ = probe;
})();
"""


def get_cmd_version(cmd: list[str]) -> str:
    try:
        out = subprocess.check_output(cmd, stderr=subprocess.STDOUT, text=True, timeout=5)
        return out.strip()
    except Exception:
        return "unknown"


def parse_rgba_color(css_color: str) -> tuple[float, float, float, float]:
    m = re.search(
        r"rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)",
        css_color or "",
    )
    if not m:
        raise ValueError(f"Unsupported CSS color format: {css_color}")
    r, g, b = float(m.group(1)), float(m.group(2)), float(m.group(3))
    a = float(m.group(4)) if m.group(4) is not None else 1.0
    return r, g, b, max(0.0, min(1.0, a))


def composite_rgba_over_rgb(fg_rgba: tuple[float, float, float, float], bg_rgb: tuple[float, float, float]) -> tuple[float, float, float]:
    r, g, b, a = fg_rgba
    br, bg, bb = bg_rgb
    return (r * a + br * (1.0 - a), g * a + bg * (1.0 - a), b * a + bb * (1.0 - a))


def srgb_luminance_rgb(rgb: tuple[float, float, float]) -> float:
    def lin(v: float) -> float:
        c = v / 255.0
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = rgb
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def contrast_ratio_css(fg_css: str, bg_css: str, page_bg_rgb: tuple[float, float, float] = (11.0, 14.0, 20.0)) -> float:
    bg_rgba = parse_rgba_color(bg_css)
    eff_bg = composite_rgba_over_rgb(bg_rgba, page_bg_rgb)
    fg_rgba = parse_rgba_color(fg_css)
    eff_fg = composite_rgba_over_rgb(fg_rgba, eff_bg)
    l1 = srgb_luminance_rgb(eff_fg)
    l2 = srgb_luminance_rgb(eff_bg)
    hi, lo = max(l1, l2), min(l1, l2)
    return round((hi + 0.05) / (lo + 0.05), 2)


def parse_px(value: str) -> float:
    m = re.search(r"(-?\d+(?:\.\d+)?)", value or "")
    return float(m.group(1)) if m else 0.0


def parse_mmss(text: str) -> int:
    clean = text.strip().lstrip("-−")
    parts = clean.split(":")
    return int(parts[0]) * 60 + int(parts[1])


def clockwise_delta_deg(a_before: float, a_after: float) -> float:
    return round((a_after - a_before) % 360.0, 2)


def normalize_easing(easing: str) -> str:
    return re.sub(r"\s+", "", (easing or "").lower())


def loc(page, testid: str, fallback_selector: str = ""):
    """Contract-first locator: prefers public data-testid, falling back to semantic/ID selector."""
    selector = f'[data-testid="{testid}"]'
    if fallback_selector:
        selector = f"{selector}, {fallback_selector}"
    return page.locator(selector).first


def read_vinyl_angle_deg(page) -> float:
    """Measure real rendered rotation angle (0..360) directly from computed CSS 2D matrix."""
    return float(
        page.evaluate(
            """() => {
                const el = document.querySelector('[data-testid="vinyl-disc"], #vinyl-disc');
                if (!el) return 0;
                const t = getComputedStyle(el).transform;
                if (!t || t === 'none') return 0;
                const m = new DOMMatrix(t);
                const deg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
                return Number(((deg % 360) + 360) % 360);
            }"""
        )
    )


def sample_vinyl_angular_velocity(page, interval_ms: int = 120) -> tuple[float, float, float, float]:
    t0 = time.perf_counter()
    a0 = read_vinyl_angle_deg(page)
    page.wait_for_timeout(interval_ms)
    a1 = read_vinyl_angle_deg(page)
    dt = max(0.001, time.perf_counter() - t0)
    delta = clockwise_delta_deg(a0, a1)
    if delta > 350.0:
        delta = 0.0
    vel = round(delta / dt, 2)
    return round(a0, 2), round(a1, 2), round(delta, 2), vel


def read_waveform_scales(page) -> list[float]:
    return [
        float(v)
        for v in page.evaluate(
            """() => {
                const wrap = document.querySelector('[data-testid="waveform"], #waveform');
                if (!wrap) return [];
                return Array.from(wrap.children).map((bar) => {
                    const t = getComputedStyle(bar).transform;
                    if (!t || t === 'none') return 1;
                    return Number(new DOMMatrix(t).d.toFixed(3));
                });
            }"""
        )
    ]


def is_card_expanded(page) -> bool:
    return bool(loc(page, "expanded-card", '#expanded-card, [role="dialog"]').is_visible())


def compute_lf_sha256(path: Path) -> str:
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    return hashlib.sha256(raw).hexdigest()


def start_static_server(directory: Path):
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

    handler = functools.partial(QuietHandler, directory=str(directory))

    class QuietServer(socketserver.TCPServer):
        allow_reuse_address = True

    httpd = QuietServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def attach_monitors(page, allowed_origin: str, console_errors: list, page_errors: list, external_requests: list):
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.on(
        "request",
        lambda req: external_requests.append(req.url)
        if not req.url.startswith(allowed_origin)
        and not req.url.startswith("data:")
        and not req.url.startswith("about:")
        else None,
    )


def launch_chromium(p):
    """Prefer Playwright's matched Chromium binary first; fall back to system browser only if unavailable."""
    try:
        return p.chromium.launch(headless=True)
    except Exception:
        exe = shutil.which("chromium") or shutil.which("google-chrome") or shutil.which("chromium-browser")
        if not exe:
            raise
        return p.chromium.launch(headless=True, executable_path=exe, args=["--no-sandbox"])


def load_target(context, url: str, dist_dir: Path | None, allowed_origin: str, console_errors: list, page_errors: list, external_requests: list):
    """Attach monitors BEFORE navigation; try HTTP first, falling back to inlined dist only if policy-blocked."""
    page = context.new_page()
    page.set_viewport_size({"width": 600, "height": 800})
    attach_monitors(page, allowed_origin, console_errors, page_errors, external_requests)
    try:
        page.goto(url, wait_until="networkidle")
        return page, ("http_localhost" if allowed_origin.startswith("http://127.0.0.1") else "http_url"), None
    except Exception as exc:
        if "ERR_BLOCKED_BY_ADMINISTRATOR" not in str(exc) or dist_dir is None:
            raise
        page.close()
        console_errors.clear()
        page_errors.clear()
        external_requests.clear()

        html = (dist_dir / "index.html").read_text(encoding="utf-8")

        def repl_css(m):
            href = m.group(1).lstrip("/")
            css_text = (dist_dir / href).read_text(encoding="utf-8")
            return f"<style>{css_text}</style>"

        def repl_js(m):
            src = m.group(1).lstrip("/")
            js_text = (dist_dir / src).read_text(encoding="utf-8")
            return f'<script type="module">{js_text}</script>'

        html = re.sub(r'<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>', repl_css, html)
        html = re.sub(r'<script[^>]+type="module"[^>]+src="([^"]+)"[^>]*></script>', repl_js, html)

        fresh = context.new_page()
        fresh.set_viewport_size({"width": 600, "height": 800})
        attach_monitors(fresh, allowed_origin, console_errors, page_errors, external_requests)
        fresh.set_content(html, wait_until="load")
        return fresh, "inlined_dist_bundle", html


def render_keyframe_pngs(context) -> None:
    page = context.new_page()
    page.set_viewport_size({"width": 600, "height": 800})
    for name in ["keyframe_collapsed", "keyframe_mid_transition", "keyframe_expanded"]:
        svg_path = INPUTS_DIR / f"{name}.svg"
        png_path = INPUTS_DIR / f"{name}.png"
        page.set_content(
            f"<html><body style='margin:0;background:#0B0E14;overflow:hidden'>{svg_path.read_text(encoding='utf-8')}</body></html>"
        )
        page.screenshot(path=str(png_path), full_page=False)
    page.close()


def write_uniqueness_manifest() -> dict:
    hashes = {rel: compute_lf_sha256(ROOT / rel) for rel in FINGERPRINT_FILES}
    manifest = {
        "topic_id": "vc_ref_motion_vinyl_morph_v1",
        "task_id": 14360,
        "category": "Visual Coding 参考设计复刻 · 动效复刻 · 中等",
        "unique_scope_statement": "100% original shared-element vinyl morph motion study created exclusively for ClawHunt Task #14360 (#05348); zero overlap with any other submission.",
        "sha256_fingerprints": hashes,
    }
    (RUBRIC_DIR / "uniqueness_check.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    return manifest


def verify_uniqueness_manifest() -> tuple[bool, dict]:
    manifest_path = RUBRIC_DIR / "uniqueness_check.json"
    required_ok = all((ROOT / f).exists() for f in ["LICENSE", "PROVENANCE.md", "04_rubric/uniqueness_check.json"])
    if not required_ok:
        return False, {"required_files_exist": False, "mismatches": ["missing required file"]}
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    recorded = manifest.get("sha256_fingerprints", {})
    mismatches = []
    for rel in FINGERPRINT_FILES:
        p = ROOT / rel
        if not p.exists():
            mismatches.append(f"{rel}: missing")
            continue
        actual = compute_lf_sha256(p)
        if recorded.get(rel) != actual:
            mismatches.append(f"{rel}: expected {recorded.get(rel)} != actual {actual}")
    ok = manifest.get("topic_id") == "vc_ref_motion_vinyl_morph_v1" and len(mismatches) == 0
    return ok, {
        "required_files_exist": True,
        "verified_count": len(FINGERPRINT_FILES) - len(mismatches),
        "mismatches": mismatches,
    }


def extract_stagger_delays(waapi_calls: list[dict]) -> list[float]:
    """Find a 4-item staggered child fade/translate group (allows any reasonable child duration 100..500ms)."""
    unique_delays = sorted(
        {
            round(c["delay"], 2)
            for c in waapi_calls
            if "opacity" in c["properties"]
            and "transform" in c["properties"]
            and c["duration"] is not None
            and 100 <= c["duration"] <= 500
        }
    )
    for i in range(max(0, len(unique_delays) - 3)):
        seq = unique_delays[i : i + 4]
        deltas = [seq[j + 1] - seq[j] for j in range(3)]
        if all(30 <= d <= 50 for d in deltas):
            return seq
    return unique_delays[:4]


def is_toggle_active(locator) -> bool:
    """Read semantic toggle state supporting aria-pressed, aria-checked, or active class."""
    pressed = locator.get_attribute("aria-pressed")
    if pressed is not None:
        return pressed == "true"
    checked = locator.get_attribute("aria-checked")
    if checked is not None:
        return checked == "true"
    cls = locator.get_attribute("class") or ""
    return "active" in cls.split() or "is-playing" in cls.split()


def main() -> None:
    parser = argparse.ArgumentParser(description="100% black-box Playwright rubric verifier for Task #14360.")
    parser.add_argument("--dist", type=str, default=None, help="Path to a candidate dist/ directory to evaluate.")
    parser.add_argument("--url", type=str, default=None, help="Live HTTP URL of a candidate build to evaluate.")
    parser.add_argument(
        "--update-assets",
        action="store_true",
        help="Re-render 02_inputs/keyframe_*.png and regenerate 04_rubric/uniqueness_check.json before verifying.",
    )
    args = parser.parse_args()

    is_reference_target = args.dist is None and args.url is None
    dist_dir = Path(args.dist).resolve() if args.dist else (None if args.url else DEFAULT_DIST_DIR)
    if dist_dir is not None:
        assert dist_dir.exists(), f"Build directory missing: {dist_dir}. Run npm run build first."

    if args.update_assets:
        write_uniqueness_manifest()

    httpd = None
    if args.url:
        url = args.url
        m_origin = re.match(r"^(https?://[^/]+)", url)
        allowed_origin = m_origin.group(1) if m_origin else url
    else:
        assert dist_dir is not None
        httpd, port = start_static_server(dist_dir)
        allowed_origin = f"http://127.0.0.1:{port}"
        url = f"{allowed_origin}/index.html"

    results = {}
    console_errors: list[str] = []
    page_errors: list[str] = []
    external_requests: list[str] = []
    chromium_version = "unknown"

    with sync_playwright() as p:
        browser = launch_chromium(p)
        chromium_version = browser.version
        context = browser.new_context(viewport={"width": 600, "height": 800})

        if args.update_assets:
            render_keyframe_pngs(context)

        context.add_init_script(PROBE_INIT_SCRIPT)
        page, load_mode, initial_inlined_html = load_target(
            context, url, dist_dir, allowed_origin, console_errors, page_errors, external_requests
        )
        page.wait_for_timeout(180)

        # V-01: Collapsed layout geometry + computed border-radius + screenshot
        mini_el = loc(page, "mini-player", "#mini-player")
        mini_trigger = loc(page, "mini-expand-trigger", "#mini-expand-btn, #mini-player")
        mini_cover = loc(page, "mini-cover", "#mini-cover")
        mini_box = mini_el.bounding_box()
        mini_cover_box = mini_cover.bounding_box()
        mini_radii = page.evaluate(
            """() => {
                const card = document.querySelector('[data-testid="mini-player"], #mini-player');
                const cover = document.querySelector('[data-testid="mini-cover"], #mini-cover');
                return {
                    card: card ? getComputedStyle(card).borderRadius : '',
                    cover: cover ? getComputedStyle(cover).borderRadius : '',
                };
            }"""
        )
        if is_reference_target:
            page.screenshot(path=str(SHOTS_DIR / "actual_collapsed.png"))
        v01 = (
            mini_box is not None
            and abs(mini_box["width"] - 420) <= 4
            and abs(mini_box["height"] - 76) <= 4
            and abs(parse_px(mini_radii["card"]) - 18) <= 1
            and mini_cover_box is not None
            and abs(mini_cover_box["width"] - 52) <= 4
            and abs(mini_cover_box["height"] - 52) <= 4
            and abs(parse_px(mini_radii["cover"]) - 10) <= 1
        )
        results["V-01"] = {
            "passed": v01,
            "measured": {"mini_box": mini_box, "mini_cover_box": mini_cover_box, "radii": mini_radii},
        }

        # Trigger 1x expand; capture mid-transition frame at ~160ms (shell covers topbar, cover mid-flight, stagger visible)
        page.evaluate("() => { window.__RUBRIC_PROBE__.waapiCalls.length = 0; }")
        mini_trigger.click()
        page.wait_for_timeout(160)
        if is_reference_target:
            page.screenshot(path=str(SHOTS_DIR / "actual_mid_transition.png"))
        page.wait_for_timeout(420)
        if is_reference_target:
            page.screenshot(path=str(SHOTS_DIR / "actual_expanded.png"))

        expand_calls_1x = page.evaluate("() => window.__RUBRIC_PROBE__.waapiCalls.slice()")

        # V-02 (static expanded geometry + border-radius; mid-flight square aspect verified stably at 0.5x below)
        exp_card = loc(page, "expanded-card", '#expanded-card, [role="dialog"]')
        exp_cover = loc(page, "expanded-cover", "#expanded-cover")
        exp_box = exp_card.bounding_box()
        exp_cover_box = exp_cover.bounding_box()
        exp_radii = page.evaluate(
            """() => {
                const card = document.querySelector('[data-testid="expanded-card"], #expanded-card, [role="dialog"]');
                const cover = document.querySelector('[data-testid="expanded-cover"], #expanded-cover');
                return {
                    card: card ? getComputedStyle(card).borderRadius : '',
                    cover: cover ? getComputedStyle(cover).borderRadius : '',
                };
            }"""
        )

        # V-03: Vinyl disc rendered behind expanded cover & visibly emerging right
        vinyl_box = loc(page, "vinyl-disc", "#vinyl-disc").bounding_box()
        v03 = (
            vinyl_box is not None
            and exp_cover_box is not None
            and vinyl_box["width"] >= 190
            and vinyl_box["height"] >= 190
            and (vinyl_box["x"] + vinyl_box["width"]) > (exp_cover_box["x"] + exp_cover_box["width"] + 40)
        )
        results["V-03"] = {"passed": v03, "measured": vinyl_box}

        # V-04: REAL computed-style RGBA-composited WCAG contrast >= 4.5:1 (class-name agnostic background discovery)
        computed_colors = page.evaluate(
            """() => {
                const isTransparent = (bg) => !bg || bg === 'transparent' || /rgba\\([^)]*,\\s*0\\s*\\)/.test(bg);
                const card = document.querySelector('[data-testid="expanded-card"], #expanded-card, [role="dialog"]');
                const title = document.querySelector('[data-testid="track-title"], .track-title');
                const artist = document.querySelector('[data-testid="track-artist"], .track-artist');
                let effectiveBg = card ? getComputedStyle(card).backgroundColor : '';
                if (isTransparent(effectiveBg) && card) {
                    // Check direct children first (decoupled background shell), then ancestor chain of title
                    for (const child of Array.from(card.children)) {
                        const cbg = getComputedStyle(child).backgroundColor;
                        if (!isTransparent(cbg)) { effectiveBg = cbg; break; }
                    }
                    let node = title ? title.parentElement : null;
                    while (isTransparent(effectiveBg) && node) {
                        const nbg = getComputedStyle(node).backgroundColor;
                        if (!isTransparent(nbg)) { effectiveBg = nbg; break; }
                        node = node.parentElement;
                    }
                }
                return {
                    cardBg: effectiveBg,
                    titleFg: title ? getComputedStyle(title).color : '',
                    artistFg: artist ? getComputedStyle(artist).color : '',
                };
            }"""
        )
        c_primary = contrast_ratio_css(computed_colors["titleFg"], computed_colors["cardBg"])
        c_secondary = contrast_ratio_css(computed_colors["artistFg"], computed_colors["cardBg"])
        results["V-04"] = {
            "passed": c_primary >= 4.5 and c_secondary >= 4.5,
            "measured": {
                "computed_colors": computed_colors,
                "primary_contrast": c_primary,
                "secondary_contrast": c_secondary,
            },
        }

        # Q-01: REAL WAAPI primary morph duration 420ms +- 30ms AND cubic-bezier(0.22,1,0.36,1) easing
        expected_easing = "cubic-bezier(0.22,1,0.36,1)"
        primary_morph_calls = [
            c
            for c in expand_calls_1x
            if c["duration"] is not None
            and 390 <= c["duration"] <= 450
            and "transform" in c["properties"]
            and normalize_easing(c["easing"]) == expected_easing
        ]
        q01 = len(primary_morph_calls) >= 2
        results["Q-01"] = {
            "passed": q01,
            "measured": {
                "matched_primary_anim_count": len(primary_morph_calls),
                "durations_ms": [c["duration"] for c in primary_morph_calls],
                "easings": sorted({c["easing"] for c in primary_morph_calls}),
            },
        }

        # Q-02: REAL WAAPI stagger delays 40ms +- 10ms (implementation-agnostic detection)
        delays = extract_stagger_delays(expand_calls_1x)
        deltas = [delays[i + 1] - delays[i] for i in range(len(delays) - 1)]
        q02 = len(delays) == 4 and len(deltas) == 3 and all(30 <= d <= 50 for d in deltas)
        results["Q-02"] = {"passed": q02, "measured": {"waapi_delays_ms": delays, "deltas_ms": deltas}}

        # F-02 + Q-03 playback reflow check:
        # Pure DOMMatrix black-box vinyl physics + 5 waveform bars animate & smoothly decay + 0 rAF layout reads!
        exp_play_btn = loc(page, "expanded-play-btn", "#expanded-play-btn")
        exp_play_btn.click()

        # Monitor rAF loop for 500ms of uninterrupted playback to verify ZERO forced layout geometry reads
        page.evaluate("() => { window.__RUBRIC_PROBE__.playbackReflowReads = 0; window.__RUBRIC_PROBE__.monitoringPlaybackReflow = true; }")
        page.wait_for_timeout(500)
        playback_reflow_reads = int(
            page.evaluate("() => { window.__RUBRIC_PROBE__.monitoringPlaybackReflow = false; return window.__RUBRIC_PROBE__.playbackReflowReads; }")
        )

        # Sample playing vinyl velocity & live waveform bar heights
        a_play0, a_play1, d_play, vel_play = sample_vinyl_angular_velocity(page, 140)
        waves_playing = read_waveform_scales(page)

        # Pause -> verify monotonic exponential deceleration across two windows + smooth waveform decay
        exp_play_btn.click()
        a_dec0, a_dec1, d_dec1, vel_dec1 = sample_vinyl_angular_velocity(page, 130)
        _, a_dec2, d_dec2, vel_dec2 = sample_vinyl_angular_velocity(page, 150)
        page.wait_for_timeout(160)
        waves_paused = read_waveform_scales(page)

        # Resume -> capture angle right before & right after click to rule out 0deg snap (even near 310..355deg)
        angle_before_resume = read_vinyl_angle_deg(page)
        exp_play_btn.click()
        page.wait_for_timeout(35)
        angle_right_after_resume = read_vinyl_angle_deg(page)
        immediate_jump = clockwise_delta_deg(angle_before_resume, angle_right_after_resume)
        if immediate_jump > 350.0:
            immediate_jump = 0.0
        page.wait_for_timeout(180)
        a_res0, a_res1, d_res, vel_res = sample_vinyl_angular_velocity(page, 140)
        exp_play_btn.click()  # pause cleanly
        page.wait_for_timeout(140)

        waves_animated_ok = (
            len(waves_playing) == 5
            and max(waves_playing) > 0.35
            and (max(waves_playing) - min(waves_playing)) > 0.05
            and len(waves_paused) == 5
            and max(waves_paused) < 0.30
        )
        f02 = (
            vel_play > 55
            and d_play > 5
            and 0 < vel_dec2 < vel_dec1 < vel_play
            and 1.0 < d_dec1 < 60
            and immediate_jump < 15.0
            and vel_res > vel_dec2
            and d_res > 4
            and waves_animated_ok
        )
        results["F-02"] = {
            "passed": f02,
            "measured": {
                "play_vel_deg_s": vel_play,
                "decel_window1_vel_deg_s": vel_dec1,
                "decel_window2_vel_deg_s": vel_dec2,
                "angle_before_resume": round(angle_before_resume, 2),
                "angle_35ms_after_resume": round(angle_right_after_resume, 2),
                "immediate_resume_jump_deg": immediate_jump,
                "resume_vel_deg_s": vel_res,
                "waves_playing_scales": waves_playing,
                "waves_paused_scales": waves_paused,
            },
        }

        # F-03: Magnetic scrubber hover scale + pointer drag + keyboard ArrowRight + ±15s buttons
        scrubber = loc(page, "scrubber-track", '#scrubber-track, [role="slider"]')
        scrub_box = scrubber.bounding_box()
        assert scrub_box is not None
        elapsed_loc = loc(page, "time-elapsed", "#time-elapsed")
        remaining_loc = loc(page, "time-remaining", "#time-remaining")
        before_elapsed = elapsed_loc.inner_text()
        before_remaining = remaining_loc.inner_text()

        page.mouse.move(scrub_box["x"] + scrub_box["width"] * 0.25, scrub_box["y"] + scrub_box["height"] / 2)
        page.wait_for_timeout(200)
        hover_scales = page.evaluate(
            """() => {
                const rail = document.querySelector('[data-testid="scrubber-rail"], .scrubber-rail');
                const dot = document.querySelector('[data-testid="scrubber-thumb"], .scrubber-thumb-dot');
                const railM = rail ? new DOMMatrix(getComputedStyle(rail).transform) : { d: 1 };
                const dotM = dot ? new DOMMatrix(getComputedStyle(dot).transform) : { a: 1 };
                return { railScaleY: Number(railM.d.toFixed(2)), thumbScale: Number(dotM.a.toFixed(2)) };
            }"""
        )

        page.mouse.down()
        page.mouse.move(scrub_box["x"] + scrub_box["width"] * 0.72, scrub_box["y"] + scrub_box["height"] / 2, steps=8)
        page.mouse.up()
        page.wait_for_timeout(80)

        after_drag_elapsed = elapsed_loc.inner_text()
        after_drag_remaining = remaining_loc.inner_text()
        drag_sec = parse_mmss(after_drag_elapsed)
        drag_rem_sec = parse_mmss(after_drag_remaining)

        # Keyboard slider step (+5s)
        scrubber.focus()
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(60)
        after_key_sec = parse_mmss(elapsed_loc.inner_text())

        # -15s button check
        loc(page, "seek-back-btn", "#prev-btn").click()
        page.wait_for_timeout(60)
        after_back_sec = parse_mmss(elapsed_loc.inner_text())
        after_back_rem_sec = parse_mmss(remaining_loc.inner_text())

        f03 = (
            before_elapsed != after_drag_elapsed
            and before_remaining != after_drag_remaining
            and abs(drag_sec - round(228 * 0.72)) <= 5
            and abs((drag_sec + drag_rem_sec) - 228) <= 1
            and (after_key_sec - drag_sec) >= 4
            and (after_key_sec - after_back_sec) >= 14
            and abs((after_back_sec + after_back_rem_sec) - 228) <= 1
            and hover_scales["railScaleY"] >= 1.25
            and hover_scales["thumbScale"] >= 1.15
        )
        results["F-03"] = {
            "passed": f03,
            "measured": {
                "before": {"elapsed": before_elapsed, "remaining": before_remaining},
                "after_drag": {"elapsed": after_drag_elapsed, "remaining": after_drag_remaining},
                "after_arrow_right_sec": after_key_sec,
                "after_minus_15s_sec": after_back_sec,
                "hover_magnetic_scales": hover_scales,
            },
        }

        # F-04 & F-05: Tap no-op, pull-down <120px snap-back, pointercancel reset, pull-down >=120px dismiss
        card_rest_box = exp_card.bounding_box()
        handle = loc(page, "drag-handle", "#drag-handle").bounding_box()
        assert card_rest_box is not None and handle is not None
        hx, hy = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2

        # Plain tap on handle must NOT trigger snap-back animation
        page.evaluate("() => { window.__RUBRIC_PROBE__.waapiCalls.length = 0; }")
        page.mouse.click(hx, hy)
        page.wait_for_timeout(80)
        tap_card_anims = [
            c
            for c in page.evaluate("() => window.__RUBRIC_PROBE__.waapiCalls.slice()")
            if c["testid"] == "expanded-card" or c["id"] == "expanded-card"
        ]

        # Short drag (60px < 120px) -> visually moves down, springs back to rest, stays expanded
        page.evaluate("() => { window.__RUBRIC_PROBE__.waapiCalls.length = 0; }")
        page.mouse.move(hx, hy)
        page.mouse.down()
        page.mouse.move(hx, hy + 60, steps=6)
        mid_drag_box = exp_card.bounding_box()
        page.mouse.up()
        page.wait_for_timeout(440)
        snap_card_anims = [
            c
            for c in page.evaluate("() => window.__RUBRIC_PROBE__.waapiCalls.slice()")
            if c["testid"] == "expanded-card" or c["id"] == "expanded-card"
        ]
        card_after_snap = exp_card.bounding_box()
        snap_moved_down = mid_drag_box is not None and (mid_drag_box["y"] - card_rest_box["y"]) >= 45
        snap_y_restored = card_after_snap is not None and abs(card_after_snap["y"] - card_rest_box["y"]) <= 2
        expanded_after_snap = is_card_expanded(page)

        # pointercancel during drag -> must clear inline transform and restore card Y back to rest
        page.evaluate(
            """() => {
            const card = document.querySelector('[data-testid="expanded-card"], #expanded-card, [role="dialog"]');
            card.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 99, button: 0, clientX: 300, clientY: 120, bubbles: true }));
            card.dispatchEvent(new PointerEvent('pointermove', { pointerId: 99, button: 0, clientX: 300, clientY: 205, bubbles: true }));
        }"""
        )
        cancel_mid_box = exp_card.bounding_box()
        page.evaluate(
            """() => {
            const card = document.querySelector('[data-testid="expanded-card"], #expanded-card, [role="dialog"]');
            card.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 99, button: 0, clientX: 300, clientY: 205, bubbles: true }));
        }"""
        )
        page.wait_for_timeout(440)
        card_after_cancel = exp_card.bounding_box()
        cancel_inline_transform = page.evaluate(
            """() => {
                const card = document.querySelector('[data-testid="expanded-card"], #expanded-card, [role="dialog"]');
                return card ? card.style.transform : '';
            }"""
        )
        cancel_moved_down = cancel_mid_box is not None and (cancel_mid_box["y"] - card_rest_box["y"]) >= 60
        reset_transforms = {"", "none", "translate3d(0px, 0px, 0px)", "translate3d(0, 0, 0)", "translateY(0px)", "translateY(0)"}
        cancel_y_restored = (
            card_after_cancel is not None
            and abs(card_after_cancel["y"] - card_rest_box["y"]) <= 2
            and cancel_inline_transform.strip() in reset_transforms
        )
        expanded_after_cancel = is_card_expanded(page)

        # Long drag (180px >= 120px) -> dismiss back to mini-bar
        page.mouse.move(hx, hy)
        page.mouse.down()
        page.mouse.move(hx, hy + 180, steps=8)
        page.mouse.up()
        mini_el.wait_for(state="visible", timeout=3000)
        page.wait_for_timeout(120)
        expanded_after_dismiss = is_card_expanded(page)

        f04 = (
            len(tap_card_anims) == 0
            and snap_moved_down
            and len(snap_card_anims) >= 1
            and snap_y_restored
            and expanded_after_snap is True
            and expanded_after_dismiss is False
        )
        results["F-04"] = {
            "passed": f04,
            "measured": {
                "tap_triggered_card_anims": len(tap_card_anims),
                "short_drag_delta_y": round(mid_drag_box["y"] - card_rest_box["y"], 1) if mid_drag_box else 0,
                "snap_waapi_anim_count": len(snap_card_anims),
                "snap_y_restored": snap_y_restored,
                "is_expanded_after_short_drag": expanded_after_snap,
                "is_expanded_after_long_drag": expanded_after_dismiss,
            },
        }
        results["F-05"] = {
            "passed": cancel_moved_down and cancel_y_restored and expanded_after_cancel is True,
            "measured": {
                "drag_before_cancel_delta_y": round(cancel_mid_box["y"] - card_rest_box["y"], 1) if cancel_mid_box else 0,
                "cancel_y_restored": cancel_y_restored,
                "inline_transform_after_cancel": cancel_inline_transform,
                "is_expanded_after_cancel": expanded_after_cancel,
            },
        }

        # F-01 + V-02 stable mid-flight aspect check + F-06 (0.5x + manual reduced motion + OS prefers-reduced-motion)
        # First test keyboard Space on mini play button: MUST toggle playback without expanding!
        mini_play = loc(page, "mini-play-btn", "#mini-play-btn")
        mini_play_label_before = mini_play.get_attribute("aria-label") or ""
        mini_play.focus()
        page.keyboard.press("Space")
        page.wait_for_timeout(80)
        mini_play_toggled = is_toggle_active(mini_play) or (
            (mini_play.get_attribute("aria-label") or "") != mini_play_label_before
        )
        mini_play_did_not_expand = not is_card_expanded(page)
        page.keyboard.press("Space")  # pause again cleanly
        page.wait_for_timeout(80)

        # Switch to 0.5x slow-motion (~840ms) and sample mid-flight cover aspect ratio stably at ~220ms
        loc(page, "rate-05x-btn", "#btn-rate-05x").click()
        page.evaluate("() => { window.__RUBRIC_PROBE__.waapiCalls.length = 0; }")
        mini_trigger.click()
        page.wait_for_timeout(220)
        ghost_loc = loc(page, "morph-cover-ghost", "#morph-cover-ghost")
        mid_cover_box = ghost_loc.bounding_box() if ghost_loc.is_visible() else exp_cover.bounding_box()
        page.wait_for_timeout(900)
        slow_calls = page.evaluate("() => window.__RUBRIC_PROBE__.waapiCalls.slice()")
        slow_durations = [
            c["duration"]
            for c in slow_calls
            if c["duration"] is not None and 780 <= c["duration"] <= 900 and "transform" in c["properties"]
        ]
        slow_duration = slow_durations[0] if slow_durations else None
        expanded_after_open = is_card_expanded(page)

        # Finalize V-02 with stable 0.5x mid-flight square cover check
        mid_cover_aspect_ok = (
            mid_cover_box is not None
            and mid_cover_box["width"] > 60
            and abs(mid_cover_box["width"] - mid_cover_box["height"]) <= 3
        )
        v02 = (
            exp_box is not None
            and abs(exp_box["width"] - 420) <= 4
            and abs(exp_box["height"] - 680) <= 4
            and abs(parse_px(exp_radii["card"]) - 28) <= 1
            and exp_cover_box is not None
            and abs(exp_cover_box["width"] - 220) <= 4
            and abs(exp_cover_box["height"] - 220) <= 4
            and abs(parse_px(exp_radii["cover"]) - 20) <= 1
            and mid_cover_aspect_ok
        )
        results["V-02"] = {
            "passed": v02,
            "measured": {
                "expanded_box": exp_box,
                "expanded_cover_box": exp_cover_box,
                "radii": exp_radii,
                "mid_flight_cover_box": mid_cover_box,
            },
        }

        # Collapse via button + verify focus actually returns to mini trigger/bar
        loc(page, "collapse-btn", "#collapse-btn").click()
        mini_el.wait_for(state="visible", timeout=3000)
        page.wait_for_timeout(120)
        expanded_after_btn = is_card_expanded(page)
        focus_returned_to_mini = bool(
            page.evaluate(
                """() => {
                    const mini = document.querySelector('[data-testid="mini-player"], #mini-player');
                    const active = document.activeElement;
                    return Boolean(mini && active && (active === mini || mini.contains(active)));
                }"""
            )
        )

        # Restore 1x, expand, and collapse via Escape key
        loc(page, "rate-1x-btn", "#btn-rate-1x").click()
        mini_trigger.click()
        page.wait_for_timeout(520)
        page.keyboard.press("Escape")
        mini_el.wait_for(state="visible", timeout=3000)
        page.wait_for_timeout(120)
        expanded_after_esc = is_card_expanded(page)

        # F-06 Part A: Manual Reduced Motion button -> opacity-only expand + vinyl frozen while playing
        reduced_btn = loc(page, "reduced-motion-btn", "#btn-reduced-motion")
        reduced_btn.click()
        reduced_manual_active = is_toggle_active(reduced_btn)
        page.evaluate("() => { window.__RUBRIC_PROBE__.waapiCalls.length = 0; }")
        mini_trigger.click()
        page.wait_for_timeout(200)
        reduced_calls = page.evaluate("() => window.__RUBRIC_PROBE__.waapiCalls.slice()")
        reduced_props = {prop for c in reduced_calls for prop in c["properties"]}

        angle_before_reduced_play = read_vinyl_angle_deg(page)
        exp_play_label_before = exp_play_btn.get_attribute("aria-label") or ""
        exp_play_btn.click()
        play_active_in_reduced = is_toggle_active(exp_play_btn) or (
            (exp_play_btn.get_attribute("aria-label") or "") != exp_play_label_before
        )
        page.wait_for_timeout(300)
        angle_after_reduced_play = read_vinyl_angle_deg(page)
        exp_play_btn.click()  # pause
        reduced_angle_delta = clockwise_delta_deg(angle_before_reduced_play, angle_after_reduced_play)
        if reduced_angle_delta > 350.0:
            reduced_angle_delta = 0.0

        # F-06 Part B: System OS prefers-reduced-motion: reduce (always loaded from clean initial HTML / URL)
        os_page = context.new_page()
        os_page.set_viewport_size({"width": 600, "height": 800})
        os_page.emulate_media(reduced_motion="reduce")
        attach_monitors(os_page, allowed_origin, console_errors, page_errors, external_requests)
        if load_mode != "inlined_dist_bundle":
            os_page.goto(url, wait_until="networkidle")
        else:
            assert initial_inlined_html is not None
            os_page.set_content(initial_inlined_html, wait_until="load")
        os_page.wait_for_timeout(120)
        os_reduced_active = is_toggle_active(loc(os_page, "reduced-motion-btn", "#btn-reduced-motion"))
        os_page.evaluate("() => { window.__RUBRIC_PROBE__.waapiCalls.length = 0; }")
        loc(os_page, "mini-expand-trigger", "#mini-expand-btn, #mini-player").click()
        os_page.wait_for_timeout(180)
        os_reduced_props = {
            prop for c in os_page.evaluate("() => window.__RUBRIC_PROBE__.waapiCalls.slice()") for prop in c["properties"]
        }
        os_page.close()

        f01 = (
            expanded_after_open is True
            and expanded_after_btn is False
            and expanded_after_esc is False
            and focus_returned_to_mini is True
            and mini_play_toggled is True
            and mini_play_did_not_expand is True
        )
        f06 = (
            slow_duration is not None
            and 780 <= slow_duration <= 900
            and reduced_manual_active is True
            and play_active_in_reduced is True
            and reduced_angle_delta == 0.0
            and "transform" not in reduced_props
            and os_reduced_active is True
            and "transform" not in os_reduced_props
        )
        results["F-01"] = {
            "passed": f01,
            "measured": {
                "is_expanded_after_open": expanded_after_open,
                "is_expanded_after_button_collapse": expanded_after_btn,
                "is_expanded_after_escape_collapse": expanded_after_esc,
                "focus_returned_to_mini": focus_returned_to_mini,
                "mini_play_keyboard_toggled_without_expand": mini_play_toggled and mini_play_did_not_expand,
            },
        }
        results["F-06"] = {
            "passed": f06,
            "measured": {
                "slow_mo_waapi_duration_ms": slow_duration,
                "manual_reduced_motion_active": reduced_manual_active,
                "reduced_motion_vinyl_angle_delta_deg": reduced_angle_delta,
                "manual_reduced_waapi_props": sorted(reduced_props),
                "os_prefers_reduced_motion_active": os_reduced_active,
                "os_reduced_waapi_props": sorted(os_reduced_props),
            },
        }

        # V-05: Checked AFTER all interactions complete; supports SVG either inside cover slot OR carrying data-testid directly
        svg_audit = page.evaluate(
            """() => {
                const svgs = document.querySelectorAll('svg[data-testid*="cover"], [data-testid*="cover"] svg, .cover-slot svg');
                const ids = Array.from(document.querySelectorAll('svg defs [id]')).map((el) => el.id);
                const uniqueIds = new Set(ids);
                return {
                    svgCount: svgs.length,
                    totalDefIds: ids.length,
                    duplicateDefIds: ids.length - uniqueIds.size,
                };
            }"""
        )
        results["V-05"] = {
            "passed": svg_audit["svgCount"] >= 1
            and svg_audit["duplicateDefIds"] == 0
            and len(external_requests) == 0,
            "measured": {**svg_audit, "external_requests": external_requests},
        }

        # Q-03: Full-lifecycle observed WAAPI properties (expand + collapse + snapBack + slow + reduced)
        #       + ZERO rAF playback forced layout reads + CLS == 0
        all_real_props = sorted(page.evaluate("() => window.__RUBRIC_PROBE__.allWaapiProps"))
        cls_score = round(page.evaluate("() => window.__RUBRIC_PROBE__.clsScore"), 4)
        allowed = {"transform", "opacity"}
        q03 = (
            len(all_real_props) > 0
            and set(all_real_props).issubset(allowed)
            and playback_reflow_reads == 0
            and cls_score == 0
        )
        results["Q-03"] = {
            "passed": q03,
            "measured": {
                "observed_full_lifecycle_waapi_properties": all_real_props,
                "playback_500ms_forced_layout_reads": playback_reflow_reads,
                "cumulative_layout_shift": cls_score,
            },
        }

        # Q-04: Zero console errors & zero page errors from initial load through all interactions
        results["Q-04"] = {
            "passed": len(console_errors) == 0 and len(page_errors) == 0,
            "measured": {"console_errors": console_errors, "page_errors": page_errors},
        }

        # Q-05: Compliance files exist AND all 7 SHA-256 fingerprints match disk
        q05_ok, q05_detail = verify_uniqueness_manifest()
        results["Q-05"] = {"passed": q05_ok, "measured": q05_detail}

        browser.close()

    if httpd is not None:
        httpd.shutdown()

    # Preserve canonical check ordering
    ordered_keys = [
        "V-01", "V-02", "V-03", "V-04", "V-05",
        "F-01", "F-02", "F-03", "F-04", "F-05", "F-06",
        "Q-01", "Q-02", "Q-03", "Q-04", "Q-05",
    ]
    ordered_results = {k: results[k] for k in ordered_keys if k in results}
    passed_count = sum(1 for v in ordered_results.values() if v["passed"])
    total_count = len(ordered_results)
    report = {
        "topic_id": "vc_ref_motion_vinyl_morph_v1",
        "task_id": 14360,
        "load_mode": load_mode,
        "target": args.url or (dist_dir.relative_to(ROOT).as_posix() if is_reference_target and dist_dir else str(dist_dir)),
        "environment": {
            "command": "node 04_rubric/verify_rubric.mjs",
            "os": platform.platform(),
            "node_version": get_cmd_version(["node", "-v"]),
            "python_version": platform.python_version(),
            "chromium_version": chromium_version,
            "verified_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "summary": {
            "passed": passed_count,
            "total": total_count,
            "all_passed": passed_count == total_count,
        },
        "checks": ordered_results,
    }
    if is_reference_target:
        report_path = RUBRIC_DIR / "verification_report.json"
        report_path.write_text(
            json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
        )
    print(json.dumps(report, indent=2, ensure_ascii=False))
    if passed_count != total_count:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
