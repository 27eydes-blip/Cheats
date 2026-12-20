"""Fake bait documents carrying a unique tracking token.

All content is fabricated (see ``profiles``): invented people, 555-01xx phone numbers, reserved
``example`` domains, ID and account numbers masked to four digits, "passwords" that unlock nothing.

Office files are written with ZIP_STORED (no compression) so the token stays
visible in the raw bytes; a copy of a bait file can then be recognised by a
plain byte search without parsing it.
"""

from __future__ import annotations

import io
import secrets
import zipfile
from datetime import datetime, timezone
from xml.sax.saxutils import escape  # nosec B406 - escape() is used to escape output, nothing is parsed

from sentinel.canary import profiles as P
from sentinel.canary.profiles import HARMLESS_NOTE

def new_token() -> str:
    return secrets.token_hex(16)


def _core_xml(title: str, token: str, author: str, created: datetime | None = None) -> str:
    now = (created or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
        ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"'
        ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f"<dc:title>{escape(title)}</dc:title><dc:creator>{escape(author)}</dc:creator>"
        f"<dc:description>{escape(HARMLESS_NOTE)}</dc:description>"
        f"<dc:identifier>{token}</dc:identifier>"
        f'<dcterms:created xsi:type="dcterms:W3CDTF">{now}</dcterms:created>'
        "</cp:coreProperties>"
    )


def _zip(parts: dict[str, str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as zf:
        for name, xml in parts.items():
            zf.writestr(name, xml)
    return buf.getvalue()


_RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
_OFFDOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"
_COREPROPS = "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties"


def _col(j: int) -> str:
    s = ""
    j += 1
    while j:
        j, r = divmod(j - 1, 26)
        s = chr(65 + r) + s
    return s


def build_xlsx(token: str, sheet_name: str, rows: list[tuple[str, ...]], title: str, author: str,
               created: datetime | None = None) -> bytes:
    def cell(ref: str, v: str) -> str:
        return f'<c r="{ref}" t="inlineStr"><is><t>{escape(v)}</t></is></c>'

    sheet_rows = "".join(
        f'<row r="{i}">' + "".join(cell(f"{_col(j)}{i}", v) for j, v in enumerate(r)) + "</row>"
        for i, r in enumerate(rows, start=1)
    )
    ns_main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ns_r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    return _zip({
        "[Content_Types].xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            "</Types>"
        ),
        "_rels/.rels": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="{_RELS_NS}">'
            f'<Relationship Id="rId1" Type="{_OFFDOC}" Target="xl/workbook.xml"/>'
            f'<Relationship Id="rId2" Type="{_COREPROPS}" Target="docProps/core.xml"/></Relationships>'
        ),
        "docProps/core.xml": _core_xml(title, token, author, created),
        "xl/workbook.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="{ns_main}" xmlns:r="{ns_r}">'
            f'<sheets><sheet name="{escape(sheet_name[:31])}" sheetId="1" r:id="rId1"/></sheets></workbook>'
        ),
        "xl/_rels/workbook.xml.rels": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="{_RELS_NS}">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"'
            ' Target="worksheets/sheet1.xml"/></Relationships>'
        ),
        "xl/worksheets/sheet1.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="{ns_main}">'
            f"<sheetData>{sheet_rows}</sheetData></worksheet>"
        ),
    })


def build_docx(token: str, title: str, lines: list[str], author: str, created: datetime | None = None) -> bytes:
    body = "".join(f"<w:p><w:r><w:t xml:space=\"preserve\">{escape(t)}</w:t></w:r></w:p>" for t in lines)
    ns_w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    return _zip({
        "[Content_Types].xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            "</Types>"
        ),
        "_rels/.rels": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="{_RELS_NS}">'
            f'<Relationship Id="rId1" Type="{_OFFDOC}" Target="word/document.xml"/>'
            f'<Relationship Id="rId2" Type="{_COREPROPS}" Target="docProps/core.xml"/></Relationships>'
        ),
        "docProps/core.xml": _core_xml(title, token, author, created),
        "word/document.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{ns_w}">'
            f"<w:body>{body}</w:body></w:document>"
        ),
    })


def build_bait(name: str, token: str, office_type: str = "general", year: int | None = None,
               created: datetime | None = None) -> tuple[str, bytes]:
    """Return (kind, content) for a decoy file named ``name``. The token is always in the raw bytes
    (Office files: the document properties; text: a "sync id" line), so a copy can be recognised."""
    year = year or datetime.now().year
    lower = name.lower()
    theme = P.theme_for(name, office_type)
    author = P.AUTHORS.get(office_type, "Office Manager")
    if lower.endswith(".xlsx"):
        sheet_name, rows = P.sheet(theme if theme and theme in _SHEETS else "legacy_credentials", token, year)
        if not theme:
            rows = rows + [("Ref", token, "", "")]
        return "xlsx", build_xlsx(token, sheet_name, rows, name.rsplit(".", 1)[0], author, created)
    if lower.endswith(".docx"):
        title, lines = P.document(theme if theme and theme in _DOCS else "legacy_client_list", token, year)
        return "docx", build_docx(token, title, lines + ["", f"Document ref: {token}"] if not theme else lines,
                                  author, created)
    if theme == "logins":
        body = P.text("logins", token, year, office_type)
        head, _, rest = body.partition("\n")
        return "text", f"{head}  (sync id {token})\n{rest}".encode()
    if theme == "legacy_wallet":
        return "text", (P.text("legacy_wallet", token, year) + f"Backup ID: {token}\n").encode()
    return "text", f"CONFIDENTIAL\nadmin password: {P.Fake(token).password(14)}\nref: {token}\n".encode()


_SHEETS = {"tax_returns", "payroll", "bank_accounts", "patient_billing", "patient_billing_dental",
           "insurance_claims", "treatment_plans", "trust_ledger", "case_list", "employees", "legacy_credentials"}
_DOCS = {"engagement_letters", "intake_summary", "settlement", "hr_memo", "legacy_client_list"}
