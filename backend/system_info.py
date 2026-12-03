import ctypes
import os
import platform
import shutil
import subprocess
import sys
from .storage import DATA


def open_data_directory():
    if not DATA.is_dir():
        raise FileNotFoundError(DATA)
    if os.name == 'nt':
        os.startfile(str(DATA))
    else:
        opener = '/usr/bin/open' if sys.platform == 'darwin' else 'xdg-open'
        subprocess.run([opener, str(DATA)], check=True, timeout=5)


def memory_gb():
    try:
        if os.name == 'nt':
            class Status(ctypes.Structure):
                _fields_ = [('length',ctypes.c_ulong),('load',ctypes.c_ulong)] + [(name,ctypes.c_ulonglong) for name in ('total','available','page','pageAvailable','virtual','virtualAvailable','extended')]
            status = Status()
            status.length = ctypes.sizeof(status)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return round(status.total/1024**3,1)
        elif sys.platform == 'darwin':
            return round(int(subprocess.check_output(['/usr/sbin/sysctl','-n','hw.memsize'],text=True))/1024**3,1)
    except (OSError,ValueError):
        pass
    return None


def info():
    from .files import configure_rar
    try:
        decoder = str(configure_rar())
    except Exception:
        decoder = ''
    memory = memory_gb()
    return dict(platform=sys.platform, system=platform.system(), version=platform.release(), architecture=platform.machine(),
        cpuThreads=os.cpu_count(), memoryGB=memory, freeDiskGB=round(shutil.disk_usage(DATA).free/1024**3,1),
        dataDir=str(DATA),
        localBackend='rapid' if sys.platform == 'darwin' else 'umi', rarAvailable=bool(decoder),
        credentialStore='macOS 钥匙串' if sys.platform == 'darwin' else 'Windows DPAPI 当前用户加密',
        recommendations={'offline':'建议 64 位四核 CPU、8GB 内存起步，16GB 更适合批量 PDF；无需独立显卡。Mac 使用 Apple M1 或更新芯片，macOS 13 或更新版本。',
                         'cloud':'识别运算在服务器完成；本机建议至少 4GB 内存，8GB 更流畅，仍需在本机解压与渲染 PDF。',
                         'storage':'建议预留至少 3GB 磁盘空间；大量票据和高分辨率 PDF 需要更多空间。'},
        memoryNote='内存低于离线建议的 8GB，可优先选择云端模式或分批导入。' if memory and memory < 8 else '以上是本软件的使用建议，并非官方保证的最低配置；速度取决于页数、分辨率与 CPU。')
