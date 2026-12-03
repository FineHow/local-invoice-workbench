import {InvoiceRecord, RecognitionEngine} from '../types/invoice';
export async function api<T>(path: string, init: RequestInit = {}, timeoutMs = 0): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  init.signal?.addEventListener('abort', abort, {once:true});
  if (init.signal?.aborted) controller.abort();
  const timer = timeoutMs ? setTimeout(abort, timeoutMs) : undefined;
  try {
    const response = await fetch(path, {...init, signal:controller.signal, headers: {...(init.body instanceof FormData ? {} : {'Content-Type': 'application/json'}), ...init.headers}});
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(typeof error.detail === 'string' ? error.detail : `请求失败 (${response.status})`);
    }
    return await response.json();
  } catch (error) {
    if (controller.signal.aborted && !init.signal?.aborted) throw new Error('请求超时，请重试或查看数据目录中的日志。');
    throw error;
  } finally {
    clearTimeout(timer);init.signal?.removeEventListener('abort',abort);
  }
}
export interface Job {
  id: string; status: string; processed: number; success: number; failed: number;
  currentFile: string; message: string; recordIds: string[];
}
export async function startJob(files: File[], engine: RecognitionEngine) {
  const body = new FormData(); files.forEach(file => body.append('files', file)); body.append('engine', engine);
  return api<Job>('/api/jobs', {method: 'POST', body});
}
export function reRecognize(record: InvoiceRecord, engine: RecognitionEngine) {
  return api<InvoiceRecord>(`/api/records/${record.id}/recognize`, {method: 'POST', body: JSON.stringify({engine})});
}
export async function downloadRecords(records: InvoiceRecord[], columns: string[], format: 'xlsx'|'csv'|'json') {
  const response = await fetch('/api/export', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ids: records.map(r => r.id), columns, format})});
  if (!response.ok) {const data = await response.json().catch(() => ({})); throw new Error(data.detail || '导出失败');}
  const url = URL.createObjectURL(await response.blob()); const a = document.createElement('a'); a.href = url;
  a.download = `发票台账_${new Date().toLocaleDateString('zh-CN').replaceAll('/', '-')}.${format}`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
