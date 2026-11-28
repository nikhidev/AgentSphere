from pathlib import Path
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

root = Path(__file__).resolve().parents[1]
out = root / "output/pdf/AgentSphere-Submission.pdf"
out.parent.mkdir(parents=True, exist_ok=True)
ink = colors.HexColor("#202B42")
accent = colors.HexColor("#573EAF")
pale = colors.HexColor("#EEE7FB")
body = ParagraphStyle("body", fontName="Helvetica", textColor=ink, fontSize=10, leading=14, spaceAfter=8)
heading = ParagraphStyle("heading", parent=body, fontName="Helvetica-Bold", fontSize=16, leading=20, spaceBefore=10)
title = ParagraphStyle("title", parent=heading, fontSize=36, leading=41, spaceAfter=12)
cell = ParagraphStyle("cell", parent=body, fontSize=8.5, leading=11.2, spaceAfter=0)
story = []

def text(value, style=body):
    story.append(Paragraph(escape(value), style))

def table(rows, widths):
    content = [[Paragraph("<b>" + escape(item) + "</b>" if index == 0 else escape(item), cell)
                for item in row] for index, row in enumerate(rows)]
    result = Table(content, colWidths=widths, hAlign="LEFT", repeatRows=1)
    result.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (-1, 0), pale),
        ("LINEBELOW", (0, 0), (-1, -1), .5, pale),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.extend([result, Spacer(1, 9)])

readme = (root / "README.md").read_text(encoding="utf-8")
rows = [list(map(str.strip, row.strip("|").split("|"))) for row in readme.splitlines()
        if row.startswith("| ") and not row.startswith("| ---")]
text("AgentSphere", title)
text("Multi-tenant AI workflows, approvals, and usage control")
text("Project overview", heading)
text("AgentSphere lets users publish bounded workflows, index knowledge, configure fixed tool policies, inspect traces, and review simulated billing. The local demo uses synthetic data and a deterministic provider.")
text("Local demonstration", heading)
text("Open http://127.0.0.1:44280/. The setup script generates the local demo password in .env.")
table([row for row in rows if row[0] == "Role" or "@" in row[1]], [107, 153, 228])
text("Capstone walkthrough", heading)
text("Open the completed Knowledge assistant run to inspect scoped retrieval. Sign in as owner to view the original text of the queued Approval desk note and approve it. Check that a single private note appears. A second tenant cannot see the workspace data.")
text("Architecture", heading)
text("Next.js presents the workspace. Express manages roles and runs. PostgreSQL holds tenant records, revisions and execution checkpoints. FastAPI implements bounded indexing, retrieval and provider validation. Compose adds BullMQ and Redis to dispatch the same durable state.")

story.append(PageBreak())
text("Verification and evidence", heading)
table([
    ["Check", "Recorded result"],
    ["Build and browser tests", "TypeScript and the production build passed. Playwright covered owner workflow editing, mobile auditor restrictions, and admin tenant management."],
    ["PostgreSQL API scenario", "Tenant isolation, tool denial, owner approval, note deduplication, cancellation, key revocation, and quota rejection passed."],
    ["Python gateway", "Indexing, bounded context, fallback, malformed responses and a measured-usage protocol fixture passed."],
    ["Database restore", "Restored both sample tenants with the successful run and pending approval."],
], [148, 340])
text("Workspace overview", heading)
story.extend([Image(str(root / "docs/workspace-overview.png"), width=488, height=274.5, hAlign="LEFT"), Spacer(1, 9)])
text("Spending and tool policy", heading)
text("The worker precharges model steps before inference. Failed or abandoned model calls retain the charge. The model can return text only. Tools run from the published step list, and the note tool requires explicit approval.")

story.append(PageBreak())
text("Assessment coverage", heading)
table([row for row in rows if row[0] == "#" or row[0].isdigit()], [28, 128, 332])
text("The local package includes architecture, API and Postman references, incident analysis, and a dedicated database. Hosted verification and live provider inference remain.")

def frame(canvas, document):
    canvas.setFillColor(accent)
    canvas.rect(50, 787, 43, 2, fill=1, stroke=0)
    canvas.setFillColor(ink)
    canvas.setFont("Helvetica", 8)
    canvas.drawString(50, 801, "AGENTSPHERE / PROJECT SUBMISSION")
    canvas.drawString(50, 34, "LOCAL REVIEW EDITION")
    canvas.drawRightString(545, 34, str(document.page))

report = SimpleDocTemplate(str(out), pagesize=A4, leftMargin=50, rightMargin=50,
                           topMargin=60, bottomMargin=54, title="AgentSphere Project Submission")
report.build(story, onFirstPage=frame, onLaterPages=frame)
