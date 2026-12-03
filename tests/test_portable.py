import json
import time
import types
from pathlib import Path

import httpx
import pytest

from backend import providers, storage, engine_process
from backend.umi_runtime import prepare_runtime


def fake_runtime(root):
    exe = root / 'runtime/Umi-OCR/Umi-OCR.exe'
    exe.parent.mkdir(parents=True)
    exe.touch()
    data = exe.parent / 'UmiOCR-data'
    for name in ('runtime/python.exe', 'qt_res/qml/Main.qml', 'plugins/engine/model.onnx'):
        path = data / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch()
    return exe, data


def test_moved_folder_ignores_missing_old_exe_and_uses_bundled_runtime(monkeypatch, tmp_path):
    exe, _ = fake_runtime(tmp_path / '新电脑 中文路径')
    monkeypatch.setattr(providers, 'ROOT', exe.parents[2])
    monkeypatch.setattr(providers, 'RESOURCES', tmp_path / '_internal')
    monkeypatch.setattr(providers, 'sys', types.SimpleNamespace(frozen=True))
    assert providers.find_exe({'localExe': 'Z:/old-pc/Umi-OCR.exe'}) == exe
    exe.unlink()
    # A frozen release must not accidentally use an engine in a developer's parent folder.
    with pytest.raises(ValueError, match='整个工作台文件夹'):
        providers.find_exe({'localExe': ''})


def test_portable_preparation_creates_missing_settings_and_resets_machine_state(tmp_path):
    exe, data = fake_runtime(tmp_path)
    (data / '.pre_settings').write_text(json.dumps({'last_pid': 123, 'opengl': 'AA_UseOpenGLES'}))
    prepare_runtime(exe, clean=True)
    text = (data / '.settings').read_text(encoding='utf-8')
    assert 'server.enable=true' in text and 'server.host=127.0.0.1' in text
    assert 'server.port=1224' in text and 'window.startupInvisible=true' in text
    pre = json.loads((data / '.pre_settings').read_text())
    assert pre['last_pid'] == -1 and pre['opengl'] == 'AA_UseSoftwareOpenGL'
    # Runtime repair inserts missing keys and preserves other QSettings sections.
    (data / '.settings').write_text('[Global]\nserver.enable=false\n[Other]\nkeep=yes\n')
    prepare_runtime(exe, port=15555)
    text = (data / '.settings').read_text()
    assert 'server.enable=true' in text and 'server.port=15555' in text and '[Other]\nkeep=yes' in text
    assert json.loads((data / '.pre_settings').read_text())['server_port'] == 15555


def test_incomplete_engine_is_reported_before_start(tmp_path):
    with pytest.raises(ValueError, match='文件不完整'):
        prepare_runtime(tmp_path / 'Umi-OCR.exe')


def mock_client(monkeypatch, handler):
    real = httpx.Client
    monkeypatch.setattr(providers.httpx, 'Client', lambda **kw: real(transport=httpx.MockTransport(handler), **kw))


def test_local_cold_start_prepares_bundled_engine_and_tracks_real_process(monkeypatch, tmp_path):
    exe, data = fake_runtime(tmp_path)
    monkeypatch.setattr(providers, 'ROOT', tmp_path)
    monkeypatch.setattr(providers, 'RESOURCES', tmp_path)
    monkeypatch.setattr(providers, 'OWNED_PROCESS', None)
    calls = []
    def handler(req):
        if not calls:
            raise httpx.ConnectError('offline', request=req)
        return httpx.Response(200, json={'data.format': {}, 'tbpu.parser': {}})
    mock_client(monkeypatch, handler)
    def start(path, log):
        calls.append(path)
        assert 'server.port=15555' in (data / '.settings').read_text()
        return types.SimpleNamespace(poll=lambda: None)
    monkeypatch.setattr(providers, 'start_engine', start)
    config = dict(storage.DEFAULTS, localUrl='http://127.0.0.1:15555', localExe='Z:/missing/Umi-OCR.exe')
    assert providers.ensure_local(config) == config['localUrl']
    assert calls == [exe]


@pytest.mark.parametrize('error', [httpx.ConnectError, httpx.ConnectTimeout])
def test_engine_crash_returns_prompt_error_instead_of_polling_for_minutes(monkeypatch, error):
    mock_client(monkeypatch, lambda req: (_ for _ in ()).throw(error('offline', request=req)))
    monkeypatch.setattr(providers, 'find_exe', lambda _: Path('external/Umi-OCR.exe'))
    monkeypatch.setattr(providers, 'OWNED_PROCESS', None)
    monkeypatch.setattr(providers, 'start_engine', lambda *args: types.SimpleNamespace(poll=lambda: -1073741515))
    start = time.monotonic()
    with pytest.raises(ValueError, match='启动后退出'):
        providers.ensure_local(storage.DEFAULTS)
    assert time.monotonic() - start < 2


def test_alive_but_unready_engine_has_bounded_startup(monkeypatch):
    mock_client(monkeypatch, lambda req: (_ for _ in ()).throw(httpx.ConnectError('offline', request=req)))
    monkeypatch.setattr(providers, 'OWNED_PROCESS', types.SimpleNamespace(poll=lambda: None))
    monkeypatch.setattr(providers, 'find_exe', lambda _: Path('external/Umi-OCR.exe'))
    monkeypatch.setattr(providers, 'START_TIMEOUT', .01)
    start = time.monotonic()
    with pytest.raises(ValueError, match='启动超过'):
        providers.ensure_local(storage.DEFAULTS)
    assert time.monotonic() - start < 2


def test_wrong_service_does_not_trigger_duplicate_engine_start(monkeypatch):
    mock_client(monkeypatch, lambda req: httpx.Response(200, json={'hello': 'other service'}))
    monkeypatch.setattr(providers, 'start_engine', lambda *args: pytest.fail('Should not start on an occupied port'))
    with pytest.raises(ValueError, match='端口已被其他服务占用'):
        providers.ensure_local(storage.DEFAULTS)


def test_engine_child_does_not_inherit_frozen_dlls_or_python_env(monkeypatch, tmp_path):
    bundle = tmp_path / '_internal'
    monkeypatch.setattr(engine_process, 'sys', types.SimpleNamespace(frozen=True, _MEIPASS=str(bundle)))
    monkeypatch.setenv('PATH', str(bundle) + engine_process.os.pathsep + str(tmp_path / 'system'))
    for key in ('PYTHONHOME', 'PYTHONPATH', 'QT_PLUGIN_PATH', '_PYI_APPLICATION_HOME_DIR'):
        monkeypatch.setenv(key, 'build-machine')
    env = engine_process.engine_environment()
    assert env['PATH'] == str(tmp_path / 'system')
    assert not any(key in env for key in ('PYTHONHOME', 'PYTHONPATH', 'QT_PLUGIN_PATH', '_PYI_APPLICATION_HOME_DIR'))
    dll_calls = []
    class Kernel:
        def GetDllDirectoryW(self, size, buffer): buffer.value = str(bundle)
        def SetDllDirectoryW(self, value): dll_calls.append(value); return True
    monkeypatch.setattr(engine_process.ctypes, 'windll', types.SimpleNamespace(kernel32=Kernel()), raising=False)
    def popen(args, **kw):
        assert dll_calls == [None]
        assert args[1:] == ['--force', '--hide']
        assert 'PYTHONHOME' not in kw['env']
        raise OSError('simulated failure')
    monkeypatch.setattr(engine_process.subprocess, 'Popen', popen)
    with pytest.raises(OSError, match='simulated failure'):
        engine_process.start_engine(tmp_path / 'Umi-OCR.exe', tmp_path / 'startup.log')
    assert dll_calls == [None, str(bundle)]


def test_foreign_computer_secret_does_not_break_local_settings_save(monkeypatch, tmp_path):
    monkeypatch.setattr(storage, 'DATA', tmp_path)
    (tmp_path / 'settings.json').write_text(json.dumps({'textinSecret': 'old-cipher', 'localExe': 'Z:/old.exe'}))
    def protect(value, decrypt=False, key=None):
        if decrypt and value:
            raise ValueError('not this user')
        return '' if not value else 'new-cipher'
    monkeypatch.setattr(storage, 'protect', protect)
    public = storage.settings(public=True)
    assert not public['textinSecretSet'] and public['settingsWarnings']
    public = storage.save_settings({'localExe': '', 'textinSecret': None})
    assert public['localExe'] == ''
    assert json.loads((tmp_path / 'settings.json').read_text())['textinSecret'] == 'old-cipher'
    storage.save_settings({'textinSecret': ''})
    assert not storage.settings(public=True).get('settingsWarnings')
