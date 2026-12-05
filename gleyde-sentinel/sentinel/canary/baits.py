"""Fake bait documents carrying a unique tracking token.

All content is fabricated: hostnames use the reserved ``.example`` TLD, the
"passwords" are random strings that unlock nothing, and the "seed phrase" is
random words with no wallet behind it.

Office files are written with ZIP_STORED (no compression) so the token stays
visible in the raw bytes; a copy of a bait file can then be recognised by a
plain byte search without parsing it.
"""

from __future__ import annotations

import io
import secrets
import string
import zipfile
from datetime import datetime, timezone
from xml.sax.saxutils import escape  # nosec B406 - escape() is used to escape output, nothing is parsed

_WORDS = (
    "amber orbit canyon velvet harbor quartz meadow falcon ember lantern pioneer cobalt "
    "summit willow glacier marble saddle beacon thunder crimson anchor hollow prairie tundra"
).split()


def new_token() -> str:
    return secrets.token_hex(16)


def _rand_password(n: int = 14) -> str:
    alphabet = string.ascii_letters + string.digits + "!#%&*?"
    return "".join(secrets.choice(alphabet) for _ in range(n))


def _core_xml(title: str, token: str) -> str:
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
        ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"'
        ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f"<dc:title>{escape(title)}</dc:title><dc:creator>IT Operations</dc:creator>"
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


def build_xlsx(token: str) -> bytes:
    rows = [("System", "Username", "Password", "Notes")]
    for host, user in [
        ("vpn.corp.example", "admin"), ("mail.corp.example", "it-ops"),
        ("db01.corp.example", "sa"), ("backup.corp.example", "svc_backup"),
        ("payroll.corp.example", "finance.lead"),
    ]:
        rows.append((host, user, _rand_password(), "rotate quarterly"))
    rows.append(("Ref", token, "", ""))

    def cell(ref: str, v: str) -> str:
        return f'<c r="{ref}" t="inlineStr"><is><t>{escape(v)}</t></is></c>'

    sheet_rows = "".join(
        f'<row r="{i}">' + "".join(cell(f"{'ABCD'[j]}{i}", v) for j, v in enumerate(r)) + "</row>"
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
        "docProps/core.xml": _core_xml("Credentials", token),
        "xl/workbook.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="{ns_main}" xmlns:r="{ns_r}">'
            '<sheets><sheet name="Accounts" sheetId="1" r:id="rId1"/></sheets></workbook>'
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


def build_docx(token: str) -> bytes:
    lines = [
        "Client List - Confidential",
        "Prepared by Account Management. Internal use only.",
        "",
        "Northwind Holdings - contact: j.doe@northwind.example - tier: Platinum",
        "Contoso Logistics - contact: a.smith@contoso.example - tier: Gold",
        "Fabrikam Labs - contact: r.lee@fabrikam.example - tier: Gold",
        "Tailspin Air - contact: m.ortiz@tailspin.example - tier: Silver",
        "",
        f"Document ref: {token}",
    ]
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
        "docProps/core.xml": _core_xml("Client List", token),
        "word/document.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{ns_w}">'
            f"<w:body>{body}</w:body></w:document>"
        ),
    })


def build_text(token: str, name: str) -> bytes:
    if "wallet" in name.lower():
        words = " ".join(secrets.choice(_WORDS) for _ in range(12))
        return (
            "WALLET BACKUP - KEEP OFFLINE\n"
            "============================\n"
            f"Created: {datetime.now(timezone.utc):%Y-%m-%d}\n"
            "Recovery phrase (12 words):\n"
            f"{words}\n\n"
            f"Wallet password: {_rand_password(18)}\n"
            f"Backup ID: {token}\n"
        ).encode()
    return (
        "CONFIDENTIAL\n"
        f"admin password: {_rand_password()}\n"
        f"ref: {token}\n"
    ).encode()


def build_bait(name: str, token: str) -> tuple[str, bytes]:
    """Return (kind, content) for a bait file named ``name``."""
    lower = name.lower()
    if lower.endswith(".xlsx"):
        return "xlsx", build_xlsx(token)
    if lower.endswith(".docx"):
        return "docx", build_docx(token)
    return "text", build_text(token, name)
