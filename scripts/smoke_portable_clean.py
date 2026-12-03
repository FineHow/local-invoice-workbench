"""Cold-start the relocated EXE without developer tools or an existing Umi.

Creates a separate package copy and Windows data profile, using fresh ports.
Never stops the user's workbench or their already-running OCR engine.
"""
import argparse
import io
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time

import httpx
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]


def unused_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--package', type=Path, default=ROOT / 'release/windows-portable-fix/SmartInvoiceWorkbench')
    parser.add_argument('--keep-server', action='store_true', help='Keep test server running for browser QA')
    args = parser.parse_args()
    parent = ROOT / 'test-output'
    parent.mkdir(exist_ok=True)
    base = Path(tempfile.mkdtemp(prefix='换电脑 中文路径 ', dir=parent))
    moved = base / '搬迁的软件 票据工作台'
    shutil.copytree(args.package, moved)
    # Tests missing/disabled settings repair as well as first-launch state.
    engine = moved / 'runtime/Umi-OCR/Umi-OCR.exe'
    engine_data = engine.parent / 'UmiOCR-data'
    (engine_data / '.settings').write_text('[Global]\nserver.enable=false\n', encoding='utf-8')
    (engine_data / '.pre_settings').unlink(missing_ok=True)
    profile = base / '全新用户/Local'
    profile.mkdir(parents=True)
    data = moved / 'data'
    assert not data.exists(), 'Portable release must not ship with a data directory'
    web_port, ocr_port = unused_port(), unused_port()
    while web_port == ocr_port:
        ocr_port = unused_port()
    url = f'http://127.0.0.1:{web_port}'
    ocr_url = f'http://127.0.0.1:{ocr_port}'
    # No Python/Node/dev binaries on PATH; simulate inherited conflicting variables.
    env = {**os.environ, 'LOCALAPPDATA': str(profile),
           'PATH': str(Path(os.environ['SystemRoot']) / 'System32'),
           'PYTHONHOME': 'Z:/missing-old-python', 'PYTHONPATH': 'Z:/missing-old-site-packages',
           'QT_PLUGIN_PATH': 'Z:/missing-old-qt'}
    env.pop('INVOICE_DATA_DIR', None)
    process = None
    keep = False
    def start():
        p = subprocess.Popen([str(moved / 'SmartInvoiceWorkbench.exe'), '--server', '--port', str(web_port)],
            cwd=base, env=env, creationflags=subprocess.CREATE_NO_WINDOW)
        deadline = time.monotonic() + 20
        with httpx.Client(base_url=url, timeout=1, trust_env=False) as c:
            while time.monotonic() < deadline:
                try:
                    if c.get('/api/health').status_code == 200:
                        return p
                except httpx.RequestError:
                    pass
                if p.poll() is not None:
                    raise RuntimeError(f'Workbench exited: {p.returncode}')
                time.sleep(.1)
        p.terminate(); p.wait(timeout=5)
        raise RuntimeError('Workbench startup timed out')

    def stop_engine():
        # This port belongs only to the engine launched from the test copy.
        if (engine_data / '.pre_settings').exists():
            try:
                with httpx.Client(timeout=5, trust_env=False) as c:
                    c.post(ocr_url + '/argv', json=['--quit'])
            except httpx.RequestError:
                pass
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            try:
                with socket.create_connection(('127.0.0.1', ocr_port), timeout=.2):
                    time.sleep(.1)
            except OSError:
                return
        raise RuntimeError('Test engine did not stop')

    try:
        process = start()
        with httpx.Client(base_url=url, timeout=55, trust_env=False) as c:
            health = c.get('/api/health').json()
            assert Path(health['dataDir']) == data, health
            assert Path(c.get('/api/system').json()['dataDir']) == data
            assert c.post('/api/system/open-data-directory').status_code == 415
            assert c.get('/api/records').json() == []
            assert c.get('/api/jobs').json() == []
            assert not (profile / 'SmartInvoiceWorkbench').exists(), 'Windows profile must not receive workbench data'
            assert c.get('/api/settings').json()['localExe'] == ''
            saved = c.put('/api/settings', json={'localUrl': ocr_url,
                'localExe': 'Z:/old-computer/Umi-OCR.exe', 'autoStart': True})
            saved.raise_for_status()
            assert (data / 'settings.json').is_file()
            started = time.monotonic()
            checked = c.post('/api/settings/check', json={'engine': 'local'})
            assert checked.is_success, checked.text
            checked.raise_for_status()
            cold_seconds = round(time.monotonic() - started, 2)
            pre = json.loads((engine_data / '.pre_settings').read_text(encoding='utf-8'))
            assert pre['server_port'] == ocr_port and pre['last_pid'] > 0, pre
            sample = next((ROOT.parent / '示例发票').glob('*.pdf'))
            response = c.post('/api/jobs', data={'engine': 'local'},
                files={'files': (sample.name, sample.read_bytes(), 'application/pdf')})
            response.raise_for_status()
            job_id = response.json()['id']
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                job = c.get('/api/jobs/' + job_id).json()
                if job['status'] not in ('queued', 'running'):
                    break
                time.sleep(.2)
            assert (job['success'], job['failed']) == (1, 0), job
            records = c.get('/api/records').json()
            row = next(r for r in records if r['id'] in job['recordIds'])
            assert row['invoiceNumber'].isdigit() and row['totalAmount'] != 0
            export = c.post('/api/export', json={'ids': job['recordIds'], 'format': 'xlsx', 'columns': ['invoiceNumber','totalAmount']})
            export.raise_for_status()
            book = load_workbook(io.BytesIO(export.content))
            assert book.active['A2'].value == row['invoiceNumber'] and book.active['B2'].value == row['totalAmount']
            (base / 'export.xlsx').write_bytes(export.content)
        process.terminate(); process.wait(timeout=10)
        stop_engine()
        process = start()
        with httpx.Client(base_url=url, timeout=55, trust_env=False) as c:
            assert c.get('/api/settings').json()['localUrl'] == ocr_url
            assert any(r['id'] == row['id'] for r in c.get('/api/records').json())
            # OCR must cold-start again after workbench/engine restart.
            c.post('/api/settings/check', json={'engine': 'local'}).raise_for_status()
            if not args.keep_server:
                stop_engine()
                hidden = engine.with_suffix('.exe-test-disabled')
                engine.rename(hidden)
                try:
                    failure = c.post('/api/settings/check', json={'engine': 'local'})
                    assert failure.status_code == 400 and '整个工作台文件夹' in failure.json()['detail'], failure.text
                    assert c.put('/api/settings', json={'localExe': ''}).status_code == 200
                finally:
                    hidden.rename(engine)
        report = {'passed': True, 'movedPackage': str(moved), 'dataDir': str(data),
                  'url': url, 'processId': process.pid, 'coldStartSeconds': cold_seconds,
                  'realInvoiceRecognition': True, 'xlsxExport': True, 'restartPersistence': True,
                  'missingEngineDoesNotBlockSave': not args.keep_server,
                  'note': 'Isolated profile/ports/PATH on this Windows PC; separate physical PC not tested'}
        (parent / 'portable-clean-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps(report, ensure_ascii=False), flush=True)
        keep = args.keep_server
    finally:
        if not keep:
            if process and process.poll() is None:
                process.terminate(); process.wait(timeout=10)
            stop_engine()


if __name__ == '__main__':
    main()
