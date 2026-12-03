"""Extract invoice fields from raw OCR text and relative coordinates.

Keep raw text and warnings: a rule result is never marked as manually verified.
"""
import re
import unicodedata
from decimal import Decimal, InvalidOperation

MONEY = r'[-−]?\d[\d,]*(?:\.\d{1,2})?'


def number(text):
    try:
        return float(Decimal(str(text).replace(',', '').replace('−', '-').replace('￥', '').replace('¥', '').strip()))
    except (InvalidOperation, ValueError):
        return 0.0


def blank():
    return dict(invoiceType='待核对票据', invoiceNumber='', invoiceCode='', invoiceDate='', checkCode='',
                buyerName='', buyerTaxId='', sellerName='', sellerTaxId='', totalAmount=0,
                preTaxAmount=0, taxAmount=0, totalAmountWords='', taxRate='', items=[], remarks='',
                confidence=0, category='待分类', isVerified=False, warnings=[], rawText='')


def match(text, pattern, group=1):
    m = re.search(pattern, text, re.I)
    return m.group(group).strip() if m else ''


def ordered_lines(blocks):
    """Cluster OCR words by baseline so two-column electronic invoices keep their rows."""
    rows = []
    for b in sorted(blocks, key=lambda x: x.get('y', 0)):
        if not b.get('text', '').strip():
            continue
        y, h = b.get('y', 0), b.get('h', 0.015)
        row = next((r for r in rows if abs(r[0] - y) < max(h, r[1]) * .5), None)
        if row:
            row[2].append(b)
        else:
            rows.append([y, h, [b]])
    return [' '.join(b['text'] for b in sorted(r[2], key=lambda b: b.get('x', 0))) for r in rows]


def spatial_items(blocks):
    labels = {'项目名称': 'name', '货物或应税劳务、服务名称': 'name', '规格型号': 'specification',
              '单位': 'unit', '数量': 'quantity', '单价': 'unitPrice', '金额': 'amount',
              '税率/征收率': 'taxRate', '税率': 'taxRate', '税额': 'taxAmount'}
    headers = [(b['x']+b['w']/2, labels[b['text']], b['y']+b['h']) for b in blocks if b['text'] in labels]
    if len(headers) < 6 or not any(h[1] == 'name' for h in headers):
        return []
    headers.sort()
    top = max(h[2] for h in headers)
    bottom = min((b['y'] for b in blocks if b['y'] > top and re.fullmatch(r'合\s*计|合|价税合计.*', b['text'])), default=.72)
    boundaries = [(headers[i][0]+headers[i+1][0])/2 for i in range(len(headers)-1)]
    rows = []
    for b in sorted((b for b in blocks if top <= b['y'] < bottom), key=lambda b:b['y']):
        row = next((r for r in rows if abs(r[0]-b['y']) < b['h']*.6), None)
        if row is None:
            row = [b['y'], {}]
            rows.append(row)
        center = b['x']+b['w']/2
        col = next((i for i, x in enumerate(boundaries) if center < x), len(headers)-1)
        key = headers[col][1]
        row[1][key] = (row[1].get(key, '')+' '+b['text']).strip()
    result = []
    for _, row in rows:
        if row.get('name') and re.fullmatch(MONEY, row.get('amount', '')):
            item = {}
            for key, value in row.items():
                item[key] = number(value) if key in ('quantity','unitPrice','amount','taxAmount') else value
            result.append(item)
        elif result and row.get('name') and not row.get('amount'):
            result[-1]['name'] += row['name']
    return result


def parse_invoice(text, blocks=None, score=None):
    blocks = [{**b, 'text': unicodedata.normalize('NFKC', b.get('text', ''))} for b in (blocks or [])]
    text = unicodedata.normalize('NFKC', text).replace('\r', '\n')
    lines = [re.sub(r'[ \t]+', ' ', line).strip() for line in text.splitlines() if line.strip()]
    compact = re.sub(r'\s+', '', text)
    data = blank()
    data['rawText'] = text
    data['invoiceType'] = match(compact, r'(?:电子发票\([^)]*\)|增值税[\u4e00-\u9fff]{0,8}发票|[\u4e00-\u9fff]{0,8}(?:电子客票|定额发票|通行费发票))', 0) or ('电子发票' if '电子发票' in compact else '待核对票据')
    data['invoiceNumber'] = match(compact, r'(?:发票号码|票据号码|发票号)[:=]*([0-9]{8,20})')
    # OCR may group the number and date labels before their corresponding values.
    if not data['invoiceNumber']:
        data['invoiceNumber'] = match(compact, r'发票号码[:]*开票日期[:]*([0-9]{8,20})')
    data['invoiceCode'] = match(compact, r'发票代码[:]*([0-9]{10,12})')
    date = re.search(r'(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})日?', compact)
    if date:
        from datetime import date as dt_date
        try:
            data['invoiceDate'] = dt_date(*map(int, date.groups())).isoformat()
        except ValueError:
            pass
    data['checkCode'] = match(compact, r'校验码[:]*([0-9]{6,20})')
    total = match(compact, rf'\(小写\)[:]*[¥￥]?({MONEY})') or match(compact, rf'(?:价税合计|合计金额|票价|金额合计)[:]*[¥￥]?({MONEY})')
    data['totalAmount'] = number(total)
    data['totalAmountWords'] = match(compact, r'\(大写\)[:]*([零壹贰叁肆伍陆柒捌玖拾佰仟万亿圆元角分整负]+)')
    amounts = re.search(rf'(?:^|\n)\s*合\s*计\s*[¥￥]?\s*({MONEY})\s+[¥￥]?\s*({MONEY}|免税|不征税|\*+)\s*(?:\n|$)', text)
    if not amounts:
        amounts = re.search(rf'合计[¥￥]({MONEY})[¥￥]({MONEY})', compact)
    if amounts:
        data['preTaxAmount'], data['taxAmount'] = number(amounts[1]), number(amounts[2])
    else:
        data['preTaxAmount'] = number(match(compact, rf'(?:不含税金额|金额合计)[:]*[¥￥]?({MONEY})'))
        data['taxAmount'] = number(match(compact, rf'(?:税额合计|合计税额)[:]*[¥￥]?({MONEY})'))
    if not total and amounts:
        data['totalAmount'] = round(data['preTaxAmount'] + data['taxAmount'], 2)
    data['taxRate'] = match(compact, r'(\d{1,2}(?:\.\d+)?%)')
    data['remarks'] = match(text, r'备\s*注\s*[:]?([^\n]+)')

    # Prefer spatial party regions. Electronic invoices have both parties at the top;
    # traditional VAT invoices have the seller below the goods table.
    names, taxids = [], []
    if blocks:
        electronic = any(b.get('x', 0) > .45 and b.get('y', 1) < .43 and '名称' in b.get('text', '') for b in blocks)
        if electronic:
            regions = [[b for b in blocks if b.get('x', 0) < .5 and .12 < b.get('y', 0) < .44],
                       [b for b in blocks if b.get('x', 0) >= .5 and .12 < b.get('y', 0) < .44]]
        else:
            regions = [[b for b in blocks if .14 < b.get('y', 0) < .40],
                       [b for b in blocks if .70 < b.get('y', 0) < .96]]
        for region in regions:
            region_text = '\n'.join(ordered_lines(region))
            names.append(match(region_text, r'名\s*称\s*[:]?\s*([^\n]+)'))
            taxids.append(match(re.sub(r'\s+', '', region_text), r'(?:纳税人识别号|统一社会信用代码)[:/]*([0-9A-Z]{15,20})'))
    general_names = re.findall(r'名\s*称\s*[:]\s*([^\n]+)', text)
    general_ids = re.findall(r'(?:纳税人识别号|统一社会信用代码)[:/]*([0-9A-Z]{15,20})', compact)
    for idx, party in enumerate(('buyer', 'seller')):
        name = names[idx] if len(names) > idx else ''
        name = re.split(r'(?:纳税人识别号|统一社会信用代码|销售方|购买方|名称[:])', name)[0].strip(' :')
        data[party + 'Name'] = name or (general_names[idx].strip() if len(general_names) > idx else '')
        data[party + 'TaxId'] = taxids[idx] if len(taxids) > idx else (general_ids[idx] if len(general_ids) > idx else '')

    # Goods row parsing is deliberately conservative: only rows with an amount and tax rate.
    item_lines = ordered_lines(blocks) if blocks else lines
    for line in item_lines:
        m = re.search(rf'^(\*[^\s]+(?:\s+[^\d\s]+)*)\s+(.+?)\s+({MONEY})\s+(\d+(?:\.\d+)?%|免税|不征税)\s+({MONEY}|\*+)$', line)
        if m:
            parts = m[2].split()
            item = dict(name=m[1], amount=number(m[3]), taxRate=m[4], taxAmount=number(m[5]))
            if len(parts) >= 3 and re.fullmatch(MONEY, parts[-1]) and re.fullmatch(MONEY, parts[-2]):
                item.update(quantity=number(parts[-2]), unitPrice=number(parts[-1]))
                if parts[-3] in ('台','个','件','项','次','套','张','批','辆','盒','元','人'):
                    item.update(unit=parts[-3], specification=' '.join(parts[:-3]))
                else:
                    item['specification'] = ' '.join(parts[:-2])
            data['items'].append(item)
    spatial = spatial_items(blocks)
    if spatial:
        data['items'] = spatial
    # Some invoices print 备 and 注 vertically beside an otherwise unlabelled region.
    note_labels = [b for b in blocks if b['text'] in ('备', '注', '备注') and b['x'] < .08]
    if note_labels:
        low, high = min(b['y'] for b in note_labels)-.04, max(b['y']+b['h'] for b in note_labels)+.04
        data['remarks'] = '\n'.join(ordered_lines([b for b in blocks if low <= b['y'] <= high and b['x'] > .045]))
    if data['items'] and not amounts:
        data['preTaxAmount'] = round(sum(i['amount'] for i in data['items']), 2)
        data['taxAmount'] = round(sum(i['taxAmount'] for i in data['items']), 2)
    for key, label in [('invoiceNumber', '发票号码'), ('invoiceDate', '开票日期'), ('buyerName', '购买方'), ('sellerName', '销售方')]:
        if not data[key]:
            data['warnings'].append(f'未提取到{label}，请人工核对')
    if '待核对' in data['invoiceType']:
        data['warnings'].append('票据类型未可靠识别，请对照原票选择')
    if not total and not amounts:
        data['warnings'].append('未明确提取价税合计，请核对金额')
    if abs(data['preTaxAmount'] + data['taxAmount'] - data['totalAmount']) > .05:
        data['warnings'].append('价税不平衡，请核对金额与税额')
    if not data['items']:
        data['warnings'].append('未可靠提取商品明细，可在详情页补录')
    data['confidence'] = round(min(100, max(0, score))) if score is not None else 0
    full = compact
    for pattern, category in [('住宿|酒店|宾馆', '差旅住宿费'), ('交通|打车|客运|铁路|航空|加油', '差旅交通费'),
                              ('餐饮|饭店|食品', '业务招待费'), ('软件|技术|咨询|服务器', 'IT技术服务'), ('设备|电脑|硬件', '固定资产采购')]:
        if re.search(pattern, full):
            data['category'] = category
            break
    return data
