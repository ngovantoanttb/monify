const vndInputFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })

/** Formats an integer VND amount for text inputs, without adding a currency symbol. */
export function formatVndInput(amount: number): string {
  return vndInputFormatter.format(Math.trunc(Number.isFinite(amount) ? amount : 0))
}

/** Keeps digits only and safely parses the value used by VND amount fields. */
export function parseVndInput(value: string): number {
  const digits = value.replace(/\D/g, '')
  const amount = Number(digits)
  return Number.isSafeInteger(amount) ? amount : 0
}
