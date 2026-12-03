import React, { useState } from 'react';
import { InvoiceRecord } from '../types/invoice';
import { downloadRecords } from '../services/invoiceService';
import {
  X,
  Download,
  FileSpreadsheet,
  FileCode,
  Copy,
  Check,
  CheckSquare,
  Square
} from 'lucide-react';

interface ExportModalProps {
  invoices: InvoiceRecord[];
  onClose: () => void;
}

const AVAILABLE_COLUMNS = [
  { key: 'invoiceNumber', label: '发票号码', default: true },
  { key: 'invoiceCode', label: '发票代码', default: true },
  { key: 'invoiceDate', label: '开票日期', default: true },
  { key: 'invoiceType', label: '发票类型', default: true },
  { key: 'buyerName', label: '购买方名称', default: true },
  { key: 'buyerTaxId', label: '购买方纳税人识别号', default: true },
  { key: 'sellerName', label: '销售方名称', default: true },
  { key: 'sellerTaxId', label: '销售方纳税人识别号', default: true },
  { key: 'preTaxAmount', label: '不含税金额(元)', default: true },
  { key: 'taxAmount', label: '税额(元)', default: true },
  { key: 'totalAmount', label: '价税合计(元)', default: true },
  { key: 'totalAmountWords', label: '价税合计大写', default: false },
  { key: 'category', label: '报销财务分类', default: true },
  { key: 'checkCode', label: '校验码', default: false },
  { key: 'engineUsed', label: '识别引擎', default: true },
  { key: 'remarks', label: '备注', default: true },
];

export const ExportModal: React.FC<ExportModalProps> = ({ invoices, onClose }) => {
  const [selectedCols, setSelectedCols] = useState<string[]>(
    AVAILABLE_COLUMNS.filter((c) => c.default).map((c) => c.key)
  );
  const [copied, setCopied] = useState(false);

  const toggleCol = (key: string) => {
    setSelectedCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const getExportData = () => {
    const headers = AVAILABLE_COLUMNS.filter((c) => selectedCols.includes(c.key)).map(
      (c) => c.label
    );

    const rows = invoices.map((inv) => {
      return AVAILABLE_COLUMNS.filter((c) => selectedCols.includes(c.key)).map((c) => {
        const val = (inv as any)[c.key];
        if (typeof val === 'number') return val.toFixed(2);
        if (c.key === 'engineUsed') return val === 'online' ? '云端识别' : '本地离线';
        const text = val !== undefined && val !== null ? String(val).replace(/[\r\n\t]/g, ' ') : '';
        return /^\s*[=+\-@]/.test(text) || /^\d{12,}$/.test(text) ? `'${text}` : text;
      });
    });

    return { headers, rows };
  };

  const [exportError, setExportError] = useState('');
  const [busy, setBusy] = useState(false);
  const runExport = async (format: 'xlsx'|'csv'|'json') => {
    setBusy(true); setExportError('');
    try {await downloadRecords(invoices, selectedCols, format); onClose();}
    catch (e) {setExportError((e as Error).message);}
    finally {setBusy(false);}
  };
  const handleExportCSV = () => void runExport('xlsx');
  const handleExportJSON = () => void runExport('json');

  // Copy as tab-separated values (direct paste into Excel)
  const handleCopyToClipboard = () => {
    const { headers, rows } = getExportData();
    const tsvContent = [
      headers.join('\t'),
      ...rows.map((r) => r.join('\t')),
    ].join('\n');

    navigator.clipboard.writeText(tsvContent).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => setExportError('无法访问剪贴板，请使用 Excel 导出'));
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">导出发票台账表格</h3>
              <p className="text-xs text-slate-500">共 {invoices.length} 条发票记录</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Column selectors */}
        <div className="p-6 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold text-slate-700">
                勾选需要导出的列字段 ({selectedCols.length}/{AVAILABLE_COLUMNS.length})
              </label>
              <button
                type="button"
                onClick={() => {
                  if (selectedCols.length === AVAILABLE_COLUMNS.length) {
                    setSelectedCols([]);
                  } else {
                    setSelectedCols(AVAILABLE_COLUMNS.map((c) => c.key));
                  }
                }}
                className="text-[11px] text-blue-600 hover:text-blue-800 font-medium"
              >
                {selectedCols.length === AVAILABLE_COLUMNS.length ? '取消全选' : '全部勾选'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200 text-xs">
              {AVAILABLE_COLUMNS.map((col) => {
                const checked = selectedCols.includes(col.key);
                return (
                  <label
                    key={col.key}
                    className="flex items-center gap-2 p-1.5 hover:bg-white rounded-md cursor-pointer transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCol(col.key)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-slate-700 text-xs truncate">{col.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {exportError && <p role="alert" className="text-xs text-rose-600">{exportError}</p>}
          <button disabled={busy || !selectedCols.length} onClick={() => void runExport('csv')} className="w-full p-2 text-xs text-left border rounded-lg">导出 CSV（兼容其他财务系统）</button>
          {/* Export Options */}
          <div className="space-y-2 pt-2">
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={busy || selectedCols.length === 0}
              className="w-full flex items-center justify-between p-3 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100/70 text-emerald-900 transition-all font-medium text-xs group"
            >
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <div className="text-left">
                  <div className="font-bold">导出为 Excel 工作簿 (.xlsx)</div>
                  <div className="text-[11px] text-emerald-700 font-normal">
                    包含台账与商品明细两个工作表，发票号码与税号保留文本格式
                  </div>
                </div>
              </div>
              <Download className="w-4 h-4 text-emerald-600 group-hover:translate-y-0.5 transition-transform" />
            </button>

            <button
              type="button"
              onClick={handleCopyToClipboard}
              disabled={busy || selectedCols.length === 0}
              className="w-full flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition-all font-medium text-xs"
            >
              <div className="flex items-center gap-2.5">
                <Copy className="w-4 h-4 text-slate-500" />
                <div className="text-left">
                  <div className="font-bold">复制到剪贴板 (TSV 格式)</div>
                  <div className="text-[11px] text-slate-500 font-normal">
                    可直接在现有的 Excel / Google Sheets 表格中按 Ctrl+V 粘贴
                  </div>
                </div>
              </div>
              {copied ? (
                <span className="text-emerald-600 flex items-center gap-1 text-[11px]">
                  <Check className="w-3.5 h-3.5" /> 已复制!
                </span>
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            <button
              type="button"
              onClick={handleExportJSON}
              className="w-full flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition-all font-medium text-xs"
            >
              <div className="flex items-center gap-2.5">
                <FileCode className="w-4 h-4 text-slate-500" />
                <div className="text-left">
                  <div className="font-bold">导出为完整 JSON 数据</div>
                  <div className="text-[11px] text-slate-500 font-normal">
                    包含原始文字、核对提示与商品明细的结构化备份
                  </div>
                </div>
              </div>
              <Download className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
