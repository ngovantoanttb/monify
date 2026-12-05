import { describe, expect, it } from 'vitest'
import { formatVndInput, parseVndInput } from '@/lib/finance/currencyInput'

describe('VND input helpers', () => {
  it('formats whole VND amounts without a currency suffix', () => {
    expect(formatVndInput(1234567)).toBe('1.234.567')
    expect(formatVndInput(0)).toBe('0')
  })

  it('parses formatted input and ignores non-digit characters', () => {
    expect(parseVndInput('1.234.567 ₫')).toBe(1234567)
    expect(parseVndInput('')).toBe(0)
    expect(parseVndInput('999999999999999999999')).toBe(Number('999999999999999999999'))
  })

})
