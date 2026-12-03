import React, {useState, useEffect, useRef} from 'react';
import {InvoiceRecord, RecognitionEngine} from './types/invoice';
import {api, startJob, reRecognize, Job} from './services/invoiceService';
import {Header} from './components/Header';
import {DropzoneUpload} from './components/DropzoneUpload';
import {InvoiceTable} from './components/InvoiceTable';
import {InvoiceDetailModal} from './components/InvoiceDetailModal';
import {ExportModal} from './components/ExportModal';
import {ManualAddModal} from './components/ManualAddModal';
import {SettingsModal, type SettingsTab} from './components/SettingsModal';
import {AlertCircle, CheckCircle2, X} from 'lucide-react';

export default function App() {
  const [engine, setEngine] = useState<RecognitionEngine>(() => localStorage.getItem('workbench_engine') === 'online' ? 'online' : 'local');
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [ready, setReady] = useState(false);
  const [job, setJob] = useState<Job|null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<any>(null);
  const [detail, setDetail] = useState<InvoiceRecord|null>(null);
  const [review, setReview] = useState<{ids: string[]; index: number}|null>(null);
  const [exportList, setExportList] = useState<InvoiceRecord[]|null>(null);
  const [manual, setManual] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab|null>(null);
  const [notice, setNotice] = useState<{message: string; error: boolean}|null>(null);
  const lock = useRef(false);
  const pollError = useRef(false);
  const tell = (message: string, error = false) => setNotice({message, error});
  const refresh = async () => setInvoices(await api<InvoiceRecord[]>('/api/records'));
  useEffect(() => {
    let mounted = true;
    Promise.all([api<InvoiceRecord[]>('/api/records'), api<Job[]>('/api/jobs')]).then(([records, jobs]) => {
      if (!mounted) return;
      setInvoices(records); setReady(true);
      const active = jobs.find(j => ['queued', 'running'].includes(j.status));
      if (active) setJob(active);
      else if (jobs[0]?.status === 'interrupted') tell(jobs[0].message, true);
    }).catch(e => tell(`无法连接本机服务：${e.message}。请使用启动工作台.cmd 启动软件。`, true));
    return () => {mounted = false;};
  }, []);
  useEffect(() => {
    if (!job) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const latest = await api<Job>(`/api/jobs/${job.id}`);
        const records = await api<InvoiceRecord[]>('/api/records');
        if (stopped) return;
        setInvoices(records); setJob(latest); pollError.current = false;
        setProgress({current: latest.processed, total: latest.processed+1, percent: 0, statusText: latest.message, currentFileName: latest.currentFile});
        if (!['queued', 'running'].includes(latest.status)) {
          setJob(null); setProgress(null); tell(latest.message, latest.failed > 0 || latest.status === 'error'); return;
        }
      } catch (e) {
        if (!stopped && !pollError.current) {tell(`读取识别进度失败，将自动重连：${(e as Error).message}`, true); pollError.current = true;}
      }
      if (!stopped) timer = setTimeout(poll, 1000);
    };
    void poll();
    return () => {stopped = true; clearTimeout(timer);};
  }, [job?.id]);
  const processing = busy || !!job;
  const changeEngine = (next: RecognitionEngine) => {setEngine(next); localStorage.setItem('workbench_engine', next);};
  const upload = async (files: File[]) => {
    if (lock.current || processing || !ready || !files.length) return;
    lock.current = true; setBusy(true);
    setProgress({current: 0, total: files.length, percent: 0, statusText: '正在保存到本机识别队列…'});
    try {setJob(await startJob(files, engine));}
    catch (e) {tell((e as Error).message, true); setProgress(null);}
    finally {lock.current = false; setBusy(false);}
  };
  const retry = async (targets: InvoiceRecord[], target: RecognitionEngine) => {
    if (processing || lock.current) return;
    lock.current = true; setBusy(true); let success = 0;
    try {
      for (const [idx, record] of targets.entries()) {
        setProgress({current: idx+1, total: targets.length, percent: Math.round(idx/targets.length*100), statusText: '正在重新识别', currentFileName: record.fileName});
        try {
          const updated = await reRecognize(record, target);
          setInvoices(prev => prev.map(r => r.id === updated.id ? updated : r)); setDetail(prev => prev?.id === updated.id ? updated : prev);
          if (updated.status === 'success') success++;
        } catch (e) {tell(`${record.fileName}：${(e as Error).message}`, true);}
      }
      tell(`重新识别完成：成功 ${success}，失败/待补录 ${targets.length-success}`, success < targets.length);
    } finally {lock.current = false; setBusy(false); setProgress(null);}
  };
  const remove = async (ids: string[]) => {
    if (processing) return;
    try {await api('/api/records/delete', {method: 'POST', body: JSON.stringify({ids})}); await refresh();}
    catch (e) {tell((e as Error).message, true);}
  };
  const closeDetail = () => {
    setDetail(null);
    setReview(null);
  };
  const openDetail = (invoice: InvoiceRecord) => {
    setReview(null);
    setDetail(invoice);
  };
  const startReview = (orderedInvoices: InvoiceRecord[]) => {
    if (detail || processing || lock.current || !orderedInvoices.length) return;
    setReview({ids: orderedInvoices.map(record => record.id), index: 0});
    setDetail(orderedInvoices[0]);
  };
  const save = async (record: InvoiceRecord) => {
    if (processing || lock.current) throw new Error('识别进行中，请稍后保存');
    const saved = await api<InvoiceRecord>(`/api/records/${record.id}`, {method: 'PUT', body: JSON.stringify(record)});
    setInvoices(prev => prev.map(r => r.id === saved.id ? saved : r));
    if (review) {
      const nextIndex = review.index + 1;
      const next = invoices.find(invoice => invoice.id === review.ids[nextIndex]);
      if (next) {
        setReview({...review, index: nextIndex});
        setDetail(next);
        return;
      }
      closeDetail();
      tell(`逐张校对完成，已保存 ${nextIndex} 张发票`);
      return;
    }
    closeDetail();
    tell('修改已保存到本机台账');
  };
  return <div className="min-h-screen bg-slate-100/70 text-slate-900 flex flex-col font-sans">
    <Header currentEngine={engine} onEngineChange={changeEngine} totalCount={invoices.length} totalAmount={invoices.reduce((s,r) => s+r.totalAmount, 0)} onOpenExport={() => setExportList(invoices)} onOpenManualAdd={() => setManual(true)} onOpenSettings={() => setSettingsTab(engine === 'local' ? 'local' : 'cloud')}/>
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
      {notice && <div role="status" className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm border ${notice.error ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-blue-50 border-blue-200 text-blue-800'}`}>
        {notice.error ? <AlertCircle size={18}/> : <CheckCircle2 size={18}/>}<span className="flex-1">{notice.message}</span><button aria-label="关闭提示" onClick={() => setNotice(null)}><X size={16}/></button>
      </div>}
      <DropzoneUpload onFilesSelected={upload} isProcessing={processing || !ready || !!detail} processingProgress={progress}
        expanded={invoices.length === 0 && !processing}/>
      {job && <button onClick={() => api(`/api/jobs/${job.id}/cancel`, {method:'POST'}).then(() => tell('将在当前页面处理结束后停止')).catch(e => tell(e.message, true))} className="self-start text-xs text-rose-600">停止当前批次（保留已完成结果）</button>}
      <div className="space-y-2">
        <div className="flex justify-between items-center"><h2 className="text-sm font-bold">发票台账表格与报销明细 <span className="font-normal text-slate-500">({invoices.length} 张)</span></h2>
          {invoices.length > 0 && <button disabled={processing} className="text-xs text-slate-500 disabled:opacity-40" onClick={() => {if (confirm('确定删除全部台账与对应预览图？')) void remove(invoices.map(r => r.id));}}>清空列表</button>}</div>
        <div className={processing ? 'pointer-events-none opacity-70' : ''}>
          <InvoiceTable invoices={invoices} currentEngine={engine} onStartReview={startReview} onViewDetail={openDetail}
            onDeleteInvoice={id => void remove([id])} onBatchDelete={ids => void remove(ids)} onReRecognize={(r,e) => void retry([r],e)}
            onBatchReRecognize={(ids,e) => void retry(invoices.filter(r => ids.includes(r.id)),e)} onExportSelected={setExportList}/>
        </div>
      </div>
    </main>
    <footer className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-slate-200 bg-white px-4 py-4 text-xs text-slate-500">
      <span>票据识别工作台 · 个人使用永久免费</span>
      <button type="button" onClick={() => setSettingsTab('system')} className="font-medium text-blue-700 hover:underline">本地数据位置</button>
      <button type="button" onClick={() => setSettingsTab('about')} className="font-medium text-blue-700 hover:underline">软件开发说明</button>
    </footer>
    {detail && <InvoiceDetailModal key={detail.id} invoice={detail} reviewProgress={review ? {current: review.index + 1, total: review.ids.length} : undefined}
      processing={processing} onClose={closeDetail} onSave={save}/>}
    {exportList && <ExportModal invoices={exportList} onClose={() => setExportList(null)}/>}
    {settingsTab && <SettingsModal initialTab={settingsTab} onClose={() => setSettingsTab(null)}/>}
    {manual && <ManualAddModal currentEngine={engine} onClose={() => setManual(false)} onAdd={async record => {
      const saved = await api<InvoiceRecord>('/api/records', {method:'POST', body:JSON.stringify(record)}); setInvoices(prev => [saved,...prev]); tell('手动录入已保存');
    }}/>}
  </div>;
}
