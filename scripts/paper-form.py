"""Refresh the printable log and packet with python scripts/paper-form.py (ReportLab, Node 22.12+
and Liberation Sans installed in a system font directory or LIBERATION_DIR).

form.json is the scanner's geometry in points from the top left of the page.
codes.json is permanent, one-based and append-only. Never reuse a printed code.
"""
import json
import os
import subprocess
from pathlib import Path

from reportlab import rl_config
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = Path(__file__).resolve().parents[1]
PAPER = ROOT / "src/features/paper"
FORM = json.loads((PAPER / "form.json").read_text())
CODES = json.loads((PAPER / "codes.json").read_text())
INK, BLUE, MUTED = "#0b1220", "#1e40af", "#415168"
LINE, LIGHT, BOX = "#c2ceda", "#eef2f7", "#a6b5c5"
H = letter[1]
fonts = Path(os.environ.get("LIBERATION_DIR", "/usr/share/fonts/truetype"))
for style in ("Regular", "Bold"):
    file = next(fonts.rglob(f"LiberationSans-{style}.ttf"))
    pdfmetrics.registerFont(TTFont(style, str(file)))
# Use binary Flate streams. ASCII85 encoding produces random email-like strings.
rl_config.useA85 = 0


def document(path, title):
    canvas = Canvas(str(ROOT / path), pagesize=letter, invariant=True)
    canvas.setTitle(title)
    canvas.setCreator("APEX")
    canvas.setSubject("Printable set log for the APEX Paper workout scanner")
    canvas.setAuthor("APEX by jaredvogler.com")
    return canvas


def text(x, y, label, size=9, bold=False, color=INK, align="left"):
    pdf.setFillColor(HexColor(color))
    pdf.setFont("Bold" if bold else "Regular", size)
    draw = {"left": pdf.drawString, "center": pdf.drawCentredString, "right": pdf.drawRightString}
    draw[align](x, H - y, label)


def box(x, y, w, h, color):
    pdf.setFillColor(HexColor(color))
    pdf.rect(x, H - y - h, w, h, stroke=0, fill=1)


def line(x, y, end, color=LINE, width=0.6):
    pdf.setStrokeColor(HexColor(color))
    pdf.setLineWidth(width)
    pdf.line(x, H - y, end, H - y)


def heading(x, label):
    # The two ridges and crossbar from the APEX app icon, on white.
    for color, points in [
        (BLUE, [(8, 49), (31, 11), (42, 29), (35, 35), (31, 28), (18, 49)]),
        (INK, [(44, 32), (56, 49), (45, 49), (37, 38)]),
        ("#4385ee", [(26, 43), (42, 35), (46, 41), (21, 53)]),
    ]:
        pdf.setFillColor(HexColor(color))
        path = pdf.beginPath()
        for i, (u, v) in enumerate(points):
            (path.lineTo if i else path.moveTo)(x + (u - 8) * 0.5, H - (18 + v * 0.5))
        path.close()
        pdf.drawPath(path, fill=1, stroke=0)
    text(x + 29, 41, "APEX", 19, True)
    text(x + 93, 41, label, 18, True, BLUE)


def cells(fields, y):
    pdf.setStrokeColor(HexColor(BOX))
    pdf.setLineWidth(0.55)
    for key, centers in fields.items():
        if key in ("lb", "kg", "warmup", "left", "right"):
            w = h = FORM["checkSize"]
        else:
            w, h = FORM["width"], FORM["height"]
        for x in centers:
            pdf.rect(x - w / 2, H - y - h / 2, w, h, stroke=1, fill=0)


def fields(row_count):
    text(273, 28, "Workout name", 9, True, MUTED)
    line(273, 47, 402, BOX)
    text(469, 32, "Body weight", 9, True, INK, "right")
    text(469, 43, "Optional", 8, False, MUTED, "right")
    body = FORM["body"]
    cells({"whole": body["whole"], "tenths": body["tenths"]}, body["y"])
    pdf.setFillColor(HexColor(INK))
    pdf.circle((body["whole"][-1] + body["tenths"][0]) / 2, H - body["y"] - 7, 1.4, stroke=0, fill=1)
    text(55, 65, "Date   YYYY / MM / DD", 9, True)
    text(219, 65, "Start   24-hour", 9, True)
    text(325, 65, "Minutes   5–240", 9, True)
    text(439, 65, "Units   Mark one", 9, True)
    cells(FORM["header"], FORM["headerY"])
    line(100, 82, 104, MUTED, 1)
    line(140, 82, 144, MUTED, 1)
    text(255, 86, ":", 13, True, MUTED, "center")
    text(457, 85, "lb", 11, True)
    text(524, 85, "kg", 11, True)

    text(34, 111, "One set per row.", 10, True, BLUE)
    text(120, 111, "Use dark ink. Keep one digit inside each box. Mark squares with an X.", 10)
    text(34, 126, "Use the codes on page 2. Leave the code blank to repeat an exercise. Write 00 to choose an exercise later.", 9.5)
    box(30, 136, 552, 25, LIGHT)
    for x, label, hint in [
        (39, "#", ""), (68, "Code", ""), (153, "Exercise / notes", "Type notes during review"),
        (266, "Load", "Tenths after the dot"), (346, "Reps", "or seconds"),
        (398, "RIR", "0–10"), (442, "Pain", "0–10"),
        (487, "Warm-up", ""), (525, "Left", ""), (562, "Right", ""),
    ]:
        text(x, 146 if hint else 152, label, 8.8, True, INK, "center")
        if hint:
            text(x, 156, hint, 8, False, MUTED, "center")

    for i in range(row_count):
        y = FORM["firstY"] + i * FORM["step"]
        text(39, y + 3, str(i + 1), 9, True, BLUE if i % 5 == 0 else MUTED, "center")
        cells(FORM["rows"], y)
        line(92, y + 10, 214, BOX)
        pdf.setFillColor(HexColor(INK))
        pdf.circle(290, H - y - 7, 1.4, stroke=0, fill=1)
        if i % 5 == 4:
            line(30, y + 12.5, 582, LINE, 0.5)


def workout():
    for x in (34, 578):
        for y in (34, 758):
            box(x - 8, y - 8, 16, 16, "#000000")
    box(30.5, 51.5, 7, 7, "#000000")  # Orientation mark
    box(574.5, 51.5, 7, 7, "#000000")  # v2 adds the optional body weight field
    heading(56, "Workout log")
    fields(FORM["rowCount"])
    text(34, 707, "Workout notes", 9, True)
    line(104, 709, 578, BOX)
    line(54, 732, 558, BOX)
    text(55, 748, "Photograph all four corners.", 9, True, BLUE)
    text(183, 748, "In APEX, open Train  ›  Paper workout  ›  Choose photo.", 9)
    text(55, 761, "Check every number and exercise. Type the workout name and any notes before saving.", 9)
    text(557, 761, "APEX   /   01", 8, True, MUTED, "right")
    pdf.showPage()


def exercise_codes():
    # Read the resolved exercise defaults as well as each exercise's overrides.
    catalog = json.loads(subprocess.check_output([
        "node", "--experimental-strip-types", "--input-type=module", "-e",
        "import {SEED_EXERCISES} from './src/domain/catalog/seed.ts';"
        "console.log(JSON.stringify(SEED_EXERCISES))",
    ], cwd=ROOT))
    by_id = {exercise["id"]: exercise for exercise in catalog}
    assert len(CODES) == len(set(CODES)) and len(CODES) <= 88, "Check code uniqueness and page capacity"
    items = [(by_id[key], i) for i, key in enumerate(CODES, 1)]
    items.sort(key=lambda pair: pair[0]["name"].casefold())
    load = {
        "total": "Total", "per-hand": "Per hand", "assistance": "Assist",
        "stack": "Stack", "plate-loaded": "Plates", "bodyweight-plus": "Added",
        "none": "Blank", "band": "Blank",
    }
    heading(32, "Exercise codes")
    text(580, 39, "REFERENCE   /   02", 9, True, MUTED, "right")
    text(32, 55, "Keep this page for reference. Print one blank log per workout and photograph only the completed log.", 10)
    text(32, 67, "To track body weight, enter it in the same units as your lifts (lb or kg). Leave it blank if you skipped the weigh-in.", 10)
    for col, x in enumerate((32, 314)):
        box(x, 73, 266, 17, LIGHT)
        for offset, label in [(2, "Code"), (30, "Exercise"), (185, "Load"), (234, "Count")]:
            text(x + offset, 85, label, 9, True, MUTED)
        for row, (exercise, code) in enumerate(items[col * 44:(col + 1) * 44]):
            y = 101 + row * 12
            name = exercise["name"]
            assert pdf.stringWidth(name, "Regular", 9) <= 152, name
            text(x + 8, y, f"{code:02d}", 9, True, BLUE)
            text(x + 30, y, name, 9)
            text(x + 185, y, load[exercise["loadConvention"]], 9, False, MUTED)
            timed = exercise["tracking"] == "time"
            text(x + 234, y, "Sec" if timed else "Reps", 9, timed, BLUE if timed else MUTED)
            if row % 5 == 4:
                line(x, y + 4, x + 266)

    line(32, 628, 580, BLUE, 1)
    text(32, 645, "Exercise and load", 11, True, BLUE)
    text(314, 645, "Reps, time and effort", 11, True, BLUE)
    for x, notes in [
        (32, [
            "Use one row per set. Enter a *code* or write *00* and the",
            "exercise name. You can type your notes during review.",
            "Use the same units throughout. For *42.5*, write 42 before",
            "the dot and 5 after it. For 42, leave the last box blank.",
            "*Total* includes the bar. *Per hand* is the weight in one hand.",
            "*Stack* is the selected weight. For *plates*, add both sides.",
            "*Added* is extra weight. *Assist* is the machine’s help. Write 0",
            "if there is no added weight or assistance. For *Blank*, skip load.",
        ]),
        (314, [
            "Enter completed *reps* (0 for a miss) or seconds for *Sec*.",
            "Mark *Warm-up* for sets that prepare you for working sets.",
            "Mark *Left* or *Right* for a single side. Leave both squares",
            "blank if both sides worked together.",
            "*RIR* means *reps in reserve*. If you did 8 reps and could do",
            "2 more with good form, write 8 under Reps and 2 under RIR.",
            "Rate *pain* from 0 (none) to 10 (worst imaginable).",
            "Leave RIR and pain blank if you didn’t track them.",
        ]),
    ]:
        for i, note in enumerate(notes):
            offset = 0
            for j, part in enumerate(note.split("*")):
                bold = j % 2 == 1
                text(x + offset, 660 + i * 12, part, 9.3, bold)
                offset += pdf.stringWidth(part, "Bold" if bold else "Regular", 9.3)
            assert offset <= 266, note

    text(32, 762, "APEX  by jaredvogler.com", 9, True, MUTED)
    text(580, 762, "Paper workout   /   v2", 9, False, MUTED, "right")
    pdf.showPage()


def example():
    """A synthetic five-set example for the packet. Only blank logs have scan markers."""
    heading(32, "How to log a workout")
    text(580, 40, "GUIDE    /    01", 9, True, MUTED, "right")
    text(32, 64, "Keep pages 1 and 2 for reference. Use one of the ten blank logs on pages 3–12 for each workout.", 11)
    line(32, 78, 580, BLUE, 1)
    text(32, 102, "Bench press   /   5 sets of 5", 15, True, BLUE)
    text(580, 101, "EXAMPLE", 9, True, MUTED, "right")

    def digits(xs, y, value):
        for x, digit in zip(xs, str(value).rjust(len(xs))):
            if digit != " ":
                text(x, y + 5, digit, 16, False, BLUE, "center")

    pdf.saveState()
    pdf.translate(0, -100)
    fields(5)
    text(276, 44, "Workout 03/12/2026", 12, True, BLUE)
    digits(FORM["body"]["whole"], FORM["body"]["y"], 172)
    digits(FORM["body"]["tenths"], FORM["body"]["y"], 5)
    for key, value in (("date", "20260312"), ("time", "1830"), ("minutes", "25")):
        digits(FORM["header"][key], FORM["headerY"], value)
    text(FORM["header"]["lb"][0], FORM["headerY"] + 4, "X", 11, True, BLUE, "center")
    digits(FORM["rows"]["code"], FORM["firstY"], "02")
    for i, load in enumerate([105, 105, 135, 115, 115]):
        y = FORM["firstY"] + i * FORM["step"]
        digits(FORM["rows"]["load"], y, load)
        digits(FORM["rows"]["count"], y, 5)
        text(93, y + 3, "Bench press", 9.4, True, BLUE)
        text(212, y + 3, "Rest 3 min" if i < 4 else "Finish", 9.4, False, BLUE, "right")
    pdf.restoreState()

    box(32, 399, 548, 46, "#edf3ff")
    text(44, 417, "25 reps total", 11.5, True, BLUE)
    text(177, 417, "4 breaks × 3 minutes = 12 minutes of rest", 11.5, True)
    text(44, 434, "These numbers are examples. Write your own start time, total minutes, body weight and loads.", 10, False, MUTED)

    def paragraph(x, y, title, message):
        text(x, y, title, 11, True, BLUE)
        lines = simpleSplit(message, "Regular", 10.1, 258)
        assert len(lines) <= 3, title
        for i, part in enumerate(lines):
            text(x, y + 14 + i * 12, part, 10.1)

    paragraph(32, 471, "Workout name and date",
              "Name the entire session anything you like. Write the date separately as YYYY / MM / DD. "
              "APEX uses those boxes to place the workout in History.")
    paragraph(32, 536, "Start, minutes and units",
              "Use a 24-hour clock. For 6:30 pm, write 18:30. Include warm-ups and rest in total minutes. "
              "Mark lb or kg once for the whole sheet.")
    paragraph(32, 601, "Body weight (optional)",
              "Record your own weight at the top. For 172.5 lb, write 172 before the dot and 5 after it. "
              "Leave all four boxes empty to skip the weigh-in.")
    paragraph(316, 471, "One line per set",
              "Enter 5 on each of five lines. Code 02 means bench press. A blank code repeats it. "
              "Use 00 to pick an exercise later. The load is the weight lifted on that set.")
    paragraph(316, 536, "Reps in reserve (RIR) and pain",
              "If you did 5 reps and had 2 good reps left, write 2 for RIR. Rate pain from 0 (none) to 10 "
              "(worst imaginable). Leave either blank if you didn’t track it.")
    paragraph(316, 601, "Warm-up, left and right",
              "Mark an X for a warm-up. For a one-sided lift, use a separate line for each side and mark "
              "Left or Right. Leave both blank when both sides work together.")
    line(32, 659, 580, BLUE, 1)
    text(32, 681, "Save your workout in APEX", 13.5, True, BLUE)
    steps = [
        "Lay the completed sheet flat. In Train › Paper workout, take or choose a photo showing all four corners.",
        "Check the date, body weight and every set. Type the workout name and any notes, including rest times.",
        "Confirm and save. Find your workout in History and your weigh-in under Progress › Body weight.",
    ]
    for i, instruction in enumerate(steps):
        text(32, 700 + 16 * i, str(i + 1), 10.4, True, BLUE)
        text(48, 700 + 16 * i, instruction, 10.4)
        assert pdf.stringWidth(instruction, "Regular", 10.4) < 532
    text(32, 762, "APEX  by jaredvogler.com", 9, True, MUTED)
    text(580, 762, "Print single-sided   /   US Letter", 9, False, MUTED, "right")
    pdf.showPage()


pdf = document("public/apex-workout.pdf", "APEX | Workout log and exercise codes")
workout()
exercise_codes()
pdf.save()

pdf = document("docs/apex-workout-packet.pdf", "APEX | Paper workout packet")
example()
exercise_codes()
for _ in range(10):
    workout()
pdf.save()
