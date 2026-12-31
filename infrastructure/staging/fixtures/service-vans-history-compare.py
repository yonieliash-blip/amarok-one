#!/usr/bin/env python3
"""Compare a reviewed synthetic schema catalog to a read-only catalog.

Only identifiers already present in the synthetic reference and fixed field
labels can leave this comparison. Never display actual SQL definitions,
unrecognized identifiers, or row values. Exact byte equality is the contract.
"""

import collections
import json
import pathlib
import sys

FIELDS = {
    "relation": (2, ("kind", "persistence", "rls", "force_rls")),
    "column": (3, ("position", "type", "not_null", "default", "identity", "generated", "collation")),
    "constraint": (3, ("type", "definition", "validated", "deferrable", "deferred")),
    "index": (3, ("definition", "unique", "primary", "valid", "ready", "live")),
    "sequence": (2, ("type", "start", "increment", "max", "min", "cache", "cycle")),
    "enum": (3, ("sort_order",)),
    "trigger": (3, ("definition", "enabled")),
    "policy": (3, ("command", "permissive", "using", "check", "roles")),
}
COMMAND_TAGS = collections.Counter({"BEGIN": 1, "SET": 2, "ROLLBACK": 1})


def read_catalog(path):
    raw = pathlib.Path(path).read_bytes()
    rows = {}
    tags = collections.Counter()
    for line in raw.decode("utf-8").splitlines():
        if line in COMMAND_TAGS:
            tags[line] += 1
            continue
        row = json.loads(line)
        if not isinstance(row, list) or not row or not isinstance(row[0], str):
            raise ValueError("Invalid row")
        if row[0] not in FIELDS:
            raise ValueError("Unknown row type")
        key_length, fields = FIELDS[row[0]]
        if len(row) != key_length + len(fields):
            raise ValueError("Invalid field count")
        key = tuple(row[:key_length])
        if not all(isinstance(item, str) and item for item in key) or key in rows:
            raise ValueError("Invalid or duplicate key")
        rows[key] = tuple(row[key_length:])
    if tags != COMMAND_TAGS or not rows:
        raise ValueError("Incomplete schema transaction")
    return raw, rows


def compare(expected_path, actual_path):
    expected_raw, expected = read_catalog(expected_path)
    actual_raw, actual = read_catalog(actual_path)
    missing = expected.keys() - actual.keys()
    extra = actual.keys() - expected.keys()
    changed = {key for key in expected.keys() & actual.keys() if expected[key] != actual[key]}
    print(f"Exact known catalog rows: {len(expected) - len(missing) - len(changed)}")
    print(f"Missing known catalog rows: {len(missing)}")
    print(f"Changed known catalog rows: {len(changed)}")
    print(f"Unexpected catalog rows: {len(extra)}")
    for key in sorted(missing):
        print("Missing known catalog entry: " + json.dumps(key, ensure_ascii=True))
    for key in sorted(changed):
        labels = FIELDS[key[0]][1]
        dimensions = [label for label, a, b in zip(labels, expected[key], actual[key]) if a != b]
        print("Changed known catalog entry: " + json.dumps(key, ensure_ascii=True) + " fields=" + ",".join(dimensions))
    for kind, count in sorted(collections.Counter(key[0] for key in extra).items()):
        print(f"Unexpected {kind} entries: {count}")
    if expected_raw != actual_raw or missing or extra or changed:
        print("SCHEMA_CATALOG_MISMATCH (diagnostic only; no change permitted)")
        return 1
    print("SCHEMA_CATALOG_EXACT_MATCH")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(64)
    try:
        sys.exit(compare(sys.argv[1], sys.argv[2]))
    except (OSError, UnicodeError, ValueError, TypeError, KeyError):
        # Do not propagate exceptions containing untrusted actual identifiers.
        print("Malformed or unreadable catalog; no change permitted", file=sys.stderr)
        sys.exit(1)
