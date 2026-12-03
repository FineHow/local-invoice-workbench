"""Local storage. Invoice bytes and credentials never go into browser localStorage."""
import base64
import ctypes
import json
import os
import sqlite3
import sys
import threading
import hashlib
import logging
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(sys.executable).parent if getattr(sys, 'frozen', False) else Path(__file__).resolve().parents[1]
RESOURCES = Path(getattr(sys, '_MEIPASS', ROOT))
DEFAULT_DATA = (Path.home() / 'Library/Application Support/SmartInvoiceWorkbench' if sys.platform == 'darwin'
                else ROOT / 'data')
DATA = Path(os.environ.get('INVOICE_DATA_DIR', DEFAULT_DATA)).resolve()
try:
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / 'images').mkdir(exist_ok=True)
    (DATA / 'jobs').mkdir(exist_ok=True)
except PermissionError as exc:
    raise PermissionError(f'无法写入台账目录 {DATA}。请将整个软件文件夹解压或移动到可写入的位置。') from exc
LOCK = threading.RLock()


def connection():
    db = sqlite3.connect(DATA / 'workbench.sqlite3', timeout=30)
    db.execute('PRAGMA journal_mode=WAL')
    return db


with connection() as db:
    db.execute('CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
    db.execute('CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, body TEXT NOT NULL)')


def put(table, body):
    assert table in ('records', 'jobs')
    with LOCK, connection() as db:
        db.execute(f'INSERT OR REPLACE INTO {table} VALUES (?, ?)', (body['id'], json.dumps(body, ensure_ascii=False)))


def all_rows(table):
    assert table in ('records', 'jobs')
    with connection() as db:
        return [json.loads(row[0]) for row in db.execute(f'SELECT body FROM {table} ORDER BY rowid DESC')]


def get(table, item_id):
    assert table in ('records', 'jobs')
    with connection() as db:
        row = db.execute(f'SELECT body FROM {table} WHERE id=?', (item_id,)).fetchone()
    return json.loads(row[0]) if row else None


def delete_records(ids):
    with LOCK, connection() as db:
        for item_id in ids:
            db.execute('DELETE FROM records WHERE id=?', (item_id,))
            (DATA / 'images' / f'{item_id}.png').unlink(missing_ok=True)


DEFAULTS = {
    'localBackend': 'rapid' if sys.platform == 'darwin' else 'umi',
    'localUrl': 'http://127.0.0.1:1224', 'localExe': '', 'autoStart': True,
    'cloudProvider': 'umi', 'umiUrl': '', 'umiProtocol': 'direct',
    'textinUrl': 'https://api.textin.com/api/v1/xparse/parse/sync',
    'textinAppId': '', 'textinSecret': '', 'umiToken': '',
}
SECRET_KEYS = ('textinSecret', 'umiToken')


def umi_base_url(url):
    """Normalize a server base or a complete native UmiOCR endpoint."""
    if not isinstance(url, str):
        raise ValueError('UmiOCR 地址必须是有效的 HTTP/HTTPS 地址')
    if not url:
        return ''
    parsed = urlsplit(url)
    if (parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username is not None
            or parsed.query or parsed.fragment or parsed.port == 0):
        raise ValueError('UmiOCR 地址必须是有效的 HTTP/HTTPS 地址，且不能包含凭据、查询参数或锚点')
    path = parsed.path.rstrip('/')
    if 'api' in path.lower().split('/') and not path.endswith('/api/ocr'):
        raise ValueError('请填写 UmiOCR 服务基址或以 /api/ocr 结尾的完整地址')
    return parsed._replace(path=path.removesuffix('/api/ocr')).geturl()


def invalid_umi_config(value):
    if value.get('umiProtocol', 'direct') != 'direct':
        return True
    try:
        umi_base_url(value.get('umiUrl', ''))
    except ValueError:
        return True
    return False


def protect(value, decrypt=False, key='textinSecret'):
    if not value:
        return ''
    if sys.platform == 'darwin':
        from keyring.backends.macOS import Keyring
        vault = Keyring()
        service = 'SmartInvoiceWorkbench.' + hashlib.sha256(str(DATA.resolve()).encode()).hexdigest()[:16]
        if decrypt:
            if value != 'keychain:' + key:
                raise ValueError('此凭据不是当前 Mac 的钥匙串凭据，请重新填写并保存')
            password = vault.get_password(service, key)
            if password is None:
                raise ValueError('钥匙串中未找到凭据，请重新填写并保存')
            return password
        vault.set_password(service, key, value)
        return 'keychain:' + key
    if os.name != 'nt':
        raise ValueError('凭据保存目前支持 Windows DPAPI 和 macOS 钥匙串')

    class Blob(ctypes.Structure):
        _fields_ = [('size', ctypes.c_ulong), ('data', ctypes.POINTER(ctypes.c_char))]

    raw = base64.b64decode(value) if decrypt else value.encode('utf-8')
    buf = ctypes.create_string_buffer(raw)
    source = Blob(len(raw), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    dest = Blob()
    fn = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(dest)):
        raise ValueError('Windows 凭据加解密失败，请重新保存密钥')
    try:
        result = ctypes.string_at(dest.data, dest.size)
        return result.decode('utf-8') if decrypt else base64.b64encode(result).decode('ascii')
    finally:
        ctypes.windll.kernel32.LocalFree(dest.data)


def settings(public=False):
    result = dict(DEFAULTS)
    path = DATA / 'settings.json'
    if path.exists():
        saved = json.loads(path.read_text(encoding='utf-8'))
        result.update({k: v for k, v in saved.items() if k in DEFAULTS})
        if invalid_umi_config(saved):
            result.update(umiProtocol='direct', umiUrl='', umiToken='')
            result.setdefault('settingsWarnings', []).append('已清除无效的 UmiOCR 云端配置。请重新填写服务器地址。')
        for key in SECRET_KEYS:
            try:
                result[key] = protect(result[key], decrypt=True, key=key)
            except (ValueError, OSError):
                # A copied DPAPI/keychain credential must not block local OCR or
                # editing unrelated settings on the new computer.
                logging.getLogger(__name__).warning('Cannot decrypt saved credential: %s', key)
                result[key] = ''
                result.setdefault('settingsWarnings', []).append('旧电脑的云端密钥无法在本机读取，请重新填写云端密钥；本地识别仍可使用。')
    if public:
        for key in SECRET_KEYS:
            result[key + 'Set'] = bool(result.pop(key))
    return result


def save_settings(patch):
    with LOCK:
        value = settings()
        value.pop('settingsWarnings', None)
        value.update({k: v for k, v in patch.items() if k in DEFAULTS and v is not None})
        saved_path = DATA / 'settings.json'
        saved = json.loads(saved_path.read_text(encoding='utf-8')) if saved_path.exists() else {}
        # Preserve ciphertext even if it belongs to a different computer. Null
        # means preserve; an empty string explicitly clears the credential.
        invalid_umi = invalid_umi_config(saved)
        for key in SECRET_KEYS:
            previous = '' if key == 'umiToken' and invalid_umi else saved.get(key, '')
            value[key] = protect(patch[key], key=key) if patch.get(key) is not None else previous
        temp = DATA / 'settings.tmp'
        temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
        temp.replace(DATA / 'settings.json')
    return settings(public=True)
