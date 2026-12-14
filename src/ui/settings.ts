// Persisted user preferences (figma.clientStorage via the sandbox).
import type { SortMode } from '../shared/ordering'
import type { Dither } from './encoders/dither'

export type Lang = 'en' | 'ar'
export type Tab = 'gif' | 'webp' | 'pdf'
export type Source = 'sequence' | 'animation'
export type GifPreset = 'best' | 'balanced' | 'small' | 'custom'

export interface Settings {
  v: 1
  lang: Lang
  tab: Tab
  sort: Exclude<SortMode, 'custom'>
  /** Timing shared by GIF and animated WebP. */
  anim: {
    source: Source
    /** Frame delay for sequences, ms. */
    delay: number
    /** 0 = forever, otherwise number of plays. */
    loop: number
    /** Frame rate when exporting a Figma animation. */
    fps: number
  }
  gif: {
    scale: number
    background: 'transparent' | 'color'
    bgColor: string
    engine: 'hq' | 'fast'
    preset: GifPreset
    colors: number
    palette: 'frame' | 'global'
    dither: Dither
  }
  webp: {
    mode: 'images' | 'animated'
    scale: number
    quality: number
    lossless: boolean
  }
  pdf: {
    output: 'one' | 'separate'
    mode: 'vector' | 'compressed'
    scale: number
    quality: number
  }
}

export const GIF_PRESETS: Record<Exclude<GifPreset, 'custom'>, Pick<Settings['gif'], 'colors' | 'palette' | 'dither'>> = {
  best: { colors: 256, palette: 'frame', dither: 'fs' },
  balanced: { colors: 256, palette: 'global', dither: 'ordered' },
  small: { colors: 64, palette: 'global', dither: 'none' },
}

export const SCALES = [0.5, 1, 2, 3, 4]
export const PDF_SCALES = [1, 2, 3]
export const FPS_OPTIONS = [8, 12, 15, 24, 30]
export const LOOP_OPTIONS = [0, 1, 2, 3, 5, 10]
export const COLOR_OPTIONS = [256, 128, 64, 32]

export const DEFAULT_SETTINGS: Settings = {
  v: 1,
  lang: 'en',
  tab: 'gif',
  sort: 'ltr',
  anim: { source: 'sequence', delay: 500, loop: 0, fps: 24 },
  gif: { scale: 1, background: 'color', bgColor: '#ffffff', engine: 'hq', preset: 'best', ...GIF_PRESETS.best },
  webp: { mode: 'images', scale: 2, quality: 90, lossless: false },
  pdf: { output: 'one', mode: 'vector', scale: 2, quality: 80 },
}

function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}
function num(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}
function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/** Accept whatever was stored, keep only valid values. */
export function parseSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS
  const r = obj(raw)
  const anim = obj(r.anim)
  const gif = obj(r.gif)
  const webp = obj(r.webp)
  const pdf = obj(r.pdf)
  return {
    v: 1,
    lang: oneOf(r.lang, ['en', 'ar'] as const, d.lang),
    tab: oneOf(r.tab, ['gif', 'webp', 'pdf'] as const, d.tab),
    sort: oneOf(r.sort, ['ltr', 'rtl', 'layer', 'name'] as const, d.sort),
    anim: {
      source: oneOf(anim.source, ['sequence', 'animation'] as const, d.anim.source),
      delay: num(anim.delay, 20, 60000, d.anim.delay),
      loop: oneOf(anim.loop, LOOP_OPTIONS, d.anim.loop),
      fps: oneOf(anim.fps, FPS_OPTIONS, d.anim.fps),
    },
    gif: {
      scale: oneOf(gif.scale, SCALES, d.gif.scale),
      background: oneOf(gif.background, ['transparent', 'color'] as const, d.gif.background),
      bgColor: typeof gif.bgColor === 'string' && /^#[0-9a-f]{6}$/i.test(gif.bgColor) ? gif.bgColor : d.gif.bgColor,
      engine: oneOf(gif.engine, ['hq', 'fast'] as const, d.gif.engine),
      preset: oneOf(gif.preset, ['best', 'balanced', 'small', 'custom'] as const, d.gif.preset),
      colors: oneOf(gif.colors, COLOR_OPTIONS, d.gif.colors),
      palette: oneOf(gif.palette, ['frame', 'global'] as const, d.gif.palette),
      dither: oneOf(gif.dither, ['fs', 'ordered', 'none'] as const, d.gif.dither),
    },
    webp: {
      mode: oneOf(webp.mode, ['images', 'animated'] as const, d.webp.mode),
      scale: oneOf(webp.scale, SCALES, d.webp.scale),
      quality: Math.round(num(webp.quality, 1, 100, d.webp.quality)),
      lossless: typeof webp.lossless === 'boolean' ? webp.lossless : d.webp.lossless,
    },
    pdf: {
      output: oneOf(pdf.output, ['one', 'separate'] as const, d.pdf.output),
      mode: oneOf(pdf.mode, ['vector', 'compressed'] as const, d.pdf.mode),
      scale: oneOf(pdf.scale, PDF_SCALES, d.pdf.scale),
      quality: Math.round(num(pdf.quality, 40, 100, d.pdf.quality)),
    },
  }
}
