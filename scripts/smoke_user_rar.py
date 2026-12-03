"""Run the user's actual RAR through a packaged Windows EXE and inspect export."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import httpx
from openpyxl import load_workbook

ROOT=Path(__file__).resolve().parents[1]
SAMPLE=ROOT.parent/'示例发票/Downloads.rar'
DATA=ROOT/'test-output/rar5-packaged-data'
EXE=ROOT/'release/SmartInvoiceWorkbench/SmartInvoiceWorkbench.exe'
URL='http://127.0.0.1:17866'


if __name__=='__main__':
    process=subprocess.Popen([str(EXE),'--server','--port','17866'],cwd=EXE.parent,
        env={**os.environ,'INVOICE_DATA_DIR':str(DATA)},creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        with httpx.Client(base_url=URL,timeout=30,trust_env=False) as client:
            for _ in range(100):
                try:
                    if client.get('/api/health',timeout=1).status_code==200:
                        break
                except httpx.RequestError:
                    pass
                if process.poll() is not None:
                    raise RuntimeError('Packaged process exited '+str(process.returncode))
                time.sleep(.1)
            assert client.get('/api/system').json()['rarAvailable']
            uploaded=client.post('/api/jobs',data={'engine':'local'},files={'files':('Downloads.rar',SAMPLE.read_bytes(),'application/vnd.rar')})
            uploaded.raise_for_status()
            job_id=uploaded.json()['id']
            for _ in range(600):
                job=client.get('/api/jobs/'+job_id).json()
                if job['status'] not in ('queued','running'):
                    break
                time.sleep(.25)
            assert (job['success'],job['failed'])==(2,0),job
            rows=[r for r in client.get('/api/records').json() if r['id'] in job['recordIds']]
            assert all('�' not in r['fileName'] for r in rows)
            assert len(rows) == 2 and all(r['invoiceNumber'] and r['totalAmount'] != 0 for r in rows)
            export=client.post('/api/export',json={'ids':job['recordIds'],'columns':['fileName','invoiceNumber','invoiceDate','totalAmount']})
            export.raise_for_status()
            path=ROOT/'test-output/Downloads-RAR5-识别导出.xlsx'
            path.write_bytes(export.content)
            book=load_workbook(path)
            assert book.active.max_row==3
            exported_rows = {name: (number, date, amount) for name, number, date, amount in
                             book.active.iter_rows(min_row=2, values_only=True)}
            assert exported_rows == {r['fileName']: (r['invoiceNumber'], r['invoiceDate'] or None, r['totalAmount'])
                                     for r in rows}
            report={'source':str(SAMPLE),'status':job['status'],'success':job['success'],'failed':job['failed'],
                    'records':[{k:r[k] for k in ('fileName','invoiceNumber','invoiceDate','totalAmount','warnings')} for r in rows],
                    'export':str(path)}
            (ROOT/'test-output/rar5-regression.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
            print(json.dumps(report,ensure_ascii=False))
    finally:
        process.terminate()
        process.wait(timeout=10)
