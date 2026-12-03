import importlib.util
from pathlib import Path
import subprocess

spec = importlib.util.spec_from_file_location('repository_guard', Path(__file__).resolve().parents[1] / 'scripts/check_repository.py')
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)


def test_secret_patterns_and_private_files_are_blocked():
    assert guard.inspect_source('backend/config.py', ('value = "' + 'LTAI' + 'a' * 20 + '"').encode())
    assert guard.inspect_source('backend/config.py', ('OSS_accessKeySecret = "' + 'a' * 30 + '"').encode())
    for name in ('.env.production', 'runtime/secret.py', 'backend/settings.json',
                 'backend/settings.json.backup', 'frontend/dist/index.html', 'external/app.py'):
        assert guard.inspect_source(name, b'{}'), name
    assert not guard.inspect_source('backend/config.py', b"umiToken = ''\n")


def test_staged_secret_is_detected_even_when_worktree_is_clean(tmp_path):
    def git(*args):
        subprocess.run(['git', '-C', str(tmp_path), *args], check=True, capture_output=True)
    git('init', '-q')
    (tmp_path / 'backend').mkdir()
    target = tmp_path / 'backend/config.py'
    target.write_text('value = "' + 'LTAI' + 'a' * 20 + '"', encoding='utf-8')
    git('add', '.')
    target.write_text('value = ""', encoding='utf-8')
    assert guard.check(root=tmp_path)
    assert not guard.check(staged=True, root=tmp_path)


def test_only_named_public_images_are_allowed():
    for path in ('frontend/public/workbench-logo.png', 'frontend/public/studio-logo.png', 'frontend/public/wechat.jpg'):
        body = (guard.ROOT / path).read_bytes()
        assert not guard.inspect_source(path, body)
        assert guard.inspect_source(path, b'not an image')
        assert guard.inspect_source('frontend/public/invoice' + Path(path).suffix, body)
