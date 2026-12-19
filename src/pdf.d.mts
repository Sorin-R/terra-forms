export type QuoteDocument = {
  title: string
  reference: string
  issued: string
  brand: string
  accent: string
  contact: string
  days: number
  note: string
  customer: string
  items: string[][]
  subtotal: string
  discount: string
  discountRate: string
  tax: string
  taxRate: string
  total: string
}
export function makeQuotePdf(data: QuoteDocument): Blob
export function downloadQuote(data: QuoteDocument): void
