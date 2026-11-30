#!/usr/bin/env python3
"""Read a Vercel CLI receipt and verify the exact deployment through the API."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys

PROJECT = 'prj_esbKgps4ubHyA5Ci2Q74TAgmRoSq'
TEAM = 'team_N9btItkOBsbs3vNjKbgk9vTz'
DEPLOYMENT_ID = re.compile(r'dpl_[A-Za-z0-9]+')
DEPLOYMENT_URL = re.compile(r'(?:https://)?(yogi-[a-z0-9]+-harryjaewon-8494s-projects\.vercel\.app)/?')


def deployment_locator(receipt):
    """CLI JSON envelopes differ between native/agent/CI modes; never trust them as proof."""
    ids, urls = set(), set()

    def walk(value, depth=0):
        if depth > 32:
            raise ValueError('Receipt nesting limit exceeded')
        if isinstance(value, dict):
            for child in value.values():
                walk(child, depth + 1)
        elif isinstance(value, list):
            for child in value:
                walk(child, depth + 1)
        elif isinstance(value, str):
            if DEPLOYMENT_ID.fullmatch(value):
                ids.add(value)
            match = DEPLOYMENT_URL.fullmatch(value)
            if match:
                urls.add(match.group(1))

    walk(receipt)
    if len(ids) > 1 or len(urls) > 1:
        raise ValueError('Ambiguous deployment receipt')
    if ids:
        return next(iter(ids))
    if urls:
        return next(iter(urls))
    raise ValueError('No valid deployment identifier in CLI receipt')


def verify_deployment(deployment, commit):
    if not isinstance(commit, str) or not re.fullmatch(r'[a-f0-9]{40}', commit):
        raise ValueError('Invalid expected Git commit')
    if (deployment.get('projectId') != PROJECT
            or deployment.get('target') != 'production'
            or deployment.get('readyState') != 'READY'
            or deployment.get('meta', {}).get('githubCommitSha') != commit):
        raise ValueError('Deployment project, environment, status or commit does not match')
    url = deployment.get('url', '')
    if not DEPLOYMENT_URL.fullmatch(url):
        raise ValueError('Unexpected deployment URL')
    ident = deployment.get('id', '')
    if not DEPLOYMENT_ID.fullmatch(ident):
        raise ValueError('Invalid deployment ID')
    return {'id': ident, 'url': 'https://' + url.removeprefix('https://').rstrip('/'), 'commit': commit}


def main():
    if len(sys.argv) != 2:
        raise ValueError('Provide the CLI receipt file')
    raw = Path(sys.argv[1]).read_bytes()
    if len(raw) > 1024 * 1024:
        raise ValueError('CLI receipt exceeds size limit')
    locator = deployment_locator(json.loads(raw))
    if os.environ.get('VERCEL_ORG_ID') != TEAM or os.environ.get('VERCEL_PROJECT_ID') != PROJECT:
        raise ValueError('Incorrect deployment destination')
    token = os.environ.get('VERCEL_TOKEN')
    if not token:
        raise ValueError('Missing deployment credential')
    # This is a fixed Vercel API route, not an HTTP request to a receipt-supplied host.
    result = subprocess.run(
        ['vercel', 'api', '/v13/deployments/' + locator, '--scope', TEAM, '--token', token],
        capture_output=True, text=True, timeout=60,
    )
    if result.returncode:
        raise ValueError('Vercel API deployment verification failed')
    verified = verify_deployment(json.loads(result.stdout), os.environ['GITHUB_SHA'])
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as summary:
        summary.write('## Verified production website deployment\n\n')
        summary.write(f'- Commit: `{verified["commit"]}`\n')
        summary.write(f'- Deployment: {verified["url"]}\n')
        summary.write('- Vercel API confirms the Yogi project, Production environment and READY status.\n')
        summary.write('- Website root: `landing`. Chrome extension and Supabase publishing are separate.\n')
    print('Verified READY production deployment for commit ' + verified['commit'])


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.TimeoutExpired) as error:
        # Do not print raw receipts, API bodies, command arguments, or credentials.
        print('Deployment verification failed: ' + type(error).__name__, file=sys.stderr)
        sys.exit(1)
