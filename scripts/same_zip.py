#!/usr/bin/env python3
"""Exit 0 when two ZIPs hold the same files, whatever their compression."""
import sys
from zipfile import BadZipFile, ZipFile


def contents(path):
    with ZipFile(path) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


try:
    sys.exit(0 if contents(sys.argv[1]) == contents(sys.argv[2]) else 1)
except (BadZipFile, OSError):
    sys.exit(1)
