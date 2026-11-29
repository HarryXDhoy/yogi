"""Freeze a source build, draw blind cases, and record which runtime actually ran."""
import argparse
import csv
import hashlib
import io
import json
import re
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
    return {p.relative_to(ROOT).as_posix(): p.read_bytes() for p in parts if not p.name.startswith("test_")}


def fingerprint(files):
    sha = hashlib.sha256()
    for name, data in sorted(files.items()):
        sha.update(name.encode() + b"\0" + hashlib.sha256(data).digest())
    return sha.hexdigest()


def record(build, item):
    row = dict(build=build, utc=datetime.now(UTC).isoformat(), **item)
    with (OUT / "journal.jsonl").open("a", encoding="utf-8") as writer:
        writer.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(json.dumps(row, ensure_ascii=False))


def events():
    log = OUT / "journal.jsonl"
    return [json.loads(row) for row in log.read_text(encoding="utf-8").splitlines()] if log.exists() else []


def digest(value):
    if not re.fullmatch("[0-9a-fA-F]{64}", value):
        raise argparse.ArgumentTypeError("Expected a full SHA-256 build fingerprint")
    return value.lower()


def archive_version(build, parser):
    try:
        with zipfile.ZipFile(OUT / (build + ".zip")) as archive:
            files = {item.filename:archive.read(item) for item in archive.infolist() if not item.is_dir()}
            if fingerprint(files) != build:
                parser.error("The archive contents do not match the requested build fingerprint")
            return json.loads(files["extension/manifest.json"])["version"]
    except (OSError, KeyError, ValueError, zipfile.BadZipFile) as err:
        parser.error(f"Cannot use frozen build {build}: {err}. Freeze this build before registering cases.")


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
    for sub in [draw, task, result]:
        sub.add_argument("--build", type=digest, help="Target frozen SHA-256 (for results, defaults to the case's build)")
    result.add_argument("--runtime-build", type=digest, help="Independently verified fingerprint of the files loaded for the Chrome run")
    result.add_argument("--extension-version", "--runtime-version", help="Extension version observed in the running Chrome")
    result.add_argument("--chrome-version", help="Observed version of regular stable Google Chrome")
    args = parser.parse_args()
    if args.cmd == "freeze":
        files = runtime()
        build = fingerprint(files)
        archive = OUT / (build + ".zip")
        OUT.mkdir(parents=True, exist_ok=True)
        if not archive.exists():
            with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED) as z:
                for name, data in files.items():
                    z.writestr(name, data)
        version = archive_version(build, parser)
        if not any(r["build"] == build and r["event"] == "freeze" for r in events()):
            record(build, dict(event="freeze", version=version, digest=build))
        else:
            print(build)
        return
    rows = events()
    if args.cmd == "result":
        builds = {r["build"] for r in rows if r.get("caseId")==args.case_id and r["event"]=="task"}
        if not builds:
            parser.error("Unknown case; register its objective before execution")
        if args.build and args.build not in builds:
            parser.error("--build conflicts with this case's registered build; register a regression on the new build")
        if not args.build and len(builds) != 1:
            parser.error("This case ID appears in multiple builds; supply --build")
        build = args.build or builds.pop()
    else:
        build = args.build or fingerprint(runtime())
    version = archive_version(build, parser)
    if args.cmd == "draw":
        data = args.source.read_bytes()
        old = {(urlsplit(r["url"]).hostname or "").removeprefix("www.") for r in rows if "url" in r}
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
        verification = "unverified"
        if (args.runtime_build and args.runtime_build != build) or (args.extension_version and args.extension_version != version):
            verification = "mismatch"
        elif args.runtime_build == build:
            verification = "matched"
        status = "blocked" if args.status == "passed" and verification != "matched" else args.status
        record(build,dict(event="result",caseId=args.case_id,status=status,observedStatus=args.status,evidence=args.evidence,
                          targetVersion=version,runtimeVerification=verification,runtimeBuild=args.runtime_build,
                          runtimeVersion=args.extension_version,chromeVersion=args.chrome_version,
                          assistance=args.help_given,missedCue=args.missed_cue))


if __name__ == "__main__":
    main()
