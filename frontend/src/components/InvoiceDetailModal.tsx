import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { InvoiceItem, InvoiceRecord } from '../types/invoice';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Save,
  Cpu,
  Cloud,
  Copy,
  GripVertical,
  Wand2
} from 'lucide-react';
import { digitToChineseAmount } from '../utils/localInvoiceParser';
import { reviewRegions, type ReviewRegion } from '../utils/invoiceRegions';
import { InvoicePreview, type InvoicePreviewControls } from './InvoicePreview';

interface InvoiceDetailModalProps {
  invoice: InvoiceRecord;
  reviewProgress?: { current: number; total: number };
  processing: boolean;
  onClose: () => void;
  onSave: (updatedInvoice: InvoiceRecord) => Promise<void>;
}

const regionOutline = 'data-[selected=true]:rounded-xl data-[selected=true]:ring-2 data-[selected=true]:ring-sky-400';
const defaultPreviewWidth = 69;
const itemFields = [
  { key: 'name', label: '品名 / 项目名称', type: 'text' },
  { key: 'specification', label: '规格型号', type: 'text' },
  { key: 'unit', label: '单位', type: 'text' },
  { key: 'quantity', label: '数量', type: 'number' },
  { key: 'unitPrice', label: '单价 (¥)', type: 'number' },
  { key: 'amount', label: '金额 (¥)', type: 'number' },
  { key: 'taxRate', label: '税率', type: 'text' },
  { key: 'taxAmount', label: '税额 (¥)', type: 'number' },
] as const satisfies ReadonlyArray<{key: keyof InvoiceItem; label: string; type: 'text' | 'number'}>;

function reviewForm(invoice: InvoiceRecord): InvoiceRecord {
  if (!/^电子发票[（(]类型待核对[）)]$/.test(invoice.invoiceType)) return { ...invoice };
  return {
    ...invoice,
    invoiceType: '电子发票',
    warnings: invoice.warnings?.filter(warning => warning !== '票据类型未可靠识别，请对照原票选择'),
  };
}

export const InvoiceDetailModal: React.FC<InvoiceDetailModalProps> = ({
  invoice,
  reviewProgress,
  processing,
  onClose,
  onSave,
}) => {

  const [form, setForm] = useState(() => reviewForm(invoice));
  const [activeTab, setActiveTab] = useState<'basic' | 'items' | 'parties'>('basic');
  const [previewWidth, setPreviewWidth] = useState(defaultPreviewWidth);
  const [reviewRegion, setReviewRegion] = useState<ReviewRegion | null>(null);
  const [copyNotice, setCopyNotice] = useState('');
  const splitRef = useRef<HTMLDivElement>(null);
  const formBodyRef = useRef<HTMLFieldSetElement>(null);
  const rawDetailsRef = useRef<HTMLDetailsElement>(null);
  const rawTextRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<InvoicePreviewControls>(null);
  const nextScrollTarget = useRef<ReviewRegion | null>(null);
  const saveLock = useRef(false);
  const splitDrag = useRef<{ pointer: number; offset: number } | null>(null);

  useEffect(() => {
    setForm(reviewForm(invoice));
    setReviewRegion(null);
    setCopyNotice('');
  }, [invoice]);

  const openRawText = () => {
    if (rawDetailsRef.current) rawDetailsRef.current.open = true;
    rawTextRef.current?.focus({ preventScroll: true });
  };

  const copyRawText = async (all: boolean) => {
    const source = rawTextRef.current;
    if (!source) return;
    const start = all ? 0 : source.selectionStart;
    const end = all ? source.value.length : source.selectionEnd;
    if (start === end) {
      source.focus();
      setCopyNotice('请先在原文中选中要复制的文字。');
      return;
    }
    try {
      await navigator.clipboard.writeText(source.value.slice(start, end));
      setCopyNotice(all ? '已复制全部原文，可粘贴到右侧字段。' : '已复制选中的文字，可粘贴到右侧字段。');
    } catch {
      source.focus();
      source.setSelectionRange(start, end);
      setCopyNotice('请按 Ctrl+C 或 ⌘C 复制选中的文字。');
    }
  };

  const scrollToRegion = (region: ReviewRegion | null) => {
    const body = formBodyRef.current;
    const target = region && body?.querySelector(`[data-region="${region}"]`);
    if (body && target) {
      body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top - 16;
    }
  };

  useLayoutEffect(() => {
    scrollToRegion(nextScrollTarget.current);
    nextScrollTarget.current = null;
  }, [activeTab]);

  const focusPreview = (region: ReviewRegion | null) => {
    setReviewRegion(region);
    if (region) previewRef.current?.focusRegion(region);
  };

  const openReviewRegion = (region: ReviewRegion | null) => {
    focusPreview(region);
    const target = reviewRegions.find(item => item.id === region);
    if (!target) return;
    if (target.tab === activeTab) scrollToRegion(region);
    else {
      nextScrollTarget.current = target.id;
      setActiveTab(target.tab);
    }
  };

  const focusFromField = (event: React.SyntheticEvent<HTMLFieldSetElement>) => {
    const region = (event.target as HTMLElement).closest<HTMLElement>('[data-region]')?.dataset.region;
    if (region) focusPreview(region as ReviewRegion);
  };

  const resizePreview = (percentage: number) => {
    const width = splitRef.current?.clientWidth;
    if (!width) return;
    setPreviewWidth(Math.min(100 - 350 / width * 100, Math.max(220 / width * 100, percentage)));
  };

  const handleChange = (field: keyof InvoiceRecord, val: any) => {
    setForm((prev) => {
      const updated = { ...prev, [field]: val };
      // If total amount changed, recalculate Chinese uppercase words
      if (field === 'totalAmount') {
        const num = parseFloat(val) || 0;
        updated.totalAmountWords = digitToChineseAmount(num);
      }
      return updated;
    });
  };

  const pasteInvoiceDate = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text/plain').normalize('NFKC').trim();
    const parts = text.match(/^(\d{4})\s*[-./年]\s*(\d{1,2})\s*[-./月]\s*(\d{1,2})日?$/);
    if (!parts) return;
    const [, year, month, day] = parts;
    const value = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    if (new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) !== value) return;
    event.preventDefault();
    handleChange('invoiceDate', value);
  };

  // Math sanity check: (preTax + tax) ≈ totalAmount
  const calculatedTotal = Math.round((Number(form.preTaxAmount || 0) + Number(form.taxAmount || 0)) * 100) / 100;
  const recordedTotal = Math.round(Number(form.totalAmount || 0) * 100) / 100;
  const isBalanced = Math.abs(calculatedTotal - recordedTotal) < 0.05;
  const diff = Math.round((recordedTotal - calculatedTotal) * 100) / 100;

  // Auto-balance repair
  const handleAutoBalance = () => {
    if (form.totalAmount > 0 && form.taxAmount >= 0) {
      const correctedPreTax = Math.round((form.totalAmount - form.taxAmount) * 100) / 100;
      setForm((prev) => ({
        ...prev,
        preTaxAmount: correctedPreTax,
        isVerified: false,
      }));
    }
  };

  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const handleSaveForm = async () => {
    if (saveLock.current || processing) return;
    saveLock.current = true;
    setSaving(true); setSaveError('');
    try {
      await onSave({
        ...form,
        totalAmount: Number(form.totalAmount) || 0,
        preTaxAmount: Number(form.preTaxAmount) || 0,
        taxAmount: Number(form.taxAmount) || 0,
        isVerified: true,
      });
    } catch(e) {
      setSaveError((e as Error).message);
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
      <div role="dialog" aria-modal="true" aria-labelledby="invoice-review-title" className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[1440px] h-[95dvh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="shrink-0 px-4 py-3 sm:px-6 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80">
          <div className="flex min-w-0 items-center gap-3">
            <span className="p-2 rounded-xl bg-blue-100 text-blue-700">
              {form.engineUsed === 'online' ? (
                <Cloud className="w-5 h-5" />
              ) : (
                <Cpu className="w-5 h-5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h3 id="invoice-review-title" className="text-base font-bold text-slate-900">
                  发票明细核对与编辑
                </h3>
                <span className="px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                  {form.invoiceType || '普通发票'}
                </span>
                <span className="max-w-full truncate text-xs text-slate-500 font-mono">
                  {form.fileName}
                </span>
                {reviewProgress && <span className="whitespace-nowrap text-xs font-semibold text-blue-700" aria-live="polite">
                  第 {reviewProgress.current} / {reviewProgress.total} 张
                </span>}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {reviewProgress && <button type="button" disabled={saving || processing} onClick={() => void handleSaveForm()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              <CheckCircle2 className="size-4"/>
              {saving ? '正在保存…' : reviewProgress.current < reviewProgress.total ? '确认无误，下一张' : '确认无误，完成校对'}
            </button>}
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="关闭发票详情"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {(form.errorMessage || (form.warnings?.length ?? 0) > 0 || saveError) && <div role="status" className="shrink-0 max-h-24 overflow-auto px-6 py-3 text-xs bg-amber-50 text-amber-900 border-b">{saveError || form.errorMessage || form.warnings?.join('；')}</div>}
        {!!form.rawText?.trim() && <details ref={rawDetailsRef} className="shrink-0 border-b border-slate-200 bg-slate-50/70 px-4 py-2 text-xs sm:px-6">
          <summary className="cursor-pointer font-semibold text-slate-700">查看识别原文 · 第 {form.pageNumber || 1} 页</summary>
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p id="raw-text-hint" role="status" className="text-slate-600">{copyNotice || '选中需要的文字并复制，再粘贴到右侧字段。'}</p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => void copyRawText(false)} className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-white px-2.5 py-1 text-blue-700 hover:bg-blue-50"><Copy size={13} />复制选中</button>
                <button type="button" onClick={() => void copyRawText(true)} className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100">复制全部</button>
              </div>
            </div>
            <textarea ref={rawTextRef} aria-label="识别原文" aria-describedby="raw-text-hint" readOnly rows={4} value={form.rawText}
              className="block max-h-[20dvh] w-full resize-y rounded-lg border border-slate-200 bg-white p-2.5 font-mono leading-relaxed text-slate-800" />
          </div>
        </details>}
        <div ref={splitRef} className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          <div id="invoice-preview-pane" style={{ '--preview-width': `${previewWidth}%` } as React.CSSProperties}
            className="h-[44%] min-h-0 shrink-0 md:h-full md:w-[clamp(220px,var(--preview-width),calc(100%_-_350px))]">
            <InvoicePreview ref={previewRef} key={`${invoice.id}:${invoice.updatedAt}:${invoice.imageUrl}`} invoice={invoice} region={reviewRegion} onRegionChange={openReviewRegion}/>
          </div>
          <div role="separator" aria-label="调整预览与编辑栏宽度" aria-orientation="vertical" aria-controls="invoice-preview-pane"
            aria-valuenow={Math.round(previewWidth)} tabIndex={0} title="左右拖动调整预览宽度，双击恢复"
            className="hidden w-3 shrink-0 cursor-col-resize touch-none select-none items-center justify-center border-x border-slate-300 bg-slate-100 text-slate-500 hover:bg-blue-100 hover:text-blue-700 focus-visible:bg-blue-100 focus-visible:outline-none md:flex"
            onPointerDown={event => {
              if (event.button !== 0 || splitDrag.current) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              splitDrag.current = { pointer: event.pointerId, offset: event.clientX - event.currentTarget.getBoundingClientRect().left };
            }}
            onPointerMove={event => {
              const drag = splitDrag.current;
              const bounds = splitRef.current?.getBoundingClientRect();
              if (drag?.pointer === event.pointerId && bounds) resizePreview((event.clientX - bounds.left - drag.offset) / bounds.width * 100);
            }}
            onLostPointerCapture={event => { if (splitDrag.current?.pointer === event.pointerId) splitDrag.current = null; }}
            onDoubleClick={() => resizePreview(defaultPreviewWidth)}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              const bounds = splitRef.current?.getBoundingClientRect();
              if (!bounds?.width) return;
              event.preventDefault();
              const current = (event.currentTarget.getBoundingClientRect().left - bounds.left) / bounds.width * 100;
              resizePreview(event.key === 'Home' ? 0 : event.key === 'End' ? 100 : current + (event.key === 'ArrowLeft' ? -3 : 3));
            }}>
            <GripVertical size={12} aria-hidden="true"/>
          </div>

          <div className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-white overflow-hidden">
            {/* Balance Checker Banner */}
            <div className="shrink-0 p-2 sm:p-4 border-b border-slate-100 bg-slate-50/50">
              {isBalanced ? (
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  <div className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>价税公式平衡校验通过：不含税 ¥{form.preTaxAmount} + 税额 ¥{form.taxAmount} = 价税合计 ¥{form.totalAmount}</span>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold text-[10px]">
                    已平衡
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  <div className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      价税金额不平衡：差额为 ¥{diff} (不含税 ¥{form.preTaxAmount} + 税额 ¥{form.taxAmount} ≠ 价税合计 ¥{form.totalAmount})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={saving || processing}
                    onClick={handleAutoBalance}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-medium rounded-lg shadow-2xs text-[11px] shrink-0"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>一键自动平衡</span>
                  </button>
                </div>
              )}
            </div>

            {/* Navigation Tabs */}
            <div className="flex shrink-0 overflow-x-auto whitespace-nowrap border-b border-slate-200 px-4 gap-4 text-xs font-semibold text-slate-500 sm:px-6 sm:gap-6">
              <button
                type="button"
                onClick={() => setActiveTab('basic')}
                className={`py-3 border-b-2 transition-colors ${
                  activeTab === 'basic'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent hover:text-slate-800'
                }`}
              >
                基础信息与金额
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('parties')}
                className={`py-3 border-b-2 transition-colors ${
                  activeTab === 'parties'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent hover:text-slate-800'
                }`}
              >
                购买方与销售方
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('items')}
                className={`py-3 border-b-2 transition-colors ${
                  activeTab === 'items'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent hover:text-slate-800'
                }`}
              >
                商品劳务明细 ({form.items?.length || 0})
              </button>
            </div>

            {/* Form Content Area */}
            <fieldset ref={formBodyRef} disabled={saving || processing} onClick={focusFromField} onFocus={focusFromField}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {activeTab === 'basic' && (
                <div className="space-y-4">
                  <div data-region="header" data-selected={reviewRegion === 'header'} className={`grid grid-cols-1 gap-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4 @min-[500px]:grid-cols-2 ${regionOutline}`}>
                    <h4 className="text-xs font-bold text-blue-950 @min-[500px]:col-span-2">发票基础信息</h4>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        发票号码 *
                      </label>
                      <input
                        type="text"
                        value={form.invoiceNumber}
                        onChange={(e) => handleChange('invoiceNumber', e.target.value)}
                        className="w-full px-3 py-1.5 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        发票代码
                      </label>
                      <input
                        type="text"
                        value={form.invoiceCode}
                        onChange={(e) => handleChange('invoiceCode', e.target.value)}
                        placeholder="全电发票可留空"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        开票日期 *
                      </label>
                      <input
                        type="date"
                        value={form.invoiceDate}
                        onChange={(e) => handleChange('invoiceDate', e.target.value)}
                        onPaste={pasteInvoiceDate}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        发票版式
                      </label>
                      <input
                        type="text"
                        value={form.invoiceType}
                        onChange={(e) => handleChange('invoiceType', e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                    <label className="block text-xs font-semibold text-slate-700">
                      校验码
                      <input
                        type="text"
                        value={form.checkCode}
                        onChange={(e) => handleChange('checkCode', e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono font-normal"
                      />
                    </label>
                  </div>

                  {/* Amounts Group */}
                  <div data-region="totals" data-selected={reviewRegion === 'totals'} className={`p-4 bg-blue-50/50 rounded-xl border border-blue-100 space-y-3 ${regionOutline}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-blue-950">财务核心金额</span>
                      <span className="text-[11px] text-blue-600 font-mono">
                        单位: 人民币(元)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 @min-[540px]:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          价税合计 (小写) *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={form.totalAmount}
                          onChange={(e) => handleChange('totalAmount', e.target.value)}
                          className="w-full px-3 py-1.5 text-sm font-mono font-bold text-blue-700 bg-white border border-blue-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          不含税合计金额
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={form.preTaxAmount}
                          onChange={(e) => handleChange('preTaxAmount', e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          税额合计
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={form.taxAmount}
                          onChange={(e) => handleChange('taxAmount', e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        价税合计 (大写金额)
                      </label>
                      <input
                        type="text"
                        value={form.totalAmountWords || ''}
                        onChange={(e) => handleChange('totalAmountWords', e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                  </div>

                  <div data-region="remarks" data-selected={reviewRegion === 'remarks'} className={regionOutline}>
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                      <label htmlFor="invoice-remarks" className="text-xs font-semibold text-slate-700">发票备注</label>
                      {!form.remarks?.trim() && !!form.rawText?.trim() && <button type="button" onClick={openRawText} className="text-xs font-medium text-blue-700 hover:underline">从识别原文补录</button>}
                    </div>
                    <textarea
                      id="invoice-remarks"
                      rows={2}
                      value={form.remarks || ''}
                      placeholder="可对照票面填写或从识别原文粘贴"
                      onChange={(e) => handleChange('remarks', e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {activeTab === 'parties' && (
                <div className="space-y-4">
                  {/* Buyer Card */}
                  <div data-region="buyer" data-selected={reviewRegion === 'buyer'} className={`p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3 ${regionOutline}`}>
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-600" />
                      <span>购买方信息</span>
                    </div>

                    <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          购买方名称
                        </label>
                        <input
                          type="text"
                          value={form.buyerName}
                          onChange={(e) => handleChange('buyerName', e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          统一社会信用代码 / 税号
                        </label>
                        <input
                          type="text"
                          value={form.buyerTaxId}
                          onChange={(e) => handleChange('buyerTaxId', e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Seller Card */}
                  <div data-region="seller" data-selected={reviewRegion === 'seller'} className={`p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3 ${regionOutline}`}>
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-600" />
                      <span>销售方信息</span>
                    </div>

                    <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          销售方名称
                        </label>
                        <input
                          type="text"
                          value={form.sellerName}
                          onChange={(e) => handleChange('sellerName', e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          统一社会信用代码 / 税号
                        </label>
                        <input
                          type="text"
                          value={form.sellerTaxId}
                          onChange={(e) => handleChange('sellerTaxId', e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'items' && (
                <div data-region="items" data-selected={reviewRegion === 'items'} className={`space-y-3 ${regionOutline}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      货物、劳务或应税服务清单
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const newItems = [
                          ...(form.items || []),
                          { name: '新增明细条目', amount: 0, taxAmount: 0 },
                        ];
                        handleChange('items', newItems);
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                    >
                      + 添加一行明细
                    </button>
                  </div>

                  {form.items?.length ? <ol className="space-y-3">
                    {form.items.map((item, index) => (
                      <li key={index} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-slate-800">明细 {index + 1}</h4>
                          <button type="button" aria-label={`删除明细 ${index + 1}`}
                            onClick={() => handleChange('items', form.items.filter((_, row) => row !== index))}
                            className="rounded px-1.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50">
                            删除
                          </button>
                        </div>
                        <div className="grid gap-2.5 @min-[500px]:grid-cols-2">
                          {itemFields.map(({key, label, type}) => (
                            <label key={key} className={`block min-w-0 space-y-1 ${key === 'name' ? '@min-[500px]:col-span-2' : ''}`}>
                              <span className="block text-xs font-semibold text-slate-600">{label}</span>
                              <input
                                type={type}
                                step={type === 'number' ? 'any' : undefined}
                                value={item[key] ?? ''}
                                onChange={event => {
                                  const input = event.currentTarget;
                                  const value = type === 'number' ? (input.value === '' ? undefined : input.valueAsNumber) : input.value;
                                  handleChange('items', form.items.map((row, rowIndex) => rowIndex === index ? {...row, [key]: value} : row));
                                }}
                                className={`w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 ${type === 'number' ? 'font-mono' : ''}`}
                              />
                            </label>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ol> : <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">暂无商品劳务明细。</p>}
                </div>
              )}
            </fieldset>

            {/* Bottom Actions Footer */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 p-2 sm:p-4 border-t border-slate-200 bg-slate-50/80">
              <div className="text-xs text-slate-500">
                OCR 字符置信度（非字段准确率）: <span className="font-bold text-slate-800">{form.confidence ? `${form.confidence}%` : '未提供'}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl transition-colors"
                >
                  {reviewProgress ? '退出逐张校对' : '取消'}
                </button>

                {!reviewProgress && <button
                  type="button"
                  disabled={saving || processing}
                  onClick={() => void handleSaveForm()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs shadow-blue-500/20 transition-all"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? '正在保存…' : '保存修改'}</span>
                </button>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
