"""Exercise the actual portable EXE via HTTP, with an isolated data directory."""
import io
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import time
import zlib
import zipfile

import httpx
from openpyxl import load_workbook
import pymupdf as fitz

ROOT = Path(__file__).resolve().parents[1]
EXE = ROOT/'release/SmartInvoiceWorkbench/SmartInvoiceWorkbench.exe'
DATA = ROOT/'test-output/packaged-data'
PORT = 17864
URL = f'http://127.0.0.1:{PORT}'
sample = next((ROOT.parent/'示例发票').glob('*.pdf')).read_bytes()


def rar(name, body):
    def header(kind, flags, payload):
        raw = struct.pack('<BHH', kind, flags, 7+len(payload))+payload
        return struct.pack('<H', zlib.crc32(raw)&0xffff)+raw
    encoded = name.encode('ascii')
    member = struct.pack('<IIBIIBBHI',len(body),len(body),2,zlib.crc32(body),0,20,0x30,len(encoded),0x20)+encoded
    return b'Rar!\x1a\x07\x00'+header(0x73,0,b'\x00'*6)+header(0x74,0x8000,member)+body+header(0x7b,0,b'')


def zipped(entries):
    out = io.BytesIO()
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as archive:
        for name, content in entries:
            archive.writestr(name,content)
    return out.getvalue()


def start():
    process = subprocess.Popen([str(EXE),'--server','--port',str(PORT)], cwd=EXE.parent,
        env={**os.environ,'INVOICE_DATA_DIR':str(DATA)}, creationflags=subprocess.CREATE_NO_WINDOW)
    for _ in range(100):
        try:
            if httpx.get(URL+'/api/health', timeout=1, trust_env=False).status_code == 200:
                return process
        except httpx.RequestError:
            pass
        if process.poll() is not None:
            raise RuntimeError(f'Packaged process exited {process.returncode}')
        time.sleep(.1)
    process.terminate()
    raise RuntimeError('Packaged startup timed out')


if __name__ == '__main__':
    with fitz.open(stream=sample,filetype='pdf') as source, fitz.open() as combined:
        combined.insert_pdf(source)
        combined.insert_pdf(source)
        double = combined.tobytes()
        pix = source[0].get_pixmap(matrix=fitz.Matrix(3,3),alpha=False)
        image = pix.tobytes('png')
    archive = zipped([('两页发票.pdf',double),('nested.zip',zipped([('sample.pdf',sample)]))])
    process = start()
    try:
        with httpx.Client(base_url=URL, timeout=30,trust_env=False) as client:
            assert client.get('/').status_code == 200
            response = client.post('/api/jobs',data={'engine':'local'},files=[
                ('files',('批量发票.zip',archive,'application/zip')),
                ('files',('发票.rar',rar('sample.pdf',sample),'application/x-rar-compressed')),
                ('files',('发票.png',image,'image/png'))])
            response.raise_for_status()
            job_id = response.json()['id']
            for _ in range(300):
                job = client.get('/api/jobs/'+job_id).json()
                if job['status'] not in ('queued','running'):
                    break
                time.sleep(.3)
            assert (job['success'],job['failed']) == (5,0),job
            records = client.get('/api/records').json()
            selected = [r for r in records if r['id'] in job['recordIds']]
            fields = {(r['invoiceNumber'], r['totalAmount']) for r in selected}
            assert len(selected) == 5 and len(fields) == 1
            invoice_number, amount = fields.pop()
            assert invoice_number and amount != 0
            assert all(client.get(r['imageUrl']).status_code==200 for r in selected)
            exported = client.post('/api/export',json={'ids':job['recordIds'],'format':'xlsx','columns':['invoiceNumber','sellerName','totalAmount']})
            exported.raise_for_status()
            path = ROOT/'test-output/真实发票_便携版导出.xlsx'
            path.write_bytes(exported.content)
            book = load_workbook(path)
            assert book.active.max_row == 6 and book['商品明细'].max_row == 6
            assert book.active['A2'].value == invoice_number and book.active['A2'].data_type == 's'
            assert book.active['C2'].value == amount
            print(json.dumps({'packagedExe':str(EXE),'records':5,'success':job['success'],'failed':job['failed'],'export':str(path),'sheets':book.sheetnames},ensure_ascii=False))
    finally:
        process.terminate()
        process.wait(timeout=10)
    process = start()
    try:
        rows = httpx.get(URL+'/api/records').json()
        assert all(any(r['id']==item_id for r in rows) for item_id in job['recordIds'])
        print('Packaged restart persistence: PASS')
    finally:
        process.terminate()
        process.wait(timeout=10)
