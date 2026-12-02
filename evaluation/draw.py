"""Draw one round from the preregistered pool. Never sends input to a browser."""
import csv
import json
import random
import subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=here, text=True).strip()
if subprocess.check_output(["git", "status", "--porcelain", "--", "extension", "supabase/functions", "evaluation/pool.tsv"], cwd=here.parent):
    raise SystemExit("Freeze the build and the pool before drawing.")
with (here / "pool.tsv").open() as f:
    pool = list(csv.DictReader(f, delimiter="\t"))
rng = random.SystemRandom()
draw = [rng.choice([row for row in pool if row["kind"] == kind]) for kind in ("locate", "drag", "multi", "impossible")]
draw += rng.sample([row for row in pool if row["kind"] == "general"], 6)
rng.shuffle(draw)
print(json.dumps({"build": commit, "tasks": draw}, ensure_ascii=False, indent=2))
