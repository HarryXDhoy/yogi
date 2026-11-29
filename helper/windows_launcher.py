"""Make Chrome's Windows console executable using the local CPython distribution."""
import base64
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import venv
import zipfile


def build_wheel(directory):
    # A console_scripts entry point lets pip generate its interpreter-matched PE
    # launcher, including on Windows ARM64. The wheel has no dependencies.
    package = 'yogi_launcher'
    info = f'{package}-1.dist-info'
    wheel = directory / f'{package}-1-py3-none-any.whl'
    files = {
        f'{package}.py': (
            'from pathlib import Path\n'
            'import runpy\n'
            'import sys\n\n'
            'def main():\n'
            '    runpy.run_path(str(Path(sys.prefix).parent / "host.py"), run_name="__main__")\n'
        ),
        f'{info}/METADATA': 'Metadata-Version: 2.1\nName: yogi-launcher\nVersion: 1\n',
        f'{info}/WHEEL': 'Wheel-Version: 1.0\nGenerator: yogi\nRoot-Is-Purelib: true\nTag: py3-none-any\n',
        f'{info}/entry_points.txt': '[console_scripts]\nyogi-native-host = yogi_launcher:main\n',
    }
    records = []
    with zipfile.ZipFile(wheel, 'w') as archive:
        for name, text in files.items():
            data = text.encode('utf-8')
            digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b'=').decode('ascii')
            archive.writestr(name, data)
            records.append(f'{name},sha256={digest},{len(data)}\n')
        records.append(f'{info}/RECORD,,\n')
        archive.writestr(f'{info}/RECORD', ''.join(records))
    return wheel


def install_launcher(app, check_launcher):
    # Keeping the wheel launcher and its interpreter together avoids dependence
    # on PATH or command-shell quoting when Chrome launches the helper.
    runtime = app / f'python-host-{sys.version_info.major}.{sys.version_info.minor}'
    python = runtime / 'Scripts/python.exe'
    entry = runtime / 'Scripts/yogi-native-host.exe'
    if python.is_file() and entry.is_file():
        try:
            check_launcher(entry)
            return entry
        except (OSError, RuntimeError, ValueError, subprocess.SubprocessError):
            pass
    venv.EnvBuilder(with_pip=True).create(runtime)
    with tempfile.TemporaryDirectory(prefix='yogi-launcher-') as build_dir:
        wheel = build_wheel(Path(build_dir))
        subprocess.run([python, '-I', '-m', 'pip', '--isolated', '--disable-pip-version-check',
                        'install', '--no-cache-dir', '--no-index', '--no-deps', '--force-reinstall',
                        '--quiet', str(wheel)], check=True)
    if not entry.is_file():
        raise RuntimeError('Windows 실행 파일을 만들지 못했어요.')
    check_launcher(entry)
    return entry
