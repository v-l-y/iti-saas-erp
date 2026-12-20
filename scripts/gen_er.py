#!/usr/bin/env python3
"""Generate docs/ER_DIAGRAM.md (Mermaid) from database/schema.sql.

One diagram per schema section, showing the section's tables, their key columns
and every foreign key. Run after changing the schema:  python3 scripts/gen_er.py
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sql = (ROOT / "database" / "schema.sql").read_text()

# Split into sections by the "-- X. TITLE" banner lines
section_re = re.compile(r"^-- ([A-J][0-9]?\. .+)$", re.M)
marks = [(m.start(), m.group(1).strip()) for m in section_re.finditer(sql)]
marks.append((len(sql), None))

table_re = re.compile(r"CREATE TABLE (\w+) \((.*?)\n\);", re.S)
fk_re = re.compile(r"FOREIGN KEY \(([^)]*)\)\s+REFERENCES (\w+)\(")
alter_fk_re = re.compile(r"ALTER TABLE (\w+)\s+ADD CONSTRAINT \w+ FOREIGN KEY \(([^)]*)\) REFERENCES (\w+)\(", re.S)

sections, tables = [], {}
for (start, title), (end, _) in zip(marks, marks[1:]):
    names = []
    for m in table_re.finditer(sql[start:end]):
        name, body = m.group(1), m.group(2)
        cols = []
        for line in body.splitlines():
            line = line.strip()
            cm = re.match(r"(\w+)\s+([A-Z]+)", line)
            if cm and cm.group(1).upper() not in ("PRIMARY", "UNIQUE", "KEY", "CONSTRAINT", "INDEX"):
                cols.append((cm.group(1), cm.group(2)))
        fks = [(c.strip(), ref) for c, ref in fk_re.findall(body)]
        tables[name] = {"cols": cols, "fks": fks}
        names.append(name)
    if names:
        sections.append((title, names))

for t, cols, ref in alter_fk_re.findall(sql):
    tables[t]["fks"].append((cols.strip(), ref))

def key_cols(name):
    t = tables[name]
    fk_cols = {c.strip() for cols, _ in t["fks"] for c in cols.split(",")}
    out = []
    for col, typ in t["cols"]:
        if col == "id" or col in fk_cols or col.endswith(("_number", "_code", "status")):
            tag = " PK" if col == "id" else (" FK" if col in fk_cols else "")
            out.append(f"    {typ.lower()} {col}{tag}")
    return out[:12]

lines = ["# ER diagram", "",
         "Generated from `database/schema.sql` by `scripts/gen_er.py`. Do not edit by hand.", "",
         "Each section shows its own tables and the foreign keys they hold. A referenced table from another",
         "section appears as a name only. Columns shown: primary key, foreign keys, numbers, codes and status.",
         "Links to `users` (who did it) and `files` (attachments) are left out to keep the diagrams readable.", ""]
for title, names in sections:
    lines += [f"## {title}", "", "```mermaid", "erDiagram"]
    for n in names:
        lines.append(f"  {n} {{")
        lines += key_cols(n)
        lines.append("  }")
    seen = set()
    for n in names:
        for cols, ref in tables[n]["fks"]:
            if ref in ("users", "files"):   # actor and attachment links would bury the diagram
                continue
            label = cols.replace(" ", "")
            key = (ref, n, label)
            if key in seen:
                continue
            seen.add(key)
            lines.append(f'  {ref} ||--o{{ {n} : "{label}"')
    lines += ["```", ""]

(ROOT / "docs" / "ER_DIAGRAM.md").write_text("\n".join(lines))
print(f"{len(tables)} tables in {len(sections)} sections -> docs/ER_DIAGRAM.md")
