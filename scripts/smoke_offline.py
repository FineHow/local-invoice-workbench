"""Real UmiOCR + supplied invoice, with persistent test output outside user records."""
import json
import os
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ['INVOICE_DATA_DIR'] = str(Path(__file__).resolve().parents[1] / 'test-output/data')
from backend.files import pages, Budget
from backend.providers import recognize
from backend.storage import DATA

sample = next((Path(__file__).resolve().parents[2] / '示例发票').glob('*.pdf'))
output = DATA.parent
for idx, png, width, height in pages(sample.name, sample.read_bytes(), Budget()):
    result = recognize(png, width, height, 'local')
    (output / f'page-{idx}.png').write_bytes(png)
    (output / f'page-{idx}.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k:result[k] for k in ('invoiceNumber','invoiceDate','buyerName','sellerName','preTaxAmount','taxAmount','totalAmount','items','warnings')}, ensure_ascii=False))
