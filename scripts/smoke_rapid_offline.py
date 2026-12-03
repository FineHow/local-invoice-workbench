"""Validate shared RapidOCR logic, not native Darwin execution on Windows."""
import json
import os
from pathlib import Path
import socket
import sys
import time

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ['INVOICE_DATA_DIR']=str(ROOT/'test-output/rapid-data')
from backend.files import expand,pages,Budget
from backend.rapid_engine import recognize_rapid
original=socket.socket.connect
attempts=[]

def guarded(self,address):
    if isinstance(address,tuple) and address[0] not in ('127.0.0.1','::1','localhost'):
        attempts.append(str(address))
        raise RuntimeError('External network blocked during offline test')
    return original(self,address)

if __name__=='__main__':
    socket.socket.connect=guarded
    results=[]
    sample=ROOT.parent/'示例发票/Downloads.rar'
    for name,body,error in expand(sample.name,sample.read_bytes(),Budget()):
        assert error is None,error
        for _,png,width,height in pages(name,body,Budget()):
            started=time.perf_counter()
            row=recognize_rapid(png,width,height)
            result={k:row[k] for k in ('invoiceNumber','invoiceDate','totalAmount','buyerName','sellerName','warnings')}
            result['elapsedSeconds']=round(time.perf_counter()-started,2)
            results.append(result)
            print(json.dumps(result,ensure_ascii=True),flush=True)
    assert len(results) == 2 and all(r['invoiceNumber'] and r['totalAmount'] != 0 for r in results)
    assert not attempts,attempts
    (ROOT/'test-output/rapid-offline-report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    print('RapidOCR CPU, actual RAR invoices, external network blocked: PASS; host='+sys.platform)
