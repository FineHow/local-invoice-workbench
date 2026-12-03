import React from 'react';
import { RecognitionEngine } from '../types/invoice';
import {
  Cloud,
  Cpu,
  Download,
  PlusCircle,
  Settings
} from 'lucide-react';

interface HeaderProps {
  currentEngine: RecognitionEngine;
  onEngineChange: (engine: RecognitionEngine) => void;
  totalCount: number;
  totalAmount: number;
  onOpenExport: () => void;
  onOpenManualAdd: () => void;
  onOpenSettings: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentEngine,
  onEngineChange,
  totalCount,
  totalAmount,
  onOpenExport,
  onOpenManualAdd,
  onOpenSettings,
}) => {
  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between min-h-16 py-3 gap-3">
          {/* Logo & Brand */}
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}workbench-logo.png`}
              alt=""
              className="h-10 w-12 shrink-0 object-contain"
            />
            <div>
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                票据识别工作台
              </h1>
              <p className="text-xs text-slate-500 hidden sm:block">
                自动提取金额、日期、发票代码与明细 · 本地离线 / 云端服务自由切换
              </p>
            </div>
          </div>

          {/* Engine Selector & Actions */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Engine Switcher */}
            <div role="group" aria-label="识别模式" className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80">
              <button
                type="button"
                aria-pressed={currentEngine === 'local'}
                onClick={() => onEngineChange('local')}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  currentEngine === 'local'
                    ? 'bg-white text-emerald-700 shadow-xs shadow-slate-300 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="本地模式：使用本机 OCR 引擎，断网也可识别"
              >
                <Cpu className={`w-3.5 h-3.5 ${currentEngine === 'local' ? 'text-emerald-600' : 'text-slate-400'}`} />
                <span>本地模式</span>
                <span className="px-1 py-0.2 rounded text-[10px] bg-emerald-100 text-emerald-800 font-normal">
                  私密离线
                </span>
              </button>

              <button
                type="button"
                aria-pressed={currentEngine === 'online'}
                onClick={() => onEngineChange('online')}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  currentEngine === 'online'
                    ? 'bg-white text-blue-700 shadow-xs shadow-slate-300 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="云端模式：使用已配置的服务器 UmiOCR 或 TextIn API"
              >
                <Cloud className={`w-3.5 h-3.5 ${currentEngine === 'online' ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>云端模式</span>
                <span className="px-1 py-0.2 rounded text-[10px] bg-blue-100 text-blue-700 font-normal">
                  云端服务
                </span>
              </button>
            </div>

            {/* Quick Stats */}
            <div className="hidden xl:flex items-center gap-2 pl-2 border-l border-slate-200">
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                  已录入发票
                </div>
                <div className="text-xs font-bold text-slate-800">
                  {totalCount} 张 · ¥{totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2">
              <button type="button" onClick={onOpenSettings} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"><Settings className="w-3.5 h-3.5"/>设置</button>
              <button
                type="button"
                onClick={onOpenExport}
                disabled={totalCount === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">导出表格</span>
              </button>

              <button
                type="button"
                onClick={onOpenManualAdd}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs shadow-blue-500/20"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">手动补录</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
