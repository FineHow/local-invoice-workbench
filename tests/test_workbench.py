import io
import json
import os
import struct
import time
import zipfile
import zlib

import httpx
import pymupdf as fitz
import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from PIL import Image

from backend import storage, providers
from backend.app import app
from backend.files import configure_rar, expand, pages, Budget
from backend.parser import parse_invoice

client = TestClient(app)


def test_open_data_directory_uses_only_configured_folder(monkeypatch):
    from backend import system_info

    launches = []
    if os.name == 'nt':
        monkeypatch.setattr(system_info.os, 'startfile', lambda path: launches.append(path))
    else:
        monkeypatch.setattr(system_info.subprocess, 'run', lambda args, **kwargs: launches.append(args[-1]))

    endpoint = '/api/system/open-data-directory'
    assert client.post(endpoint).status_code == 415
    assert client.post(endpoint, json={}, headers={'Origin': 'https://example.com'}).status_code == 403
    assert launches == []
    assert client.get('/api/system').json()['dataDir'] == str(storage.DATA)
    assert client.post(endpoint, json={'path': 'unused-path'}).json() == {'ok': True}
    assert launches == [str(storage.DATA)]


def png():
    out = io.BytesIO()
    Image.new('RGB', (500, 300), 'white').save(out, format='PNG')
    return out.getvalue()


def pdf(count=2):
    with fitz.open() as doc:
        for _ in range(count):
            doc.new_page()
        return doc.tobytes()


def zip_bytes(entries):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as archive:
        for name, body in entries:
            archive.writestr(name, body)
    return out.getvalue()


def stored_rar(name, body):
    # Minimal valid RAR4 stored member fixture, including header and data CRCs.
    def header(kind, flags, payload):
        raw = struct.pack('<BHH', kind, flags, 7+len(payload)) + payload
        return struct.pack('<H', zlib.crc32(raw) & 0xffff) + raw
    encoded = name.encode('ascii')
    member = struct.pack('<IIBIIBBHI', len(body), len(body), 2, zlib.crc32(body), 0, 20, 0x30, len(encoded), 0x20) + encoded
    return b'Rar!\x1a\x07\x00' + header(0x73, 0, b'\x00'*6) + header(0x74, 0x8000, member) + body + header(0x7b, 0, b'')


def test_invoice_rules_and_negative_invoice():
    text = '''电子发票(普通发票)
发票号码：00000000000000000001
开票日期：2026年10月05日
名称：购买方有限公司
统一社会信用代码：000000000000000001
名称：销售方有限公司
纳税人识别号：000000000000000002
合计 ￥-100.00 ￥-6.00
价税合计(小写)￥-106.00
'''
    data = parse_invoice(text)
    assert data['invoiceNumber'] == '00000000000000000001'
    assert data['invoiceDate'] == '2026-10-05'
    assert data['totalAmount'] == -106
    assert data['preTaxAmount'] == -100
    assert data['taxAmount'] == -6
    assert data['buyerName'] == '购买方有限公司'
    assert data['sellerTaxId'] == '000000000000000002'
    assert not data['isVerified']


def test_empty_ocr_does_not_fabricate_fields():
    data = parse_invoice('')
    assert data['invoiceNumber'] == data['invoiceDate'] == data['buyerName'] == ''
    assert data['totalAmount'] == 0 and data['confidence'] == 0
    assert data['warnings']


def test_recursive_zip_and_unsafe_member():
    nested = zip_bytes([('a.png', png()), ('../../outside.png', png())])
    outer = zip_bytes([('中文目录/inside.zip', nested), ('b.pdf', pdf())])
    results = list(expand('发票.zip', outer, Budget()))
    assert sum(row[2] is None for row in results) == 2
    assert any('不安全路径' in str(row[2]) for row in results)


@pytest.fixture
def rar_decoder():
    try:
        configure_rar()
    except ValueError:
        pytest.skip('Prepare the optional UnRAR runtime to run this integration test')


def test_rar_real_decoder(rar_decoder):
    content = stored_rar('invoice.png', png())
    result = list(expand('invoices.rar', content, Budget()))
    assert len(result) == 1
    assert result[0][2] is None, result
    assert result[0][1] == png()


def test_user_rar5_compressed_unicode_regression(rar_decoder):
    from pathlib import Path
    sample=Path(__file__).resolve().parents[2]/'示例发票/Downloads.rar'
    if not sample.is_file():
        pytest.skip('Private user RAR5 fixture is not present')
    results=list(expand('Downloads.rar',sample.read_bytes(),Budget()))
    assert len(results)==2
    assert all(error is None and body.startswith(b'%PDF-') for _,body,error in results), results
    assert all('�' not in name and name.endswith('.pdf') for name,_,_ in results)
    # Each decompressed PDF must also be readable, not just have a plausible header.
    assert sum(len(list(pages(name,body,Budget()))) for name,body,_ in results)==2


def test_system_info_and_config_update_roundtrip():
    system=client.get('/api/system')
    assert system.status_code==200
    assert isinstance(system.json()['rarAvailable'], bool) and system.json()['cpuThreads']>0
    assert '8GB' in system.json()['recommendations']['offline']
    response=client.put('/api/settings',json={'cloudProvider':'umi','umiUrl':'https://custom.example/ocr','umiProtocol':'direct'})
    assert response.status_code==200
    assert client.get('/api/settings').json()['umiUrl']=='https://custom.example/ocr'
    assert client.put('/api/settings',json={'localBackend':'invalid'}).status_code==400
    # Null non-secret fields cannot corrupt persisted configuration.
    assert client.put('/api/settings',json={'umiUrl':None}).json()['umiUrl']=='https://custom.example/ocr'


def test_pdf_all_pages_and_encryption():
    assert len(list(pages('three.pdf', pdf(3), Budget()))) == 3
    with fitz.open() as doc:
        doc.new_page()
        encrypted = doc.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw='a', user_pw='b')
    with pytest.raises(ValueError, match='加密'):
        list(pages('secret.pdf', encrypted, Budget()))


def test_multi_frame_tiff():
    out = io.BytesIO()
    Image.new('RGB', (40,40)).save(out, format='TIFF', save_all=True, append_images=[Image.new('RGB',(40,40))])
    assert len(list(pages('scan.tiff', out.getvalue(), Budget()))) == 2


def test_zip_expansion_limits(monkeypatch):
    from backend import files
    monkeypatch.setattr(files, 'MAX_FILE', 5)
    result = list(expand('big.zip', zip_bytes([('big.png', b'123456')]), Budget()))
    assert result[0][2] and '超限' in result[0][2]


@pytest.mark.parametrize('url', ['https://example.com', 'http://127.0.0.1.evil.com', 'http://192.168.1.2:1224'])
def test_offline_cannot_target_remote_host(url):
    with pytest.raises(ValueError):
        providers.local_url(url)


def test_settings_secret_encrypted_and_masked():
    if os.name != 'nt':
        pytest.skip('Windows DPAPI')
    response = client.put('/api/settings', json={'textinSecret': 'test-only-secret', 'textinAppId': 'test-app'})
    assert response.status_code == 200, response.text
    assert response.json()['textinSecretSet']
    assert 'test-only-secret' not in response.text
    assert 'test-only-secret' not in (storage.DATA/'settings.json').read_text()
    assert storage.settings()['textinSecret'] == 'test-only-secret'
    client.put('/api/settings', json={'textinSecret': None})
    assert storage.settings()['textinSecret'] == 'test-only-secret'


def test_macos_settings_use_native_keychain_reference(monkeypatch,tmp_path):
    import types,sys
    passwords={}
    class Vault:
        def set_password(self,service,key,value): passwords[(service,key)]=value
        def get_password(self,service,key): return passwords.get((service,key))
    for name in ('keyring','keyring.backends','keyring.backends.macOS'):
        monkeypatch.setitem(sys.modules,name,types.ModuleType(name))
    sys.modules['keyring.backends.macOS'].Keyring=Vault
    monkeypatch.setattr(storage,'sys',types.SimpleNamespace(platform='darwin'))
    monkeypatch.setattr(storage,'DATA',tmp_path)
    public=storage.save_settings({'textinSecret':'mac-test-secret','textinAppId':'mac-app','localBackend':'rapid'})
    assert public['textinSecretSet'] and 'textinSecret' not in public
    assert storage.settings()['textinSecret']=='mac-test-secret'
    body=(tmp_path/'settings.json').read_text()
    assert 'mac-test-secret' not in body and 'keychain:textinSecret' in body
    storage.save_settings({'textinSecret':None})
    assert storage.settings()['textinSecret']=='mac-test-secret'


def test_foreign_origin_blocked():
    assert client.put('/api/settings', json={}, headers={'Origin':'https://evil.com'}).status_code == 403
    assert client.get('/api/records', headers={'Host':'evil.com'}).status_code == 403


def test_textin_request_contract(monkeypatch):
    real_client = httpx.Client
    def handler(req):
        assert str(req.url) == 'https://api.textin.com/api/v1/xparse/parse/sync'
        assert req.headers['x-ti-app-id'] == 'app'
        assert req.headers['x-ti-secret-code'] == 'secret'
        assert 'multipart/form-data' in req.headers['content-type']
        assert b'name="file"' in req.content and b'name="config"' in req.content
        return httpx.Response(200, json={'code':200, 'data':{'markdown':'发票号码：00000000000000000002\n开票日期：2026-10-05\n(小写)￥99.99'}})
    monkeypatch.setattr(providers.httpx, 'Client', lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    config = dict(storage.DEFAULTS, cloudProvider='textin', textinAppId='app', textinSecret='secret')
    result = providers.recognize(png(), 500, 300, 'online', config)
    assert result['totalAmount'] == 99.99
    assert result['invoiceNumber'] == '00000000000000000002'


@pytest.mark.parametrize('patch', [
    {'umiProtocol': 'unsupported'},
    {'umiUrl': 'https://ocr.example/api/documents/parse/'},
    {'umiUrl': 'https://ocr.example/api/ocr?mode=test'},
])
def test_invalid_umi_settings_rejected_before_network(monkeypatch, patch):
    def unexpected_client(**kwargs):
        raise AssertionError('Invalid configurations must never reach the network')
    monkeypatch.setattr(providers.httpx, 'Client', unexpected_client)
    config = dict(storage.DEFAULTS, **patch)
    with pytest.raises(ValueError):
        providers.recognize(png(), 500, 300, 'online', config)
    with pytest.raises(ValueError):
        providers.check('online', config)
    assert client.put('/api/settings', json=patch).status_code == 400


def test_invalid_saved_umi_settings_clear_address_and_token(monkeypatch, tmp_path):
    monkeypatch.setattr(storage, 'DATA', tmp_path)
    for patch in ({'umiProtocol': 'unsupported'}, {'umiUrl': 'https://ocr.example/api/documents/parse/'}):
        saved = dict(storage.DEFAULTS, umiUrl='https://ocr.example', umiToken='test-ciphertext')
        saved.update(patch)
        (tmp_path / 'settings.json').write_text(json.dumps(saved), encoding='utf-8')
        value = storage.settings(public=True)
        assert value['umiProtocol'] == 'direct' and value['umiUrl'] == ''
        assert not value['umiTokenSet'] and value['settingsWarnings']
        storage.save_settings({'autoStart': False})
        persisted = json.loads((tmp_path / 'settings.json').read_text(encoding='utf-8'))
        assert persisted['umiToken'] == '' and persisted['umiUrl'] == ''


@pytest.mark.parametrize('url,path', [
    ('http://my-server.test', '/api/ocr'),
    ('https://my-server.test/gateway/v1/api/ocr/', '/gateway/v1/api/ocr'),
])
def test_cloud_umi_contract(monkeypatch, url, path):
    real_client = httpx.Client
    def handler(req):
        assert req.url.path == path
        assert req.headers['Authorization'] == 'Bearer token'
        assert json.loads(req.content)['options']['data.format'] == 'dict'
        return httpx.Response(200, json={'code':100,'data':'发票号码：12345678\n(小写)￥10.00'})
    monkeypatch.setattr(providers.httpx, 'Client', lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    result = providers.recognize(png(),500,300,'online',dict(storage.DEFAULTS,umiUrl=url,umiToken='token'))
    assert result['invoiceNumber'] == '12345678'


def wait_job(job_id):
    for _ in range(200):
        row = client.get('/api/jobs/'+job_id).json()
        if row['status'] not in ('queued','running'):
            return row
        time.sleep(.05)
    raise AssertionError('Job timeout')


def test_batch_partial_failure_persistence_export_delete(monkeypatch):
    monkeypatch.setattr(providers, 'recognize', lambda *args: parse_invoice('发票号码：00000000000000000003\n开票日期：2026-10-05\n(小写)￥99.99'))
    archive = zip_bytes([('one.pdf', pdf(2)), ('bad.pdf', b'corrupt'), ('one.png', png())])
    response = client.post('/api/jobs', data={'engine':'local'}, files={'files':('invoices.zip',archive,'application/zip')})
    assert response.status_code == 200, response.text
    job = wait_job(response.json()['id'])
    assert (job['success'], job['failed']) == (3,1), job
    rows = client.get('/api/records').json()
    record = next(r for r in rows if r['id'] in job['recordIds'] and r['status'] == 'success')
    assert client.get(record['imageUrl']).status_code == 200
    record['sellerName'] = '=HYPERLINK("bad")'
    assert client.put('/api/records/'+record['id'],json=record).status_code == 200
    result = client.post('/api/export',json={'ids':[record['id']], 'columns':['invoiceNumber','sellerName','totalAmount']})
    book = load_workbook(io.BytesIO(result.content))
    assert book.sheetnames == ['发票台账','商品明细']
    sheet = book.active
    assert sheet['A2'].value == '00000000000000000003' and sheet['A2'].data_type == 's'
    assert sheet['B2'].data_type == 's'
    assert sheet['C2'].value == 99.99 and sheet['C2'].data_type == 'n'
    csv = client.post('/api/export',json={'ids':[record['id']], 'format':'csv','columns':['sellerName']})
    assert "'=HYPERLINK" in csv.content.decode('utf-8-sig')
    assert client.post('/api/records/delete',json={'ids':job['recordIds']}).status_code == 200
    assert client.get(record['imageUrl']).status_code == 404


def test_provider_failure_stays_failed_and_local_never_falls_back(monkeypatch):
    calls = []
    def fail(*args):
        calls.append(args[3])
        raise ValueError('本地引擎不可用')
    monkeypatch.setattr(providers, 'recognize', fail)
    response = client.post('/api/jobs', data={'engine':'local'},files={'files':('image.png',png(),'image/png')})
    job = wait_job(response.json()['id'])
    assert job['success'] == 0 and job['failed'] == 1
    record = storage.get('records',job['recordIds'][0])
    assert record['status'] == 'error' and record['invoiceNumber'] == '' and record['invoiceDate'] == ''
    assert calls == ['local']


def test_cancel_retains_current_page_and_stops_following_pages(monkeypatch):
    import threading
    entered, release = threading.Event(), threading.Event()
    def recognize(*args):
        entered.set()
        release.wait(timeout=5)
        return parse_invoice('发票号码：12345678\n(小写)￥10.00')
    monkeypatch.setattr(providers, 'recognize', recognize)
    result = client.post('/api/jobs', data={'engine':'local'},files={'files':('two.pdf',pdf(2),'application/pdf')})
    job_id = result.json()['id']
    try:
        assert entered.wait(timeout=5)
        assert client.post('/api/jobs/'+job_id+'/cancel').status_code == 200
    finally:
        release.set()
    job = wait_job(job_id)
    assert job['status'] == 'cancelled' and job['processed'] == 1
    assert storage.get('records',job['recordIds'][0])['totalAmount'] == 10


def test_failed_retry_preserves_original_record(monkeypatch):
    from backend.app import make_record
    record = make_record('original.png',100,'local',parse_invoice('发票号码：12345678\n(小写)￥10.00'))
    (storage.DATA/'images'/f'{record["id"]}.png').write_bytes(png())
    storage.put('records',record)
    def fail(*args):
        raise ValueError('服务不可用')
    monkeypatch.setattr(providers,'recognize',fail)
    response = client.post('/api/records/'+record['id']+'/recognize',json={'engine':'online'})
    assert response.status_code == 400
    assert storage.get('records',record['id']) == record
