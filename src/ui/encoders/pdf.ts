// PDF assembly with pdf-lib. Works in the browser and in Node (tests).
import { PDFDocument } from 'pdf-lib'

function stamp(doc: PDFDocument, title: string) {
  doc.setTitle(title)
  doc.setCreator('Trend Export')
  doc.setProducer('Trend Export')
}

/** Merge vector PDFs (one per layer, as exported by Figma) into one document, in order. */
export async function mergePdfs(files: Uint8Array[], title: string): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  for (const bytes of files) {
    const src = await PDFDocument.load(bytes)
    const pages = await out.copyPages(src, src.getPageIndices())
    for (const p of pages) out.addPage(p)
  }
  stamp(out, title)
  return out.save()
}

export interface ImagePage {
  jpg: Uint8Array
  /** Page size in points (1 Figma px = 1 pt). */
  width: number
  height: number
}

/** One page per JPEG, image filling the page. */
export async function imagesToPdf(pages: ImagePage[], title: string): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  for (const p of pages) {
    const img = await out.embedJpg(p.jpg)
    const page = out.addPage([p.width, p.height])
    page.drawImage(img, { x: 0, y: 0, width: p.width, height: p.height })
  }
  stamp(out, title)
  return out.save()
}

export async function countPages(bytes: Uint8Array): Promise<number> {
  return (await PDFDocument.load(bytes)).getPageCount()
}
