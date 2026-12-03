import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import type { InvoiceRecord } from '../types/invoice';
import { findInvoiceRegions, reviewRegions, type RegionRect, type ReviewRegion } from '../utils/invoiceRegions';

type Size = { width: number; height: number };
type Point = { x: number; y: number };
type View = Point & { zoom: number; turn: number; focused?: boolean };

const initialView: View = { x: 0, y: 0, zoom: 1, turn: 0 };
const toolStyle = 'rounded p-1.5 text-slate-200 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-40';
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function viewGeometry(view: View, viewport: Size, image: Size) {
  const width = view.turn % 2 ? image.height : image.width;
  const height = view.turn % 2 ? image.width : image.height;
  const availableWidth = Math.max(1, viewport.width - 32);
  const availableHeight = Math.max(1, viewport.height - 32);
  const fit = Math.min(availableWidth / width, availableHeight / height);
  const scale = fit * view.zoom;
  // Region views can center a strip near the edge even when the page fits on that axis.
  const maxX = Math.max(0, (width * scale - availableWidth) / 2, view.focused ? width * scale / 2 - 16 : 0);
  const maxY = Math.max(0, (height * scale - availableHeight) / 2, view.focused ? height * scale / 2 - 16 : 0);
  return { fit, scale, x: clamp(view.x * scale, -maxX, maxX), y: clamp(view.y * scale, -maxY, maxY) };
}

function rotatePoint(point: Point, turn: number): Point {
  switch (turn) {
    case 1: return { x: -point.y, y: point.x };
    case 2: return { x: -point.x, y: -point.y };
    case 3: return { x: point.y, y: -point.x };
    default: return point;
  }
}

interface Props {
  invoice: InvoiceRecord;
  region: ReviewRegion | null;
  onRegionChange: (region: ReviewRegion | null) => void;
  ref?: Ref<InvoicePreviewControls>;
}

export interface InvoicePreviewControls {
  focusRegion: (region: ReviewRegion) => void;
}

export function InvoicePreview({ invoice, region, onRegionChange, ref }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointer: number; x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [image, setImage] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState(initialView);
  const [dragging, setDragging] = useState(false);
  const regions = useMemo(() => image && findInvoiceRegions(invoice, image.width, image.height), [invoice, image]);
  const geometry = image && viewGeometry(view, viewport, image);
  const highlight = region && regions ? regions[region] : null;

  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => setViewport({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The stored offset is in image coordinates so resizing the split keeps the same point in view.
  const zoomBy = (factor: number, pivot: Point = { x: 0, y: 0 }) => {
    if (!image) return;
    setView(current => {
      const zoom = clamp(current.zoom * factor, .5, 10);
      const { x, y, scale } = viewGeometry(current, viewport, image);
      const ratio = zoom / current.zoom;
      return {
        ...current, zoom,
        x: (pivot.x + (x - pivot.x) * ratio) / (scale * ratio),
        y: (pivot.y + (y - pivot.y) * ratio) / (scale * ratio),
      };
    });
  };

  useEffect(() => {
    const element = viewportRef.current;
    if (!element || !image) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1);
      zoomBy(Math.exp(clamp(-delta * .0025, -.45, .45)), {
        x: event.clientX - bounds.left - bounds.width / 2,
        y: event.clientY - bounds.top - bounds.height / 2,
      });
    };
    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, [image, viewport]);

  const focusRegion = (rect: RegionRect, turn: number) => {
    if (!image) return initialView;
    const center = rotatePoint({
      x: ((rect.left + rect.right) / 2 - .5) * image.width,
      y: ((rect.top + rect.bottom) / 2 - .5) * image.height,
    }, turn);
    const width = (rect.right - rect.left) * image.width;
    const height = (rect.bottom - rect.top) * image.height;
    const scale = Math.min(Math.max(1, viewport.width - 44) / (turn % 2 ? height : width),
      Math.max(1, viewport.height - 44) / (turn % 2 ? width : height));
    const fit = viewGeometry({ ...initialView, turn }, viewport, image).fit;
    return { x: -center.x, y: -center.y, zoom: clamp(scale / fit, 1, 10), turn, focused: true };
  };

  useImperativeHandle(ref, () => ({
    focusRegion(id) {
      if (regions) setView(current => focusRegion(regions[id], current.turn));
    },
  }));

  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || gesture.current || !geometry) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, offsetX: geometry.x, offsetY: geometry.y };
    setDragging(true);
  };

  const movePan = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = gesture.current;
    if (drag?.pointer !== event.pointerId || !image) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    setView(current => {
      const { scale } = viewGeometry(current, viewport, image);
      return { ...current, x: (drag.offsetX + dx) / scale, y: (drag.offsetY + dy) / scale };
    });
  };

  const endPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.pointer !== event.pointerId) return;
    gesture.current = null;
    setDragging(false);
  };

  return (
    <section aria-label="发票预览" className="flex h-full min-h-0 min-w-0 flex-col bg-slate-950 text-slate-100">
      <div className="shrink-0 space-y-2 border-b border-slate-800 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" className={toolStyle} title="放大" aria-label="放大" disabled={!image} onClick={() => zoomBy(1.25)}><ZoomIn size={16}/></button>
          <button type="button" className={toolStyle} title="缩小" aria-label="缩小" disabled={!image} onClick={() => zoomBy(1 / 1.25)}><ZoomOut size={16}/></button>
          <button type="button" className={toolStyle} title="旋转 90°" aria-label="旋转 90°" disabled={!image} onClick={() => {
            const turn = (view.turn + 1) % 4;
            setView(highlight ? focusRegion(highlight, turn) : { ...view, ...rotatePoint(view, 1), turn });
          }}><RotateCw size={16}/></button>
          <button type="button" className={`${toolStyle} text-xs`} disabled={!image} onClick={() => {
            setView(initialView);
            onRegionChange(null);
          }}>重置</button>
          {image && <span className="ml-auto text-xs tabular-nums text-slate-400">{Math.round(view.zoom * 100)}% · {view.turn * 90}°</span>}
        </div>
        <div role="group" aria-label="快速定位" className="flex flex-wrap gap-1">
          {reviewRegions.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={region === id} disabled={!regions} onClick={() => onRegionChange(id)}
              className={`rounded-md border px-2 py-1 text-[11px] focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-40 ${
              region === id ? 'border-sky-400 bg-sky-500/25 text-sky-100' : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
            }`}>{label}</button>
          ))}
        </div>
      </div>
      <div ref={viewportRef} aria-label="票面图像" onPointerDown={startPan} onPointerMove={movePan}
        onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={endPan}
        className={`relative min-h-0 flex-1 touch-none overflow-hidden select-none ${image ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : ''}`}>
        {!invoice.imageUrl || failed ? <p className="absolute inset-0 grid place-items-center text-xs text-slate-400">
          {failed ? '无法加载票据原图' : '这条记录没有票据原图'}
        </p> : (
          <div className="pointer-events-none absolute top-1/2 left-1/2" style={geometry && image ? {
            width: image.width * geometry.scale, height: image.height * geometry.scale,
            transform: `translate(-50%, -50%) translate(${geometry.x}px, ${geometry.y}px) rotate(${view.turn * 90}deg)`,
          } : { width: 1, height: 1, visibility: 'hidden' }}>
            <img src={invoice.imageUrl} alt="发票原件" draggable={false}
              onLoad={event => setImage({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
              onError={() => { setImage(null); setFailed(true); }}
              className="block h-full w-full rounded shadow-xl"/>
            {highlight && <div aria-hidden="true" className="absolute rounded-sm border-2 border-sky-500 bg-sky-400/10"
              style={{ left: `${highlight.left * 100}%`, top: `${highlight.top * 100}%`,
                width: `${(highlight.right - highlight.left) * 100}%`, height: `${(highlight.bottom - highlight.top) * 100}%` }}/>}
          </div>
        )}
      </div>
      <p className="shrink-0 border-t border-slate-800 px-3 py-1 text-[11px] text-slate-400">
        {highlight?.approximate ? '约略位置 · 可拖动微调' : 'Ctrl / ⌘ + 滚轮缩放 · 拖动查看票面'}
      </p>
    </section>
  );
}
