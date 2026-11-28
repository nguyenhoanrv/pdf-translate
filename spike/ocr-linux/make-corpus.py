"""Dựng bộ mẫu đo OCR thay Apple Vision: ảnh trang + đáp án (chữ, khung từng từ và từng dòng theo pixel).

  uv run python spike/ocr-linux/make-corpus.py [--out spike/out/ocr-linux/corpus] [--slides 60]

Ba nhóm:
  - `syn-*`: slide tự sinh (HTML ngẫu nhiên có seed, in thành PDF bằng Chrome rồi render ảnh và làm xấu ảnh). Đáp án lấy từ lớp
    chữ của PDF Chrome in ra, nên có khung từng từ chính xác.
  - `doc-*`: trang BERT và Attention (PDF có lớp chữ) render thành ảnh sạch hoặc giả scan (xám, nhiễu, mờ, nghiêng nhẹ).
  - `old-*`: 9 trang slide đã dùng ở lần đo 2026-11-20 (chỉ có chữ chép tay, không có khung) và 4 trang Attention scan
    (đáp án là lớp chữ của bản gốc, chỉ dùng chấm theo túi từ).

Mỗi ảnh có `<id>.jpg` và `<id>.json` ({id, group, width, height, words: [{text, box, line}], lines: [{text, box}], text,
has_boxes, tags}); `manifest.json` liệt kê tất cả.
"""
import argparse
import html
import json
import random
import re
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np
import pymupdf
import pypdfium2 as pdfium

ROOT = Path(__file__).resolve().parents[2]
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
BG_DIR = ROOT / "spike/out/ocr-linux/bg"
W, H = 1334, 750  # CSS px của một slide 16:9

FONTS = {
    "sans": ['"Helvetica Neue",Helvetica,Arial,sans-serif', "Avenir Next,Avenir,sans-serif", "Futura,sans-serif",
             '"Gill Sans",sans-serif', "Optima,sans-serif", '"SF Pro Display",-apple-system,sans-serif', "Verdana,sans-serif"],
    "serif": ["Georgia,serif", '"Times New Roman",serif', "Baskerville,serif", "Palatino,serif", "Didot,serif",
              '"Hoefler Text",serif'],
    "mono": ["Menlo,monospace", '"Courier New",monospace', "Monaco,monospace"],
    "display": ['"American Typewriter",serif', '"Avenir Next Condensed",sans-serif', "Copperplate,serif",
                '"Marker Felt",fantasy', "Chalkboard,fantasy", "Impact,sans-serif"],
}

PHRASES = [
    "Quarterly business review", "Roadmap for the next release", "Customer onboarding flow", "Key takeaways",
    "What we learned this year", "Pricing and packaging", "Market opportunity", "Team and hiring plan",
    "Risks and mitigations", "Architecture overview", "Performance benchmarks", "Next steps", "Open questions",
    "Thank you", "Agenda", "Problem statement", "Our solution", "Traction so far", "Competitive landscape",
    "How it works", "Security and compliance", "Data pipeline", "Model evaluation results", "Launch checklist",
    "Lessons from the pilot", "Budget summary", "Retention by cohort", "Weekly active users", "Support tickets",
]
WORDS = ("latency throughput revenue growth churn retention onboarding pipeline deployment rollout feedback survey "
         "dashboard metrics baseline experiment variant cohort segment funnel conversion pricing tier enterprise startup "
         "compliance audit encryption backup recovery incident postmortem escalation runbook schedule milestone budget "
         "forecast hiring interview candidate offer workshop training session keynote speaker partner integration "
         "migration database cluster region network bandwidth storage cache queue worker scheduler transformer attention "
         "embedding tokenizer gradient optimizer accuracy precision recall benchmark dataset annotation labeling").split()
NAMES = ["Acme Cloud", "Northwind", "Contoso", "Globex", "Initech", "Umbrella Labs", "Hooli", "Stark Analytics", "Wayne Corp"]


def sentences_from(pdf: Path, pages: range) -> list[str]:
    out = []
    with pymupdf.open(str(pdf)) as doc:
        for i in pages:
            text = re.sub(r"\s+", " ", doc[i].get_text())
            for s in re.split(r"(?<=[.!?])\s+", text):
                s = s.strip()
                if 30 <= len(s) <= 140 and re.fullmatch(r"[A-Za-z0-9 ,.;:()'%\-]+", s) and not re.search(r"\b\w\b \b\w\b", s):
                    out.append(s)
    return out


class Text:
    def __init__(self, rng: random.Random, corpus: list[str]):
        self.rng, self.corpus = rng, corpus

    def title(self) -> str:
        r = self.rng.random()
        if r < 0.5:
            return self.rng.choice(PHRASES)
        if r < 0.8:
            return " ".join(self.rng.sample(WORDS, self.rng.randint(2, 5))).capitalize()
        return self.rng.choice(NAMES) + ": " + self.rng.choice(PHRASES).lower()

    def sentence(self, short: bool = False) -> str:
        if self.rng.random() < 0.6:
            s = self.rng.choice(self.corpus)
            if short:
                s = " ".join(s.split()[: self.rng.randint(4, 9)]).rstrip(",;:")
            return s
        n = self.rng.randint(3, 7) if short else self.rng.randint(8, 16)
        return " ".join(self.rng.choice(WORDS) for _ in range(n)).capitalize() + ("" if short else ".")

    def number(self) -> str:
        r = self.rng.random()
        if r < 0.3:
            return f"{self.rng.uniform(1, 99.9):.1f}%"
        if r < 0.5:
            return f"${self.rng.randint(1, 950)}{self.rng.choice(['K', 'M', 'B'])}"
        if r < 0.7:
            return f"{self.rng.uniform(1.1, 9.9):.1f}x"
        if r < 0.85:
            return f"{self.rng.randint(100, 99999):,}"
        return f"{self.rng.choice(['Q1', 'Q2', 'Q3', 'Q4'])} {self.rng.randint(2019, 2026)}"

    def label(self) -> str:
        return self.rng.choice([self.rng.choice(WORDS).capitalize(), self.number(), self.rng.choice(NAMES)])

    def extra(self) -> str:
        return self.rng.choice([
            f"https://{self.rng.choice(WORDS)}.example.com/{self.rng.choice(WORDS)}",
            f"{self.rng.choice(WORDS)}@{self.rng.choice(NAMES).split()[0].lower()}.com",
            f"v{self.rng.randint(1, 9)}.{self.rng.randint(0, 20)}.{self.rng.randint(0, 9)}",
            f"{self.rng.randint(1, 28)} {self.rng.choice(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Sep', 'Oct', 'Nov'])} {self.rng.randint(2020, 2026)}",
            f"{self.rng.choice(WORDS)}_{self.rng.choice(WORDS)}()",
        ])


def theme(rng: random.Random) -> dict:
    kind = rng.choice(["light", "light", "dark", "dark", "gradient", "photo", "photo", "pastel"])
    bgs = sorted(BG_DIR.glob("*.jpg"))
    fam = rng.choice(list(FONTS))
    head = rng.choice(FONTS[fam])
    body = rng.choice(FONTS["sans"] + FONTS["serif"])
    accent = rng.choice(["#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed", "#0891b2", "#f59e0b", "#ec4899", "#10b981"])
    if kind == "light":
        t = dict(bg="#ffffff" if rng.random() < 0.5 else "#f5f3ee", fg="#1f2937", muted=rng.choice(["#6b7280", "#9ca3af", "#a3a3a3"]),
                 card="#ffffff", card_fg="#111827", border="#e5e7eb")
    elif kind == "dark":
        t = dict(bg=rng.choice(["#0b1220", "#111111", "#1e1b2e", "#0f2027"]), fg="#f3f4f6", muted=rng.choice(["#9ca3af", "#6b7280", "#64748b"]),
                 card=rng.choice(["#1f2937", "#18181b", "#27213d"]), card_fg="#e5e7eb", border="#334155")
    elif kind == "pastel":
        t = dict(bg=rng.choice(["#fde68a", "#bfdbfe", "#fbcfe8", "#bbf7d0", "#ddd6fe"]), fg="#1e293b", muted="#475569",
                 card="rgba(255,255,255,.7)", card_fg="#0f172a", border="rgba(0,0,0,.08)")
    elif kind == "gradient":
        a, b = rng.sample(["#0ea5e9", "#6366f1", "#a855f7", "#ec4899", "#f97316", "#14b8a6", "#1e3a8a", "#831843"], 2)
        t = dict(bg=f"linear-gradient({rng.randint(0, 360)}deg,{a},{b})", fg="#ffffff", muted="rgba(255,255,255,.75)",
                 card="rgba(255,255,255,.16)", card_fg="#ffffff", border="rgba(255,255,255,.3)")
    else:
        bg = rng.choice(bgs)
        shade = rng.choice([0.0, 0.25, 0.45])
        light_text = rng.random() < 0.75
        t = dict(bg=f"linear-gradient(rgba(0,0,0,{shade}),rgba(0,0,0,{shade})),url('file://{bg}') center/cover",
                 fg="#ffffff" if light_text else "#111111", muted="rgba(255,255,255,.8)" if light_text else "rgba(0,0,0,.7)",
                 card="rgba(0,0,0,.35)" if light_text else "rgba(255,255,255,.55)", card_fg="#ffffff" if light_text else "#111111",
                 border="rgba(255,255,255,.25)")
    t.update(kind=kind, head=head, body=body, accent=accent, italic_title=rng.random() < 0.2,
             shadow=kind == "photo" and rng.random() < 0.5, upper_kicker=rng.random() < 0.6)
    return t


def esc(s: str) -> str:
    return html.escape(s)


def slide_html(rng: random.Random, tx: Text) -> tuple[str, list[str]]:
    t = theme(rng)
    layout = rng.choice(["title", "bullets", "cards", "stats", "table", "chart", "two_col", "quote", "code", "timeline", "agenda", "dense"])
    tags = [t["kind"], layout]
    title_size = rng.choice([40, 48, 56, 64, 72])
    body_size = rng.choice([18, 20, 22, 24, 28])
    css = f"""
@page{{size:{W}px {H}px;margin:0}}
*{{box-sizing:border-box;margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
html,body{{width:{W}px;height:{H}px;overflow:hidden}}
body{{background:{t['bg']};color:{t['fg']};font-family:{t['body']};position:relative;font-size:{body_size}px}}
.abs{{position:absolute}}
h1{{font-family:{t['head']};font-size:{title_size}px;line-height:1.1;font-weight:{rng.choice([400, 600, 700, 800])};
   {'font-style:italic;' if t['italic_title'] else ''}{'text-shadow:0 2px 8px rgba(0,0,0,.6);' if t['shadow'] else ''}}}
.kicker{{color:{t['accent']};font-size:{rng.choice([14, 16, 18, 20])}px;font-weight:700;letter-spacing:{rng.choice([0, 0.5, 1])}px;
   {'text-transform:uppercase;' if t['upper_kicker'] else ''}}}
.muted{{color:{t['muted']}}}
.card{{background:{t['card']};color:{t['card_fg']};border:1px solid {t['border']};border-radius:{rng.choice([4, 12, 20])}px;padding:22px}}
.btn{{display:inline-block;background:{t['accent']};color:#fff;border-radius:999px;padding:10px 24px;font-weight:600;font-size:{rng.choice([16, 18, 20])}px;margin-right:14px}}
.chip{{display:inline-block;border:1.5px solid {t['accent']};color:{t['accent']};border-radius:6px;padding:4px 10px;font-size:14px;margin:0 8px 8px 0}}
.foot{{font-size:{rng.choice([11, 12, 13, 14])}px}}
table{{border-collapse:collapse;font-size:{rng.choice([16, 18, 20])}px}}
th{{text-align:left;padding:10px 18px;background:{t['accent']};color:#fff}}
td{{padding:10px 18px;border-bottom:1px solid {t['border']}}}
code,pre{{font-family:{rng.choice(FONTS['mono'])}}}
"""
    parts = []
    kicker = esc(tx.title().upper() if t["upper_kicker"] else tx.title())
    title = esc(tx.title())
    parts.append(f'<div class="abs kicker" style="left:80px;top:60px">{kicker}</div>')
    parts.append(f'<h1 class="abs" style="left:80px;top:90px;width:1150px">{title}</h1>')
    title_lines = max(1, -(-int(len(title) * 0.62 * title_size) // 1150))  # tiêu đề dài xuống dòng: dời phần thân xuống theo
    top = 110 + int(title_size * 1.15 * title_lines + title_size * 0.2)
    if layout == "title":
        parts.append(f'<div class="abs muted" style="left:80px;top:{top + 20}px;width:900px;font-size:{body_size + 6}px">{esc(tx.sentence())}</div>')
        parts.append(f'<div class="abs" style="left:80px;top:{top + 160}px"><span class="btn">{esc(tx.label())}</span><span class="btn" style="background:transparent;border:2px solid {t["accent"]};color:{t["accent"]}">{esc(tx.title())}</span></div>')
    elif layout == "bullets":
        items = "".join(f'<li style="margin-bottom:{rng.choice([10, 16, 22])}px">{esc(tx.sentence(rng.random() < 0.5))}</li>' for _ in range(rng.randint(3, 6)))
        parts.append(f'<ul class="abs" style="left:110px;top:{top}px;width:1100px;line-height:1.35">{items}</ul>')
    elif layout == "cards":
        n = rng.choice([2, 3, 4])
        w = (1170 - 30 * (n - 1)) // n
        for i in range(n):
            parts.append(f'<div class="abs card" style="left:{80 + i * (w + 30)}px;top:{top}px;width:{w}px">'
                         f'<div style="font-weight:700;font-size:{body_size + 4}px;color:{t["accent"]};margin-bottom:10px">{esc(tx.title())}</div>'
                         f'<div style="line-height:1.4">{esc(tx.sentence())}</div></div>')
    elif layout == "stats":
        n = rng.choice([3, 4])
        w = 1170 // n
        for i in range(n):
            parts.append(f'<div class="abs" style="left:{80 + i * w}px;top:{top + 20}px;width:{w - 20}px">'
                         f'<div style="font-family:{t["head"]};font-size:{rng.choice([56, 72, 88])}px;font-weight:700;color:{t["accent"]}">{esc(tx.number())}</div>'
                         f'<div class="muted" style="font-size:{body_size}px">{esc(tx.sentence(True))}</div></div>')
    elif layout == "table":
        cols = rng.randint(3, 5)
        rows = rng.randint(3, 6)
        head = "".join(f"<th>{esc(rng.choice(WORDS).capitalize())}</th>" for _ in range(cols))
        body = "".join("<tr>" + "".join(f"<td>{esc(tx.label() if j else rng.choice(WORDS).capitalize())}</td>" for j in range(cols)) + "</tr>" for _ in range(rows))
        parts.append(f'<table class="abs card" style="left:80px;top:{top}px;padding:0"><tr>{head}</tr>{body}</table>')
    elif layout == "chart":
        n = rng.randint(4, 8)
        bw = 900 // n
        base = H - 120
        for i in range(n):
            h = rng.randint(60, base - top - 60)
            x = 120 + i * bw
            parts.append(f'<div class="abs" style="left:{x}px;top:{base - h}px;width:{bw - 24}px;height:{h}px;background:{t["accent"]};opacity:.85;border-radius:4px"></div>')
            parts.append(f'<div class="abs" style="left:{x}px;top:{base - h - 26}px;font-size:16px;font-weight:600">{esc(tx.number())}</div>')
            parts.append(f'<div class="abs muted" style="left:{x}px;top:{base + 8}px;font-size:{rng.choice([12, 13, 14, 15])}px">{esc(rng.choice(WORDS).capitalize())}</div>')
        parts.append(f'<div class="abs card" style="left:1060px;top:{top}px;width:210px;font-size:15px">{esc(tx.sentence(True))}</div>')
    elif layout == "two_col":
        parts.append(f'<div class="abs" style="left:80px;top:{top}px;width:540px;line-height:1.45">{esc(tx.sentence())} {esc(tx.sentence())}</div>')
        parts.append(f'<div class="abs card" style="left:680px;top:{top}px;width:570px;line-height:1.45">'
                     + "".join(f'<span class="chip">{esc(rng.choice(WORDS))}</span>' for _ in range(rng.randint(3, 7)))
                     + f'<div style="margin-top:12px">{esc(tx.sentence())}</div></div>')
    elif layout == "quote":
        parts.append(f'<div class="abs" style="left:120px;top:{top}px;width:1050px;font-family:{t["head"]};font-style:italic;font-size:{body_size + 12}px;line-height:1.35">'
                     f'“{esc(tx.sentence())}”</div>')
        parts.append(f'<div class="abs muted" style="left:120px;top:{top + 200}px">— {esc(rng.choice(NAMES))}, {esc(rng.choice(WORDS))} lead</div>')
    elif layout == "code":
        lines = [f"$ {rng.choice(['make', 'git', 'npm', 'uv run', 'kubectl'])} {rng.choice(WORDS)} --{rng.choice(WORDS)}={rng.randint(1, 64)}" for _ in range(rng.randint(3, 6))]
        parts.append(f'<pre class="abs" style="left:80px;top:{top}px;width:760px;background:#0b0f17;color:#a7f3d0;padding:22px;border-radius:10px;font-size:{rng.choice([16, 18, 20])}px;line-height:1.5">' + esc("\n".join(lines)) + "</pre>")
        parts.append(f'<div class="abs" style="left:880px;top:{top}px;width:380px;line-height:1.4">{esc(tx.sentence())}</div>')
    elif layout == "timeline":
        n = rng.randint(3, 5)
        for i in range(n):
            x = 80 + i * (1170 // n)
            parts.append(f'<div class="abs" style="left:{x}px;top:{top + 30}px;width:{1170 // n - 30}px;border-top:4px solid {t["accent"]};padding-top:12px">'
                         f'<div style="font-weight:700">{esc(tx.extra() if rng.random() < 0.3 else tx.number())}</div><div class="muted" style="font-size:{body_size - 2}px">{esc(tx.sentence(True))}</div></div>')
    elif layout == "agenda":
        for i in range(rng.randint(4, 7)):
            parts.append(f'<div class="abs" style="left:80px;top:{top + i * 52}px;font-size:{body_size + 2}px"><span style="color:{t["accent"]};font-weight:700;margin-right:18px">{i + 1:02d}</span>{esc(tx.title())}</div>')
    else:  # dense: nhiều chữ nhỏ, giống slide báo cáo
        cols = 3
        for c in range(cols):
            txt = " ".join(tx.sentence() for _ in range(rng.randint(3, 5)))
            parts.append(f'<div class="abs" style="left:{80 + c * 400}px;top:{top}px;width:370px;font-size:{rng.choice([13, 14, 15, 16])}px;line-height:1.4">{esc(txt)}</div>')
    if rng.random() < 0.7:
        parts.append(f'<div class="abs foot muted" style="left:80px;top:{H - 44}px">{esc(rng.choice(NAMES))} · {esc(tx.extra())} · {rng.randint(2, 40)}</div>')
    tags += [f"title{title_size}", f"body{body_size}"]
    page = f'<!doctype html><meta charset="utf-8"><style>{css}</style><body>{"".join(parts)}</body>'
    return page, tags


def print_pdf(html_text: str, out_pdf: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "s.html"
        src.write_text(html_text, encoding="utf-8")
        subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files",
                        f"--print-to-pdf={out_pdf}", "--virtual-time-budget=3000", f"file://{src}"],
                       check=True, capture_output=True, timeout=120)


def render(pdf: Path, index: int, width_px: int) -> tuple[np.ndarray, float]:
    doc = pdfium.PdfDocument(str(pdf))
    try:
        page = doc[index]
        scale = width_px / page.get_width()
        img = np.ascontiguousarray(page.render(scale=scale).to_numpy()[:, :, :3])  # BGR
    finally:
        doc.close()
    return img, scale


def gt_words(pdf: Path, index: int, scale: float, size: tuple[int, int]) -> list[dict]:
    w, h = size
    out = []
    with pymupdf.open(str(pdf)) as doc:
        for x0, y0, x1, y1, text, b, l, _ in doc[index].get_text("words", sort=True):
            if x1 * scale < 1 or y1 * scale < 1 or x0 * scale > w - 1 or y0 * scale > h - 1 or not text.strip():
                continue
            out.append({"text": text, "box": [x0 * scale, y0 * scale, x1 * scale, y1 * scale], "line": f"{b}-{l}"})
    out = dedupe(out)
    # chữ giãn cách bị PyMuPDF tách thành từng ký tự: báo để không chấm oan
    run = 0
    for prev, cur in zip(out, out[1:]):
        run = run + 1 if len(cur["text"]) == 1 and cur["text"].isalpha() and prev["line"] == cur["line"] and len(prev["text"]) == 1 else 0
        if run >= 2:
            print(f"   CẢNH BÁO trang {index}: dòng {cur['line']} có vẻ bị tách ký tự", flush=True)
            break
    return out


def dedupe(words: list[dict]) -> list[dict]:
    """Bỏ từ trùng: chữ có text-shadow được Chrome ghi hai lần vào lớp chữ PDF (cùng chữ, khung lệch vài px)."""
    keep: list[dict] = []
    for w in words:
        b = w["box"]
        dup = False
        for k in keep:
            if k["text"] != w["text"]:
                continue
            a = k["box"]
            ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
            iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
            union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - ix * iy
            if union > 0 and ix * iy / union > 0.6:
                dup = True
                break
        if not dup:
            keep.append(w)
    return keep


def lines_of(words: list[dict]) -> list[dict]:
    groups: dict[str, list[dict]] = {}
    for wd in words:
        groups.setdefault(wd["line"], []).append(wd)
    out = []
    for ws in groups.values():
        out.append({"text": " ".join(x["text"] for x in ws),
                    "box": [min(x["box"][0] for x in ws), min(x["box"][1] for x in ws), max(x["box"][2] for x in ws), max(x["box"][3] for x in ws)]})
    return out


def degrade(img: np.ndarray, rng: random.Random, scan: bool) -> tuple[np.ndarray, np.ndarray | None, list[str]]:
    """Làm xấu ảnh. Trả về ảnh, ma trận affine (nếu xoay) và nhãn."""
    tags = []
    mat = None
    if scan:
        img = cv2.cvtColor(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
        angle = rng.uniform(-1.2, 1.2)
        h, w = img.shape[:2]
        mat = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
        img = cv2.warpAffine(img, mat, (w, h), borderValue=(250, 250, 250))
        noise = np.random.default_rng(rng.randint(0, 10**6)).normal(0, rng.uniform(4, 12), img.shape)
        img = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
        img = cv2.GaussianBlur(img, (3, 3), rng.uniform(0.4, 0.9))
        tags += [f"rot{angle:+.1f}", "scan"]
    else:
        if rng.random() < 0.3:
            img = cv2.GaussianBlur(img, (3, 3), rng.uniform(0.5, 1.0))
            tags.append("blur")
        if rng.random() < 0.2:
            h, w = img.shape[:2]
            small = cv2.resize(img, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
            img = cv2.resize(small, (w, h), interpolation=cv2.INTER_LINEAR)
            tags.append("upscaled")
    return img, mat, tags


def transform_box(box: list[float], mat: np.ndarray | None) -> list[float]:
    if mat is None:
        return box
    x0, y0, x1, y1 = box
    pts = np.array([[x0, y0, 1], [x1, y0, 1], [x0, y1, 1], [x1, y1, 1]]) @ mat.T
    return [float(pts[:, 0].min()), float(pts[:, 1].min()), float(pts[:, 0].max()), float(pts[:, 1].max())]


def save(out: Path, sid: str, group: str, img: np.ndarray, words: list[dict] | None, text: str | None, tags: list[str], quality: int) -> dict:
    cv2.imwrite(str(out / f"{sid}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    h, w = img.shape[:2]
    rec = {"id": sid, "group": group, "width": w, "height": h, "tags": tags + [f"q{quality}"], "has_boxes": words is not None}
    if words is not None:
        rec["words"] = words
        rec["lines"] = lines_of(words)
        rec["text"] = "\n".join(l["text"] for l in rec["lines"])
    else:
        rec["words"], rec["lines"], rec["text"] = [], [], text
    (out / f"{sid}.json").write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
    return {k: rec[k] for k in ("id", "group", "width", "height", "tags", "has_boxes")}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "spike/out/ocr-linux/corpus")
    ap.add_argument("--slides", type=int, default=60)
    ap.add_argument("--seed", type=int, default=20261125)
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(args.seed)
    corpus = sentences_from(ROOT / "samples/bert/bert.pdf", range(0, 16)) + sentences_from(ROOT / "samples/attention/attention-is-all-you-need.pdf", range(0, 15))
    tx = Text(rng, corpus)
    manifest = []

    # 1. slide tự sinh
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(args.slides):
            page, tags = slide_html(rng, tx)
            pdf = Path(tmp) / f"s{i}.pdf"
            print_pdf(page, pdf)
            width = rng.choice([1334, 1920, 2668])
            img, scale = render(pdf, 0, width)
            words = gt_words(pdf, 0, scale, (img.shape[1], img.shape[0]))
            img, _, more = degrade(img, rng, scan=False)
            manifest.append(save(args.out, f"syn-{i:03d}", "syn", img, words, None, tags + more + [f"w{width}"], rng.choice([95, 85, 70, 55])))
            print(f"syn-{i:03d}: {len(words)} từ, {tags}")

    # 2. trang tài liệu có lớp chữ
    for name, pdf, pages in (("bert", ROOT / "samples/bert/bert.pdf", [0, 1, 3, 5, 9, 12]),
                             ("attn", ROOT / "samples/attention/attention-is-all-you-need.pdf", [0, 2, 3, 5, 7, 9])):
        for p in pages:
            scan = p % 2 == 1
            dpi = 150 if scan else 200
            with pymupdf.open(str(pdf)) as d:
                width = int(d[p].rect.width / 72 * dpi)
            img, scale = render(pdf, p, width)
            words = gt_words(pdf, p, scale, (img.shape[1], img.shape[0]))
            img, mat, more = degrade(img, rng, scan=scan)
            for wd in words:
                wd["box"] = transform_box(wd["box"], mat)
            manifest.append(save(args.out, f"doc-{name}-p{p + 1}", "doc", img, words, None, [f"dpi{dpi}"] + more, 85 if scan else 92))
            print(f"doc-{name}-p{p + 1}: {len(words)} từ")

    # 3. bộ cũ: slide có chữ chép tay, Attention scan thật
    for name, pdf, fixture in (("opus", "samples/slides/opus-effort-levels.pdf", "packages/core/tests/fixtures/slides-opus-effort.txt"),
                               ("dark", "samples/slides/dark-deck.pdf", "packages/core/tests/fixtures/slides-dark-deck.txt"),
                               ("grad", "samples/slides/gradient-deck.pdf", "packages/core/tests/fixtures/slides-gradient-deck.txt")):
        texts = [p.strip() for p in re.split(r"^## page \d+\s*$", (ROOT / fixture).read_text(encoding="utf-8"), flags=re.M)[1:]]
        for p, text in enumerate(texts):
            import sys
            sys.path.insert(0, str(ROOT / "packages" / "core" / "src"))
            from pdf_translate.imagepage.vision import page_image
            scan = page_image(ROOT / pdf, p)
            manifest.append(save(args.out, f"old-{name}-p{p + 1}", "old-slide", scan.image, None, text, [name], 95))
    orig = ROOT / "samples/attention/attention-is-all-you-need.pdf"
    with pymupdf.open(str(orig)) as d:
        for p in range(4):
            from pdf_translate.imagepage.vision import page_image
            scan = page_image(ROOT / "samples/scan/attention-scanned.pdf", p)
            manifest.append(save(args.out, f"old-scan-p{p + 1}", "old-scan", scan.image, None, d[p].get_text(), ["attention-scan"], 92))
    (args.out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(manifest)} ảnh -> {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
