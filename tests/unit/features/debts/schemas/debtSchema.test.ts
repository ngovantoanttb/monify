import { describe, it, expect } from 'vitest'
import {
  debtSchema,
  createDebtSchema,
  debtInterestSchema,
  debtPaymentSchema,
} from '@/features/debts/schemas/debtSchema'

describe('debtSchema Test', () => {
  it('chấp nhận khoản nợ hợp lệ (Tôi vay và Tôi cho vay)', () => {
    const validBorrowed = {
      kind: 'borrowed' as const,
      personName: 'Nguyễn Văn A',
      content: 'Vay tiền mua laptop',
      principal: 20000000,
      paidAmount: 5000000,
      dueDate: Date.now() + 86400000 * 30,
    }
    expect(debtSchema.safeParse(validBorrowed).success).toBe(true)

    const validLent = {
      kind: 'lent' as const,
      personName: 'Trần Thị B',
      content: 'Cho mượn đóng học phí',
      principal: 5000000,
      paidAmount: 0,
    }
    expect(debtSchema.safeParse(validLent).success).toBe(true)
  })

  it('báo lỗi khi số tiền đã thanh toán vượt quá số tiền gốc', () => {
    const invalid = {
      kind: 'borrowed' as const,
      personName: 'Nguyễn Văn A',
      content: 'Vay tiền',
      principal: 10000000,
      paidAmount: 12000000, // > principal
    }
    const result = debtSchema.safeParse(invalid)
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('không được vượt quá số tiền gốc')
    }
  })

  it('báo lỗi khi số tiền gốc <= 0', () => {
    const invalid = {
      kind: 'lent' as const,
      personName: 'Bạn C',
      content: 'Cho vay',
      principal: 0,
      paidAmount: 0,
    }
    const result = debtSchema.safeParse(invalid)
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('lớn hơn 0')
    }
  })

  it('báo lỗi khi để trống người liên quan hoặc nội dung', () => {
    const invalid = {
      kind: 'lent' as const,
      personName: '',
      content: '',
      principal: 1000000,
      paidAmount: 0,
    }
    const result = debtSchema.safeParse(invalid)
    expect(result.success).toBe(false)
  })

  it('giới hạn gốc và đã trả không vượt quá 10^12 VND', () => {
    const base = {
      kind: 'lent' as const,
      personName: 'Bạn C',
      content: 'Cho vay',
      paidAmount: 0,
    }
    expect(debtSchema.safeParse({ ...base, principal: 1_000_000_000_000 }).success).toBe(true)
    expect(debtSchema.safeParse({ ...base, principal: 1_000_000_000_001 }).success).toBe(false)
    expect(
      debtSchema.safeParse({ ...base, principal: 1_000_000_000_000, paidAmount: 1_000_000_000_001 })
        .success
    ).toBe(false)
  })
})

describe('debtPaymentSchema Test', () => {
  it('chấp nhận giao dịch trả/thu/tất toán hợp lệ', () => {
    expect(
      debtPaymentSchema.safeParse({
        accountId: 'acc_1',
        mode: 'payment',
        amount: 500000,
        note: 'Trả đợt 1',
      }).success
    ).toBe(true)

    expect(
      debtPaymentSchema.safeParse({
        accountId: 'acc_2',
        mode: 'settle',
        amount: 2000000,
        note: '',
      }).success
    ).toBe(true)
  })

  it('chấp nhận paymentDate hợp lệ và từ chối paymentDate sai định dạng', () => {
    expect(
      debtPaymentSchema.safeParse({
        accountId: 'acc_1',
        mode: 'payment',
        amount: 500000,
        paymentDate: '2026-04-01',
      }).success
    ).toBe(true)

    expect(
      debtPaymentSchema.safeParse({
        accountId: 'acc_1',
        mode: 'payment',
        amount: 500000,
        paymentDate: '01/04/2026',
      }).success
    ).toBe(false)
  })

  it('báo lỗi khi chưa chọn nguồn tiền hoặc số tiền không hợp lệ', () => {
    const noAccount = debtPaymentSchema.safeParse({
      accountId: '',
      mode: 'payment',
      amount: 500000,
    })
    expect(noAccount.success).toBe(false)

    const zeroAmount = debtPaymentSchema.safeParse({
      accountId: 'acc_1',
      mode: 'payment',
      amount: 0,
    })
    expect(zeroAmount.success).toBe(false)

    expect(
      debtPaymentSchema.safeParse({
        accountId: 'acc_1',
        mode: 'payment',
        amount: 1_000_000_000_000,
      }).success
    ).toBe(true)
    expect(
      debtPaymentSchema.safeParse({
        accountId: 'acc_1',
        mode: 'payment',
        amount: 1_000_000_000_001,
      }).success
    ).toBe(false)
  })
})

describe('debtInterestSchema Test', () => {
  const base = {
    type: 'simple' as const,
    rate: 120000,
    rateUnit: 'percent_year' as const,
    startDate: '2026-01-01',
  }

  it('chấp nhận các cấu hình lãi hợp lệ', () => {
    expect(debtInterestSchema.safeParse(base).success).toBe(true)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        type: 'compound',
        compoundingPeriod: 'month',
      }).success
    ).toBe(true)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        type: 'flat',
        rate: 10000,
        rateUnit: 'percent_month',
        termMonths: 12,
      }).success
    ).toBe(true)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        type: 'fixed',
        rate: 0,
        fixedAmount: 1200000,
      }).success
    ).toBe(true)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        penalty: { rate: 500, rateUnit: 'percent_day' },
        rateHistory: {
          '2026-04-01': { rate: 150000, rateUnit: 'percent_year' },
        },
      }).success
    ).toBe(true)
  })

  it('từ chối cấu hình lãi thiếu trường bắt buộc hoặc sai loại', () => {
    expect(debtInterestSchema.safeParse({ ...base, startDate: undefined }).success).toBe(
      false
    )
    expect(debtInterestSchema.safeParse({ ...base, rate: 0 }).success).toBe(false)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        type: 'compound',
        compoundingPeriod: 'day',
      }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({ ...base, type: 'flat' }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({ ...base, type: 'fixed' }).success
    ).toBe(false)
  })

  it('từ chối ngày không có thật và rateHistory không sau startDate', () => {
    expect(
      debtInterestSchema.safeParse({ ...base, startDate: '2026-02-30' }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        rateHistory: { '2026-01-01': { rate: 150000, rateUnit: 'percent_year' } },
      }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        penalty: { rate: 500, rateUnit: 'percent_day' },
      }).success
    ).toBe(true)
  })

  it('giới hạn lãi suất 1000%/năm tương đương và số tiền 10^12', () => {
    expect(debtInterestSchema.safeParse({ ...base, rate: 10_000_000 }).success).toBe(true)
    expect(debtInterestSchema.safeParse({ ...base, rate: 10_000_001 }).success).toBe(false)
    expect(
      debtInterestSchema.safeParse({ ...base, rate: 833_334, rateUnit: 'percent_month' }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({ ...base, rate: 27_398, rateUnit: 'percent_day' }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({ ...base, rate: 273_973, rateUnit: 'k_per_million_day' }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        rateHistory: { '2026-04-01': { rate: 10_000_001, rateUnit: 'percent_year' } },
      }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        penalty: { rate: 27_398, rateUnit: 'percent_day' },
      }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        type: 'fixed',
        rate: 0,
        fixedAmount: 1_000_000_000_001,
      }).success
    ).toBe(false)
    expect(
      debtInterestSchema.safeParse({
        ...base,
        type: 'flat',
        termMonths: 601,
      }).success
    ).toBe(false)
  })
})

describe('createDebtSchema Test', () => {
  it('bắt buộc chọn nguồn tiền khi tạo mới khoản công nợ', () => {
    const missingAccount = createDebtSchema.safeParse({
      kind: 'borrowed',
      personName: 'Anh A',
      content: 'Vay tiền',
      principal: 1000000,
      paidAmount: 0,
      accountId: '',
    })
    expect(missingAccount.success).toBe(false)

    const valid = createDebtSchema.safeParse({
      kind: 'lent',
      personName: 'Bạn B',
      content: 'Cho vay',
      principal: 1000000,
      paidAmount: 0,
      accountId: 'acc_1',
    })
    expect(valid.success).toBe(true)
  })
})

