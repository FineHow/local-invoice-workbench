"""Portable Umi settings; no dependency on the build computer's state."""
import json
import re
from pathlib import Path


def prepare_runtime(exe, port=1224, clean=False):
    data = Path(exe).parent / 'UmiOCR-data'
    required = ('runtime/python.exe', 'qt_res/qml/Main.qml', 'plugins')
    if any(not (data / name).exists() for name in required):
        raise ValueError('随软件携带的 UmiOCR 文件不完整，请重新解压整个工作台文件夹（包含 runtime）')
    path = data / '.settings'
    text = path.read_text(encoding='utf-8-sig') if path.exists() and not clean else '[Global]\n'
    values = {'server.enable': 'true', 'server.host': '127.0.0.1', 'server.port': str(port),
              'window.startupInvisible': 'true', 'shortcut.desktop': 'false',
              'shortcut.startMenu': 'false', 'shortcut.startup': 'false'}
    if clean:
        values.update({'ocr.win7_x64_PaddleOCR-json.cpu_threads': '4',
                       'ocr.win7_x64_PaddleOCR-json.ram_max': '2048'})
    if not re.search(r'^\[Global\]\s*$', text, re.M):
        text = '[Global]\n' + text
    # Only replace keys in the Global section; preserve unrelated QSettings data.
    start = re.search(r'^\[Global\][^\n]*\n?', text, re.M).end()
    next_section = re.search(r'^\[', text[start:], re.M)
    end = start + next_section.start() if next_section else len(text)
    section = text[start:end]
    for key, value in values.items():
        pattern = rf'^{re.escape(key)}=.*$'
        if re.search(pattern, section, re.M):
            section = re.sub(pattern, f'{key}={value}', section, flags=re.M)
        else:
            section = section.rstrip('\n') + f'\n{key}={value}\n'
    updated = text[:start] + section + text[end:]
    if not path.exists() or path.read_text(encoding='utf-8-sig') != updated:
        path.write_text(updated, encoding='utf-8')
    pre = data / '.pre_settings'
    # Never ship the build machine's PID or graphics preference to a new PC.
    value = {'i18n': 'zh_CN', 'opengl': 'AA_UseSoftwareOpenGL', 'server_port': port,
             'last_pid': -1, 'last_ptime': -1}
    if pre.exists() and not clean:
        try:
            value.update(json.loads(pre.read_text(encoding='utf-8-sig')))
        except (ValueError, OSError):
            pass
    value.update(server_port=port, last_pid=-1, last_ptime=-1)
    pre.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
