"""Launch a separate OCR runtime without inheriting the frozen app's DLLs."""
import ctypes
import os
import subprocess
import sys
import threading
from pathlib import Path

DLL_LOCK = threading.Lock()


def engine_environment():
    env = dict(os.environ)
    for key in list(env):
        if key.startswith('_PYI_') or key in ('PYTHONHOME', 'PYTHONPATH', 'QT_PLUGIN_PATH',
                                             'QT_QPA_PLATFORM_PLUGIN_PATH', 'QML2_IMPORT_PATH'):
            env.pop(key, None)
    if getattr(sys, 'frozen', False):
        bundle = Path(sys._MEIPASS).resolve()
        env['PATH'] = os.pathsep.join(part for part in env.get('PATH', '').split(os.pathsep)
                                     if part and not Path(part).resolve().is_relative_to(bundle))
    return env


def start_engine(exe, log_path):
    # SetDllDirectory is inherited on Windows. In particular, python3.dll in
    # PyInstaller's _internal directory must not be loaded by Umi's Python 3.8.
    with DLL_LOCK, open(log_path, 'ab', buffering=0) as output:
        kernel = ctypes.windll.kernel32 if os.name == 'nt' and getattr(sys, 'frozen', False) else None
        if kernel:
            previous = ctypes.create_unicode_buffer(32768)
            kernel.GetDllDirectoryW(len(previous), previous)
            if not kernel.SetDllDirectoryW(None):
                raise OSError('无法初始化本地引擎的独立运行环境')
        try:
            return subprocess.Popen([str(exe), '--force', '--hide'], cwd=exe.parent,
                env=engine_environment(), creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0,
                stdout=output, stderr=output)
        finally:
            if kernel:
                kernel.SetDllDirectoryW(previous.value or None)
