#!/usr/bin/env python3
"""Install the native messaging host for the current user's Google Chrome."""
import argparse
import json
import os
from pathlib import Path
import shlex
import struct
import subprocess
import sys
import tempfile

EXTENSION_ID = "pkdhonmhnimkehmfdklgkgjieaeiiolc"
ORIGIN = f"chrome-extension://{EXTENSION_ID}/"
NAME = "com.yeopjari.codex"


def write_file(path, content, mode):
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, filename = tempfile.mkstemp(dir=path.parent)
    temp = Path(filename)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as f:
            f.write(content)
        temp.chmod(mode)
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def locations(user_data_dir):
    home = Path.home()
    if sys.platform == "win32":
        if user_data_dir:
            sys.exit("Windows에서는 Chrome 사용자 레지스트리에서 도우미를 찾아요.")
        app = Path(os.environ.get("LOCALAPPDATA") or home / "AppData/Local") / "Yeopjari"
        return app, app / f"{NAME}.json"
    if sys.platform == "darwin":
        support = home / "Library/Application Support"
        app = support / "Yeopjari"
        browser = support / "Google/Chrome"
    elif sys.platform.startswith("linux"):
        app = home / ".local/share/yeopjari"
        config = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
        browser = config / "google-chrome"
    else:
        sys.exit("이 도우미는 macOS, Windows, Linux에서 사용할 수 있어요.")
    if user_data_dir:
        browser = user_data_dir.expanduser().resolve()
    return app, browser / "NativeMessagingHosts" / f"{NAME}.json"


def check_launcher(entry):
    # The unsupported message is deliberately ten bytes long to exercise a 0x0A
    # length byte in the binary pipe. It never starts Codex or touches an account.
    request = b'{"op":"?"}'
    args = [str(entry), ORIGIN]
    if sys.platform == "win32":
        args.append("--parent-window=0")
    reply = subprocess.run(args, input=struct.pack("=I", len(request)) + request,
                           check=True, capture_output=True, timeout=15).stdout
    if (len(reply) < 4 or struct.unpack("=I", reply[:4])[0] != len(reply)-4
            or json.loads(reply[4:]).get("code") != "invalid"):
        raise RuntimeError("도우미 실행 파일의 Chrome 메시지 왕복 확인에 실패했어요.")


def register_windows(manifest_path):
    import winreg
    key = rf"Software\Google\Chrome\NativeMessagingHosts\{NAME}"
    # Chrome checks the 32-bit registry view first, including on 64-bit Windows.
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key, 0,
                            winreg.KEY_SET_VALUE | winreg.KEY_WOW64_32KEY) as handle:
        winreg.SetValueEx(handle, "", 0, winreg.REG_SZ, str(manifest_path))


def install():
    if sys.version_info < (3, 11):
        sys.exit("Python 3.11 이상에서 실행해 주세요.")
    parser = argparse.ArgumentParser(description="Google Chrome에 요기 도우미를 등록해요.")
    parser.add_argument("--user-data-dir", type=Path, help="macOS/Linux에서 명시적으로 사용할 Chrome 데이터 폴더")
    args = parser.parse_args()
    app, manifest_path = locations(args.user_data_dir)
    source = Path(__file__).resolve().with_name("host.py")
    installed = app / "host.py"
    write_file(installed, source.read_text(encoding="utf-8"), 0o600)
    if sys.platform == "win32":
        from windows_launcher import install_launcher
        entry = install_launcher(app, check_launcher)
    else:
        entry = app / "codex-host"
        write_file(entry, "#!/bin/sh\nexec " + shlex.quote(sys.executable) + " -I -B " +
                   shlex.quote(str(installed)) + ' "$@"\n', 0o700)
        check_launcher(entry)
    manifest = {"name": NAME, "description": "요기 ChatGPT 연결", "path": str(entry),
                "type": "stdio", "allowed_origins": [ORIGIN]}
    write_file(manifest_path, json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", 0o600)
    if sys.platform == "win32":
        register_windows(manifest_path)
    print("Google Chrome에 요기 도우미를 등록했어요.")

    import host
    try:
        binary = host.find_binary(app)
    except host.Problem:
        version = host.VERIFIED_CLI.split()[-1]
        print(f"구독 연결에 필요한 Codex {version}을 찾지 못했어요. Node.js와 npm이 있으면 아래 명령으로 요기 전용 폴더에 설치할 수 있어요.")
        package = f"@openai/codex@{version}"
        if sys.platform == "win32":
            print("PowerShell에서 실행하세요.")
            print(r"npm.cmd install --prefix (Join-Path $env:LOCALAPPDATA 'Yeopjari\runtime')"
                  f" --include=optional '{package}'")
        else:
            print(shlex.join(["npm", "install", "--prefix", str(app / "runtime"), "--include=optional", package]))
        print("설치한 뒤 요기 설정에서 ChatGPT 구독 연결을 눌러 주세요.")
        return
    write_file(app / "codex-path.txt", str(Path(binary).resolve()) + "\n", 0o600)
    print("요기 설정에서 ChatGPT 구독 연결을 눌러 주세요.")


if __name__ == "__main__":
    try:
        install()
    except (OSError, RuntimeError, subprocess.SubprocessError, ValueError) as exc:
        sys.exit(f"도우미 설치를 마치지 못했어요. {exc}")
