import React, { useState } from 'react';
import { InvoiceRecord, RecognitionEngine } from '../types/invoice';
import { X, Plus, PlusCircle } from 'lucide-react';
import { digitToChineseAmount } from '../utils/localInvoiceParser';

interface ManualAddModalProps {
  onClose: () => void;
  onAdd: (invoice: InvoiceRecord) => Promise<void>;
  currentEngine: RecognitionEngine;
}

export const ManualAddModal: React.FC<ManualAddModalProps> = ({
  onClose,
  onAdd,
  currentEngine,
}) => {
  const [form, setForm] = useState({
    invoiceNumber: '',
    invoiceCode: '',
    invoiceDate: new Date().toISOString().split('T')[0],
    invoiceType: '增值税普通发票',
    buyerName: '',
    buyerTaxId: '',
    sellerName: '',
    sellerTaxId: '',
    totalAmount: '',
    preTaxAmount: '',
    taxAmount: '',
    category: '办公耗材',
    remarks: '',
  });

  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const total = parseFloat(form.totalAmount) || 0;
    const preTax = form.preTaxAmount === '' ? total - (parseFloat(form.taxAmount) || 0) : parseFloat(form.preTaxAmount);
    const tax = parseFloat(form.taxAmount) || 0;

    const newRecord: InvoiceRecord = {
      id: `inv_manual_${Date.now()}`,
      fileName: `手动录入_${form.invoiceNumber || '新发票'}.png`,
      fileSize: 0,
      fileType: 'image/manual',
      imageUrl:
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250" viewBox="0 0 400 250" fill="%23f8fafc"><rect width="400" height="250" fill="%23f8fafc" stroke="%23cbd5e1" stroke-width="2"/><text x="200" y="130" font-family="sans-serif" font-size="16" fill="%2364748b" text-anchor="middle">手动录入发票记录</text></svg>',
      engineUsed: currentEngine,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'success',
      invoiceNumber: form.invoiceNumber || '未填写',
      invoiceCode: form.invoiceCode,
      invoiceDate: form.invoiceDate,
      invoiceType: form.invoiceType,
      checkCode: '',
      buyerName: form.buyerName,
      buyerTaxId: form.buyerTaxId,
      sellerName: form.sellerName,
      sellerTaxId: form.sellerTaxId,
      totalAmount: total,
      totalAmountWords: digitToChineseAmount(total),
      preTaxAmount: preTax,
      taxAmount: tax,
      category: form.category,
      remarks: form.remarks,
      confidence: 100,
      isVerified: true,
      items: [
        {
          name: form.category,
          amount: preTax,
          taxAmount: tax,
        },
      ],
    };

    setSaving(true); setError('');
    try {await onAdd(newRecord); onClose();}
    catch(e) {setError((e as Error).message);}
    finally {setSaving(false);}
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <PlusCircle className="w-5 h-5 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">手动录入发票台账</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={e => void handleSubmit(e)} className="p-6 space-y-4">
          {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                发票号码 *
              </label>
              <input
                required
                type="text"
                value={form.invoiceNumber}
                onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                placeholder="8位或20位"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                开票日期 *
              </label>
              <input
                required
                type="date"
                value={form.invoiceDate}
                onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                发票类型
              </label>
              <select
                value={form.invoiceType}
                onChange={(e) => setForm({ ...form, invoiceType: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              >
                <option value="增值税电子普通发票">增值税电子普通发票</option>
                <option value="增值税专用发票">增值税专用发票</option>
                <option value="电子客运报销凭证">电子客运报销凭证</option>
                <option value="通用定额发票">通用定额发票</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                财务分类
              </label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              >
                <option value="办公耗材">办公耗材</option>
                <option value="IT技术服务">IT技术服务</option>
                <option value="差旅交通费">差旅交通费</option>
                <option value="业务招待费">业务招待费</option>
                <option value="固定资产采购">固定资产采购</option>
                <option value="其它费用">其它费用</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                价税合计(¥) *
              </label>
              <input
                required
                type="number"
                step="0.01"
                value={form.totalAmount}
                onChange={(e) => setForm({ ...form, totalAmount: e.target.value })}
                placeholder="0.00"
                className="w-full px-3 py-1.5 text-xs font-bold text-blue-700 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                不含税金额(¥)
              </label>
              <input
                type="number"
                step="0.01"
                value={form.preTaxAmount}
                onChange={(e) => setForm({ ...form, preTaxAmount: e.target.value })}
                placeholder="0.00"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                税额(¥)
              </label>
              <input
                type="number"
                step="0.01"
                value={form.taxAmount}
                onChange={(e) => setForm({ ...form, taxAmount: e.target.value })}
                placeholder="0.00"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                购买方名称
              </label>
              <input
                type="text"
                value={form.buyerName}
                onChange={(e) => setForm({ ...form, buyerName: e.target.value })}
                placeholder="公司或企业抬头"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                销售方名称
              </label>
              <input
                type="text"
                value={form.sellerName}
                onChange={(e) => setForm({ ...form, sellerName: e.target.value })}
                placeholder="开票商户或企业"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              取消
            </button>
            <button
              type="submit" disabled={saving}
              className="px-5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs shadow-blue-500/20"
            >
              录入并存入表格
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
