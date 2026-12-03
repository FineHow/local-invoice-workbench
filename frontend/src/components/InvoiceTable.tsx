import React, { useState, useMemo, useEffect } from 'react';
import { InvoiceRecord, RecognitionEngine } from '../types/invoice';
import {
  Search,
  CheckCircle2,
  AlertCircle,
  Eye,
  Trash2,
  RefreshCw,
  Sparkles,
  Cpu,
  Cloud,
  ArrowUpDown,
  Download,
  FileCheck
} from 'lucide-react';

interface InvoiceTableProps {
  invoices: InvoiceRecord[];
  currentEngine: RecognitionEngine;
  onStartReview: (orderedInvoices: InvoiceRecord[]) => void;
  onViewDetail: (invoice: InvoiceRecord) => void;
  onDeleteInvoice: (id: string) => void;
  onBatchDelete: (ids: string[]) => void;
  onReRecognize: (invoice: InvoiceRecord, targetEngine: RecognitionEngine) => void;
  onBatchReRecognize: (ids: string[], targetEngine: RecognitionEngine) => void;
  onExportSelected: (selectedInvoices: InvoiceRecord[]) => void;
}

export const InvoiceTable: React.FC<InvoiceTableProps> = ({
  invoices,
  currentEngine,
  onStartReview,
  onViewDetail,
  onDeleteInvoice,
  onBatchDelete,
  onReRecognize,
  onBatchReRecognize,
  onExportSelected,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [engineFilter, setEngineFilter] = useState('ALL');
  const [sortField, setSortField] = useState<'date' | 'amount' | 'created'>('created');
  const [sortAsc, setSortAsc] = useState(false);
  useEffect(() => {
    const available = new Set(invoices.map(inv => inv.id));
    setSelectedIds(prev => new Set([...prev].filter(id => available.has(id))));
  }, [invoices]);

  // Filtered and sorted invoice list
  const filteredInvoices = useMemo(() => {
    return invoices
      .filter((inv) => {
        // Search
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchNumber = inv.invoiceNumber.toLowerCase().includes(q);
          const matchBuyer = inv.buyerName.toLowerCase().includes(q);
          const matchSeller = inv.sellerName.toLowerCase().includes(q);
          const matchCode = inv.invoiceCode.toLowerCase().includes(q);
          const matchRemarks = (inv.remarks || '').toLowerCase().includes(q);
          if (!matchNumber && !matchBuyer && !matchSeller && !matchCode && !matchRemarks) {
            return false;
          }
        }

        // Type
        if (typeFilter !== 'ALL' && !inv.invoiceType.includes(typeFilter)) return false;

        // Engine
        if (engineFilter !== 'ALL' && inv.engineUsed !== engineFilter) return false;

        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'date') {
          cmp = (a.invoiceDate || '').localeCompare(b.invoiceDate || '');
        } else if (sortField === 'amount') {
          cmp = a.totalAmount - b.totalAmount;
        } else {
          cmp = (a.createdAt || '').localeCompare(b.createdAt || '');
        }
        return sortAsc ? cmp : -cmp;
      });
  }, [invoices, searchQuery, typeFilter, engineFilter, sortField, sortAsc]);

  // Aggregate stats
  const stats = useMemo(() => {
    const list = selectedIds.size > 0
      ? invoices.filter((i) => selectedIds.has(i.id))
      : filteredInvoices;

    const totalCount = list.length;
    const totalAmount = list.reduce((sum, i) => sum + (Number(i.totalAmount) || 0), 0);
    const totalPreTax = list.reduce((sum, i) => sum + (Number(i.preTaxAmount) || 0), 0);
    const totalTax = list.reduce((sum, i) => sum + (Number(i.taxAmount) || 0), 0);

    return { totalCount, totalAmount, totalPreTax, totalTax };
  }, [invoices, filteredInvoices, selectedIds]);

  // Toggle selection
  const handleToggleSelectAll = () => {
    if (filteredInvoices.length > 0 && filteredInvoices.every(inv => selectedIds.has(inv.id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredInvoices.map((i) => i.id)));
    }
  };

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedInvoicesList = invoices.filter((i) => selectedIds.has(i.id));
  const batchLocal = currentEngine === 'local';

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
      {/* Table Toolbar */}
      <div className="p-4 border-b border-slate-200 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="搜索发票号码、购买方、销售方或备注..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-1.5 text-xs bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
          </div>

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Type Filter */}
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="ALL">全部发票类型</option>
              <option value="专用发票">增值税专用发票</option>
              <option value="普通发票">增值税普通发票</option>
              <option value="客运">电子行程单 / 客运</option>
              <option value="铁路">铁路客票</option>
              <option value="定额">通用定额发票</option>
            </select>

            {/* Engine Filter */}
            <select
              value={engineFilter}
              onChange={(e) => setEngineFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="ALL">全部引擎</option>
              <option value="online">云端识别</option>
              <option value="local">本地离线 OCR</option>
            </select>

            {/* Sort Toggle */}
            <button
              type="button"
              onClick={() => {
                if (sortField === 'amount') setSortAsc(!sortAsc);
                else {
                  setSortField('amount');
                  setSortAsc(false);
                }
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                sortField === 'amount'
                  ? 'bg-blue-50 text-blue-700 border-blue-200 font-semibold'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>按金额{sortField === 'amount' ? (sortAsc ? '升序' : '降序') : ''}</span>
            </button>
            <button type="button" disabled={filteredInvoices.length === 0}
              onClick={() => onStartReview(filteredInvoices)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40">
              <FileCheck className="size-3.5"/>开始逐个校对
            </button>
          </div>
        </div>

        {/* Batch Action Bar if rows selected */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-blue-50/90 border border-blue-200 rounded-xl text-xs">
            <div className="flex items-center gap-2 text-blue-900 font-medium">
              <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold">
                {selectedIds.size}
              </span>
              <span>项发票已选中</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onExportSelected(selectedInvoicesList)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg shadow-2xs font-medium"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>导出选中 ({selectedIds.size})</span>
              </button>

              <button
                type="button"
                onClick={() => onBatchReRecognize(Array.from(selectedIds), currentEngine)}
                className={`inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-1 font-medium shadow-2xs ${batchLocal
                  ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                  : 'border-blue-200 text-blue-700 hover:bg-blue-50'}`}
              >
                {batchLocal ? <Cpu className="size-3.5"/> : <Sparkles className="size-3.5"/>}
                {batchLocal ? '批量本地重识' : '批量云端重识'}
              </button>

              <button
                type="button"
                onClick={() => onBatchDelete(Array.from(selectedIds))}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-red-50 text-red-600 border border-red-200 rounded-lg shadow-2xs font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>批量删除</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Table Data View */}
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
              <th className="py-3 px-3 w-10 text-center">
                <input
                  type="checkbox"
                  aria-label="选中当前列表中的全部发票"
                  checked={filteredInvoices.length > 0 && filteredInvoices.every(inv => selectedIds.has(inv.id))}
                  onChange={handleToggleSelectAll}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
              </th>
              <th scope="col" className="min-w-20 whitespace-nowrap px-2 py-3 text-center">二次核对</th>
              <th className="py-3 px-2 w-12 text-center">票样</th>
              <th className="py-3 px-3 min-w-[150px]">发票号码 / 代码</th>
              <th className="py-3 px-3 min-w-[90px]">开票日期</th>
              <th className="py-3 px-3 min-w-[110px]">发票类型</th>
              <th className="py-3 px-3 min-w-[180px]">购买方 / 销方</th>
              <th className="py-3 px-3 text-right min-w-[90px]">不含税金额</th>
              <th className="py-3 px-3 text-right min-w-[80px]">税额</th>
              <th className="py-3 px-3 text-right min-w-[110px]">价税合计 (¥)</th>
              <th className="py-3 px-3 min-w-[90px]">识别引擎</th>
              <th scope="col" className="sticky right-0 z-10 min-w-24 border-l border-slate-200 bg-slate-50 px-2 py-3 text-center">操作</th>
            </tr>
          </thead>
          <tbody>
            {filteredInvoices.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-12 text-center text-slate-400">
                  <div className="max-w-sm mx-auto space-y-2">
                    <FileCheck className="w-10 h-10 mx-auto text-slate-300 stroke-[1.5]" />
                    <div className="text-sm font-semibold text-slate-600">
                      {searchQuery || typeFilter !== 'ALL' || engineFilter !== 'ALL'
                        ? '未找到匹配的发票记录'
                        : '暂无发票数据'}
                    </div>
                    <p className="text-xs text-slate-400">
                      请导入图片、PDF、ZIP 或 RAR 文件，也可手动补录。
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              filteredInvoices.map((inv) => {
                const isSelected = selectedIds.has(inv.id);
                return (
                  <tr
                    key={inv.id}
                    onClick={() => onViewDetail(inv)}
                    className={`group cursor-pointer transition-colors hover:bg-blue-50 [&>td]:border-t [&>td]:border-slate-100 ${
                      isSelected ? 'bg-blue-50' : 'bg-white'
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-3 px-3 text-center" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) handleToggleRow(inv.id); }}>
                      <input
                        type="checkbox"
                        aria-label={`选中 ${inv.invoiceNumber || inv.fileName}`}
                        checked={isSelected}
                        onChange={() => handleToggleRow(inv.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </td>

                    <td className="px-2 py-3 text-center whitespace-nowrap">
                      {inv.isVerified ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 aria-hidden="true" className="size-3.5"/>已核对
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700" title={inv.errorMessage || undefined}>
                          <AlertCircle aria-hidden="true" className="size-3.5"/>待核对
                        </span>
                      )}
                    </td>

                    {/* Thumbnail preview */}
                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onViewDetail(inv); }}
                        className="w-10 h-10 rounded border border-slate-200 overflow-hidden bg-slate-100 shrink-0 inline-block hover:scale-105 transition-transform"
                        title="点击核对大图"
                      >
                        {inv.imageUrl ? <img
                          src={inv.imageUrl}
                          alt="发票缩略图"
                          className="w-full h-full object-cover"
                        /> : <FileCheck aria-label="无票样" className="mx-auto size-4 text-slate-400"/>}
                      </button>
                    </td>

                    {/* Number & Code */}
                    <td className="py-3 px-3">
                      <div className="font-mono font-bold text-slate-900 truncate max-w-[160px]">
                        {inv.invoiceNumber || '—'}
                      </div>
                      {inv.invoiceCode && (
                        <div className="font-mono text-[10px] text-slate-400">
                          代码: {inv.invoiceCode}
                        </div>
                      )}
                    </td>

                    {/* Date */}
                    <td className="py-3 px-3 font-mono text-slate-700">
                      {inv.invoiceDate || '—'}
                    </td>

                    {/* Type Badge */}
                    <td className="py-3 px-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium border ${
                          inv.invoiceType.includes('专用')
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : inv.invoiceType.includes('电子')
                            ? 'bg-blue-50 text-blue-800 border-blue-200'
                            : inv.invoiceType.includes('客运') || inv.invoiceType.includes('行程')
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {inv.invoiceType || '普通发票'}
                      </span>
                    </td>

                    {/* Buyer & Seller */}
                    <td className="py-3 px-3 max-w-[200px]">
                      <div className="font-medium text-slate-800 truncate" title={inv.buyerName}>
                        <span className="text-[10px] text-slate-400 mr-1">购:</span>
                        {inv.buyerName || '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate" title={inv.sellerName}>
                        <span className="text-[10px] text-slate-400 mr-1">销:</span>
                        {inv.sellerName || '—'}
                      </div>
                    </td>

                    {/* Pre-tax */}
                    <td className="py-3 px-3 text-right font-mono text-slate-600">
                      ¥{Number(inv.preTaxAmount || 0).toFixed(2)}
                    </td>

                    {/* Tax Amount */}
                    <td className="py-3 px-3 text-right font-mono text-slate-600">
                      ¥{Number(inv.taxAmount || 0).toFixed(2)}
                    </td>

                    {/* Total Amount */}
                    <td className="py-3 px-3 text-right">
                      <div className="font-mono font-bold text-slate-900 text-sm">
                        ¥{Number(inv.totalAmount || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                      </div>
                    </td>

                    {/* Engine used */}
                    <td className="py-3 px-3">
                      {inv.engineUsed === 'online' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700">
                          <Cloud className="w-3 h-3 text-blue-500" />
                          云端识别
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                          <Cpu className="w-3 h-3 text-emerald-500" />
                          本地离线
                        </span>
                      )}
                    </td>

                    {/* Action buttons */}
                    <td className={`sticky right-0 z-10 border-l border-slate-200 px-2 py-3 text-center group-hover:bg-blue-50 ${isSelected ? 'bg-blue-50' : 'bg-white'}`}>
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onViewDetail(inv); }}
                          aria-label="查看大图与核对"
                          className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                          title="查看大图与核对"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onReRecognize(inv, inv.engineUsed === 'local' ? 'online' : 'local'); }}
                          className="p-1 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded transition-colors"
                          title={`切换至${inv.engineUsed === 'local' ? '云端' : '本地'}重新识别`}
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onDeleteInvoice(inv.id); }}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                          title="删除记录"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Aggregate Bottom Stats Bar */}
      {invoices.length > 0 && (
        <div className="p-4 bg-slate-50/90 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 text-slate-500">
            <span>
              显示 {filteredInvoices.length} / 共 {invoices.length} 张发票
            </span>
            {selectedIds.size > 0 && (
              <span className="text-blue-600 font-semibold">
                (已选中 {selectedIds.size} 项进行统计)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:gap-6 font-mono">
            <div>
              <span className="text-slate-400 mr-1.5 font-sans">不含税金额合计:</span>
              <span className="font-semibold text-slate-700">
                ¥{stats.totalPreTax.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div>
              <span className="text-slate-400 mr-1.5 font-sans">进项税额合计:</span>
              <span className="font-semibold text-emerald-700">
                ¥{stats.totalTax.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="pl-3 border-l border-slate-200">
              <span className="text-slate-500 mr-1.5 font-sans font-medium">价税合计总额:</span>
              <span className="font-bold text-slate-900 text-sm">
                ¥{stats.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
