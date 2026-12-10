import { describe, expect, it } from 'vitest'
import { calculateDailyWalletYield, calculateSavingsFutureValue } from '@/lib/finance'

describe('savings finance', () => {
  it('tính gửi ban đầu và nộp cuối tháng theo lãi kép hàng tháng', () => {
    const result = calculateSavingsFutureValue({
      initialDeposit: 30_000_000,
      monthlyDeposit: 10_000_000,
      annualRatePercent: 12,
      termMonths: 12,
      depositAtBeginningOfMonth: false,
      startDate: '2026-01-01',
      dayCountBasis: 365,
      interestPayout: 'reinvest',
      taxPercent: 0,
      feeAmount: 0,
    })

    expect(result.contributedAmount).toBe(150_000_000)
    expect(result.finalAmount).toBeGreaterThan(result.contributedAmount)
    expect(result.interestAmount).toBeCloseTo(result.finalAmount - result.contributedAmount, 6)
  })

  it('đầu tháng sinh lãi nhiều hơn cuối tháng', () => {
    const end = calculateSavingsFutureValue({
      initialDeposit: 0,
      monthlyDeposit: 1_000_000,
      annualRatePercent: 12,
      termMonths: 12,
      depositAtBeginningOfMonth: false,
      startDate: '2026-01-01',
      dayCountBasis: 365,
      interestPayout: 'reinvest',
      taxPercent: 0,
      feeAmount: 0,
    })
    const beginning = calculateSavingsFutureValue({
      initialDeposit: 0,
      monthlyDeposit: 1_000_000,
      annualRatePercent: 12,
      termMonths: 12,
      depositAtBeginningOfMonth: true,
      startDate: '2026-01-01',
      dayCountBasis: 365,
      interestPayout: 'reinvest',
      taxPercent: 0,
      feeAmount: 0,
    })

    expect(beginning.finalAmount).toBeGreaterThan(end.finalAmount)
  })

  it('hỗ trợ cơ sở 366 ngày cho năm nhuận', () => {
    const commonYearBasis = calculateSavingsFutureValue({
      initialDeposit: 30_000_000,
      monthlyDeposit: 0,
      annualRatePercent: 6,
      termMonths: 12,
      depositAtBeginningOfMonth: false,
      startDate: '2024-01-01',
      dayCountBasis: 365,
      interestPayout: 'reinvest',
      taxPercent: 0,
      feeAmount: 0,
    })
    const leapYearBasis = calculateSavingsFutureValue({
      initialDeposit: 30_000_000,
      monthlyDeposit: 0,
      annualRatePercent: 6,
      termMonths: 12,
      depositAtBeginningOfMonth: false,
      startDate: '2024-01-01',
      dayCountBasis: 366,
      interestPayout: 'reinvest',
      taxPercent: 0,
      feeAmount: 0,
    })

    expect(commonYearBasis.finalAmount).toBeGreaterThan(leapYearBasis.finalAmount)
  })

  it('giữ lãi theo số dư đầu ngày khi nạp/rút trong cùng ngày', () => {
    const result = calculateDailyWalletYield({
      openingBalance: 1_000_000,
      annualRatePercent: 36.5,
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      transactions: [
        { id: 'deposit_today', date: '2026-01-01', type: 'deposit', amount: 100_000 },
        { id: 'withdraw_today', date: '2026-01-01', type: 'withdrawal', amount: 400_000 },
      ],
    })

    expect(result.dailyInterestEntries?.[0]).toEqual({ date: '2026-01-01', amount: 1_100 })
    expect(result.dailyInterestEntries?.[1]).toEqual({ date: '2026-01-02', amount: 701 })
    expect(result.endingBalance).toBe(701_801)
  })
})
