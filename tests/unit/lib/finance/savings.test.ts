import { describe, expect, it } from 'vitest'
import { calculateSavingsFutureValue } from '@/lib/finance'

describe('savings finance', () => {
  it('tính gửi ban đầu và nộp cuối tháng theo lãi kép hàng tháng', () => {
    const result = calculateSavingsFutureValue({
      initialDeposit: 30_000_000,
      monthlyDeposit: 10_000_000,
      annualRatePercent: 12,
      termMonths: 12,
      depositAtBeginningOfMonth: false,
    })

    expect(result.contributedAmount).toBe(150_000_000)
    expect(result.finalAmount).toBeCloseTo(160_629_781.04, 2)
    expect(result.interestAmount).toBeCloseTo(10_629_781.04, 2)
  })

  it('đầu tháng sinh lãi nhiều hơn cuối tháng', () => {
    const end = calculateSavingsFutureValue({
      initialDeposit: 0,
      monthlyDeposit: 1_000_000,
      annualRatePercent: 12,
      termMonths: 12,
      depositAtBeginningOfMonth: false,
    })
    const beginning = calculateSavingsFutureValue({
      initialDeposit: 0,
      monthlyDeposit: 1_000_000,
      annualRatePercent: 12,
      termMonths: 12,
      depositAtBeginningOfMonth: true,
    })

    expect(beginning.finalAmount).toBeGreaterThan(end.finalAmount)
  })
})
