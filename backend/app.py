import csv
import io
import json
import logging
import shutil
import subprocess
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse, quote

from fastapi import FastAPI, HTTPException, UploadFile, File, Form, Request
from fastapi.responses import FileResponse, StreamingResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from pydantic import BaseModel, Field

from . import storage as store
from . import providers
from .files import Budget, expand, pages, SUPPORTED, MAX_FILE
from .parser import blank

log = logging.getLogger(__name__)
app = FastAPI(title='智能票据工作台', docs_url=None, redoc_url=None)
POOL = ThreadPoolExecutor(max_workers=1, thread_name_prefix='invoice-ocr')
CANCEL = {}
BUSY = set()
JOB_LOCK = threading.RLock()

for old in store.all_rows('jobs'):
    if old['status'] in ('queued', 'running'):
        old.update(status='interrupted', message='上次程序已退出，请重新导入未完成文件')
        store.put('jobs', old)
        shutil.rmtree(store.DATA / 'jobs' / old['id'], ignore_errors=True)


@app.middleware('http')
async def loopback_only(request: Request, call_next):
    host = request.url.hostname
    origin = request.headers.get('origin')
    if host not in ('localhost', '127.0.0.1', '::1', 'testserver'):
        return JSONResponse({'detail': '仅允许本机访问'}, status_code=403)
    if origin:
        p = urlparse(origin)
        same = p.netloc == request.headers.get('host') and p.scheme == request.url.scheme
        import os
        dev = os.environ.get('INVOICE_DEV') == '1' and origin == 'http://127.0.0.1:5173'
        if not same and not dev:
            return JSONResponse({'detail': '拒绝跨站请求'}, status_code=403)
    if int(request.headers.get('content-length', '0')) > 210 * 1024 * 1024:
        return JSONResponse({'detail': '单批次上传不得超过 200MB'}, status_code=413)
    response = await call_next(request)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['Cache-Control'] = 'no-store'
    return response


def now():
    return datetime.now(timezone.utc).isoformat()


def job_update(job, **patch):
    with JOB_LOCK:
        job.update(patch)
        store.put('jobs', job)


def make_record(name, size, engine, data=None, error=None, page=1, record_id=None):
    record = blank()
    record.update(data or {})
    record.update(id=record_id or uuid.uuid4().hex, fileName=name, fileSize=size, fileType='image/png',
        engineUsed=engine, createdAt=now(), updatedAt=now(), status='error' if error else 'success',
        errorMessage=error, pageNumber=page, imageUrl='', isVerified=False,
        providerUsed='local-umi' if engine == 'local' else '')
    return record


def save_result(job, record):
    store.put('records', record)
    if record['id'] not in job['recordIds']:
        job['recordIds'].append(record['id'])
    field = 'failed' if record['status'] == 'error' else 'success'
    job_update(job, **{field: job[field]+1}, processed=job['processed']+1)


def run_job(job, inputs, engine, config):
    budget = Budget()
    event = CANCEL[job['id']]
    job_update(job, status='running', message='正在解包与识别')
    try:
        for input_name, path in inputs:
            if event.is_set():
                break
            for name, content, error in expand(input_name, path.read_bytes(), budget):
                if event.is_set():
                    break
                if error:
                    save_result(job, make_record(name, 0, engine, error=error))
                    continue
                try:
                    for page, png, width, height in pages(name, content, budget):
                        if event.is_set():
                            break
                        job_update(job, currentFile=f'{name} · 第 {page} 页', message='正在识别，PDF 与压缩包逐页展开')
                        record_id = uuid.uuid4().hex
                        image = store.DATA / 'images' / f'{record_id}.png'
                        image.write_bytes(png)
                        try:
                            data = providers.recognize(png, width, height, engine, config)
                            failure = None if data.get('invoiceNumber') else '未提取到票据号码，请核对原文、手动补录或更换引擎'
                            record = make_record(name, len(content), engine, data, failure, page, record_id)
                        except Exception as exc:
                            record = make_record(name, len(content), engine, error=friendly_error(exc), page=page, record_id=record_id)
                        record['imageUrl'] = f'/api/images/{record_id}'
                        record['providerUsed'] = ('local-rapid' if config.get('localBackend') == 'rapid' else 'local-umi') if engine == 'local' else ('textin' if config['cloudProvider'] == 'textin' else 'cloud-umi')
                        save_result(job, record)
                except Exception as exc:
                    save_result(job, make_record(name, len(content), engine, error=friendly_error(exc)))
        job_update(job, status='cancelled' if event.is_set() else 'completed',
                   message=f'已处理 {job["processed"]} 项：成功 {job["success"]}，失败/待补录 {job["failed"]}')
    except Exception as exc:
        log.exception('Batch failed')
        job_update(job, status='error', message=friendly_error(exc))
    finally:
        shutil.rmtree(store.DATA / 'jobs' / job['id'], ignore_errors=True)
        CANCEL.pop(job['id'], None)


def friendly_error(exc):
    import httpx
    if isinstance(exc, httpx.HTTPStatusError):
        return f'识别服务 HTTP {exc.response.status_code}，请检查服务地址、凭据、额度与接口权限'
    if isinstance(exc, httpx.TimeoutException):
        return '识别请求超时，请检查服务状态后重试'
    if isinstance(exc, httpx.RequestError):
        return '无法连接识别服务，请检查地址与网络；离线模式请检查本机 UmiOCR'
    return str(exc)[:500]


@app.get('/api/health')
def health():
    return {'ok': True, 'app': 'smart-invoice-workbench', 'dataDir': str(store.DATA)}


@app.get('/api/settings')
def settings():
    return store.settings(public=True)


@app.get('/api/system')
def system_info():
    from .system_info import info
    return info()


@app.post('/api/system/open-data-directory')
def open_data_directory(request: Request):
    from .system_info import open_data_directory as open_folder
    content_type = request.headers.get('content-type', '').partition(';')[0].strip().lower()
    if content_type != 'application/json':
        raise HTTPException(415, '请从工作台打开数据文件夹')
    try:
        open_folder()
    except (OSError, subprocess.SubprocessError) as exc:
        log.warning('Cannot open the data directory', exc_info=True)
        raise HTTPException(500, '无法打开文件夹，请复制路径后在文件管理器中打开。') from exc
    return {'ok': True}


@app.put('/api/settings')
def save_settings(patch: dict):
    current = store.settings()
    current.update({k: v for k, v in patch.items() if k in store.DEFAULTS and v is not None})
    try:
        providers.validate_settings(current)
        return store.save_settings(patch)
    except (ValueError, TypeError) as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post('/api/settings/check')
def check_settings(body: dict):
    engine = body.get('engine', 'local')
    if engine not in ('local', 'online'):
        raise HTTPException(400, '无效的识别模式')
    try:
        return {'message': providers.check(engine, store.settings())}
    except Exception as exc:
        raise HTTPException(400, friendly_error(exc)) from exc


@app.get('/api/records')
def records():
    return store.all_rows('records')


class ItemInput(BaseModel):
    name: str = ''
    specification: str = ''
    unit: str = ''
    quantity: float | None = Field(default=None, allow_inf_nan=False)
    unitPrice: float | None = Field(default=None, allow_inf_nan=False)
    amount: float | None = Field(default=None, allow_inf_nan=False)
    taxRate: str = ''
    taxAmount: float | None = Field(default=None, allow_inf_nan=False)


class RecordInput(BaseModel):
    invoiceType: str = '手动录入发票'
    invoiceNumber: str = ''
    invoiceCode: str = ''
    invoiceDate: str = ''
    checkCode: str = ''
    buyerName: str = ''
    buyerTaxId: str = ''
    sellerName: str = ''
    sellerTaxId: str = ''
    buyerAddressPhone: str = ''
    buyerBankAccount: str = ''
    sellerAddressPhone: str = ''
    sellerBankAccount: str = ''
    totalAmount: float = Field(default=0, allow_inf_nan=False)
    preTaxAmount: float = Field(default=0, allow_inf_nan=False)
    taxAmount: float = Field(default=0, allow_inf_nan=False)
    taxRate: str = ''
    totalAmountWords: str = ''
    items: list[ItemInput] = Field(default_factory=list, max_length=1000)
    category: str = '待分类'
    remarks: str = ''
    isVerified: bool = False


@app.post('/api/records')
def add_record(body: RecordInput):
    record = make_record('手动录入', 0, 'local', body.model_dump())
    record['isVerified'] = True
    record['providerUsed'] = 'manual'
    store.put('records', record)
    return record


@app.put('/api/records/{item_id}')
def edit_record(item_id: str, body: RecordInput):
    record = store.get('records', item_id)
    if record is None:
        raise HTTPException(404, '记录不存在')
    if item_id in BUSY:
        raise HTTPException(409, '正在重新识别，请稍后编辑')
    record.update(body.model_dump(), updatedAt=now())
    if body.isVerified:
        record.update(status='success', errorMessage=None, warnings=[])
    store.put('records', record)
    return record


class IDs(BaseModel):
    ids: list[str] = Field(max_length=10000)


@app.post('/api/records/delete')
def delete_records(body: IDs):
    if any(item in BUSY for item in body.ids):
        raise HTTPException(409, '部分记录正在重新识别，请稍后删除')
    store.delete_records(body.ids)
    return {'ok': True}


@app.get('/api/images/{item_id}')
def image(item_id: str):
    if not item_id.isalnum():
        raise HTTPException(404)
    path = store.DATA / 'images' / f'{item_id}.png'
    if not path.is_file():
        raise HTTPException(404, '预览图不存在')
    return FileResponse(path, media_type='image/png')


@app.post('/api/records/{item_id}/recognize')
def rerecognize(item_id: str, body: dict):
    engine = body.get('engine')
    if engine not in ('local', 'online'):
        raise HTTPException(400, '无效的识别模式')
    record = store.get('records', item_id)
    if not record:
        raise HTTPException(404, '记录不存在')
    image_path = store.DATA / 'images' / f'{item_id}.png'
    if not image_path.is_file():
        raise HTTPException(400, '此记录没有原图，请重新导入文件')
    with JOB_LOCK:
        if item_id in BUSY:
            raise HTTPException(409, '该记录正在识别')
        BUSY.add(item_id)
    try:
        from PIL import Image
        with Image.open(image_path) as img:
            width, height = img.size
        config = store.settings()
        data = providers.recognize(image_path.read_bytes(), width, height, engine, config)
        record.update(data, engineUsed=engine, updatedAt=now(), isVerified=False,
            status='success' if data.get('invoiceNumber') else 'error',
            errorMessage=None if data.get('invoiceNumber') else '未提取到票据号码，请人工核对',
            providerUsed=('local-rapid' if config.get('localBackend') == 'rapid' else 'local-umi') if engine == 'local' else config['cloudProvider'])
        store.put('records', record)
        return record
    except Exception as exc:
        raise HTTPException(400, friendly_error(exc)) from exc
    finally:
        BUSY.discard(item_id)


@app.post('/api/jobs')
async def create_job(files: list[UploadFile] = File(...), engine: str = Form(...)):
    if engine not in ('local', 'online'):
        raise HTTPException(400, '无效的识别模式')
    if len(files) > 100:
        raise HTTPException(400, '单批次最多上传 100 个文件')
    if len(CANCEL) >= 5:
        raise HTTPException(409, '待处理批次过多，请等待当前批次完成')
    config = store.settings()
    job_id = uuid.uuid4().hex
    directory = store.DATA / 'jobs' / job_id
    directory.mkdir()
    inputs, size = [], 0
    try:
        for idx, file in enumerate(files):
            name = (file.filename or '未命名').replace('\\', '/').split('/')[-1]
            if Path(name).suffix.lower() not in SUPPORTED:
                raise HTTPException(400, f'不支持的文件：{name}')
            path = directory / str(idx)
            file_size = 0
            with path.open('wb') as out:
                while chunk := await file.read(1024*1024):
                    size += len(chunk)
                    file_size += len(chunk)
                    if file_size > MAX_FILE or size > 200*1024*1024:
                        raise HTTPException(413, '单文件限 100MB，单批次限 200MB')
                    out.write(chunk)
            inputs.append((name, path))
    except Exception:
        shutil.rmtree(directory, ignore_errors=True)
        raise
    finally:
        for file in files:
            await file.close()
    job = dict(id=job_id, status='queued', engine=engine, processed=0, success=0, failed=0,
               recordIds=[], currentFile='', message='已加入本机识别队列', createdAt=now())
    store.put('jobs', job)
    CANCEL[job_id] = threading.Event()
    POOL.submit(run_job, job, inputs, engine, config)
    return job


@app.get('/api/jobs')
def jobs():
    return store.all_rows('jobs')[:50]


@app.get('/api/jobs/{job_id}')
def job(job_id: str):
    value = store.get('jobs', job_id)
    if not value:
        raise HTTPException(404, '批次不存在')
    return value


@app.post('/api/jobs/{job_id}/cancel')
def cancel_job(job_id: str):
    if job_id in CANCEL:
        CANCEL[job_id].set()
    return {'message': '将在当前识别请求完成后停止，已完成记录会保留'}


COLUMNS = dict(invoiceNumber='发票号码', invoiceCode='发票代码', invoiceDate='开票日期', invoiceType='发票类型',
    buyerName='购买方名称', buyerTaxId='购买方税号', sellerName='销售方名称', sellerTaxId='销售方税号',
    preTaxAmount='不含税金额', taxAmount='税额', totalAmount='价税合计', totalAmountWords='大写金额',
    category='财务分类', checkCode='校验码', engineUsed='识别模式', providerUsed='识别服务',
    fileName='来源文件', pageNumber='页码', status='识别状态', errorMessage='错误信息', warnings='核对提示', remarks='备注')
NUMERIC = {'preTaxAmount', 'taxAmount', 'totalAmount', 'pageNumber'}


class ExportInput(IDs):
    columns: list[str] = Field(default_factory=lambda: list(COLUMNS))
    format: str = 'xlsx'


def cell_value(record, key):
    value = record.get(key, '')
    if value is None:
        return ''
    if isinstance(value, list):
        return '；'.join(map(str, value))
    if key == 'engineUsed':
        return '本地离线' if value == 'local' else '云端识别'
    return value


def literal(value):
    # Prevent CSV formula injection and preserve long identifiers in Excel.
    s = str(value).replace('\r', ' ').replace('\n', ' ')
    return "'" + s if s.lstrip().startswith(('=', '+', '-', '@')) or len(s) >= 12 and s.isdigit() else s


@app.post('/api/export')
def export(body: ExportInput):
    columns = [c for c in body.columns if c in COLUMNS]
    if not columns or body.format not in ('xlsx', 'csv', 'json'):
        raise HTTPException(400, '请选择导出列和有效格式')
    values = [record for item_id in dict.fromkeys(body.ids) if (record := store.get('records', item_id))]
    if body.format == 'json':
        content = json.dumps(values, ensure_ascii=False, indent=2).encode('utf-8')
        mime = 'application/json'
    elif body.format == 'csv':
        text = io.StringIO(newline='')
        writer = csv.writer(text)
        writer.writerow([COLUMNS[c] for c in columns])
        for record in values:
            writer.writerow([cell_value(record, c) if c in NUMERIC else literal(cell_value(record, c)) for c in columns])
        content = text.getvalue().encode('utf-8-sig')
        mime = 'text/csv; charset=utf-8'
    else:
        wb = Workbook()
        sheet = wb.active
        sheet.title = '发票台账'
        sheet.append([COLUMNS[c] for c in columns])
        for record in values:
            sheet.append([cell_value(record, c) for c in columns])
            for idx, c in enumerate(columns, 1):
                cell = sheet.cell(sheet.max_row, idx)
                if c not in NUMERIC:
                    cell.value = str(cell.value or '')[:32767]
                    cell.data_type = 's'
                    cell.number_format = '@'
                elif c != 'pageNumber':
                    cell.number_format = '#,##0.00'
        detail = wb.create_sheet('商品明细')
        detail.append(['发票号码', '来源文件', '页码', '名称', '规格型号', '单位', '数量', '单价', '金额', '税率', '税额'])
        for record in values:
            for item in record.get('items', []):
                detail.append([record['invoiceNumber'], record['fileName'], record.get('pageNumber', 1)] +
                    [item.get(c, '') for c in ('name', 'specification', 'unit', 'quantity', 'unitPrice', 'amount', 'taxRate', 'taxAmount')])
                for idx in (1, 2, 4, 5, 6, 10):
                    cell = detail.cell(detail.max_row, idx)
                    cell.value = str(cell.value or '')[:32767]
                    cell.data_type = 's'
                    cell.number_format = '@'
        from openpyxl.utils import get_column_letter
        for ws in wb:
            ws.freeze_panes = 'A2'
            ws.auto_filter.ref = ws.dimensions
            for cell in ws[1]:
                cell.font = Font(bold=True, color='FFFFFF')
                cell.fill = PatternFill('solid', fgColor='2563EB')
            for idx in range(1, ws.max_column+1):
                ws.column_dimensions[get_column_letter(idx)].width = 24
        output = io.BytesIO()
        wb.save(output)
        content = output.getvalue()
        mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    filename = f'发票台账_{datetime.now().strftime("%Y%m%d_%H%M%S")}.{body.format}'
    return StreamingResponse(io.BytesIO(content), media_type=mime,
        headers={'Content-Disposition': f"attachment; filename*=UTF-8''{quote(filename)}"})


dist = store.RESOURCES / 'frontend' / 'dist'
if dist.is_dir():
    app.mount('/', StaticFiles(directory=dist, html=True), name='frontend')
