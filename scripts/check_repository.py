"""Check prospective or staged source without printing credential values."""
import argparse
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_IMAGES = {
    'frontend/public/workbench-logo.png': b'\x89PNG\r\n\x1a\n',
    'frontend/public/studio-logo.png': b'\x89PNG\r\n\x1a\n',
    'frontend/public/wechat.jpg': b'\xff\xd8\xff',
    'docs/screenshots/batch-ledger.png': b'\x89PNG\r\n\x1a\n',
    'docs/screenshots/invoice-review.png': b'\x89PNG\r\n\x1a\n',
    'docs/screenshots/export-options.png': b'\x89PNG\r\n\x1a\n',
}
SOURCE_DIRS = {'backend', 'frontend', 'scripts', 'tests', 'docs', 'licenses', '.githooks', '.github'}
ROOT_FILES = {'.gitignore', '.gitattributes', 'README.md', 'REPOSITORY.md',
              'THIRD_PARTY_NOTICES.md', '电脑配置与Mac说明.md', '启动工作台.cmd',
              'launcher.py', 'pytest.ini', 'requirements.txt', 'requirements-dev.txt',
              'requirements-lock.txt', 'requirements-macos.txt', 'requirements-macos-lock.json'}
TEXT_SUFFIXES = {'.py', '.tsx', '.ts', '.js', '.jsx', '.json', '.md', '.txt',
                 '.css', '.html', '.ps1', '.cmd', '.sh', '.yml', '.yaml', '.ini'}
BLOCKED_DIRS = {'node_modules', 'dist', 'build', 'release', 'runtime', '__pycache__',
                'test-output', '.venv', '.rapid-test', '.git', 'data', 'uploads',
                'exports', 'images', 'jobs', 'webview', '示例发票', 'build-assets', 'wheelhouse'}
PATTERNS = [
    ('cloud access key ID', re.compile(r'\b(?:LTAI[A-Za-z0-9]{12,32}|AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16})\b')),
    ('private key', re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----')),
    ('embedded credential', re.compile(
        r'''(?i)["']?(?:oss[_-]?(?:access[_-]?key(?:[_-]?(?:id|secret))?|secret|bucket|endpoint|imgurl)|access[_-]?key[_-]?secret|secret[_-]?code|textinSecret|umiToken)["']?\s*[:=]\s*["'][A-Za-z0-9/+_.=-]{20,}["']''')),
    ('credential in URL', re.compile(r'https?://[^\s/"\'<>:]+:[^\s/"\'<>@]+@')),
    ('signed object URL', re.compile(r'(?i)[?&](?:OSSAccessKeyId|x-oss-signature|x-amz-signature)=')),
]


def git(*args, root=ROOT):
    return subprocess.check_output(['git', '-C', str(root), *args])


def candidates(staged=False, root=ROOT):
    # Refuse parent/sibling repositories: the source boundary must be explicit.
    top = Path(git('rev-parse', '--show-toplevel', root=root).decode().strip()).resolve()
    if top != root.resolve():
        raise ValueError('Initialize Git inside smart-invoice-workbench, not its parent directory.')
    args = ('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z') if staged else (
        'ls-files', '--cached', '--others', '--exclude-standard', '-z')
    return sorted(set(p.decode('utf-8') for p in git(*args, root=root).split(b'\0') if p))


def inspect_source(name, body):
    path = PurePosixPath(name)
    if (path.is_absolute() or '..' in path.parts or any(p in BLOCKED_DIRS for p in path.parts)
            or path.name.startswith(('.env', 'settings.json.')) or path.name in {'settings.json', 'settings.tmp'}):
        return ['private or generated file']
    if len(path.parts) == 1:
        if name not in ROOT_FILES:
            return ['unexpected root file; review source allowlist']
    elif path.parts[0] not in SOURCE_DIRS:
        return ['directory outside product source']
    if name in PUBLIC_IMAGES:
        if len(body) > 2_000_000 or not body.startswith(PUBLIC_IMAGES[name]):
            return ['invalid or oversized public image']
        return []
    if path.suffix not in TEXT_SUFFIXES and path.name not in {'pre-commit', '.gitignore', '.gitattributes'}:
        return ['binary or unsupported source format']
    if len(body) > 2_000_000 or b'\0' in body:
        return ['binary or oversized source']
    try:
        content = body.decode('utf-8-sig')
    except UnicodeDecodeError:
        return ['source must be UTF-8']
    return [label for label, pattern in PATTERNS if pattern.search(content)]


def check(staged=False, root=ROOT):
    files = candidates(staged, root)
    failures = []
    for name in files:
        # Scan the actual staged blob, so a clean working copy cannot hide a secret in the index.
        if staged:
            mode = git('ls-files', '--stage', '--', name, root=root).split(maxsplit=1)[0]
            if mode != b'100644' and mode != b'100755':
                failures.append((name, ['symlink or submodule is not product source']))
                continue
            body = git('show', ':' + name, root=root)
        else:
            target = root / name
            if target.is_symlink():
                failures.append((name, ['symlink is not product source']))
                continue
            body = target.read_bytes()
        reasons = inspect_source(name, body)
        if reasons:
            failures.append((name, reasons))
    for name, reasons in failures:
        print(f'BLOCKED {name}: {", ".join(reasons)}')
    print(f'Checked {len(files)} source files; {len(failures)} blocked. Credential values are never printed.')
    return not failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--staged', action='store_true')
    args = parser.parse_args()
    try:
        sys.exit(0 if check(args.staged) else 1)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        print(f'Repository check could not complete: {type(exc).__name__}')
        sys.exit(1)
