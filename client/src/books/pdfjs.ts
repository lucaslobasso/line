// Loads pdf.js (the LEGACY build, for older engines) on first use, with its worker as a separate
// file. Imported dynamically by PdfReader only, so the library stays out of the main bundle.

import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export { pdfjs }
export type PdfDocument = pdfjs.PDFDocumentProxy
