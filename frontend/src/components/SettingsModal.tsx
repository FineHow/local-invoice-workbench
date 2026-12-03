import React, {useState, useEffect, useRef} from 'react';
import {X, Settings, Loader2, Cloud, Cpu, Monitor, Info, ExternalLink, FolderOpen, Copy} from 'lucide-react';
import {api} from '../services/invoiceService';
import {AboutWorkbench} from './AboutWorkbench';

export type SettingsTab = 'local'|'cloud'|'system'|'about';
type CloudProvider = 'umi'|'textin';
interface Config {
  localBackend: 'umi'|'rapid'; localUrl: string; localExe: string; autoStart: boolean;
  cloudProvider: CloudProvider; umiUrl: string;
  textinUrl: string; textinAppId: string; textinSecretSet: boolean; umiTokenSet: boolean;
  settingsWarnings?: string[];
}
interface SystemInfo {
  system: string; architecture: string; cpuThreads: number; memoryGB: number|null; freeDiskGB: number;
  dataDir: string;
  credentialStore: string; rarAvailable: boolean; memoryNote: string; localBackend: 'umi'|'rapid';
  recommendations: {offline:string; cloud:string; storage:string};
}
interface Props {
  onClose: () => void;
  initialTab: SettingsTab;
}

const umiSource = 'https://github.com/hiroi-sora/Umi-OCR';

function ReferenceLink({href, children}: {href: string; children: React.ReactNode}) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">
    {children}<ExternalLink size={12} aria-hidden="true"/>
  </a>;
}

export function SettingsModal({onClose, initialTab}: Props) {
  const [tab,setTab] = useState<SettingsTab>(initialTab);
  const [config,setConfig] = useState<Config|null>(null);
  const [system,setSystem] = useState<SystemInfo|null>(null);
  const [secret,setSecret] = useState<string|null>(null), [token,setToken] = useState<string|null>(null);
  const [phase,setPhase] = useState<'saving'|'checking'|null>(null), [message,setMessage] = useState('');
  const busy = phase !== null;
  const checkRequest = useRef<AbortController|null>(null);
  const [dirty,setDirty] = useState(false);
  const [openingDataDirectory, setOpeningDataDirectory] = useState(false);
  const [dataDirectoryNotice, setDataDirectoryNotice] = useState('');
  useEffect(() => {
    let active = true;
    const showError = (error: Error) => {if (active) setMessage(error.message);};
    api<Config>('/api/settings', {}, 15000).then(settings => {if (active) setConfig(settings);}).catch(showError);
    api<SystemInfo>('/api/system', {}, 15000).then(info => {if (active) setSystem(info);}).catch(showError);
    return () => {active=false;checkRequest.current?.abort();};
  },[]);
  const openDataDirectory = async () => {
    setOpeningDataDirectory(true);
    setDataDirectoryNotice('');
    try {
      await api('/api/system/open-data-directory', {method: 'POST'}, 10000);
      setDataDirectoryNotice('已打开本地数据文件夹。');
    } catch (error) {
      setDataDirectoryNotice((error as Error).message);
    } finally {
      setOpeningDataDirectory(false);
    }
  };
  const copyDataDirectory = async (path: string) => {
    try {
      await navigator.clipboard.writeText(path);
      setDataDirectoryNotice('已复制数据路径。');
    } catch {
      setDataDirectoryNotice('请选中上方路径后手动复制。');
    }
  };
  const update = (key: keyof Config,value: unknown) => {setMessage('');setDirty(true);setConfig(prev => prev && ({...prev,[key]:value}));};
  const save = async (check?: 'local'|'online') => {
    if (!config) return;
    setPhase('saving');setMessage('正在保存设置…');
    let saved = false;
    try {
      setConfig(await api<Config>('/api/settings',{method:'PUT',body:JSON.stringify({...config,textinSecret:secret,umiToken:token})},15000));
      saved = true;
      setSecret(null);setToken(null);setDirty(false);
      setMessage('设置已保存，可以返回工作台使用。');
      if (check) {
        setPhase('checking');
        setMessage(check==='local'?'设置已保存。正在检查并启动本地引擎，首次启动最多约 40 秒，可关闭此窗口。':'设置已保存。正在检查云端配置…');
        const controller = new AbortController();checkRequest.current = controller;
        const result = await api<{message:string}>('/api/settings/check',{method:'POST',body:JSON.stringify({engine:check}),signal:controller.signal},50000);
        setMessage('设置已保存。'+result.message);
      }
    } catch(e) {if (!checkRequest.current?.signal.aborted) setMessage((saved?'设置已保存，但引擎检查未通过：':'保存失败：')+(e as Error).message);} finally {setPhase(null);checkRequest.current=null;}
  };
  const input = (key:keyof Config,label:string,hint='') => <label className="block space-y-1.5"><span className="font-medium">{label}</span><input value={String(config?.[key]??'')} onChange={e=>update(key,e.target.value)} placeholder={hint} className="w-full px-3 py-2.5 border border-slate-300 rounded-lg bg-white"/></label>;
  return <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
    <section role="dialog" aria-modal="true" aria-labelledby="settings-title" className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[92vh] overflow-y-auto text-sm">
      <header className="flex justify-between items-center p-5 border-b"><h2 id="settings-title" className="font-bold text-base flex gap-2 items-center"><Settings size={18}/>工作台设置</h2><button disabled={phase==='saving'} aria-label="关闭设置" onClick={onClose}><X size={20}/></button></header>
      <nav aria-label="设置分类" className="grid grid-cols-2 gap-1 px-5 pt-4 sm:grid-cols-4">
        {([['local','本地识别',Cpu],['cloud','云端服务',Cloud],['system','电脑配置',Monitor],['about','软件开发说明',Info]] as const).map(([key,label,Icon])=><button key={key} aria-pressed={tab===key} onClick={()=>setTab(key)} className={`flex items-center justify-center gap-2 p-2.5 rounded-lg ${tab===key?'bg-blue-600 text-white':'bg-slate-100 text-slate-600'}`}><Icon size={16}/>{label}</button>)}
      </nav>
      <div className="p-5 space-y-4">{tab === 'about' ? <AboutWorkbench/> : <>
        {config?.settingsWarnings?.length ? <p role="status" className="text-xs text-amber-700">{config.settingsWarnings.join('\n')}</p> : null}{dirty&&<p role="status" className="text-xs text-amber-700">有未保存的更改，请点击“保存设置”后使用。</p>}
        {tab === 'local' && <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
          <ReferenceLink href={umiSource}>Umi-OCR 开源仓库</ReferenceLink>
          <ReferenceLink href={`${umiSource}/releases`}>Umi-OCR 发行版</ReferenceLink>
        </div>}
        {tab === 'cloud' && <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
          <ReferenceLink href={umiSource}>Umi-OCR 开源仓库</ReferenceLink>
          <ReferenceLink href="https://github.com/hiroi-sora/Umi-OCR_runtime_linux/blob/main/README-docker.md">Umi-OCR 云端部署</ReferenceLink>
          <ReferenceLink href="https://www.textin.com/">TextIn 官网</ReferenceLink>
          <ReferenceLink href="https://docs.textin.com/api-reference/endpoint/xparse/v1/parse-sync">TextIn xParse 文档</ReferenceLink>
        </div>}
        {tab!=='system' && (config && system ? <>
        {tab==='cloud' && <fieldset disabled={busy} className="space-y-4">
          <p className="text-xs text-slate-500">用户可配置自己的服务器或 API，设置保存在这台电脑，切换到云端模式后使用。</p>
          <div className="grid grid-cols-2 gap-3">
            <button aria-pressed={config.cloudProvider==='umi'} onClick={()=>update('cloudProvider','umi')} className={`p-3 rounded-xl border text-left ${config.cloudProvider==='umi'?'bg-blue-50 border-blue-500':'border-slate-200'}`}><strong className="block">自有云端服务器</strong><span className="text-xs text-slate-500">UmiOCR 原生 HTTP 接口</span></button>
            <button aria-pressed={config.cloudProvider==='textin'} onClick={()=>update('cloudProvider','textin')} className={`p-3 rounded-xl border text-left ${config.cloudProvider==='textin'?'bg-blue-50 border-blue-500':'border-slate-200'}`}><strong className="block">TextIn API</strong><span className="text-xs text-slate-500">App ID + Secret Code</span></button>
          </div>
          {config.cloudProvider==='umi' ? <>
            {input('umiUrl','云端服务器地址','https://ocr.example.com 或以 /api/ocr 结尾的地址')}
            <label className="block space-y-1.5"><span>Bearer Token（服务器要求认证时填写）</span><input type="password" autoComplete="new-password" value={token??''} placeholder={config.umiTokenSet?'已保存；留空保持':'可选'} onChange={e=>{setMessage('');setDirty(true);setToken(e.target.value||null);}} className="w-full p-2.5 border rounded-lg"/></label>
            <button onClick={()=>{setMessage('');setDirty(true);setToken('');}} className="text-xs text-slate-500 underline">清除已保存 Token</button>
          </> : <>
            {input('textinAppId','TextIn App ID','x-ti-app-id')}
            <label className="block space-y-1.5"><span>TextIn Secret Code</span><input type="password" autoComplete="new-password" value={secret??''} placeholder={config.textinSecretSet?'已保存；留空保持':'x-ti-secret-code'} onChange={e=>{setMessage('');setDirty(true);setSecret(e.target.value||null);}} className="w-full p-2.5 border rounded-lg"/></label>
            {input('textinUrl','TextIn API 地址')}
            <button onClick={()=>{setMessage('');setDirty(true);setSecret('');}} className="text-xs text-slate-500 underline">清除已保存 Secret Code</button>
            <p className="text-xs text-slate-500">检查配置不会调用计费识别；上传票据时验证账号权限和额度。</p>
          </>}
          <p className="text-xs text-slate-500">密钥保存方式：{system.credentialStore}。云端模式会上传票据页面到已配置的服务。</p>
          <button onClick={()=>void save('online')} className="px-4 py-2.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg">保存并检查云端配置</button>
        </fieldset>}
        {tab==='local' && <fieldset disabled={busy} className="space-y-4">
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200"><strong>{config.localBackend==='rapid'?'RapidOCR · Apple 芯片本地引擎':'UmiOCR · Windows 本地引擎'}</strong><p className="mt-2 text-xs text-emerald-800">模型随软件携带，识别无需外网。解压、PDF 分页、字段解析和导出均在本机完成。</p></div>
          {config.localBackend==='umi' && <>
            {input('localUrl','本机 UmiOCR 地址','http://127.0.0.1:1224')}
            {input('localExe','Umi-OCR.exe 完整路径（留空自动查找）')}
            <label className="flex gap-2 items-center"><input type="checkbox" checked={config.autoStart} onChange={e=>update('autoStart',e.target.checked)}/>自动在后台启动 UmiOCR</label>
            <p className="text-xs text-emerald-800">无需另装 UmiOCR。完整解压软件后，路径留空即可使用文件夹内的引擎；换电脑后也会自动查找。</p>
          </>}
          <p className="text-xs text-slate-500">{system.recommendations.offline}</p>
          <button onClick={()=>void save('local')} className="px-4 py-2.5 bg-emerald-50 text-emerald-800 border rounded-lg">保存并检查本地引擎</button>
        </fieldset>}
        </> : <p>正在读取识别设置…</p>)}
        {tab==='system' && (system ? <div className="space-y-4">
          <div className="space-y-2.5 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
            <h3 className="flex items-center gap-2 font-semibold text-blue-950"><FolderOpen size={17} aria-hidden="true"/>台账数据目录</h3>
            <p className="text-xs text-slate-600">台账数据库、票据预览图和软件设置保存在此文件夹。</p>
            <p className="select-text break-all rounded-md border border-blue-100 bg-white px-3 py-2 font-mono text-xs text-slate-800">{system.dataDir}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={openingDataDirectory} onClick={() => void openDataDirectory()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60">
                <FolderOpen size={14} aria-hidden="true"/>{openingDataDirectory ? '正在打开…' : '打开文件夹'}
              </button>
              <button type="button" onClick={() => void copyDataDirectory(system.dataDir)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-medium text-blue-700 hover:bg-blue-50">
                <Copy size={14} aria-hidden="true"/>复制路径
              </button>
            </div>
            {dataDirectoryNotice && <p role="status" className="text-xs text-slate-700">{dataDirectoryNotice}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-xs"><dt>系统</dt><dd>{system.system} / {system.architecture}</dd><dt>CPU 逻辑线程</dt><dd>{system.cpuThreads}</dd><dt>内存</dt><dd>{system.memoryGB??'未能读取'} GB</dd><dt>可用磁盘</dt><dd>{system.freeDiskGB} GB</dd><dt>RAR 解码器</dt><dd>{system.rarAvailable?'内置 UnRAR 已就绪':'未找到，请重新解压完整软件包'}</dd></dl>
          <div className="space-y-3 text-xs leading-relaxed"><p><strong>离线识别：</strong>{system.recommendations.offline}</p><p><strong>云端识别：</strong>{system.recommendations.cloud}</p><p><strong>磁盘：</strong>{system.recommendations.storage}</p><p className="text-slate-500">{system.memoryNote}</p><p className="text-slate-500">本地 OCR 使用 CPU，无需独立显卡或 NVIDIA CUDA。Windows Paddle 引擎如出现 CPU 指令集不兼容，应换用兼容的 UmiOCR Rapid 版本。</p></div>
        </div> : <p>正在读取电脑配置…</p>)}
        {message && <p role="status" className="p-3 bg-slate-100 rounded-lg whitespace-pre-wrap text-xs">{message}</p>}
      </>}</div>
      <footer className="p-4 border-t flex justify-end gap-3"><button disabled={phase==='saving'} onClick={onClose} className="px-4 py-2 border rounded-lg">关闭</button>{(tab==='local' || tab==='cloud') && <button disabled={busy||!config} onClick={()=>void save()} className="px-4 py-2 rounded-lg text-white bg-blue-600 disabled:opacity-50 inline-flex items-center gap-2">{busy&&<Loader2 size={14} className="animate-spin"/>}{phase==='saving'?'正在保存…':phase==='checking'?'正在检查引擎…':'保存设置'}</button>}</footer>
    </section>
  </div>;
}
