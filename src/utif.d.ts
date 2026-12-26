declare module 'utif' {
  export interface IFD {
    width: number;
    height: number;
    t256?: number[];
    t257?: number[];
    [key: string]: unknown;
  }
  export function decode(buffer: ArrayBuffer): IFD[];
  export function decodeImage(buffer: ArrayBuffer, ifd: IFD): void;
  export function toRGBA8(ifd: IFD): Uint8Array;
}

/** Where the text reader is served from; set in vite.config.ts. */
declare const __OCR_PATH__: string;
