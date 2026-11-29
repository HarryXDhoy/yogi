"""Freeze the installed runtime, draw blind cases, and retain every outcome in one journal."""
import argparse
import csv
import hashlib
import io
import json
import secrets
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests" / "field-runs"


def runtime():
    parts = sorted(p for p in (ROOT / "extension").rglob("*") if p.is_file() and not p.name.startswith("."))
    parts += sorted((ROOT / "helper").glob("*.py"))
    return {str(p.relative_to(ROOT)): p.read_bytes() for p in parts if not p.name.startswith("test_")}


def fingerprint(files):
    sha = hashlib.sha256()
    for name, data in sorted(files.items()):
        sha.update(name.encode() + b"\0" + hashlib.sha256(data).digest())
    return sha.hexdigest()


def record(build, item):
    with (OUT / "journal.jsonl").open("a", encoding="utf-8") as writer:
        writer.write(json.dumps(dict(build=build, utc=datetime.now(UTC).isoformat(), **item), ensure_ascii=False) + "\n")
    print(json.dumps(item, ensure_ascii=False))


def events():
    log = OUT / "journal.jsonl"
    return [json.loads(row) for row in log.read_text().splitlines()] if log.exists() else []


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cmd = parser.add_subparsers(dest="cmd", required=True)
    cmd.add_parser("freeze")
    draw = cmd.add_parser("draw", help="Uniformly draw from an external CSV or newline-separated URL list")
    draw.add_argument("source", type=Path)
    draw.add_argument("attribution")
    task = cmd.add_parser("task", help="Draw among plausible goals, or register the exact user challenge")
    task.add_argument("url")
    task.add_argument("goals", nargs="+", help="One JSON [goal,observable criterion] per option")
    source = task.add_mutually_exclusive_group()
    source.add_argument("--user", action="store_true")
    source.add_argument("--regression", action="store_true")
    result = cmd.add_parser("result")
    result.add_argument("case_id")
    result.add_argument("status", choices=["passed","failed","blocked","assisted"])
    result.add_argument("evidence")
    result.add_argument("--help-given", default="")
    result.add_argument("--missed-cue", default="")
    args = parser.parse_args()
    files = runtime()
    build = fingerprint(files)
    version = json.loads(files["extension/manifest.json"])["version"]
    archive = OUT / (build + ".zip")
    if args.cmd == "freeze":
        OUT.mkdir(parents=True, exist_ok=True)
        if not archive.exists():
            with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED) as z:
                for name, data in files.items():
                    z.writestr(name, data)
        if not any(r["build"] == build and r["event"] == "freeze" for r in events()):
            record(build, dict(event="freeze", version=version, digest=build))
        else:
            print(build)
        return
    if not archive.is_file():
        parser.error("The present runtime must be frozen before drawing or running a case")
    if args.cmd == "draw":
        data = args.source.read_bytes()
        old = {(urlsplit(r["url"]).hostname or "").removeprefix("www.") for r in events() if "url" in r}
        pool = []
        for row in csv.reader(io.StringIO(data.decode("utf-8-sig"))):
            item = (row[-1].strip() if row else "")
            if not item or " " in item or "." not in item:
                continue
            url = item if "://" in item else "https://" + item + "/"
            split = urlsplit(url)
            if split.scheme in ("http","https") and split.hostname and split.hostname.removeprefix("www.") not in old:
                pool.append(url)
        pool = list(dict.fromkeys(pool))
        if not pool:
            parser.error("No new candidates")
        index = secrets.randbelow(len(pool))
        record(build, dict(event="draw",source=args.attribution,sourceSha256=hashlib.sha256(data).hexdigest(),
                           candidates=len(pool),index=index,url=pool[index]))
    elif args.cmd == "task":
        choices = [json.loads(s) for s in args.goals]
        if not all(isinstance(x,list) and len(x)==2 and all(isinstance(v,str) and v.strip() for v in x) for x in choices):
            parser.error("Each goal needs an observable success criterion")
        if (args.user or args.regression) and len(choices)!=1:
            parser.error("Supply the user's exact challenge")
        index = 0 if args.user else secrets.randbelow(len(choices))
        record(build,dict(event="task",caseId=secrets.token_hex(6),url=args.url,origin="user" if args.user else "reported-regression" if args.regression else "draw",
                          options=choices,index=index,goal=choices[index][0],criterion=choices[index][1]))
    else:
        registered = [r for r in events() if r.get("caseId")==args.case_id and r["event"]=="task"]
        if not registered:
            parser.error("Unknown case; register its objective before execution")
        record(build,dict(event="result",caseId=args.case_id,status=args.status,evidence=args.evidence,
                          assistance=args.help_given,missedCue=args.missed_cue))


if __name__ == "__main__":
    main()
