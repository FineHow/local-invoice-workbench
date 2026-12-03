import type { InvoiceRecord, OcrBlock } from '../types/invoice';

export const reviewRegions = [
  { id: 'buyer', label: '购买方信息', tab: 'parties' },
  { id: 'seller', label: '销售方信息', tab: 'parties' },
  { id: 'items', label: '商品明细', tab: 'items' },
  { id: 'totals', label: '价税合计', tab: 'basic' },
  { id: 'remarks', label: '备注', tab: 'basic' },
  { id: 'header', label: '发票号码与日期', tab: 'basic' },
] as const;

export type ReviewRegion = typeof reviewRegions[number]['id'];

export interface RegionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  approximate: boolean;
}

const normalizeText = (value = '') => value.normalize('NFKC').replace(/\s+/g, '');
const bottom = (block: OcrBlock) => block.y + block.h;
const midY = (block: OcrBlock) => block.y + block.h / 2;

function rect(left: number, top: number, right: number, bottom: number, approximate: boolean): RegionRect {
  left = Math.max(0, Math.min(.95, left));
  top = Math.max(0, Math.min(.95, top));
  return { left, top, right: Math.min(1, Math.max(left + .03, right)), bottom: Math.min(1, Math.max(top + .03, bottom)), approximate };
}

export function findInvoiceRegions(invoice: InvoiceRecord, imageWidth: number, imageHeight: number): Record<ReviewRegion, RegionRect> {
  const raw = (invoice.ocrBlocks || []).filter(block =>
    [block.x, block.y, block.w, block.h].every(Number.isFinite) && block.w > 0 && block.h > 0 && typeof block.text === 'string',
  );
  // Local engines store normalized coordinates. TextIn records may store image pixels.
  const pixels = raw.some(block => Math.max(block.x + block.w, block.y + block.h) > 1.1);
  const sx = pixels ? imageWidth : 1;
  const sy = pixels ? imageHeight : 1;
  const blocks = raw.map(({ text, x, y, w, h }) => ({
    text: normalizeText(text), x: x / sx, y: y / sy, w: w / sx, h: h / sy,
  })).filter(block => block.text && block.x >= 0 && block.y >= 0 && block.x + block.w <= 1.03 && bottom(block) <= 1.03)
    .sort((a, b) => a.y - b.y);

  const matchesValue = (block: OcrBlock, value?: string) => {
    const normalized = normalizeText(value);
    return normalized.length >= 4 && block.text.includes(normalized);
  };

  const header = blocks.filter(block => block.y < .35 &&
    (/^(发票号|发票代码|票据号码|开票日期)/.test(block.text) || matchesValue(block, invoice.invoiceNumber) ||
      (block.x > .45 && block.y < .24 && /^20\d{2}[年./-]\d{1,2}[月./-]\d{1,2}日?$/.test(block.text))));
  const headerRegion = header.length ? rect(
    Math.min(...header.map(block => block.x)) - .045,
    Math.min(...header.map(block => block.y)) - .032,
    Math.max(...header.map(block => block.x + block.w)) + .04,
    Math.max(...header.map(bottom)) + .036,
    false,
  ) : rect(.58, .025, .99, .22, true);

  const itemHeading = blocks.find(block => block.y > .15 && block.y < .65 &&
    /^(项目名称|货物或应税劳务|规格型号|单价$|税率\/征收率)/.test(block.text));
  const totalsLabel = blocks.find(block => block.y > .36 && /价税合计|^\(?小写\)?(?:$|[:=￥¥])/.test(block.text));
  const subtotalLabel = blocks.find(block => block.y > (itemHeading?.y ?? .35) + .075 && totalsLabel &&
    Math.abs(block.y - totalsLabel.y) < .11 && block.y <= totalsLabel.y && /^(合计|合|计)(?:$|[:=￥¥])/.test(block.text));
  const noteLabels = blocks.filter(block => block.y > (totalsLabel?.y ?? .55) &&
    (/^备注/.test(block.text) || (block.x < .16 && /^(备|注)$/.test(block.text))));
  const itemsTop = itemHeading ? itemHeading.y - .016 : .38;
  const totalsTop = subtotalLabel ? subtotalLabel.y - .013 : totalsLabel ? totalsLabel.y - .03 : .67;
  const totalsBottom = totalsLabel ? Math.max(bottom(totalsLabel) + .025, totalsTop + .045) : .76;
  const remarksTop = noteLabels.length
    ? Math.min(totalsBottom - .012, Math.min(...noteLabels.map(block => block.y)) - .025)
    : totalsBottom;
  const remarksBottom = Math.min(.99, Math.max(remarksTop + .105, ...noteLabels.map(block => bottom(block) + .034)));

  const buyer = blocks.filter(block => block.y < itemsTop + .05 &&
    (/^购[买货]方/.test(block.text) || matchesValue(block, invoice.buyerName) || matchesValue(block, invoice.buyerTaxId)));
  const seller = blocks.filter(block =>
    (/^销[售货]方(?:信息|名称|[:=]|$)/.test(block.text) || matchesValue(block, invoice.sellerName) || matchesValue(block, invoice.sellerTaxId)) &&
    !(block.x < .14 && block.w > .6));
  const buyerAnchor = buyer[0];
  const sellerAnchor = seller[0];
  const sideBySide = sellerAnchor
    ? sellerAnchor.x >= .4 && sellerAnchor.y < itemsTop + .05 &&
      (!buyerAnchor || Math.abs(buyerAnchor.y - sellerAnchor.y) < .14)
    : /电子|数电|全电/.test(invoice.invoiceType) && !/增值税电子/.test(invoice.invoiceType);
  const partyDivider = sideBySide && sellerAnchor && sellerAnchor.x < .62 ? sellerAnchor.x - .01 : .5;

  function partyRegion(party: OcrBlock[], isSeller: boolean) {
    const left = sideBySide && isSeller ? partyDivider : .015;
    const right = sideBySide && !isSeller ? partyDivider : .985;
    const inHeader = !isSeller || sideBySide;
    const anchor = party[0];
    const lowerSeller = !sideBySide && isSeller && anchor && anchor.y > itemsTop;
    const rowEnd = lowerSeller ? Math.min(1, bottom(anchor) + .11) : itemsTop;
    if (anchor && (lowerSeller || inHeader)) {
      const nearby = blocks.filter(block => block.x >= left && block.x < right &&
        block.y >= anchor.y - .14 && block.y <= rowEnd &&
        (party.includes(block) || /^(名称|统一社会信用代码|纳税人识别号|地址|开户行)/.test(block.text)));
      return rect(left, Math.min(anchor.y, ...nearby.map(block => block.y)) - .025, right,
        Math.max(bottom(anchor), ...nearby.map(bottom)) + .03, false);
    }
    if (inHeader) return rect(left, Math.max(.15, itemsTop - .19), right, itemsTop, true);
    return rect(.015, Math.min(.84, totalsBottom + .015), .985, .96, true);
  }

  return {
    buyer: partyRegion(buyer, false),
    seller: partyRegion(seller, true),
    items: rect(.015, itemsTop, .985, Math.max(itemsTop + .08, totalsTop), !itemHeading || !totalsLabel),
    totals: rect(.015, totalsTop, .985, totalsBottom, !totalsLabel),
    remarks: rect(noteLabels[0]?.x > .45 ? noteLabels[0].x - .025 : .015, remarksTop, .985, remarksBottom, !noteLabels.length),
    header: headerRegion,
  };
}
