"""Clinician PDF (ReportLab + Matplotlib/Agg). One to two pages:
header (+ "Synthetic demo data" banner), verified clinician summary, trend chart, dose-response chart
(band + ON / wearing-off markers), baseline-vs-latest feature table with MDC flags, "N of N claims verified",
disclaimer footer on every page."""
from __future__ import annotations

import io
from datetime import datetime, timezone

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.enums import TA_CENTER  # noqa: E402
from reportlab.lib.pagesizes import letter  # noqa: E402
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # noqa: E402
from reportlab.lib.units import inch  # noqa: E402
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle  # noqa: E402
from xml.sax.saxutils import escape  # noqa: E402

from ..schemas import DISCLAIMER, SYNTHETIC_LABEL  # noqa: E402
from .generate import LABEL, PCT, UNIT  # noqa: E402

INK, INK2, SERIES = "#191919", "#666666", "#257de0"
plt.rcParams.update({"font.size": 8, "axes.edgecolor": "#bbbbbb", "axes.labelcolor": INK2, "xtick.color": INK2,
                     "ytick.color": INK2, "axes.spines.top": False, "axes.spines.right": False})


def _png(fig) -> io.BytesIO:
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight")
    plt.close(fig)
    buf.seek(0)
    return buf


def _trend_chart(summary: dict):
    pts = [(datetime.fromisoformat(e["recorded_at"].replace("Z", "+00:00")), e["index"])
           for e in summary.get("index_series", []) if e.get("index") is not None]
    if not pts:
        return None
    fig, ax = plt.subplots(figsize=(7, 2.2))
    x, y = zip(*pts)
    ax.axhline(0, color="#999999", lw=1, ls="--")
    ax.text(x[0], 0.15, "personal baseline", color=INK2, fontsize=7)
    ax.plot(x, y, color=SERIES, lw=2, marker="o", ms=4)
    ax.set_ylabel("Motor index (higher = better)")
    ax.set_title("Motor index over time", loc="left", color=INK, fontsize=9)
    fig.autofmt_xdate()
    return _png(fig)


def _dose_chart(dr: dict):
    if not dr.get("curve"):
        return None
    fig, ax = plt.subplots(figsize=(7, 2.4))
    h = [c["h"] for c in dr["curve"]]
    ax.fill_between(h, [c["lo"] for c in dr["curve"]], [c["hi"] for c in dr["curve"]], color=SERIES, alpha=0.18,
                    lw=0, label="95% bootstrap band")
    ax.plot(h, [c["fit"] for c in dr["curve"]], color=SERIES, lw=2, label="LOWESS fit")
    ax.scatter([p["hours_since_dose"] for p in dr["points"]], [p["index"] for p in dr["points"]], s=10,
               color=INK2, zorder=3, label="checks")
    if dr.get("threshold") is not None:
        ax.axhline(dr["threshold"], color="#999999", lw=1, ls=":")
    for key, name in (("time_to_on_h", "ON"), ("wearing_off_h", "wearing-off")):
        if dr.get(key) is not None:
            ax.axvline(dr[key], color=INK, lw=1, ls="--")
            ax.annotate(f"{name} {dr[key]:.1f} h", (dr[key], ax.get_ylim()[1]), xytext=(3, -10),
                        textcoords="offset points", fontsize=7, color=INK)
    ax.set_xlabel("Hours since most recent dose")
    ax.set_ylabel("Motor index")
    ax.set_title("Response after a dose", loc="left", color=INK, fontsize=9)
    ax.legend(fontsize=7, frameon=False, loc="lower center", ncol=3)
    return _png(fig)


def _fmt(f: str, v, change: bool = False) -> str:
    if v is None:
        return "-"
    if f in PCT:
        return f"{v * 100:.1f}" + (" pts" if change else "%")
    return f"{v:.2f}" + (" Hz" if UNIT.get(f) == "Hz" else "")


def build_pdf(patient, summary: dict, dr: dict, report: dict) -> bytes:
    buf = io.BytesIO()
    synthetic = bool(getattr(patient, "synthetic", False))
    styles = getSampleStyleSheet()
    body = ParagraphStyle("b", parent=styles["BodyText"], fontSize=9, leading=12)
    banner = ParagraphStyle("banner", parent=body, alignment=TA_CENTER, textColor=colors.white, fontName="Helvetica-Bold")

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(colors.HexColor(INK2))
        canvas.drawString(0.6 * inch, 0.45 * inch, DISCLAIMER)
        canvas.drawRightString(letter[0] - 0.6 * inch, 0.45 * inch, f"Page {doc.page}")
        if synthetic:
            canvas.drawString(0.6 * inch, 0.3 * inch, SYNTHETIC_LABEL)
        canvas.restoreState()

    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.6 * inch, rightMargin=0.6 * inch,
                            topMargin=0.5 * inch, bottomMargin=0.75 * inch, title="MotorPrint clinician report",
                            author="MotorPrint")
    story = []
    if synthetic:
        t = Table([[Paragraph(SYNTHETIC_LABEL.upper(), banner)]], colWidths=[doc.width])
        t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#b45309")),
                               ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
        story += [t, Spacer(1, 6)]
    story.append(Paragraph("MotorPrint movement report", styles["Title"]))
    gen = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    story.append(Paragraph(f"<b>Patient:</b> {escape(patient.display_name)} &nbsp; <b>Ref:</b> {str(patient.id)[:8]} &nbsp; "
                           f"<b>Generated:</b> {gen}", body))
    story.append(Paragraph(f"<b>{report['verified_count']} of {report['total_claims']} claims verified</b> "
                           f"against the measured data ({report['generated_by']}).", body))
    story.append(Spacer(1, 6))
    story.append(Paragraph("Clinician summary (verified claims only)", styles["Heading3"]))
    story.append(Paragraph(escape(report["summary_clinician"]), body))
    for img in (_trend_chart(summary), _dose_chart(dr)):
        if img is not None:
            story += [Spacer(1, 6), Image(img, width=doc.width, height=doc.width * 0.33)]
    if dr.get("definition"):
        story.append(Paragraph(f"<font size=7 color='{INK2}'>{escape(dr['definition'])}</font>", body))

    rows = [["Hand", "Feature", "Baseline", "Latest", "Change", "MDC95", "Sustained change"]]
    for c in summary.get("changes", []):
        rows.append([c["hand"], LABEL[c["feature"]].split(" (")[0], _fmt(c["feature"], c["baseline"]),
                     _fmt(c["feature"], c["latest"]),
                     ("+" if c["delta"] > 0 else "") + _fmt(c["feature"], c["delta"], True),
                     _fmt(c["feature"], c["mdc"], True), "YES" if c["exceeds_mdc"] else "no"])
    story += [Spacer(1, 8), Paragraph("Features: baseline vs latest", styles["Heading3"])]
    if len(rows) > 1:
        t = Table(rows, repeatRows=1)
        style = [("FONTSIZE", (0, 0), (-1, -1), 8), ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                 ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.HexColor(INK2)),
                 ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f4f4f4")])]
        style += [("FONTNAME", (6, i), (6, i), "Helvetica-Bold") for i, r in enumerate(rows) if r[6] == "YES"]
        t.setStyle(TableStyle(style))
        story.append(t)
        story.append(Paragraph(f"<font size=7 color='{INK2}'>MDC95 source: {escape(str(summary.get('mdc_source')))}. "
                               "Sustained = latest and robust trend both differ from baseline by more than MDC95. "
                               f"{escape(str((summary.get('dose_matching') or {}).get('note', '')))} "
                               "pts = percentage points."
                               "</font>", body))
    else:
        story.append(Paragraph("No baseline yet (needs full sessions).", body))
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
