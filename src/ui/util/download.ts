// Saving files from the plugin iframe, plus zip packing.
import { zipSync } from 'fflate'
import { uniqueFileNames } from '../../shared/naming'

export interface OutputFile {
  name: string
  blob: Blob
}

declare global {
  interface Window {
    /** Set by the dev harness to collect exports instead of downloading. */
    __TREND_NO_DOWNLOAD?: boolean
    __trendExports?: OutputFile[]
  }
}

export function saveBlob(blob: Blob, name: string): void {
  ;(window.__trendExports ??= []).push({ name, blob })
  if (window.__TREND_NO_DOWNLOAD) return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Store-only zip: the files inside are already compressed. */
export async function zipFiles(files: OutputFile[]): Promise<Blob> {
  const names = uniqueFileNames(
    files.map((f) => f.name.replace(/\.[^.]+$/, '')),
    '',
  )
  const entries: Record<string, [Uint8Array, { level: 0 }]> = {}
  for (let i = 0; i < files.length; i++) {
    const ext = /\.[^.]+$/.exec(files[i].name)?.[0] ?? ''
    entries[names[i] + ext] = [new Uint8Array(await files[i].blob.arrayBuffer()), { level: 0 }]
  }
  const zipped = zipSync(entries)
  return new Blob([zipped as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}
