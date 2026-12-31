#!/usr/bin/env python3
"""CI-only reconstruction from Git DDL and audited catalog differences.

No migration files or live history are modified. The old, conflicting
inventory_items creation and its three dependent statements are not replayed.
Exact comparison against the real catalog is independently required.
"""
import collections
import json
import os
import pathlib
import re
import subprocess
import sys

BLOBS = {
    "equipment": "7234eaed5166c187b60fd9a27d2f01d786f67f9b",
    "reports": "85eb0be7abfd49f6d5cd208470a7883b814c4173",
    "report_seq": "d382ea4f0e69ead63329cd304f6e60009386fd7a",
    "sites": "4dc0998943d73e4c3657042bc10436a35e297583",
    "call_seq": "06dc9cd095413e6dd483441598b2f17a9627687d",
    "stock": "d1e8f33e0240760e939ae33d8b2cb8e7bdc7acc0",
}

ORDERS = {
    "customer_sites": [
        "id", "organizationId", "customerId", "name", "address", "city",
        "contactName", "contactPhone", "createdAt", "updatedAt", "deletedAt", "notes",
    ],
    "equipment": [
        "id", "organizationId", "equipmentTypeId", "customerId", "branchId",
        "name", "internalNumber", "serialNumber", "manufacturer", "model", "year",
        "status", "engineHours", "mileage", "registrationNumber", "warrantyEndDate",
        "location", "notes", "createdAt", "updatedAt", "deletedAt",
        "manufacturerId", "modelId", "customerSiteId",
    ],
}


def blob(name):
    return subprocess.check_output(["git", "cat-file", "blob", BLOBS[name]]).decode("utf-8")


def ddl():
    for name in ("equipment", "reports", "report_seq", "call_seq"):
        print(blob(name))
    stock = [s.strip() for s in blob("stock").split(";") if s.strip()]
    include = [s for s in stock if s.startswith('CREATE TABLE "stock_locations"')
               or s.startswith('CREATE UNIQUE INDEX "stock_locations_')
               or s.startswith('CREATE INDEX "stock_locations_')
               or s.startswith('ALTER TABLE "stock_locations"')]
    exclude = [s for s in stock if s.startswith('CREATE TABLE "inventory_items"')
               or s.startswith('CREATE INDEX "inventory_items_')
               or s.startswith('ALTER TABLE "inventory_items"')]
    assert len(include) == len(exclude) == 4 and len(stock) == 8
    for s in include:
        print(s + ";")
    match = re.findall(r'CREATE UNIQUE INDEX "customer_sites_customerId_name_key"[^;]+;', blob("sites"))
    assert len(match) == 1
    print(match[0])


def reorder(src, dst):
    # COPY specifies its column list; only two known CREATE TABLE blocks change.
    raw = pathlib.Path(src).read_text(encoding="utf-8")
    for table, order in ORDERS.items():
        pattern = re.compile(r"(^CREATE TABLE public\." + table + r" \(\n)(.*?)(\n\);)", re.M | re.S)
        assert len(list(pattern.finditer(raw))) == 1

        def replace(m):
            cols = {}
            other = []
            for line in m[2].splitlines():
                line = line.rstrip().removesuffix(",")
                if line.lstrip().startswith("CONSTRAINT "):
                    other.append(line)
                    continue
                item = re.match(r'\s+(?:"([^"]+)"|([a-z_][a-z_0-9]*))\s+', line)
                assert item is not None
                key = item[1] or item[2]
                assert key not in cols
                cols[key] = line
            assert set(cols) == set(order)
            return m[1] + ",\n".join([cols[k] for k in order] + other) + m[3]

        raw = pattern.sub(replace, raw, count=1)
    pathlib.Path(dst).write_text(raw, encoding="utf-8", newline="\n")


def catalog(path):
    rows = {}
    tags = collections.Counter()
    for line in pathlib.Path(path).read_text(encoding="utf-8").splitlines():
        if not line.startswith("["):
            tags[line] += 1
            continue
        row = json.loads(line)
        n = 2 if row[0] in ("relation", "sequence") else 3
        key = tuple(row[:n])
        assert key not in rows
        rows[key] = row[n:]
    assert tags == {"BEGIN": 1, "SET": 2, "ROLLBACK": 1}
    return rows


def check(canonical, model):
    expected, actual = catalog(canonical), catalog(model)
    assert len(expected) == 984 and len(actual) == 1120
    assert not (expected.keys() - actual.keys())
    extra = actual.keys() - expected.keys()
    assert collections.Counter(k[0] for k in extra) == {
        "column": 70, "constraint": 27, "index": 29, "relation": 8, "sequence": 2,
    }
    assert {k[1] for k in extra if k[0] == "relation"} == {
        "equipment_manufacturers", "equipment_models", "work_report_part_categories",
        "work_report_parts", "work_reports", "work_report_part_items", "work_report_media",
        "stock_locations",
    }
    assert {k[1] for k in extra if k[0] == "sequence"} == {
        "service_call_number_seq", "work_report_number_seq",
    }
    changed = {k for k in expected if expected[k] != actual[k]}
    assert changed == {("column", "customer_sites", name) for name in (
        "contactName", "contactPhone", "createdAt", "deletedAt", "notes", "updatedAt",
    )} | {("column", "equipment", "customerSiteId")}
    for k in changed:
        assert expected[k][1:] == actual[k][1:]
        assert actual[k][0] == ORDERS[k[1]].index(k[2]) + 1
    for k in (("column", "equipment", "manufacturerId"), ("column", "equipment", "modelId")):
        assert actual[k][0] == ORDERS["equipment"].index(k[2]) + 1
    print("Synthetic hypothesis matches all audited difference counts and known position changes.")
    print("Full exact live catalog comparison still required.")


if __name__ == "__main__":
    assert os.environ.get("CI") == "true"
    if sys.argv[1:] == ["ddl"]:
        ddl()
    elif len(sys.argv) == 4 and sys.argv[1] == "reorder":
        reorder(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 4 and sys.argv[1] == "check":
        check(sys.argv[2], sys.argv[3])
    else:
        sys.exit(64)
