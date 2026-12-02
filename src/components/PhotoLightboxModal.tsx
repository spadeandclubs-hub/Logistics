import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ResolvedMediaImage } from './MediaImage';

export interface LightboxMediaItem {
  src: string;
  label?: string;
}

interface PhotoLightboxModalProps {
  isOpen: boolean;
  title: string;
  docLabelPrefix: string;
  items: Array<string | LightboxMediaItem>;
  currentIndex: number;
  onIndexChange: (nextIndex: number) => void;
  onClose: () => void;
  onDownload?: (src: string, index: number) => void;
  footerNote?: string;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  isOpen,
  title,
  docLabelPrefix,
  items,
  currentIndex,
  onIndexChange,
  onClose,
  onDownload,
  footerNote = 'Timestamp • Securely Encrypted • Official Cargo Archive',
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const safeIndex =
    items.length > 0 ? Math.max(0, Math.min(currentIndex, items.length - 1)) : 0;
  const rawItem = items[safeIndex];
  const currentItem: LightboxMediaItem | null = rawItem
    ? typeof rawItem === 'string'
      ? { src: rawItem }
      : rawItem
    : null;

  const resetTransform = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
    dragStartRef.current = null;
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => {
      const next = Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2)));
      if (next <= 1) {
        setPan({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  const goPrev = useCallback(() => {
    if (items.length <= 1) return;
    onIndexChange(safeIndex === 0 ? items.length - 1 : safeIndex - 1);
  }, [items.length, onIndexChange, safeIndex]);

  const goNext = useCallback(() => {
    if (items.length <= 1) return;
    onIndexChange(safeIndex === items.length - 1 ? 0 : safeIndex + 1);
  }, [items.length, onIndexChange, safeIndex]);

  // Reset zoom & pan whenever modal opens or photo index changes
  useEffect(() => {
    resetTransform();
  }, [isOpen, safeIndex, resetTransform]);

  // Laptop keyboard navigation (ArrowLeft / ArrowRight) & zoom/close shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        if (items.length > 1) {
          e.preventDefault();
          e.stopPropagation();
          goPrev();
        }
      } else if (e.key === 'ArrowRight') {
        if (items.length > 1) {
          e.preventDefault();
          e.stopPropagation();
          goNext();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        resetTransform();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, items.length, goPrev, goNext, onClose, handleZoomIn, handleZoomOut, resetTransform]);

  // Mouse wheel / trackpad pinch zoom inside photo viewport
  useEffect(() => {
    const el = viewportRef.current;
    if (!isOpen || !el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY < 0) {
        setZoom((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))));
      } else if (e.deltaY > 0) {
        setZoom((prev) => {
          const next = Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2)));
          if (next <= 1) setPan({ x: 0, y: 0 });
          return next;
        });
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [isOpen]);

  if (!isOpen || !currentItem) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setPan({
      x: dragStartRef.current.panX + dx,
      y: dragStartRef.current.panY + dy,
    });
  };

  const handlePointerUpOrCancel = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleDoubleClick = () => {
    if (zoom !== 1) {
      resetTransform();
    } else {
      setZoom(2);
      setPan({ x: 0, y: 0 });
    }
  };

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="max-w-4xl w-full bg-[#10141D] rounded-xl overflow-hidden border border-white/[0.09] shadow-2xl p-3 sm:p-4 text-slate-100 flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar: Title + Zoom Controls + Download + Close */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
          <div className="min-w-0">
            <span className="font-semibold text-sm block tabular-nums truncate">
              {currentItem.label || docLabelPrefix} &bull; Item {safeIndex + 1} of{' '}
              {items.length}
            </span>
            <span className="text-[11px] text-slate-400 block truncate">{title}</span>
          </div>

          <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
            {/* Zoom Out / Percentage Reset / Zoom In Controls */}
            <div className="inline-flex items-center rounded-lg bg-[#171C28] border border-white/[0.08] p-0.5">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= MIN_ZOOM}
                className="p-1.5 rounded-md text-slate-200 hover:bg-white/[0.08] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                title="Zoom Out (-)"
                aria-label="Zoom Out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={resetTransform}
                className="px-2 py-1 text-[11px] font-semibold tabular-nums text-slate-200 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors cursor-pointer min-w-[48px] text-center"
                title="Reset Zoom to 100% (0)"
              >
                {zoomPercent}%
              </button>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= MAX_ZOOM}
                className="p-1.5 rounded-md text-slate-200 hover:bg-white/[0.08] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                title="Zoom In (+)"
                aria-label="Zoom In"
              >
                <ZoomIn className="h-4 w-4" />
              </button>

              {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
                <button
                  type="button"
                  onClick={resetTransform}
                  className="p-1.5 rounded-md text-sky-400 hover:bg-sky-500/15 transition-colors cursor-pointer"
                  title="Reset view"
                  aria-label="Reset view"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {onDownload && (
              <button
                type="button"
                onClick={() => onDownload(currentItem.src, safeIndex)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                title="Download full-resolution image"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Download</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.05] transition-colors cursor-pointer"
              title="Close (Esc)"
              aria-label="Close photo viewer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Main Image Viewport */}
        <div
          ref={viewportRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onDoubleClick={handleDoubleClick}
          className={`relative my-3 flex items-center justify-center bg-[#0C0F16] rounded-xl overflow-hidden h-[52vh] sm:h-[62vh] min-h-[300px] border border-white/[0.07] select-none touch-none ${
            zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
          }`}
        >
          <div
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transition: isDragging ? 'none' : 'transform 150ms ease-out',
            }}
            className="flex items-center justify-center w-full h-full pointer-events-none"
          >
            <ResolvedMediaImage
              src={currentItem.src}
              alt={`Media ${safeIndex + 1}`}
              fallbackLabel={`Item ${safeIndex + 1}`}
              draggable={false}
              className="max-h-full max-w-full object-contain select-none"
            />
          </div>

          {items.length > 1 && (
            <>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/75 hover:bg-black/95 border border-white/[0.15] text-white transition-colors cursor-pointer z-10 shadow-lg"
                title="Previous photo (Left Arrow)"
                aria-label="Previous photo"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/75 hover:bg-black/95 border border-white/[0.15] text-white transition-colors cursor-pointer z-10 shadow-lg"
                title="Next photo (Right Arrow)"
                aria-label="Next photo"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
        </div>

        {/* Footer Hints & Close */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 border-t border-white/[0.07] pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{footerNote}</span>
            <span className="text-slate-500 hidden sm:inline">
              {items.length > 1
                ? '← / → Arrow keys to switch • + / - or wheel to zoom • Drag to pan when zoomed'
                : '+ / - or wheel to zoom • Drag to pan when zoomed'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-slate-200 rounded-lg font-semibold transition-colors cursor-pointer ml-auto"
          >
            Close Viewer
          </button>
        </div>
      </div>
    </div>
  );
};
