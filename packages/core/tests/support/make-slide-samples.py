"""Build two sample slide decks as image-only PDFs to measure the image-page redraw route (phase 6).

  uv run python packages/core/tests/support/make-slide-samples.py [--out samples/slides]

Each slide is an HTML page captured with headless Chrome at 2x (2668×1500) then compressed as JPEG 90; each PDF has one full-page image
per page (960×540 pt, like slides exported as images). Both decks deliberately differ in style from the Opus slides (light background,
white cards, serif text):
  - dark-deck: dark background, colored text, monospace code blocks, large figures, a table on a dark background;
  - gradient-deck: gradient background, frosted-glass cards, a bar chart, a table over a textured background like a photo.
The source text of each slide (a hand transcript in reading order) is written to packages/core/tests/fixtures/slides-<name>.txt, used
for the OCR accuracy check of `packages/core/tests/test_imagepage_vision.py` (set `IMAGEPAGE_VISION_PDF` and `IMAGEPAGE_VISION_FIXTURE`).
"""

import argparse
import subprocess
import tempfile
from pathlib import Path

TESTS = Path(__file__).resolve().parents[1]  # packages/core/tests
ROOT = next(p for p in TESTS.parents if (p / "uv.lock").is_file())  # repository root
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
W, H = 1334, 750

BASE = """<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:%dpx;height:%dpx;overflow:hidden}
body{font-family:-apple-system,"Helvetica Neue",Helvetica,Arial,sans-serif;position:relative}
.abs{position:absolute}
%s
</style><body>%s</body>"""


def page(css: str, body: str) -> str:
    return BASE % (W, H, css, body)


# ------------------------------------------------------------------------------------------------- dark deck
DARK_CSS = """
body{background:#0e1621;color:#c8d3e0}
h1{font-family:Georgia,"Times New Roman",serif;font-weight:700;color:#f6d38b;font-size:62px;letter-spacing:-1px}
.kicker{color:#5eead4;font-size:22px;letter-spacing:2px;font-weight:600}
.card{background:#182433;border-radius:18px;padding:28px}
.card h3{font-size:30px;margin-bottom:12px}
.card p{font-size:23px;line-height:1.4;color:#aab8c8}
.term{background:#070b11;border-radius:14px;padding:24px 30px;font-family:Menlo,Monaco,monospace;font-size:25px;line-height:1.55;color:#9fe8a4}
.term .dim{color:#6b7c90}
.big{font-family:Georgia,serif;font-weight:700;font-size:96px}
.lab{font-size:25px;color:#9fb0c3}
ul{list-style:none}
li{font-size:30px;line-height:1.35;padding-left:44px;position:relative;margin-bottom:22px;color:#e4ebf3}
li:before{content:"";position:absolute;left:0;top:13px;width:18px;height:18px;border-radius:50%;background:var(--c)}
table{border-collapse:collapse;width:100%;font-size:28px}
th{background:#26364a;color:#f6d38b;text-align:left;padding:16px 24px;font-weight:700}
td{padding:16px 24px;border-bottom:1px solid #223144;color:#d4deea}
tr.hot td{background:#134e4a;color:#d9fff7;font-weight:600}
.foot{color:#7c8da1;font-size:22px}
"""  # noqa: E501 - sample slide HTML, its line breaks are part of the page source

DARK = [
    (
        page(
            DARK_CSS,
            """
<div class="abs kicker" style="left:90px;top:70px">RELEASE ENGINEERING</div>
<h1 class="abs" style="left:90px;top:108px">Ship it safely: a release checklist</h1>
<div class="abs card" style="left:90px;top:250px;width:370px;height:250px"><h3 style="color:#5eead4">Test first</h3><p>Run the full suite on a clean branch and read every failure.</p></div>
<div class="abs card" style="left:482px;top:250px;width:370px;height:250px"><h3 style="color:#fb923c">Tag the build</h3><p>Version the commit so a rollback always has a target.</p></div>
<div class="abs card" style="left:874px;top:250px;width:370px;height:250px"><h3 style="color:#fbbf24">Watch the canary</h3><p>Send five percent of traffic and compare error rates.</p></div>
<div class="abs term" style="left:90px;top:540px;width:1154px"><div><span class="dim">$</span> git tag v2.4.0 &amp;&amp; git push --tags</div><div><span class="dim">$</span> make release CANARY=5</div></div>
""",  # noqa: E501 - sample slide HTML, its line breaks are part of the page source
        ),
        [
            "RELEASE ENGINEERING",
            "Ship it safely: a release checklist",
            "Test first",
            "Run the full suite on a clean branch and read every failure.",
            "Tag the build",
            "Version the commit so a rollback always has a target.",
            "Watch the canary",
            "Send five percent of traffic and compare error rates.",
            "$ git tag v2.4.0 && git push --tags",
            "$ make release CANARY=5",
        ],
    ),
    (
        page(
            DARK_CSS,
            """
<div class="abs kicker" style="left:90px;top:70px">QUARTERLY RESULTS</div>
<h1 class="abs" style="left:90px;top:108px">What the checklist bought us</h1>
<div class="abs" style="left:90px;top:260px;width:360px"><div class="big" style="color:#5eead4">99.95%</div><div class="lab">uptime this quarter</div></div>
<div class="abs" style="left:487px;top:260px;width:360px"><div class="big" style="color:#fb923c">-38%</div><div class="lab">p95 latency after launch</div></div>
<div class="abs" style="left:884px;top:260px;width:360px"><div class="big" style="color:#fbbf24">4.2x</div><div class="lab">deploys per week</div></div>
<ul class="abs" style="left:90px;top:470px;width:1150px">
<li style="--c:#5eead4">Canary releases catch regressions before customers do</li>
<li style="--c:#fb923c">Rollbacks finish in under two minutes</li>
<li style="--c:#fbbf24">On-call load dropped by half</li></ul>
""",  # noqa: E501 - sample slide HTML, its line breaks are part of the page source
        ),
        [
            "QUARTERLY RESULTS",
            "What the checklist bought us",
            "99.95%",
            "uptime this quarter",
            "-38%",
            "p95 latency after launch",
            "4.2x",
            "deploys per week",
            "Canary releases catch regressions before customers do",
            "Rollbacks finish in under two minutes",
            "On-call load dropped by half",
        ],
    ),
    (
        page(
            DARK_CSS,
            """
<div class="abs kicker" style="left:90px;top:70px">PRICING</div>
<h1 class="abs" style="left:90px;top:108px">Pick the plan that fits your team</h1>
<div class="abs" style="left:90px;top:250px;width:1154px"><table>
<tr><th>Plan</th><th>Seats</th><th>Support</th><th>Price</th></tr>
<tr><td>Starter</td><td>Up to 5</td><td>Email</td><td>$29</td></tr>
<tr class="hot"><td>Team</td><td>Up to 25</td><td>Chat and email</td><td>$99</td></tr>
<tr><td>Business</td><td>Up to 100</td><td>Priority chat</td><td>$349</td></tr>
<tr><td>Enterprise</td><td>Unlimited</td><td>Dedicated manager</td><td>Custom</td></tr></table></div>
<div class="abs foot" style="left:90px;top:640px">Prices are per month and billed annually. Cancel any time.</div>
""",
        ),
        [
            "PRICING",
            "Pick the plan that fits your team",
            "Plan",
            "Seats",
            "Support",
            "Price",
            "Starter",
            "Up to 5",
            "Email",
            "$29",
            "Team",
            "Up to 25",
            "Chat and email",
            "$99",
            "Business",
            "Up to 100",
            "Priority chat",
            "$349",
            "Enterprise",
            "Unlimited",
            "Dedicated manager",
            "Custom",
            "Prices are per month and billed annually. Cancel any time.",
        ],
    ),
]

# ------------------------------------------------------------------------------------------------- gradient deck
GRAD_CSS = """
.g1{background:linear-gradient(135deg,#4c1d95 0%,#2563eb 100%);color:#fff}
.g2{background:linear-gradient(160deg,#f0f9ff 0%,#e0e7ff 100%);color:#1e293b}
.g3{background:#27472f;color:#fff}
.photo{position:absolute;inset:0;background:
 radial-gradient(circle at 18% 28%,#9bd17a 0,transparent 38%),radial-gradient(circle at 78% 20%,#f6e7a8 0,transparent 30%),
 radial-gradient(circle at 60% 85%,#2f6b3a 0,transparent 45%),radial-gradient(circle at 30% 90%,#173f2a 0,transparent 40%),#3e7d4b;filter:saturate(1.1)}
.grain{position:absolute;inset:0;opacity:.35;mix-blend-mode:overlay}
h1{font-size:64px;font-weight:800;letter-spacing:-1.5px}
.sub{font-size:28px;opacity:.85}
.glass{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.35);border-radius:22px;padding:30px}
.glass h3{font-size:32px;margin:18px 0 10px}
.glass p{font-size:24px;line-height:1.4;opacity:.92}
.dot{width:56px;height:56px;border-radius:50%}
.bar{position:absolute;bottom:0;width:90px;border-radius:10px 10px 0 0}
.val{position:absolute;font-size:26px;font-weight:700}
.cat{position:absolute;font-size:24px;color:#475569;text-align:center;width:150px}
.callout{background:#fff;border-radius:20px;padding:34px;box-shadow:0 10px 30px rgba(30,41,59,.15)}
.callout h3{font-size:34px;margin-bottom:14px;color:#4338ca}
.callout p{font-size:26px;line-height:1.45;color:#334155}
.legend{font-size:24px;color:#334155}
table{border-collapse:collapse;width:100%;font-size:27px}
th{background:#14532d;color:#fff;text-align:left;padding:16px 22px}
td{background:rgba(255,255,255,.86);color:#14281b;padding:15px 22px;border-bottom:1px solid #c6dccb}
.cap{font-size:30px;font-weight:700;text-shadow:0 2px 6px rgba(0,0,0,.6)}
"""  # noqa: E501 - sample slide HTML, its line breaks are part of the page source

GRAIN = (
    '<svg class="grain" width="100%" height="100%"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" '
    'numOctaves="3"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>'
)


def bars() -> str:
    data = [("Mon", 120, "#6366f1"), ("Tue", 190, "#6366f1"), ("Wed", 260, "#6366f1"), ("Thu", 210, "#6366f1"), ("Fri", 330, "#f97316")]
    out = [
        '<div class="abs" style="left:110px;top:230px;width:760px;height:380px;border-left:3px solid #94a3b8;border-bottom:3px solid '
        '#94a3b8">'
    ]
    for i, (day, h, color) in enumerate(data):
        x = 40 + i * 145
        out.append(f'<div class="bar" style="left:{x}px;height:{h}px;background:{color}"></div>')
        out.append(f'<div class="val" style="left:{x + 5}px;bottom:{h + 8}px;color:#1e293b">{h}k</div>')
        out.append(f'<div class="cat" style="left:{x - 30}px;bottom:-48px">{day}</div>')
    out.append("</div>")
    return "".join(out)


GRAD = [
    (
        page(
            GRAD_CSS,
            """
<div class="g1 abs" style="inset:0"></div>
<h1 class="abs" style="left:90px;top:80px;color:#fff;width:1100px">Meet your new analytics workspace</h1>
<div class="abs sub" style="left:90px;top:176px;color:#fff">Every dashboard, query and alert in one place.</div>
<div class="abs glass" style="left:90px;top:300px;width:360px;height:330px;color:#fff"><div class="dot" style="background:#fbbf24"></div><h3>Explore</h3><p>Slice any metric by team, region or product line.</p></div>
<div class="abs glass" style="left:487px;top:300px;width:360px;height:330px;color:#fff"><div class="dot" style="background:#34d399"></div><h3>Share</h3><p>Send a live dashboard link instead of a screenshot.</p></div>
<div class="abs glass" style="left:884px;top:300px;width:360px;height:330px;color:#fff"><div class="dot" style="background:#f472b6"></div><h3>Alert</h3><p>Get notified the moment a number leaves its range.</p></div>
""",  # noqa: E501 - sample slide HTML, its line breaks are part of the page source
        ),
        [
            "Meet your new analytics workspace",
            "Every dashboard, query and alert in one place.",
            "Explore",
            "Slice any metric by team, region or product line.",
            "Share",
            "Send a live dashboard link instead of a screenshot.",
            "Alert",
            "Get notified the moment a number leaves its range.",
        ],
    ),
    (
        page(
            GRAD_CSS,
            """
<div class="g2 abs" style="inset:0"></div>
<h1 class="abs" style="left:90px;top:70px;color:#312e81">Weekly active users</h1>
<div class="abs legend" style="left:90px;top:160px">Thousands of users, by weekday</div>
"""
            + bars()
            + """
<div class="abs callout" style="left:930px;top:230px;width:320px"><h3>Friday spike</h3><p>The new export feature drove the biggest weekly peak so far.</p></div>
<div class="abs legend" style="left:90px;top:670px">Source: product analytics, week 14</div>
""",  # noqa: E501 - sample slide HTML, its line breaks are part of the page source
        ),
        [
            "Weekly active users",
            "Thousands of users, by weekday",
            "120k",
            "Mon",
            "190k",
            "Tue",
            "260k",
            "Wed",
            "210k",
            "Thu",
            "330k",
            "Fri",
            "Friday spike",
            "The new export feature drove the biggest weekly peak so far.",
            "Source: product analytics, week 14",
        ],
    ),
    (
        page(
            GRAD_CSS,
            """
<div class="g3 abs" style="inset:0"></div><div class="photo"></div>"""
            + GRAIN
            + """
<div class="abs cap" style="left:90px;top:70px;font-size:62px;font-weight:800;letter-spacing:-1px">Trail conditions this week</div>
<div class="abs" style="left:90px;top:210px;width:1154px"><table>
<tr><th>Trail</th><th>Length</th><th>Status</th><th>Best time</th></tr>
<tr><td>Cedar Loop</td><td>4.2 km</td><td>Open</td><td>Morning</td></tr>
<tr><td>Falcon Ridge</td><td>9.8 km</td><td>Muddy</td><td>Afternoon</td></tr>
<tr><td>Lake Shore</td><td>6.5 km</td><td>Open</td><td>Evening</td></tr>
<tr><td>North Summit</td><td>12.1 km</td><td>Closed</td><td>Not available</td></tr></table></div>
<div class="abs cap" style="left:90px;top:620px;font-size:30px">Check the ranger board before you set out.</div>
""",
        ),
        [
            "Trail conditions this week",
            "Trail",
            "Length",
            "Status",
            "Best time",
            "Cedar Loop",
            "4.2 km",
            "Open",
            "Morning",
            "Falcon Ridge",
            "9.8 km",
            "Muddy",
            "Afternoon",
            "Lake Shore",
            "6.5 km",
            "Open",
            "Evening",
            "North Summit",
            "12.1 km",
            "Closed",
            "Not available",
            "Check the ranger board before you set out.",
        ],
    ),
]


def screenshot(html: str, png: Path) -> None:
    src = png.with_suffix(".html")
    src.write_text(html, encoding="utf-8")
    subprocess.run(
        [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            f"--window-size={W},{H}",
            "--force-device-scale-factor=2",
            f"--screenshot={png}",
            "--virtual-time-budget=2000",
            f"file://{src}",
        ],
        check=True,
        capture_output=True,
        timeout=120,
    )


def build(name: str, slides: list, out_dir: Path) -> Path:
    import cv2
    import pymupdf

    out_dir.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open()
    with tempfile.TemporaryDirectory() as tmp:
        for i, (html, _) in enumerate(slides, 1):
            png = Path(tmp) / f"{name}-{i}.png"
            screenshot(html, png)
            img = cv2.imread(str(png))
            ok, jpg = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 90])
            assert ok
            doc.new_page(width=960, height=540).insert_image(pymupdf.Rect(0, 0, 960, 540), stream=jpg.tobytes())
    pdf = out_dir / f"{name}.pdf"
    doc.save(str(pdf), deflate=True)
    fixture = TESTS / "fixtures" / f"slides-{name}.txt"
    fixture.write_text("".join(f"## page {i}\n" + "\n".join(lines) + "\n" for i, (_, lines) in enumerate(slides, 1)), encoding="utf-8")
    return pdf


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "samples" / "slides")
    args = ap.parse_args()
    for name, slides in (("dark-deck", DARK), ("gradient-deck", GRAD)):
        print("ghi", build(name, slides, args.out))


if __name__ == "__main__":
    main()
