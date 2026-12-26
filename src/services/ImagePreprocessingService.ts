import { PreprocessingOptions } from '../types/ocr';
import { loadImageElement } from './ImageImportService';

export interface ProcessedImageResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  width: number;
  height: number;
}

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : value;
}

/**
 * Estimates whether an image has poor contrast so auto-enhance can lift legibility.
 */
export function estimateContrastStats(imageData: ImageData): {
  mean: number;
  stdDev: number;
  isLowContrast: boolean;
} {
  const { data } = imageData;
  const step = Math.max(4, Math.floor(data.length / 40000) * 4);
  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += step) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sum += lum;
    sumSq += lum * lum;
    count++;
  }
  const mean = count ? sum / count : 128;
  const variance = count ? Math.max(0, sumSq / count - mean * mean) : 0;
  const stdDev = Math.sqrt(variance);
  return { mean, stdDev, isLowContrast: stdDev < 42 };
}

/**
 * Computes optimal global threshold using Otsu's between-class variance maximization.
 */
function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) {
    hist[gray[i]]++;
  }
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Bradley-Roth integral-image adaptive threshold: handles uneven lighting & phone shadows cleanly.
 */
function applyAdaptiveThreshold(gray: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const integral = new Float64Array((w + 1) * (h + 1));
  const stride = w + 1;

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = (y + 1) * stride;
    const prevOff = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x];
      integral[rowOff + x + 1] = integral[prevOff + x + 1] + rowSum;
    }
  }

  const radius = Math.max(8, Math.round(Math.min(w, h) / 28));
  const tRatio = 0.13; // 13% below local mean

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];
      const idx = y * w + x;
      out[idx] = gray[idx] * count < sum * (1 - tRatio) ? 0 : 255;
    }
  }
  return out;
}

/**
 * Fast 3x3 median filter for salt-and-pepper noise reduction.
 */
function applyMedianFilter(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const windowArr = new Uint8Array(9);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dstIdx = (y * w + x) * 4;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        out[dstIdx] = data[dstIdx];
        out[dstIdx + 1] = data[dstIdx + 1];
        out[dstIdx + 2] = data[dstIdx + 2];
        out[dstIdx + 3] = 255;
        continue;
      }
      for (let c = 0; c < 3; c++) {
        let k = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            windowArr[k++] = data[((y + dy) * w + (x + dx)) * 4 + c];
          }
        }
        windowArr.sort();
        out[dstIdx + c] = windowArr[4];
      }
      out[dstIdx + 3] = 255;
    }
  }
  return out;
}

/**
 * 3x3 unsharp sharpening convolution kernel.
 */
function applySharpen(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const kernel = [0, -0.75, 0, -0.75, 4, -0.75, 0, -0.75, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dstIdx = (y * w + x) * 4;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        out[dstIdx] = data[dstIdx];
        out[dstIdx + 1] = data[dstIdx + 1];
        out[dstIdx + 2] = data[dstIdx + 2];
        out[dstIdx + 3] = 255;
        continue;
      }
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        let k = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            sum += data[((y + dy) * w + (x + dx)) * 4 + c] * kernel[k++];
          }
        }
        out[dstIdx + c] = clampByte(Math.round(sum));
      }
      out[dstIdx + 3] = 255;
    }
  }
  return out;
}

/**
 * Lightweight projection-profile skew estimator (-6° to +6°) for scanned pages.
 */
export function estimateSkewAngle(canvas: HTMLCanvasElement): number {
  const maxW = 520;
  const scale = Math.min(1, maxW / canvas.width);
  const w = Math.max(32, Math.round(canvas.width * scale));
  const h = Math.max(32, Math.round(canvas.height * scale));
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d');
  if (!ctx) return 0;
  ctx.drawImage(canvas, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h).data;

  // Threshold to dark ink pixels (lower on a page that is in shadow)
  let total = 0;
  for (let i = 0; i < w * h; i++) {
    total += 0.299 * img[i * 4] + 0.587 * img[i * 4 + 1] + 0.114 * img[i * 4 + 2];
  }
  const ink = Math.min(165, (total / (w * h)) * 0.8);
  const binary = new Uint8Array(w * h);
  let darkCount = 0;
  for (let i = 0; i < w * h; i++) {
    const lum = 0.299 * img[i * 4] + 0.587 * img[i * 4 + 1] + 0.114 * img[i * 4 + 2];
    if (lum < ink) {
      binary[i] = 1;
      darkCount++;
    }
  }
  if (darkCount < 100) return 0;

  let bestAngle = 0;
  let bestScore = -1;

  const tryAngle = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    const proj = new Int32Array(h);

    // Every row: skipping some leaves gaps that make 0° win whatever the tilt.
    for (let y = 0; y < h; y++) {
      const cy = y - h / 2;
      for (let x = 0; x < w; x += 2) {
        if (binary[y * w + x]) {
          const ry = Math.round((x - w / 2) * sinA + cy * cosA + h / 2);
          if (ry >= 0 && ry < h) proj[ry]++;
        }
      }
    }
    let score = 0;
    for (let r = 1; r < h; r++) {
      const diff = proj[r] - proj[r - 1];
      score += diff * diff;
    }
    if (score > bestScore) {
      bestScore = score;
      bestAngle = deg;
    }
  };
  for (let deg = -6; deg <= 6; deg += 0.5) tryAngle(deg);
  const coarse = bestAngle;
  for (let step = -4; step <= 4; step++) if (step !== 0) tryAngle(coarse + step / 10);

  tmp.width = 0;
  tmp.height = 0;
  // The rotation that lines the text up is already the correction.
  return Math.abs(bestAngle) >= 0.2 ? bestAngle : 0;
}

export class ImagePreprocessingService {
  static async processImage(
    sourceDataUrl: string,
    options: PreprocessingOptions,
    extraConfig?: {
      autoDeskew?: boolean;
      autoEnhanceLowContrast?: boolean;
      maxDim?: number;
    }
  ): Promise<ProcessedImageResult> {
    const img = await loadImageElement(sourceDataUrl);
    const maxDim = extraConfig?.maxDim ?? 2800;

    // 1. Apply orthogonal rotation
    const rot = ((options.rotation % 360) + 360) % 360;
    const swapDims = rot === 90 || rot === 270;
    const rotW = swapDims ? img.naturalHeight : img.naturalWidth;
    const rotH = swapDims ? img.naturalWidth : img.naturalHeight;

    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = rotW;
    rotCanvas.height = rotH;
    const rotCtx = rotCanvas.getContext('2d');
    if (!rotCtx) throw new Error('Canvas context unavailable.');
    rotCtx.fillStyle = '#FFFFFF';
    rotCtx.fillRect(0, 0, rotW, rotH);
    rotCtx.translate(rotW / 2, rotH / 2);
    rotCtx.rotate((rot * Math.PI) / 180);
    rotCtx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    // 2. Apply crop (normalized 0..1)
    let workCanvas = rotCanvas;
    if (options.crop) {
      const cx = Math.max(0, Math.round(options.crop.x * rotW));
      const cy = Math.max(0, Math.round(options.crop.y * rotH));
      const cw = Math.max(10, Math.min(rotW - cx, Math.round(options.crop.width * rotW)));
      const ch = Math.max(10, Math.min(rotH - cy, Math.round(options.crop.height * rotH)));
      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = cw;
      cropCanvas.height = ch;
      const cropCtx = cropCanvas.getContext('2d');
      if (!cropCtx) throw new Error('Canvas context unavailable.');
      cropCtx.fillStyle = '#FFFFFF';
      cropCtx.fillRect(0, 0, cw, ch);
      cropCtx.drawImage(rotCanvas, cx, cy, cw, ch, 0, 0, cw, ch);
      rotCanvas.width = 0;
      rotCanvas.height = 0;
      workCanvas = cropCanvas;
    }

    // 3. Apply fine angle / auto deskew
    let fineAngle = options.fineAngle;
    if (extraConfig?.autoDeskew && Math.abs(fineAngle) < 0.1) {
      fineAngle = estimateSkewAngle(workCanvas);
    }

    if (Math.abs(fineAngle) >= 0.15) {
      const rad = (fineAngle * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const nw = Math.round(workCanvas.width * cos + workCanvas.height * sin);
      const nh = Math.round(workCanvas.width * sin + workCanvas.height * cos);
      const skewCanvas = document.createElement('canvas');
      skewCanvas.width = nw;
      skewCanvas.height = nh;
      const skewCtx = skewCanvas.getContext('2d');
      if (!skewCtx) throw new Error('Canvas context unavailable.');
      skewCtx.fillStyle = '#FFFFFF';
      skewCtx.fillRect(0, 0, nw, nh);
      skewCtx.translate(nw / 2, nh / 2);
      skewCtx.rotate(rad);
      skewCtx.drawImage(workCanvas, -workCanvas.width / 2, -workCanvas.height / 2);
      workCanvas.width = 0;
      workCanvas.height = 0;
      workCanvas = skewCanvas;
    }

    // 4. Cap dimensions for responsive memory usage
    if (Math.max(workCanvas.width, workCanvas.height) > maxDim) {
      const s = maxDim / Math.max(workCanvas.width, workCanvas.height);
      const scaled = document.createElement('canvas');
      scaled.width = Math.max(1, Math.round(workCanvas.width * s));
      scaled.height = Math.max(1, Math.round(workCanvas.height * s));
      const sCtx = scaled.getContext('2d');
      if (!sCtx) throw new Error('Canvas context unavailable.');
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      sCtx.drawImage(workCanvas, 0, 0, scaled.width, scaled.height);
      workCanvas.width = 0;
      workCanvas.height = 0;
      workCanvas = scaled;
    }

    // 5. Pixel-level filters
    const needsPixelPass =
      options.grayscale ||
      options.contrast !== 0 ||
      options.brightness !== 0 ||
      options.noiseReduction ||
      options.sharpen ||
      options.binarize ||
      extraConfig?.autoEnhanceLowContrast;

    if (needsPixelPass) {
      const ctx = workCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable.');
      const imageData = ctx.getImageData(0, 0, workCanvas.width, workCanvas.height);
      let data: Uint8ClampedArray = imageData.data;

      let effectiveContrast = options.contrast;
      if (extraConfig?.autoEnhanceLowContrast && effectiveContrast === 0 && !options.binarize) {
        const stats = estimateContrastStats(imageData);
        if (stats.isLowContrast) {
          effectiveContrast = 28;
        }
      }

      // Brightness & Contrast & Grayscale
      if (options.grayscale || effectiveContrast !== 0 || options.brightness !== 0) {
        const cVal = effectiveContrast * 2.55;
        const factor = (259 * (cVal + 255)) / (255 * (259 - cVal));
        const bOffset = options.brightness * 2.0;

        for (let i = 0; i < data.length; i += 4) {
          let r = data[i];
          let g = data[i + 1];
          let b = data[i + 2];
          if (options.grayscale || options.binarize) {
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            r = g = b = lum;
          }
          if (effectiveContrast !== 0 || options.brightness !== 0) {
            r = clampByte(factor * (r + bOffset - 128) + 128);
            g = clampByte(factor * (g + bOffset - 128) + 128);
            b = clampByte(factor * (b + bOffset - 128) + 128);
          }
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
        }
      }

      // Noise reduction (median 3x3)
      if (options.noiseReduction) {
        data = applyMedianFilter(data, workCanvas.width, workCanvas.height);
      }

      // Sharpen (unsharp mask)
      if (options.sharpen) {
        data = applySharpen(data, workCanvas.width, workCanvas.height);
      }

      // Binarization (Otsu / Adaptive / Manual)
      if (options.binarize) {
        const w = workCanvas.width;
        const h = workCanvas.height;
        const gray = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
          gray[i] = Math.round(
            0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
          );
        }
        let binary: Uint8Array;
        if (options.binarizeMode === 'adaptive') {
          binary = applyAdaptiveThreshold(gray, w, h);
        } else {
          const threshold =
            options.binarizeMode === 'otsu'
              ? computeOtsuThreshold(gray)
              : options.binarizeThreshold;
          binary = new Uint8Array(w * h);
          for (let i = 0; i < w * h; i++) {
            binary[i] = gray[i] < threshold ? 0 : 255;
          }
        }
        for (let i = 0; i < w * h; i++) {
          const v = binary[i];
          data[i * 4] = v;
          data[i * 4 + 1] = v;
          data[i * 4 + 2] = v;
          data[i * 4 + 3] = 255;
        }
      }

      const outImageData = ctx.createImageData(workCanvas.width, workCanvas.height);
      outImageData.data.set(data);
      ctx.putImageData(outImageData, 0, 0);
    }

    const dataUrl = workCanvas.toDataURL('image/png');
    return {
      canvas: workCanvas,
      dataUrl,
      width: workCanvas.width,
      height: workCanvas.height,
    };
  }
}
