"""Before submitting a goal: reserve.py LEDGER.sqlite ROUND BUILD TASK PAGE_KEY [PAGE_KEY ...].

Use the canonical page keys declared in the pool. Reuse the same key for aliases,
fragments, cloned pages, translations and tracking URLs. The prefix identifies the
registrable domain. Include destinations of multi-page tasks before execution.
"""
import sqlite3
import sys

if len(sys.argv) < 6:
    raise SystemExit(__doc__)
ledger, round_id, build, task, *pages = sys.argv[1:]
pages = set(pages)
if any("/" not in key or not all(key.split("/", 1)) for key in pages):
    raise SystemExit("Use a declared registrable-domain/page key.")
domains = {key.split("/", 1)[0] for key in pages}
with sqlite3.connect(ledger, isolation_level="IMMEDIATE") as db:
    db.executescript("""
        CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY, round TEXT, build TEXT, task TEXT);
        CREATE TABLE IF NOT EXISTS visits(attempt INTEGER, page TEXT, domain TEXT, UNIQUE(attempt,page));
    """)
    db.execute("BEGIN IMMEDIATE")
    for key in pages:
        if db.execute("SELECT count(*) FROM visits WHERE page=?", (key,)).fetchone()[0] >= 2:
            raise SystemExit(f"Lifetime page cap reached: {key}")
    for domain in domains:
        if db.execute("SELECT count(DISTINCT attempt) FROM visits JOIN attempts ON id=attempt WHERE round=? AND domain=?",
                      (round_id, domain)).fetchone()[0] >= 2:
            raise SystemExit(f"Round domain cap reached: {domain}")
    attempt = db.execute("INSERT INTO attempts(round,build,task) VALUES(?,?,?)", (round_id, build, task)).lastrowid
    db.executemany("INSERT INTO visits VALUES(?,?,?)", [(attempt, key, key.split("/", 1)[0]) for key in pages])
print(attempt)
