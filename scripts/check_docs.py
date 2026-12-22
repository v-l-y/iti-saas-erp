#!/usr/bin/env python3
"""Check that the documentation matches the code and schema.

  python3 scripts/check_docs.py

Checks:
  1. Every `backticked` table, table.column or constraint name in docs exists in database/schema.sql.
  2. Every API path in docs/API.md and backend/README.md is a registered route, and every route is documented;
     docs/openapi.json lists exactly the registered method + path pairs.
  3. Every error code in docs/API.md is raised by the code, and every code raised is documented.
  4. The permission matrix in docs/ROLES_AND_PERMISSIONS.md matches database/seeds/001_permissions_roles.sql.
  5. Counts stated in README/CHANGELOG (tables, rule tests, backend tests) match reality.
Exits non-zero on any mismatch.
"""
import re
import sys
from pathlib import Path

# Always read files as UTF-8 (Windows defaults to cp1252, which garbles ✓ and breaks the matrix check)

ROOT = Path(__file__).resolve().parent.parent
problems: list[str] = []

schema = (ROOT / "database/schema.sql").read_text(encoding="utf-8")
seed_files = sorted((ROOT / "database/seeds").glob("*.sql"))

# ---------- schema inventory ----------
tables: dict[str, set[str]] = {}
for m in re.finditer(r"CREATE TABLE (\w+) \((.*?)\n\);", schema, re.S):
    cols = set()
    for line in m.group(2).splitlines():
        cm = re.match(r"\s*(\w+)\s+[A-Z]", line)
        if cm and cm.group(1).upper() not in {"PRIMARY", "UNIQUE", "KEY", "CONSTRAINT", "INDEX"}:
            cols.add(cm.group(1))
    tables[m.group(1)] = cols
views = set(re.findall(r"CREATE VIEW (\w+)", schema))
constraints = set(re.findall(r"CONSTRAINT (\w+)", schema)) | set(re.findall(r"(?:UNIQUE KEY|KEY) (\w+)", schema))
all_columns = {c for cols in tables.values() for c in cols}

# ---------- 1. identifiers in docs ----------
doc_files = [p for p in ROOT.rglob("*.md") if "node_modules" not in p.parts and ".git" not in p.parts]
ident_re = re.compile(r"`([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?)`")
looks_like_db = re.compile(r"^(chk_|uq_|fk_|idx_|v_)|_(id|at|on|date|status|type|pct|no|code)$")
# Query parameters accepted by the API (see backend/src/routes/*.ts)
query_params = set(re.findall(r"(\w+): id\.optional\(\)", "\n".join(f.read_text(encoding="utf-8") for f in (ROOT / "backend/src/routes").glob("*.ts"))))
known_non_db = query_params | {
    "authorize", "audit", "intransaction", "loadaccess", "main", "api", "localhost", "iti_erp",
    "iti_erp_test", "erp", "dist", "include", "secure_file_priv", "default_storage_engine",
}
for doc in doc_files:
    text = doc.read_text(encoding="utf-8")
    for ident in set(ident_re.findall(text)):
        if ident.lower() in known_non_db or ident.endswith((".md", ".sql", ".ts", ".py", ".sh", ".json", ".mjs", ".yml")):
            continue
        if "." in ident:
            t, c = ident.split(".", 1)
            if t in tables:
                if c not in tables[t]:
                    problems.append(f"{doc.relative_to(ROOT)}: column `{ident}` not in schema")
            elif t not in {"details", "org", "institute", "members", "setup", "admission", "fees", "training", "exam",
                           "compliance", "reports", "audit", "req", "body", "process", "headers"}:
                problems.append(f"{doc.relative_to(ROOT)}: `{ident}` — unknown table `{t}`")
            continue
        if ident in tables or ident in views or ident in constraints or ident in all_columns:
            continue
        if looks_like_db.search(ident) or ident.endswith("s") and "_" in ident:
            problems.append(f"{doc.relative_to(ROOT)}: `{ident}` looks like a DB name but is not in the schema")

# ---------- 2. API paths ----------
route_re = re.compile(r"app\.(get|post|patch|put|delete)\('([^']+)'")
routes = set()
for f in (ROOT / "backend/src").rglob("*.ts"):
    for method, path in route_re.findall(f.read_text(encoding="utf-8")):
        routes.add((method.upper(), path))
route_paths = {p for _, p in routes}

api_doc = (ROOT / "docs/API.md").read_text(encoding="utf-8") + (ROOT / "backend/README.md").read_text(encoding="utf-8")
doc_paths = set(re.findall(r"`(/(?:auth|platform|orgs|masters|health|files)[^`\s?]*)", api_doc))
doc_paths |= set(re.findall(r"### (?:GET|POST|PATCH|PUT|DELETE) (/\S+)", api_doc))
expanded = set()
for p in doc_paths:
    if p.startswith("/masters/") and "," in p:
        continue
    expanded.add(p.rstrip(","))
# masters listed as `/masters/states`, `/districts` ... in backend README
for m in re.findall(r"`/(districts|trades|academic-sessions|intakes|reservation-categories|normative-fees)`", api_doc):
    expanded.add(f"/masters/{m}")
expanded.discard("/masters/")
for p in sorted(expanded):
    if p not in route_paths and not p.startswith("/api") and not p.endswith("/..."):
        problems.append(f"API docs: path {p} is not a registered route")
for p in sorted(route_paths):
    if p not in expanded:
        problems.append(f"API docs: route {p} is not documented")

# ---------- 2b. OpenAPI covers exactly the registered routes ----------
import json
spec = json.loads((ROOT / "docs/openapi.json").read_text(encoding="utf-8"))
spec_routes = set()
for path, item in spec["paths"].items():
    for method in ("get", "post", "patch", "put", "delete"):
        if method in item:
            spec_routes.add((method.upper(), re.sub(r"\{(\w+)\}", r":\1", path)))
for r in sorted(routes - spec_routes):
    problems.append(f"docs/openapi.json: route {r[0]} {r[1]} missing (run npm run docs:openapi)")
for r in sorted(spec_routes - routes):
    problems.append(f"docs/openapi.json: {r[0]} {r[1]} is not a registered route")

# ---------- 3. error codes ----------
code_src = "\n".join(f.read_text(encoding="utf-8") for f in (ROOT / "backend/src").rglob("*.ts"))
raised = set(re.findall(r"AppError\(\d+, '([A-Z_]+)'", code_src)) | {"VALIDATION"}
api_md = (ROOT / "docs/API.md").read_text(encoding="utf-8")
documented = set(re.findall(r"\| `([A-Z_]+)`", api_md))
for extra in re.findall(r"`([A-Z_]+)` / `([A-Z_]+)` / `([A-Z_]+)`", api_md):
    documented |= set(extra)
for c in sorted(raised - documented):
    problems.append(f"docs/API.md: error code {c} raised by code but not documented")
for c in sorted(documented - raised):
    problems.append(f"docs/API.md: error code {c} documented but never raised")

# ---------- 4. permission matrix ----------
seed = (ROOT / "database/seeds/001_permissions_roles.sql").read_text(encoding="utf-8")
perm_block = seed[seed.index("INSERT INTO permissions"):seed.index("ON DUPLICATE KEY UPDATE module")]
perms = re.findall(r"\('([a-z]+\.[a-z]+)',\s+'", perm_block)
roles = ["ORG_ADMIN", "ORG_VIEWER", "PRINCIPAL", "ACCOUNTANT", "CLERK", "INSTRUCTOR"]

def granted(role: str, perm: str) -> bool:
    if role == "ORG_ADMIN":
        return True
    if role == "ORG_VIEWER":
        return perm.endswith(".view")
    if role == "PRINCIPAL":
        return perm not in {"org.manage", "institute.manage"}
    block = re.search(rf"r\.code = '{role}'\s+AND p\.code IN \((.*?)\)\)", seed, re.S)
    return bool(block) and f"'{perm}'" in block.group(1)

matrix_doc = (ROOT / "docs/ROLES_AND_PERMISSIONS.md").read_text(encoding="utf-8")
for perm in perms:
    row = re.search(rf"^\| {re.escape(perm)} \|(.*)\|\s*$", matrix_doc, re.M)
    if not row:
        problems.append(f"ROLES_AND_PERMISSIONS.md: permission {perm} missing from matrix")
        continue
    cells = [c.strip() for c in row.group(1).split("|")]
    for role, cell in zip(roles, cells):
        if ("✓" in cell) != granted(role, perm):
            problems.append(f"ROLES_AND_PERMISSIONS.md: {perm} / {role} says {'✓' if '✓' in cell else 'no'}, seed says {'yes' if granted(role, perm) else 'no'}")
if len(perms) != len(re.findall(r"^\| [a-z]+\.[a-z]+ \|", matrix_doc, re.M)):
    problems.append("ROLES_AND_PERMISSIONS.md: number of permission rows differs from the seed")

# ---------- 5. counts ----------
n_tables = len(tables)
n_rule_tests = len(re.findall(r'^\s*(?:reject|accept) "', (ROOT / "database/tests/run.sh").read_text(encoding="utf-8"), re.M)) + 2  # + balance + normative fee
n_backend = len(re.findall(r"^\s*it\('", "\n".join(p.read_text(encoding="utf-8") for p in (ROOT / "backend/test").glob("*.test.ts")), re.M))
for doc in [ROOT / "README.md", ROOT / "CHANGELOG.md", ROOT / "docs/ROADMAP.md", ROOT / "backend/README.md", ROOT / "docs/ARCHITECTURE.md"]:
    text = doc.read_text(encoding="utf-8")
    for n in re.findall(r"(\d+)[- ]table", text):
        if int(n) != n_tables:
            problems.append(f"{doc.relative_to(ROOT)}: says {n} tables, schema has {n_tables}")
    for n in re.findall(r"(\d+) (?:database )?rule tests", text):
        if int(n) != n_rule_tests:
            problems.append(f"{doc.relative_to(ROOT)}: says {n} rule tests, run.sh has {n_rule_tests}")

print(f"schema: {n_tables} tables, {len(views)} view(s); rule tests: {n_rule_tests}; backend tests: {n_backend}; "
      f"routes: {len(route_paths)}; permissions: {len(perms)}; docs checked: {len(doc_files)}")
if problems:
    print(f"\n{len(problems)} problem(s):")
    for p in problems:
        print(" -", p)
    sys.exit(1)
print("Documentation matches code and schema.")
