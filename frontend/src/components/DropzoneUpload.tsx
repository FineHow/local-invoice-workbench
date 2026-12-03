import React, { useState, useRef, useEffect } from 'react';
import {
  UploadCloud,
  ClipboardCheck,
  CheckCircle2,
  Loader2
} from 'lucide-react';

interface DropzoneUploadProps {
  onFilesSelected: (files: File[]) => void;
  isProcessing: boolean;
  expanded: boolean;
  processingProgress: {
    current: number;
    total: number;
    percent: number;
    statusText: string;
    currentFileName?: string;
  } | null;
}

export const DropzoneUpload: React.FC<DropzoneUploadProps> = ({
  onFilesSelected,
  isProcessing,
  expanded,
  processingProgress,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [pasteNotice, setPasteNotice] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Global paste handler to support Ctrl+V / Cmd+V screenshot pasting
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (isProcessing) return;
      const items = e.clipboardData?.items;
      if (!items) return;

      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            imageFiles.push(file);
          }
        }
      }

      if (imageFiles.length > 0) {
        setPasteNotice(true);
        setTimeout(() => setPasteNotice(false), 2500);
        onFilesSelected(imageFiles);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isProcessing, onFilesSelected]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    if (isProcessing) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const validFiles = Array.from(e.dataTransfer.files).filter(
        (f) => /\.(png|jpe?g|webp|bmp|tiff?|pdf|zip|rar)$/i.test(f.name)
      );
      if (validFiles.length > 0) {
        onFilesSelected(validFiles);
      }
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      onFilesSelected(files);
      // Reset input value so same file can be selected again
      e.target.value = '';
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors sm:p-8 ${
        expanded ? 'min-h-68 flex-1 sm:min-h-76' : 'shrink-0'
      } ${
        isDragOver
          ? 'border-blue-500 bg-blue-50/80 ring-4 ring-blue-100'
          : 'border-slate-300 hover:border-blue-400 bg-white hover:bg-slate-50/50 shadow-xs'
      } ${isProcessing ? 'pointer-events-none opacity-80' : ''}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.pdf,.zip,.rar"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Processing Indicator */}
      {isProcessing && processingProgress ? (
        <div className="mx-auto w-full max-w-md space-y-3 py-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-blue-50 text-blue-600 flex items-center justify-center animate-spin">
            <Loader2 className="w-6 h-6" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-800">
              正在处理票据 · 已完成 {processingProgress.current} 项
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {processingProgress.statusText}
            </p>
            {processingProgress.currentFileName && (
              <p className="text-[11px] text-blue-600 font-medium truncate mt-0.5">
                当前文件: {processingProgress.currentFileName}
              </p>
            )}
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200">
            <div
              className="animate-pulse bg-gradient-to-r from-blue-600 to-indigo-600 h-2 rounded-full transition-all duration-300 ease-out"
              style={{ width: processingProgress.percent ? `${processingProgress.percent ? `${processingProgress.percent}%` : '正在处理，请稍候'}` : '100%' }}
            />
          </div>
          <div className="text-right text-[11px] font-semibold text-slate-400">
            {processingProgress.percent ? `${processingProgress.percent}%` : '正在处理，请稍候'}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <button type="button" aria-labelledby="invoice-upload-title" disabled={isProcessing}
            onClick={() => fileInputRef.current?.click()}
            className="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"/>
          <div className={`mx-auto flex items-center justify-center rounded-2xl bg-blue-50 text-blue-600 shadow-xs ${expanded ? 'size-16 sm:size-20' : 'size-14'}`}>
            <UploadCloud className={expanded ? 'size-9 sm:size-10' : 'size-8'} aria-hidden="true"/>
          </div>

          <div>
            <h2 id="invoice-upload-title" className={`font-bold text-slate-800 ${expanded ? 'text-xl sm:text-2xl' : 'text-base'}`}>
              点击选择票据文件，或将文件拖放至此区域
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              支持 JPG / PNG / WEBP / BMP / TIFF / PDF / ZIP / RAR · 压缩包自动展开，PDF 逐页识别
            </p>
          </div>

          {/* Fast actions shortcuts */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
              <ClipboardCheck className="w-3.5 h-3.5 text-slate-500" />
              支持键盘 <kbd className="px-1 py-0.5 bg-white rounded border border-slate-300 font-mono text-[10px]">Ctrl+V</kbd> 快速截屏粘贴
            </span>

          </div>
        </div>
      )}

      {/* Paste notification toast */}
      {pasteNotice && (
        <div className="absolute top-3 right-3 px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg shadow-md flex items-center gap-1.5 animate-bounce">
          <CheckCircle2 className="w-4 h-4" />
          已从剪贴板捕获图片并开始识别！
        </div>
      )}
    </div>
  );
};
