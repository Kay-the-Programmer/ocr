import {
  Crop,
  RotateCcw,
  RotateCw,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  CropRect,
  DEFAULT_PREPROCESSING_OPTIONS,
  DocumentItem,
  PreprocessingOptions,
} from '../types/ocr';
import {
  ImagePreprocessingService,
  estimateSkewAngle,
} from '../services/ImagePreprocessingService';

interface ImagePreprocessingModalProps {
  document: DocumentItem;
  batchCount: number;
  onClose: () => void;
  onApply: (
    options: PreprocessingOptions,
    previewDataUrl: string,
    thumbnailDataUrl: string
  ) => void;
  onApplyAll: (options: PreprocessingOptions) => void;
}

export function ImagePreprocessingModal({
  document: doc,
  batchCount,
  onClose,
  onApply,
  onApplyAll,
}: ImagePreprocessingModalProps) {
  const [opts, setOpts] = useState<PreprocessingOptions>({ ...doc.preprocessing });
  const [previewUrl, setPreviewUrl] = useState<string>(doc.originalDataUrl);
  const [rendering, setRendering] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [draftCrop, setDraftCrop] = useState<CropRect | null>(doc.preprocessing.crop);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Render debounced preview without mutating original image
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setRendering(true);
      try {
        const previewOpts: PreprocessingOptions = cropMode
          ? { ...opts, crop: null }
          : opts;
        const result = await ImagePreprocessingService.processImage(
          doc.originalDataUrl,
          previewOpts,
          { maxDim: 1100 }
        );
        if (active) {
          setPreviewUrl(result.dataUrl);
          previewCanvasRef.current = result.canvas;
        } else {
          result.canvas.width = 0;
          result.canvas.height = 0;
        }
      } catch {
        // Keep previous frame on transient decode errors
      } finally {
        if (active) setRendering(false);
      }
    }, 90);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [doc.originalDataUrl, opts, cropMode]);

  const handleAutoDeskew = async () => {
    setRendering(true);
    try {
      const res = await ImagePreprocessingService.processImage(
        doc.originalDataUrl,
        { ...opts, fineAngle: 0 },
        { maxDim: 900 }
      );
      const correction = estimateSkewAngle(res.canvas);
      res.canvas.width = 0;
      res.canvas.height = 0;
      setOpts((prev) => ({ ...prev, fineAngle: correction }));
    } finally {
      setRendering(false);
    }
  };

  const getNormalizedPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = previewWrapRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = getNormalizedPoint(e);
    setDragStart(p);
    setDraftCrop({ x: p.x, y: p.y, width: 0, height: 0 });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropMode || !dragStart) return;
    const p = getNormalizedPoint(e);
    setDraftCrop({
      x: Math.min(dragStart.x, p.x),
      y: Math.min(dragStart.y, p.y),
      width: Math.abs(p.x - dragStart.x),
      height: Math.abs(p.y - dragStart.y),
    });
  };

  const onPointerUp = () => {
    if (!cropMode || !dragStart) return;
    setDragStart(null);
    if (draftCrop && draftCrop.width > 0.04 && draftCrop.height > 0.04) {
      setOpts((prev) => ({ ...prev, crop: draftCrop }));
    }
  };

  const handleSave = async () => {
    setRendering(true);
    try {
      const full = await ImagePreprocessingService.processImage(
        doc.originalDataUrl,
        opts,
        { maxDim: 2200 }
      );
      const thumbScale = Math.min(1, 360 / Math.max(full.width, full.height, 1));
      const thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = Math.max(1, Math.round(full.width * thumbScale));
      thumbCanvas.height = Math.max(1, Math.round(full.height * thumbScale));
      const tCtx = thumbCanvas.getContext('2d');
      tCtx?.drawImage(full.canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
      const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.8);

      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
      full.canvas.width = 0;
      full.canvas.height = 0;
      onApply(opts, full.dataUrl, thumbDataUrl);
    } finally {
      setRendering(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-0 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preprocess-title"
    >
      <div className="flex h-dvh w-full max-w-6xl flex-col overflow-hidden rounded-none border-0 border-slate-200 bg-white shadow-2xl sm:h-[90vh] sm:rounded-xl sm:border dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="pt-safe flex items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="preprocess-title"
              className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100"
            >
              Adjust — {doc.name}
            </h2>
            <p className="mt-0.5 hidden text-xs text-slate-500 sm:block dark:text-slate-400">
              Non-destructive adjustments applied before OCR recognition and table detection
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preprocessing editor"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Preview Canvas Area */}
          <div className="relative flex max-h-[40vh] min-h-[200px] flex-1 items-center justify-center overflow-auto bg-slate-100 p-3 sm:max-h-none sm:min-h-[280px] sm:p-6 dark:bg-slate-950">
            <div
              ref={previewWrapRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              className={`relative inline-block max-h-full max-w-full select-none shadow-lg ${
                cropMode ? 'cursor-crosshair touch-none' : ''
              }`}
            >
              <img
                src={previewUrl}
                alt={`Preview of ${doc.name}`}
                draggable={false}
                className="block max-h-[34vh] max-w-full rounded-sm bg-white object-contain sm:max-h-[68vh]"
              />
              {cropMode && draftCrop && draftCrop.width > 0.01 && (
                <div
                  className="pointer-events-none absolute border-2 border-blue-600 bg-blue-500/15"
                  style={{
                    left: `${draftCrop.x * 100}%`,
                    top: `${draftCrop.y * 100}%`,
                    width: `${draftCrop.width * 100}%`,
                    height: `${draftCrop.height * 100}%`,
                  }}
                />
              )}
            </div>
            {rendering && (
              <div className="absolute right-4 top-4 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1 text-xs font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300">
                Updating preview…
              </div>
            )}
            {cropMode && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-md border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
                Drag across the image to define crop area
              </div>
            )}
          </div>

          {/* Controls Panel */}
          <div className="w-full shrink-0 overflow-y-auto border-t border-slate-200 bg-white p-5 lg:w-80 lg:border-l lg:border-t-0 dark:border-slate-800 dark:bg-slate-900">
            <div className="space-y-6">
              {/* Geometry */}
              <section>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Orientation &amp; Crop
                </h3>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setOpts((p) => ({
                        ...p,
                        rotation: (p.rotation + 270) % 360,
                      }))
                    }
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>-90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setOpts((p) => ({
                        ...p,
                        rotation: (p.rotation + 90) % 360,
                      }))
                    }
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>+90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCropMode((prev) => !prev);
                      setDraftCrop(opts.crop);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                      cropMode
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Crop className="h-3.5 w-3.5" />
                    <span>{cropMode ? 'Done' : 'Crop'}</span>
                  </button>
                </div>

                {opts.crop && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpts((p) => ({ ...p, crop: null }));
                      setDraftCrop(null);
                    }}
                    className="mt-2 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Clear active crop region
                  </button>
                )}

                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="fine-angle"
                      className="text-slate-600 dark:text-slate-300"
                    >
                      Fine deskew angle
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {opts.fineAngle.toFixed(1)}°
                    </span>
                  </div>
                  <input
                    id="fine-angle"
                    type="range"
                    min={-15}
                    max={15}
                    step={0.5}
                    value={opts.fineAngle}
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, fineAngle: Number(e.target.value) }))
                    }
                    className="mt-1.5 w-full accent-blue-600"
                  />
                  <button
                    type="button"
                    onClick={handleAutoDeskew}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>Auto-detect skew</span>
                  </button>
                </div>
              </section>

              <hr className="border-slate-200 dark:border-slate-800" />

              {/* Tone */}
              <section className="space-y-4">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Tone &amp; Clarity
                </h3>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="contrast" className="text-slate-600 dark:text-slate-300">
                      Contrast
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {opts.contrast}
                    </span>
                  </div>
                  <input
                    id="contrast"
                    type="range"
                    min={-80}
                    max={80}
                    value={opts.contrast}
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, contrast: Number(e.target.value) }))
                    }
                    className="mt-1.5 w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="brightness" className="text-slate-600 dark:text-slate-300">
                      Brightness
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {opts.brightness}
                    </span>
                  </div>
                  <input
                    id="brightness"
                    type="range"
                    min={-60}
                    max={60}
                    value={opts.brightness}
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, brightness: Number(e.target.value) }))
                    }
                    className="mt-1.5 w-full accent-blue-600"
                  />
                </div>

                <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                  <span>Grayscale conversion</span>
                  <input
                    type="checkbox"
                    checked={opts.grayscale}
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, grayscale: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                  <span>Noise reduction (median)</span>
                  <input
                    type="checkbox"
                    checked={opts.noiseReduction}
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, noiseReduction: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                  <span>Sharpen text edges</span>
                  <input
                    type="checkbox"
                    checked={opts.sharpen}
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, sharpen: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-blue-600"
                  />
                </label>
              </section>

              <hr className="border-slate-200 dark:border-slate-800" />

              {/* Binarization */}
              <section className="space-y-3">
                <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span>Binarization (B&amp;W)</span>
                  <input
                    type="checkbox"
                    checked={opts.binarize}
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, binarize: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-blue-600"
                  />
                </label>

                {opts.binarize && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                      {(['adaptive', 'otsu', 'manual'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() =>
                            setOpts((p) => ({ ...p, binarizeMode: mode }))
                          }
                          className={`rounded-md px-2 py-1.5 text-xs font-medium capitalize transition-colors ${
                            opts.binarizeMode === mode
                              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>

                    {opts.binarizeMode === 'manual' && (
                      <div>
                        <div className="flex items-center justify-between text-xs">
                          <label
                            htmlFor="bin-thresh"
                            className="text-slate-600 dark:text-slate-300"
                          >
                            Threshold
                          </label>
                          <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {opts.binarizeThreshold}
                          </span>
                        </div>
                        <input
                          id="bin-thresh"
                          type="range"
                          min={40}
                          max={230}
                          value={opts.binarizeThreshold}
                          onChange={(e) =>
                            setOpts((p) => ({
                              ...p,
                              binarizeThreshold: Number(e.target.value),
                            }))
                          }
                          className="mt-1.5 w-full accent-blue-600"
                        />
                      </div>
                    )}
                  </div>
                )}
              </section>

              <button
                type="button"
                onClick={() => {
                  setOpts({ ...DEFAULT_PREPROCESSING_OPTIONS });
                  setDraftCrop(null);
                  setCropMode(false);
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Reset all adjustments
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pb-safe flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6 sm:py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="w-full sm:w-auto">
            {batchCount > 1 && (
              <button
                type="button"
                onClick={() => onApplyAll(opts)}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:min-h-0 sm:w-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Apply to all {batchCount} images
              </button>
            )}
          </div>
          <div className="flex w-full items-center gap-2.5 sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:min-h-0 sm:flex-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[44px] flex-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 sm:min-h-0 sm:flex-none"
            >
              Save adjustments
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
