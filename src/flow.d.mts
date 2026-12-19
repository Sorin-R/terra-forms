export function estimate(
  q: import('./model.ts').Pricing,
  fields: import('./model.ts').Field[],
  answers: Record<string, unknown>,
):
  | { error: string; total?: undefined; rows?: undefined }
  | {
      total: string
      rows: string[][]
      error?: undefined
      breakdown: { items: string[][]; subtotal: string; discount: string; tax: string }
    }
export function quotation(
  form: import('./model.ts').Design,
  price: unknown,
  answers: Record<string, unknown>,
  reference: string,
  issued: string,
): import('./pdf.mjs').QuoteDocument
import type { Field } from './model.ts'
export function visible(
  field: Field,
  active: Set<string>,
  answers: Record<string, unknown>,
): boolean
export function attachFlow(
  form: HTMLFormElement,
  flow: { fields: unknown[]; firstStep: string },
  preview?: boolean,
): unknown
