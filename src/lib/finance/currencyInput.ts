const vndInputFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })

/** Formats an integer VND amount for text inputs, without adding a currency symbol. */
export function formatVndInput(amount: number): string {
  const wholeAmount = Math.trunc(Number.isFinite(amount) ? amount : 0)
  return vndInputFormatter.format(Math.max(0, wholeAmount))
}

/** Keeps digits only and safely parses the value used by VND amount fields. */
export function parseVndInput(value: string): number {
  const digits = value.replace(/\D/g, '')
  return Number(digits) || 0
}
