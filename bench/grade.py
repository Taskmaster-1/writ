"""One isolated process per answer, one fresh, read-only connection per fixture."""

import hashlib
import json
import re
import resource
import sqlite3 as db
import sys
from contextlib import closing

if sys.version_info < (3, 11):
    raise RuntimeError("Python 3.11+ required")

# No introspection, extension loading, random generators, user functions or I/O.
# fmt: off
FUNCTIONS = {
    "abs", "acos", "acosh", "asin", "asinh", "atan", "atan2", "atanh", "ceil", "ceiling", "cos",
    "cosh", "degrees", "exp", "floor", "ln", "log", "log10", "log2", "mod", "pi", "pow", "power",
    "radians", "round", "sign", "sin", "sinh", "sqrt", "tan", "tanh", "trunc",
    "char", "coalesce", "concat", "concat_ws", "format", "glob", "hex", "if", "ifnull", "iif",
    "instr", "length", "like", "likelihood", "likely", "lower", "ltrim", "nullif", "octet_length",
    "printf", "quote", "replace", "rtrim", "substr", "substring", "trim", "typeof", "unicode",
    "unlikely", "upper",
    "avg", "count", "group_concat", "max", "min", "string_agg", "sum", "total",
    "cume_dist", "dense_rank", "first_value", "lag", "last_value", "lead", "nth_value", "ntile",
    "percent_rank", "rank", "row_number",
    "date", "datetime", "julianday", "strftime", "time", "timediff", "unixepoch",
    "json", "json_array", "json_array_length", "json_extract", "json_group_array",
    "json_group_object", "json_object", "json_quote", "json_type", "json_valid", "->", "->>",
}
# fmt: on

LIMITS = {
    db.SQLITE_LIMIT_ATTACHED: 0,
    db.SQLITE_LIMIT_COLUMN: 64,
    db.SQLITE_LIMIT_COMPOUND_SELECT: 32,
    db.SQLITE_LIMIT_EXPR_DEPTH: 64,
    db.SQLITE_LIMIT_FUNCTION_ARG: 64,
    db.SQLITE_LIMIT_LENGTH: 65_536,
    db.SQLITE_LIMIT_LIKE_PATTERN_LENGTH: 1024,
    db.SQLITE_LIMIT_SQL_LENGTH: 32_768,
    db.SQLITE_LIMIT_VARIABLE_NUMBER: 0,
    db.SQLITE_LIMIT_VDBE_OP: 32_768,
    db.SQLITE_LIMIT_WORKER_THREADS: 0,
}

# EXPLAIN can otherwise authorize the same operations as a SELECT. SQLite itself
# performs statement parsing and authorization, including for WITH statements.
LEADING = re.compile(r"[\s\ufeff]+|--[^\n]*\n|/\*.*?\*/", re.DOTALL)
PREFIX = re.compile(r"(?:select|with)\b", re.IGNORECASE)


def identifier(name):
    return '"' + name.replace('"', '""') + '"'


def prepare(conn, tables):
    conn.execute("PRAGMA temp_store=MEMORY")
    conn.execute("PRAGMA trusted_schema=OFF")
    heap_limit = conn.execute("PRAGMA hard_heap_limit=33554432").fetchone()
    if not heap_limit or not 0 < heap_limit[0] <= 33_554_432:
        raise RuntimeError("SQLite heap limit unavailable")
    for table in tables:
        name = identifier(table["name"])
        columns = ", ".join(map(identifier, table["columns"]))
        params = ", ".join("?" for _ in table["columns"])
        conn.execute(f"CREATE TABLE {name} ({columns})")
        conn.executemany(f"INSERT INTO {name} VALUES ({params})", table["rows"])
    conn.commit()
    conn.execute("PRAGMA query_only=ON")
    for limit, value in LIMITS.items():
        conn.setlimit(limit, value)


def evaluate(conn, sql, fixture, width):
    tables = {table["name"].lower() for table in fixture["tables"]}
    denied = False

    def authorize(action, name, arg, schema, _source):
        nonlocal denied
        if action in (db.SQLITE_SELECT, db.SQLITE_RECURSIVE):
            return db.SQLITE_OK
        if action == db.SQLITE_READ and schema in ("main", None) and name.lower() in tables:
            return db.SQLITE_OK
        if action == db.SQLITE_FUNCTION and arg.lower() in FUNCTIONS:
            return db.SQLITE_OK
        denied = True
        return db.SQLITE_DENY

    budget = 2000

    def progress():
        nonlocal budget
        budget -= 1
        return budget <= 0

    conn.set_authorizer(authorize)
    conn.set_progress_handler(progress, 1000)
    expected = fixture["expected"]
    try:
        cursor = conn.execute(sql)
        columns = len(cursor.description)
        matches = width is None or columns == width
        answer = hashlib.sha256(str(columns).encode())
        size = count = 0
        for row in cursor:
            # Ordered comparison preserves duplicates. SQLite integers and equal
            # reals match, while text, NULL and numbers stay distinct.
            if count >= len(expected) or list(row) != expected[count]:
                matches = False
            values = [int(v) if isinstance(v, float) and v.is_integer() else v for v in row]
            encoded = json.dumps(values, default=lambda b: {"blob": b.hex()}).encode()
            size += len(encoded)
            count += 1
            if count > 1024 or size > 262_144:
                return "resource_limit", None
            answer.update(encoded)
        if matches and count == len(expected):
            return None, None
        return "wrong_result", answer.hexdigest()
    except MemoryError:
        return "resource_limit", None
    except (db.Error, UnicodeError, OverflowError) as exc:
        if denied:
            return "disallowed_sql", None
        if getattr(exc, "sqlite_errorcode", None) in (db.SQLITE_INTERRUPT, db.SQLITE_TOOBIG):
            return "resource_limit", None
        return "invalid_sql", None


def grade(sql, fixtures):
    if not fixtures or len(fixtures) > 32:
        raise ValueError("Expected 1 to 32 fixtures")
    widths = {len(row) for fixture in fixtures for row in fixture["expected"]}
    width = next(iter(widths), None)
    if len(widths) > 1 or (width is not None and not 1 <= width <= 64):
        raise ValueError("Inconsistent expected rows")
    if not sql.strip() or "\x00" in sql:
        return [("invalid_sql", None)]
    pos = 0
    while comment := LEADING.match(sql, pos):
        pos = comment.end()
    if not PREFIX.match(sql, pos):
        return [("disallowed_sql", None)]
    failures = []
    for i, fixture in enumerate(fixtures):
        with closing(db.connect(":memory:", cached_statements=0)) as conn:
            prepare(conn, fixture["tables"])
            category, digest = evaluate(conn, sql, fixture, width)
        if category:
            failures.append((category, i, digest))
            if category != "wrong_result":
                break
    return failures


if __name__ == "__main__":
    resource.setrlimit(resource.RLIMIT_CPU, (2, 3))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    if sys.platform.startswith("linux"):
        resource.setrlimit(resource.RLIMIT_AS, (256 << 20, 256 << 20))
    data = json.loads(sys.stdin.buffer.read(1_048_577))
    errors = grade(data["sql"], data["fixtures"])
    # Keep rows, SQL, SQLite diagnostics and the failed fixture indices private.
    print(
        json.dumps(
            {
                "passed": not errors,
                "failure": errors[-1][0] if errors else None,
                "fingerprint": hashlib.sha256(json.dumps(errors).encode()).hexdigest(),
            }
        )
    )
