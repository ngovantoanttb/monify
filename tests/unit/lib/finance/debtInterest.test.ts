import { describe, expect, it } from 'vitest'
import type { Debt, DebtInterest } from '@shared/types'
import {
  addMonthsToDate,
  allocatePayment,
  calculateCompoundMonthlyPayment,
  calculateAccruedInterest,
  calculateInterestAccruedInPeriod,
  calculatePenalty,
  calculateSettlementAmount,
  daysBetweenVnDates,
  getDebtOutstanding,
  isValidVnDate,
  replayDebtLedger,
  toAnnualEquivalentPercent,
  toVnDate,
  vnDateToTimestampNoon,
  type DebtLedgerEvent,
  type DebtOutstanding,
  type DebtPaymentAllocation,
} from '@/lib/finance'

function makeDebt(interest: DebtInterest, overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'debt_1',
    kind: 'borrowed',
    personName: 'Người vay',
    content: 'Khoản vay kiểm thử',
    principal: 10_000_000,
    paidAmount: 0,
    interest,
    createdAt: vnDateToTimestampNoon(interest.startDate),
    updatedAt: vnDateToTimestampNoon(interest.startDate),
    ...overrides,
  }
}

const simpleYear: DebtInterest = {
  type: 'simple',
  rate: 120_000,
  rateUnit: 'percent_year',
  dayCountBasis: 365,
  startDate: '2026-01-01',
}

describe('debtInterest - 11 vector bắt buộc', () => {
  it('Vector 1: simple 10.000.000, 12%/năm, basis 365, 90 ngày = 295.890', () => {
    const debt = makeDebt(simpleYear)
    expect(calculateAccruedInterest(debt, '2026-04-01')).toBe(295_890)
  })

  it('Vector 2: cùng điều kiện, basis 360 = 300.000', () => {
    const debt = makeDebt({ ...simpleYear, dayCountBasis: 360 })
    expect(calculateAccruedInterest(debt, '2026-04-01')).toBe(300_000)
  })

  it('Vector 3: simple 50.000.000, 3k/triệu/ngày, 30 ngày = 4.500.000', () => {
    const debt = makeDebt(
      {
        type: 'simple',
        rate: 30_000,
        rateUnit: 'k_per_million_day',
        startDate: '2026-01-01',
      },
      { principal: 50_000_000 }
    )
    expect(calculateAccruedInterest(debt, '2026-01-31')).toBe(4_500_000)
  })

  it('Vector 4: simple 20.000.000, 1,5%/tháng với EDATE', () => {
    const debt = makeDebt(
      {
        type: 'simple',
        rate: 15_000,
        rateUnit: 'percent_month',
        startDate: '2026-01-01',
      },
      { principal: 20_000_000 }
    )

    expect(calculateAccruedInterest(debt, '2026-02-01')).toBe(300_000)
    expect(calculateAccruedInterest(debt, '2026-02-15')).toBe(440_000)
    expect(calculateAccruedInterest(debt, '2026-04-01')).toBe(900_000)

    const endOfMonthDebt = makeDebt(
      {
        type: 'simple',
        rate: 15_000,
        rateUnit: 'percent_month',
        startDate: '2026-01-31',
      },
      { principal: 20_000_000 }
    )
    expect(calculateAccruedInterest(endOfMonthDebt, '2026-02-28')).toBe(300_000)
  })

  it('neo lãi đơn theo ngày bắt đầu khi có thanh toán xen giữa cuối tháng', () => {
    const debt = makeDebt(
      {
        type: 'simple',
        rate: 10_000,
        rateUnit: 'percent_month',
        startDate: '2024-01-31',
      },
      { principal: 100_000_000 }
    )

    const payment: DebtLedgerEvent = { type: 'payment', date: '2024-02-29', amount: 1 }
    expect(calculateAccruedInterest(debt, '2024-03-31')).toBe(2_000_000)
    expect(calculateInterestAccruedInPeriod(debt, [payment], '2024-01-31', '2024-03-31').interest).toBe(2_000_000)
  })

  it('Vector 5: simple 10.000.000, 12%/năm, 366 ngày năm nhuận = 1.203.288', () => {
    const debt = makeDebt({ ...simpleYear, startDate: '2024-01-01' })
    expect(calculateAccruedInterest(debt, '2025-01-01')).toBe(1_203_288)
  })

  it('Vector 6: compound 100.000.000, 12%/năm ghép tháng', () => {
    const debt = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        compoundingPeriod: 'month',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )

    expect(calculateAccruedInterest(debt, '2026-03-01')).toBe(2_010_000)
    expect(calculateAccruedInterest(debt, '2026-04-01')).toBe(3_030_100)
    expect(calculateAccruedInterest(debt, '2026-04-16')).toBe(3_538_194)
  })

  it('giữ mốc chu kỳ ghép theo ngày bắt đầu khi có sự kiện xen giữa', () => {
    const debt = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        compoundingPeriod: 'month',
        startDate: '2024-01-01',
      },
      { principal: 100_000_000 }
    )
    const payment: DebtLedgerEvent = { type: 'payment', date: '2024-02-15', amount: 1 }
    const rateChange: DebtLedgerEvent = {
      type: 'rate_change',
      date: '2024-03-17',
      rate: 120_000,
      rateUnit: 'percent_year',
    }

    expect(getDebtOutstanding(debt, '2024-06-01').total).toBe(105_101_005)
    expect(getDebtOutstanding(debt, '2024-06-01', [payment]).total).toBe(105_101_004)
    expect(getDebtOutstanding(debt, '2024-06-01', [payment, rateChange]).total).toBe(105_101_004)
  })

  it('Vector 7: compound 100.000.000, 1%/tháng ghép tháng, 12 tháng = 12.682.503', () => {
    const debt = makeDebt(
      {
        type: 'compound',
        rate: 10_000,
        rateUnit: 'percent_month',
        dayCountBasis: 365,
        compoundingPeriod: 'month',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )

    expect(calculateAccruedInterest(debt, '2027-01-01')).toBe(12_682_503)
    expect(
      calculateAccruedInterest(
        makeDebt(
          {
            type: 'simple',
            rate: 10_000,
            rateUnit: 'percent_month',
            startDate: '2026-01-01',
          },
          { principal: 100_000_000 }
        ),
        '2027-01-01'
      )
    ).toBe(12_000_000)
  })

  it('PMT lãi kép ghép tháng: 10.000.000, 12%/năm, 12 kỳ', () => {
    const debt = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        compoundingPeriod: 'month',
        repaymentMethod: 'amortized',
        startDate: '2026-01-01',
      },
      {
        dueDate: vnDateToTimestampNoon('2027-01-01'),
      }
    )

    expect(calculateCompoundMonthlyPayment(debt, '2026-01-01')).toBe(888_488)
  })

  it('Vector 8: flat 10.000.000, 1%/tháng, 12 tháng, tích lũy 90/365 ngày = 295.890', () => {
    const debt = makeDebt({
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 12,
      startDate: '2026-01-01',
    })

    expect(calculateAccruedInterest(debt, '2026-04-01')).toBe(295_890)
    expect(calculateAccruedInterest(debt, '2027-06-01')).toBe(1_200_000)
  })

  it('Vector 9: phạt 0,05%/ngày trên 10.000.000, quá hạn 10 ngày = 50.000', () => {
    const debt = makeDebt(
      {
        ...simpleYear,
        penalty: { rate: 500, rateUnit: 'percent_day' },
      },
      { dueDate: vnDateToTimestampNoon('2026-01-01') }
    )
    expect(calculatePenalty(debt, '2026-01-11')).toBe(50_000)
  })

  it('Vector 10: vay và trả cùng ngày = 0 lãi', () => {
    const debt = makeDebt(simpleYear)
    expect(calculateAccruedInterest(debt, '2026-01-01')).toBe(0)
    expect(calculateSettlementAmount(debt, '2026-01-01')).toBe(10_000_000)
  })

  it('Vector 11: trả một phần 04-01, tất toán 07-01 và trễ 07-11', () => {
    const debt = makeDebt(simpleYear, {
      dueDate: vnDateToTimestampNoon('2026-07-01'),
    })

    const firstPayment: DebtLedgerEvent = {
      type: 'payment',
      date: '2026-04-01',
      amount: 1_000_000,
    }
    const first = allocatePayment(debt, 1_000_000, '2026-04-01')
    expect(first).toEqual({
      principal: 704_110,
      interest: 295_890,
      penalty: 0,
      total: 1_000_000,
    })

    const replay = replayDebtLedger(debt, [firstPayment])
    expect(replay.final).toMatchObject({
      principal: 9_295_890,
      interest: 0,
      penalty: 0,
      total: 9_295_890,
    })

    const settleOnTime: DebtLedgerEvent = {
      type: 'payment',
      date: '2026-07-01',
      amount: 9_574_003,
    }
    const onTime = getDebtOutstanding(debt, '2026-07-01', [firstPayment])
    expect(onTime).toEqual({
      principal: 9_295_890,
      interest: 278_113,
      penalty: 0,
      total: 9_574_003,
    })
    expect(calculateSettlementAmount(debt, '2026-07-01', [firstPayment])).toBe(9_574_003)

    const settled = replayDebtLedger(debt, [firstPayment, settleOnTime])
    expect(settled.final.closed).toBe(true)
    expect(settled.final.total).toBe(0)
    expect(settled.interestPaid).toBe(295_890 + 278_113)
    expect(settled.principalPaid).toBe(10_000_000)

    const lateDebt = makeDebt(
      {
        ...simpleYear,
        penalty: { rate: 500, rateUnit: 'percent_day' },
      },
      {
        dueDate: vnDateToTimestampNoon('2026-07-01'),
      }
    )
    const late = getDebtOutstanding(lateDebt, '2026-07-11', [firstPayment])
    expect(late).toEqual({
      principal: 9_295_890,
      interest: 308_674,
      penalty: 46_479,
      total: 9_651_043,
    })
  })
})

describe('debtInterest - vector bổ sung', () => {
  it('đổi lãi suất giữa chừng: chốt đoạn cũ rồi dùng lãi suất mới', () => {
    const debt = makeDebt(simpleYear)
    const events: DebtLedgerEvent[] = [
      {
        type: 'rate_change',
        date: '2026-04-01',
        rate: 180_000,
        rateUnit: 'percent_year',
      },
    ]

    expect(getDebtOutstanding(debt, '2026-07-01', events)).toEqual({
      principal: 10_000_000,
      interest: 744_657,
      penalty: 0,
      total: 10_744_657,
    })
  })

  it('lãi kép đổi giữa kỳ chỉ tính từng đoạn, không áp lãi mới ngược cho cả kỳ', () => {
    const debt = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        compoundingPeriod: 'month',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )
    const events: DebtLedgerEvent[] = [
      {
        type: 'rate_change',
        date: '2026-02-15',
        rate: 240_000,
        rateUnit: 'percent_year',
      },
    ]

    // 14 ngày đầu tháng 2 theo 12%/năm + 14 ngày sau đổi theo 24%/năm.
    expect(getDebtOutstanding(debt, '2026-03-01', events)).toEqual({
      principal: 100_000_000,
      interest: 2_394_630,
      penalty: 0,
      total: 102_394_630,
    })
  })

  it('hai lần trả một phần: phân bổ lãi trước, gốc sau và tính tiếp trên gốc còn lại', () => {
    const debt = makeDebt(
      {
        type: 'simple',
        rate: 100_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        startDate: '2026-01-01',
      },
      { principal: 12_000_000 }
    )

    const first = allocatePayment(debt, 1_000_000, '2026-03-01')
    expect(first).toEqual({
      principal: 806_027,
      interest: 193_973,
      penalty: 0,
      total: 1_000_000,
    })

    const events: DebtLedgerEvent[] = [
      { type: 'payment', date: '2026-03-01', amount: 1_000_000 },
      { type: 'payment', date: '2026-06-01', amount: 1_000_000 },
    ]
    const replay = replayDebtLedger(debt, events)
    expect(replay.events[1]!.allocation).toEqual({
      principal: 717_851,
      interest: 282_149,
      penalty: 0,
      total: 1_000_000,
    })
    expect(replay.final).toMatchObject({
      principal: 10_476_122,
      interest: 0,
      total: 10_476_122,
    })
    expect(getDebtOutstanding(debt, '2026-09-01', events)).toEqual({
      principal: 10_476_122,
      interest: 264_056,
      penalty: 0,
      total: 10_740_178,
    })
  })

  it('tất toán đúng ngày đến hạn: lãi 181 ngày = 595.068', () => {
    const debt = makeDebt(simpleYear, {
      dueDate: vnDateToTimestampNoon('2026-07-01'),
    })
    expect(calculateSettlementAmount(debt, '2026-07-01')).toBe(10_595_068)
  })

  it('flat neo EDATE cuối tháng: 31/01 + 1 tháng = 28/02 và chia theo ngày thực', () => {
    const debt = makeDebt({
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 1,
      startDate: '2026-01-31',
    })
    expect(calculateAccruedInterest(debt, '2026-02-14')).toBe(50_000)
    expect(calculateAccruedInterest(debt, '2026-02-28')).toBe(100_000)
  })

  it('compound ghép quý và ghép năm', () => {
    const quarterly = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        compoundingPeriod: 'quarter',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )
    expect(calculateAccruedInterest(quarterly, '2027-01-01')).toBe(12_550_881)

    const quarterlyMonthly = makeDebt(
      {
        type: 'compound',
        rate: 30_000,
        rateUnit: 'percent_month',
        dayCountBasis: 365,
        compoundingPeriod: 'quarter',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )
    expect(calculateAccruedInterest(quarterlyMonthly, '2027-01-01')).toBe(41_158_161)

    const yearly = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        compoundingPeriod: 'year',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )
    expect(calculateAccruedInterest(yearly, '2029-01-01')).toBe(40_492_800)
  })

  it('compound tháng có ngày lẻ dùng dayCountBasis của khoản nợ', () => {
    const compound: DebtInterest = {
      type: 'compound',
      rate: 10_000,
      rateUnit: 'percent_month',
      dayCountBasis: 360,
      compoundingPeriod: 'month',
      startDate: '2026-01-01',
    }
    const debt = makeDebt(compound, { principal: 100_000_000 })
    expect(calculateAccruedInterest(debt, '2026-02-16')).toBe(1_505_000)

    expect(
      calculateAccruedInterest(makeDebt({ ...compound, dayCountBasis: 365 }, { principal: 100_000_000 }), '2026-02-16')
    ).toBe(1_498_082)
  })

  it('phạt %/năm dùng cùng dayCountBasis, mặc định 365', () => {
    const debt = makeDebt(
      {
        ...simpleYear,
        type: 'fixed',
        rate: 0,
        fixedAmount: 0,
        penalty: { rate: 180_000, rateUnit: 'percent_year' },
      },
      { dueDate: vnDateToTimestampNoon('2026-01-01') }
    )
    expect(calculatePenalty(debt, '2026-01-11')).toBe(49_315)

    expect(
      calculatePenalty(
        makeDebt(
          {
            ...simpleYear,
            type: 'fixed',
            rate: 0,
            fixedAmount: 0,
            dayCountBasis: 360,
            penalty: { rate: 180_000, rateUnit: 'percent_year' },
          },
          { dueDate: vnDateToTimestampNoon('2026-01-01') }
        ),
        '2026-01-11'
      )
    ).toBe(50_000)
  })

  it('phạt theo đoạn: trả gốc giữa chừng thì đoạn sau tính trên gốc còn lại', () => {
    const debt = makeDebt(
      {
        type: 'fixed',
        rate: 0,
        rateUnit: 'percent_year',
        fixedAmount: 0,
        startDate: '2026-01-01',
        penalty: { rate: 500, rateUnit: 'percent_day' },
      },
      { dueDate: vnDateToTimestampNoon('2026-01-11') }
    )

    const events: DebtLedgerEvent[] = [{ type: 'payment', date: '2026-01-21', amount: 2_000_000 }]
    expect(replayDebtLedger(debt, events).events[0]!.allocation).toEqual({
      principal: 1_950_000,
      interest: 0,
      penalty: 50_000,
      total: 2_000_000,
    })
    expect(getDebtOutstanding(debt, '2026-01-31', events)).toEqual({
      principal: 8_050_000,
      interest: 0,
      penalty: 40_250,
      total: 8_090_250,
    })
  })

  it('flat tất toán sớm vẫn trả lãi tích lũy đến ngày tất toán', () => {
    const debt = makeDebt({
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 12,
      startDate: '2026-01-01',
    })
    expect(calculateSettlementAmount(debt, '2026-07-01')).toBe(10_595_068)
    expect(calculateSettlementAmount(debt, '2027-06-01')).toBe(11_200_000)
  })

  it('fixed phát sinh đủ ngay từ ngày vay và không đổi theo thời gian', () => {
    const debt = makeDebt(
      {
        type: 'fixed',
        rate: 0,
        rateUnit: 'percent_year',
        fixedAmount: 1_200_000,
        startDate: '2026-01-01',
      },
      { dueDate: vnDateToTimestampNoon('2027-01-01') }
    )

    expect(calculateAccruedInterest(debt, '2026-01-01')).toBe(1_200_000)
    expect(calculateAccruedInterest(debt, '2026-06-01')).toBe(1_200_000)
    expect(allocatePayment(debt, 1_000_000, '2026-01-01')).toEqual({
      principal: 0,
      interest: 1_000_000,
      penalty: 0,
      total: 1_000_000,
    })
    expect(
      getDebtOutstanding(debt, '2026-06-01', [{ type: 'payment', date: '2026-01-01', amount: 1_000_000 }])
    ).toEqual({
      principal: 10_000_000,
      interest: 200_000,
      penalty: 0,
      total: 10_200_000,
    })
  })

  it('đóng sổ: sau khi tất toán không phát sinh thêm lãi hay phạt', () => {
    const debt = makeDebt(
      {
        ...simpleYear,
        penalty: { rate: 500, rateUnit: 'percent_day' },
      },
      { dueDate: vnDateToTimestampNoon('2026-07-01') }
    )
    const events: DebtLedgerEvent[] = [
      { type: 'payment', date: '2026-04-01', amount: 1_000_000 },
      { type: 'payment', date: '2026-07-01', amount: 9_574_003 },
    ]
    expect(getDebtOutstanding(debt, '2026-07-01', events).total).toBe(0)
    expect(getDebtOutstanding(debt, '2027-01-01', events)).toEqual({
      principal: 0,
      interest: 0,
      penalty: 0,
      total: 0,
    })
    expect(calculatePenalty(debt, '2027-01-01', events)).toBe(0)
  })

  it('khoản không có interest hoặc type none giữ hành vi cũ', () => {
    const legacy = makeDebt(simpleYear, {
      interest: undefined,
      principal: 5_000_000,
      paidAmount: 2_000_000,
    })
    expect(getDebtOutstanding(legacy, '2026-06-01')).toEqual({
      principal: 3_000_000,
      interest: 0,
      penalty: 0,
      total: 3_000_000,
    })
    expect(allocatePayment(legacy, 1_000_000, '2026-06-01')).toEqual({
      principal: 1_000_000,
      interest: 0,
      penalty: 0,
      total: 1_000_000,
    })
    expect(calculateSettlementAmount(legacy, '2026-06-01')).toBe(3_000_000)
    expect(replayDebtLedger(legacy).final).toMatchObject({
      principal: 3_000_000,
      principalPaid: 2_000_000,
      interestPaid: 0,
      penaltyPaid: 0,
      closed: false,
    })
    expect(toAnnualEquivalentPercent(legacy)).toBeNull()

    const none = makeDebt({
      type: 'none',
      rate: 0,
      rateUnit: 'percent_year',
      startDate: '2026-01-01',
    })
    expect(calculateAccruedInterest(none, '2026-06-01')).toBe(0)
    expect(toAnnualEquivalentPercent(none)).toBeNull()
  })

  it('ngày bắt đầu ở tương lai: chưa phát sinh lãi/phạt', () => {
    const debt = makeDebt({ ...simpleYear, startDate: '2026-12-01' })
    expect(getDebtOutstanding(debt, '2026-11-01')).toEqual({
      principal: 10_000_000,
      interest: 0,
      penalty: 0,
      total: 10_000_000,
    })
    expect(allocatePayment(debt, 1_000_000, '2026-11-01')).toEqual({
      principal: 1_000_000,
      interest: 0,
      penalty: 0,
      total: 1_000_000,
    })

    const fixed = makeDebt({
      type: 'fixed',
      rate: 0,
      rateUnit: 'percent_year',
      fixedAmount: 1_200_000,
      startDate: '2026-12-01',
    })
    expect(calculateAccruedInterest(fixed, '2026-11-01')).toBe(0)
  })

  it('từ chối thanh toán vượt tổng dư nợ và số tiền không hợp lệ', () => {
    const debt = makeDebt(simpleYear, {
      dueDate: vnDateToTimestampNoon('2026-07-01'),
    })
    const events: DebtLedgerEvent[] = [{ type: 'payment', date: '2026-04-01', amount: 1_000_000 }]
    expect(() => allocatePayment(debt, 9_574_004, '2026-07-01', events)).toThrow(/vượt quá/i)
    expect(() => allocatePayment(debt, -1, '2026-07-01', events)).toThrow(/nguyên dương/i)
    expect(() => allocatePayment(debt, 1.5, '2026-07-01', events)).toThrow(/nguyên dương/i)

    const legacy = makeDebt(simpleYear, { interest: undefined, paidAmount: 2_000_000 })
    expect(() => allocatePayment(legacy, 9_000_000, '2026-01-01')).toThrow(/vượt quá/i)
    expect(() => allocatePayment(legacy, -1, '2026-01-01')).toThrow(/nguyên dương/i)
  })

  it('từ chối sự kiện trước startDate và thanh toán sau khi đã tất toán', () => {
    const debt = makeDebt(simpleYear)
    expect(() => replayDebtLedger(debt, [{ type: 'payment', date: '2025-12-31', amount: 1_000_000 }])).toThrow(
      /trước ngày bắt đầu/i
    )

    expect(() =>
      replayDebtLedger(debt, [
        { type: 'payment', date: '2026-01-01', amount: 10_000_000 },
        { type: 'payment', date: '2026-01-02', amount: 1 },
      ])
    ).toThrow(/đã tất toán/i)
  })

  it('đổi lãi suất sau một lần trả: đoạn sau tính trên gốc còn lại', () => {
    const debt = makeDebt(simpleYear)
    const events: DebtLedgerEvent[] = [
      { type: 'payment', date: '2026-04-01', amount: 2_000_000 },
      {
        type: 'rate_change',
        date: '2026-04-01',
        rate: 180_000,
        rateUnit: 'percent_year',
      },
    ]
    expect(getDebtOutstanding(debt, '2026-07-01', events)).toEqual({
      principal: 8_295_890,
      interest: 372_292,
      penalty: 0,
      total: 8_668_182,
    })
  })

  it('simple %/ngày: 10.000.000 × 0,05%/ngày × 30 ngày = 150.000', () => {
    const debt = makeDebt({
      type: 'simple',
      rate: 500,
      rateUnit: 'percent_day',
      startDate: '2026-01-01',
    })
    expect(calculateAccruedInterest(debt, '2026-01-31')).toBe(150_000)
  })

  it('compound có trả lãi: trả lãi trước, sau đó ghép trên gốc mới', () => {
    const debt = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        dayCountBasis: 365,
        compoundingPeriod: 'month',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )

    const events: DebtLedgerEvent[] = [{ type: 'payment', date: '2026-02-01', amount: 2_000_000 }]
    expect(replayDebtLedger(debt, events).events[0]!.allocation).toEqual({
      principal: 1_000_000,
      interest: 1_000_000,
      penalty: 0,
      total: 2_000_000,
    })
    expect(getDebtOutstanding(debt, '2026-03-01', events)).toEqual({
      principal: 99_000_000,
      interest: 990_000,
      penalty: 0,
      total: 99_990_000,
    })
  })

  it('sắp xếp sự kiện cùng ngày: payment trước rate_change, ổn định theo thứ tự gốc', () => {
    const debt = makeDebt(
      {
        type: 'simple',
        rate: 120_000,
        rateUnit: 'percent_year',
        startDate: '2026-02-01',
      },
      { principal: 100_000_000 }
    )
    const events: DebtLedgerEvent[] = [
      {
        type: 'rate_change',
        date: '2026-02-01',
        rate: 240_000,
        rateUnit: 'percent_year',
      },
      { type: 'payment', date: '2026-02-01', amount: 1_000_000 },
      { type: 'payment', date: '2026-02-01', amount: 1_500_000 },
    ]
    const replay = replayDebtLedger(debt, events)
    expect(replay.events.map((entry) => entry.event.type)).toEqual(['payment', 'payment', 'rate_change'])
    expect(replay.events[0]!.allocation).toEqual({
      principal: 1_000_000,
      interest: 0,
      penalty: 0,
      total: 1_000_000,
    })
  })

  it('bỏ qua sự kiện sau asOf', () => {
    const debt = makeDebt(simpleYear)
    const events: DebtLedgerEvent[] = [{ type: 'payment', date: '2026-04-01', amount: 1_000_000 }]
    expect(getDebtOutstanding(debt, '2026-03-01', events)).toEqual({
      principal: 10_000_000,
      interest: 193_973,
      penalty: 0,
      total: 10_193_973,
    })
  })
})

describe('debtInterest - APR và các nhánh lỗi', () => {
  it('simple: quy đổi %/năm theo từng đơn vị', () => {
    expect(toAnnualEquivalentPercent(makeDebt(simpleYear))).toBe(12)
    expect(toAnnualEquivalentPercent(makeDebt({ ...simpleYear, rateUnit: 'percent_month', rate: 10_000 }))).toBe(12)
    expect(toAnnualEquivalentPercent(makeDebt({ ...simpleYear, rateUnit: 'percent_day', rate: 500 }))).toBe(18.25)
    expect(toAnnualEquivalentPercent(makeDebt({ ...simpleYear, rateUnit: 'k_per_million_day', rate: 30_000 }))).toBe(
      109.5
    )
    expect(toAnnualEquivalentPercent(makeDebt({ ...simpleYear, rate: 0 }))).toBeNull()
    expect(toAnnualEquivalentPercent(makeDebt({ ...simpleYear, rate: Number.NaN }))).toBeNull()
  })

  it('compound: quy đổi sang lãi suất hiệu dụng theo năm', () => {
    expect(
      toAnnualEquivalentPercent(
        makeDebt({
          type: 'compound',
          rate: 120_000,
          rateUnit: 'percent_year',
          compoundingPeriod: 'month',
          startDate: '2026-01-01',
        })
      )
    ).toBeCloseTo(12.6825, 4)
    expect(
      toAnnualEquivalentPercent(
        makeDebt({
          type: 'compound',
          rate: 10_000,
          rateUnit: 'percent_month',
          compoundingPeriod: 'month',
          startDate: '2026-01-01',
        })
      )
    ).toBeCloseTo(12.6825, 4)
    expect(
      toAnnualEquivalentPercent(
        makeDebt({
          type: 'compound',
          rate: 500,
          rateUnit: 'percent_day',
          compoundingPeriod: 'month',
          startDate: '2026-01-01',
        })
      )
    ).toBeNull()
    expect(
      toAnnualEquivalentPercent(
        makeDebt({
          type: 'compound',
          rate: 0,
          rateUnit: 'percent_year',
          compoundingPeriod: 'month',
          startDate: '2026-01-01',
        })
      )
    ).toBeNull()
    expect(
      toAnnualEquivalentPercent(
        makeDebt({
          type: 'compound',
          rate: Number.NaN,
          rateUnit: 'percent_year',
          compoundingPeriod: 'month',
          startDate: '2026-01-01',
        })
      )
    ).toBeNull()
  })

  it('flat: IRR chuỗi trả đều quy đổi danh nghĩa %/năm ≈ 21,46%', () => {
    const flatInterest: DebtInterest = {
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 12,
      startDate: '2026-01-01',
    }
    const flat = makeDebt(flatInterest)
    expect(toAnnualEquivalentPercent(flat)).toBeCloseTo(21.46, 1)
    expect(toAnnualEquivalentPercent(makeDebt({ ...flatInterest, rate: 0 }, { principal: 10_000_000 }))).toBeNull()
    expect(toAnnualEquivalentPercent(makeDebt({ ...flatInterest, termMonths: undefined }))).toBeNull()
    expect(toAnnualEquivalentPercent(makeDebt({ ...flatInterest }, { principal: 0 }))).toBeNull()
    expect(toAnnualEquivalentPercent(makeDebt({ ...flatInterest, rateUnit: 'percent_day' }))).toBeNull()
  })

  it('fixed: F/gốc × 365/số ngày, thiếu hạn hoặc ngày không hợp lệ thì null', () => {
    const fixed = makeDebt(
      {
        type: 'fixed',
        rate: 0,
        rateUnit: 'percent_year',
        fixedAmount: 1_200_000,
        startDate: '2026-01-01',
      },
      { dueDate: vnDateToTimestampNoon('2027-01-01') }
    )
    expect(toAnnualEquivalentPercent(fixed)).toBe(12)

    expect(toAnnualEquivalentPercent({ ...fixed, dueDate: undefined })).toBeNull()
    expect(
      toAnnualEquivalentPercent({
        ...fixed,
        dueDate: vnDateToTimestampNoon('2025-12-31'),
      })
    ).toBeNull()
    expect(toAnnualEquivalentPercent({ ...fixed, principal: 0 })).toBeNull()
  })

  it('các nhánh lỗi của engine', () => {
    const compoundDay = makeDebt({
      type: 'compound',
      rate: 10_000,
      rateUnit: 'percent_year',
      compoundingPeriod: 'day',
      startDate: '2026-01-01',
    })
    expect(() => calculateAccruedInterest(compoundDay, '2026-02-01')).toThrow(/chu kỳ tháng, quý hoặc năm/i)

    const compoundDayUnit = makeDebt({
      type: 'compound',
      rate: 10_000,
      rateUnit: 'percent_day',
      compoundingPeriod: 'month',
      startDate: '2026-01-01',
    })
    expect(() => calculateAccruedInterest(compoundDayUnit, '2026-02-01')).toThrow(/%\/năm hoặc %\/tháng/i)

    const flatWithoutTerm = makeDebt({
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      startDate: '2026-01-01',
    })
    expect(calculateAccruedInterest(flatWithoutTerm, '2026-02-01')).toBe(0)

    const flatZero = makeDebt({
      type: 'flat',
      rate: 0,
      rateUnit: 'percent_month',
      termMonths: 12,
      startDate: '2026-01-01',
    })
    expect(() => calculateAccruedInterest(flatZero, '2026-02-01')).toThrow(/nguyên dương/i)

    expect(isValidVnDate('2026-13-01')).toBe(false)
  })
})

describe('debtInterest - nhánh biên bổ sung', () => {
  it('simple %/tháng giảm số tháng khi EDATE vượt quá asOf', () => {
    const debt = makeDebt(
      {
        type: 'simple',
        rate: 15_000,
        rateUnit: 'percent_month',
        startDate: '2026-01-31',
      },
      { principal: 20_000_000 }
    )
    expect(calculateAccruedInterest(debt, '2026-02-15')).toBe(150_000)
  })

  it('compound rate 0 bị từ chối', () => {
    const debt = makeDebt({
      type: 'compound',
      rate: 0,
      rateUnit: 'percent_year',
      compoundingPeriod: 'month',
      startDate: '2026-01-01',
    })
    expect(() => calculateAccruedInterest(debt, '2026-02-01')).toThrow(/nguyên dương/i)
  })

  it('fixed thiếu fixedAmount coi như 0 và APR bằng 0', () => {
    const debt = makeDebt(
      {
        type: 'fixed',
        rate: 0,
        rateUnit: 'percent_year',
        startDate: '2026-01-01',
      },
      { dueDate: vnDateToTimestampNoon('2027-01-01') }
    )
    expect(calculateAccruedInterest(debt, '2026-06-01')).toBe(0)
    expect(toAnnualEquivalentPercent(debt)).toBe(0)
  })

  it('replay không có sự kiện dùng startDate làm mốc', () => {
    const result = replayDebtLedger(makeDebt(simpleYear))
    expect(result.events).toEqual([])
    expect(result.final).toMatchObject({
      date: '2026-01-01',
      principal: 10_000_000,
      interest: 0,
      total: 10_000_000,
    })
  })

  it('khoản cũ updatedAt = 0 fallback createdAt', () => {
    const legacy = makeDebt(simpleYear, {
      interest: undefined,
      principal: 5_000_000,
      paidAmount: 1_000_000,
      updatedAt: 0,
      createdAt: vnDateToTimestampNoon('2026-01-01'),
    })
    expect(replayDebtLedger(legacy).final.date).toBe('2026-01-01')
  })

  it('sắp xếp sự kiện truyền ngược thứ tự ngày', () => {
    const debt = makeDebt(simpleYear, {
      dueDate: vnDateToTimestampNoon('2026-07-01'),
    })
    const events: DebtLedgerEvent[] = [
      { type: 'payment', date: '2026-07-01', amount: 9_574_003 },
      { type: 'payment', date: '2026-04-01', amount: 1_000_000 },
    ]
    const result = replayDebtLedger(debt, events)
    expect(result.events.map((entry) => entry.event.date)).toEqual(['2026-04-01', '2026-07-01'])
    expect(result.final.total).toBe(0)
  })

  it('loại lãi không hợp lệ trả null cho APR', () => {
    const debt = makeDebt({
      ...simpleYear,
      type: 'unknown' as DebtInterest['type'],
    })
    expect(toAnnualEquivalentPercent(debt)).toBeNull()
  })
})

describe('debtInterest - property tests', () => {
  it('phân bổ không âm, cộng lại đúng bằng số tiền thanh toán', () => {
    const debt = makeDebt(
      {
        ...simpleYear,
        penalty: { rate: 500, rateUnit: 'percent_day' },
      },
      {
        dueDate: vnDateToTimestampNoon('2026-07-01'),
      }
    )
    const events: DebtLedgerEvent[] = [{ type: 'payment', date: '2026-04-01', amount: 1_000_000 }]
    const total = calculateSettlementAmount(debt, '2026-07-11', events)
    const amounts = [1, 1_000, 295_890, 500_000, total - 1, total]

    for (const amount of amounts) {
      const allocation = allocatePayment(debt, amount, '2026-07-11', events)
      expect(allocation.total).toBe(amount)
      expect(allocation.principal + allocation.interest + allocation.penalty).toBe(amount)
      expect(allocation.principal).toBeGreaterThanOrEqual(0)
      expect(allocation.interest).toBeGreaterThanOrEqual(0)
      expect(allocation.penalty).toBeGreaterThanOrEqual(0)
    }
  })

  it('dư nợ không âm và lãi không giảm khi asOf tăng dần', () => {
    const debt = makeDebt(simpleYear)
    let previousInterest = 0
    for (let month = 0; month < 12; month += 1) {
      const asOf = addMonthsToDate('2026-01-01', month)
      const outstanding = getDebtOutstanding(debt, asOf)
      expect(outstanding.principal).toBe(10_000_000)
      expect(outstanding.interest).toBeGreaterThanOrEqual(previousInterest)
      expect(outstanding.penalty).toBeGreaterThanOrEqual(0)
      expect(outstanding.total).toBeGreaterThanOrEqual(0)
      previousInterest = outstanding.interest
    }
  })

  it('replay khớp snapshot và không phụ thuộc thứ tự truyền sự kiện', () => {
    const debt = makeDebt(simpleYear, {
      dueDate: vnDateToTimestampNoon('2026-07-01'),
    })
    const events: DebtLedgerEvent[] = [
      { type: 'payment', date: '2026-04-01', amount: 1_000_000 },
      { type: 'payment', date: '2026-07-01', amount: 9_574_003 },
    ]
    const replay = replayDebtLedger(debt, events)
    expect(replay.final).toEqual({
      ...getDebtOutstanding(debt, '2026-07-01', events),
      date: '2026-07-01',
      principalPaid: 10_000_000,
      interestPaid: 574_003,
      penaltyPaid: 0,
      closed: true,
    })
    expect(replayDebtLedger(debt, [...events].reverse()).final).toEqual(replay.final)
  })

  it('simple %/tháng N tháng = N lần lãi tháng', () => {
    const debt = makeDebt(
      {
        type: 'simple',
        rate: 15_000,
        rateUnit: 'percent_month',
        startDate: '2026-01-01',
      },
      { principal: 20_000_000 }
    )
    for (let n = 1; n <= 12; n += 1) {
      expect(calculateAccruedInterest(debt, addMonthsToDate('2026-01-01', n))).toBe(n * 300_000)
    }
  })

  it('compound đúng 1 kỳ bằng simple cùng lãi suất tháng', () => {
    const compound = makeDebt(
      {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        compoundingPeriod: 'month',
        dayCountBasis: 365,
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )
    const simple = makeDebt(
      {
        type: 'simple',
        rate: 10_000,
        rateUnit: 'percent_month',
        startDate: '2026-01-01',
      },
      { principal: 100_000_000 }
    )
    expect(calculateAccruedInterest(compound, '2026-02-01')).toBe(calculateAccruedInterest(simple, '2026-02-01'))
  })

  it('khoản cũ không lãi luôn trả 0 ở mọi mốc thời gian', () => {
    const legacy = makeDebt(simpleYear, {
      interest: undefined,
      principal: 5_000_000,
      paidAmount: 1_000_000,
    })
    for (const date of ['2026-01-01', '2026-06-01', '2030-01-01']) {
      expect(calculateAccruedInterest(legacy, date)).toBe(0)
      expect(calculatePenalty(legacy, date)).toBe(0)
    }
  })
})

describe('debtInterest - ngày nghiệp vụ', () => {
  it('toVnDate xử lý 00:00 UTC và 00:00 giờ Việt Nam', () => {
    expect(toVnDate(Date.UTC(2026, 3, 1, 0, 0, 0))).toBe('2026-04-01')
    expect(toVnDate(Date.UTC(2026, 2, 31, 17, 0, 0))).toBe('2026-04-01')
  })

  it('EDATE kẹp ngày cuối tháng và daysBetween tính ngày đầu không tính ngày cuối', () => {
    expect(addMonthsToDate('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsToDate('2026-01-31', 2)).toBe('2026-03-31')
    expect(addMonthsToDate('2026-01-01', 12)).toBe('2027-01-01')
    expect(daysBetweenVnDates('2026-01-01', '2026-04-01')).toBe(90)
    expect(daysBetweenVnDates('2026-04-01', '2026-04-01')).toBe(0)
    expect(isValidVnDate('2026-02-28')).toBe(true)
    expect(isValidVnDate('2026-02-30')).toBe(false)
    expect(isValidVnDate('01/04/2026')).toBe(false)
  })
})

/**
 * BẢNG VECTOR BỔ SUNG (GOLDEN) — KHÔNG SỬA SỐ KỲ VỌNG.
 * Mỗi dòng có excelFormula để đối chiếu độc lập. Các vector 1–11 nằm ở
 * describe phía trên và cũng là golden test.
 */
interface ExtraVectorRow {
  name: string
  excelFormula: string
  interest: DebtInterest
  principal?: number
  paidAmount?: number
  dueDate?: string
  events?: DebtLedgerEvent[]
  asOf: string
  expected: DebtOutstanding
  allocation?: { amount: number; expected: DebtPaymentAllocation }
  eventAllocation?: { index: number; expected: DebtPaymentAllocation }
}

const EXTRA_VECTOR_TABLE: ExtraVectorRow[] = [
  {
    name: 'đổi lãi suất giữa chừng = 744.657',
    excelFormula: '=ROUND(10000000*12%*90/365,0)+ROUND(10000000*18%*91/365,0)',
    interest: simpleYear,
    asOf: '2026-07-01',
    events: [{ type: 'rate_change', date: '2026-04-01', rate: 180_000, rateUnit: 'percent_year' }],
    expected: { principal: 10_000_000, interest: 744_657, penalty: 0, total: 10_744_657 },
  },
  {
    name: 'hai lần trả một phần, dư nợ cuối = 10.740.178',
    excelFormula:
      'Gốc sau trả 1 = 12000000-ROUND(1000000-ROUND(12000000*10%*59/365,0),0); ' +
      'lãi kỳ 2 = ROUND(Gốc sau trả 1*10%*92/365,0); ' +
      'gốc sau trả 2 = Gốc sau trả 1-ROUND(1000000-lãi kỳ 2,0); ' +
      'lãi kỳ 3 = ROUND(gốc sau trả 2*10%*92/365,0); tổng = gốc sau trả 2+lãi kỳ 3',
    interest: {
      type: 'simple',
      rate: 100_000,
      rateUnit: 'percent_year',
      dayCountBasis: 365,
      startDate: '2026-01-01',
    },
    principal: 12_000_000,
    asOf: '2026-09-01',
    events: [
      { type: 'payment', date: '2026-03-01', amount: 1_000_000 },
      { type: 'payment', date: '2026-06-01', amount: 1_000_000 },
    ],
    expected: { principal: 10_476_122, interest: 264_056, penalty: 0, total: 10_740_178 },
    eventAllocation: {
      index: 1,
      expected: { principal: 717_851, interest: 282_149, penalty: 0, total: 1_000_000 },
    },
  },
  {
    name: 'tất toán đúng hạn = 10.595.068',
    excelFormula: '=ROUND(10000000*12%*181/365,0)+10000000',
    interest: simpleYear,
    dueDate: '2026-07-01',
    asOf: '2026-07-01',
    expected: { principal: 10_000_000, interest: 595_068, penalty: 0, total: 10_595_068 },
  },
  {
    name: 'flat EDATE 31/01 + 1 tháng, ngày 14/02 = 50.000',
    excelFormula: '=ROUND(10000000*1%*1*14/28,0)',
    interest: {
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 1,
      startDate: '2026-01-31',
    },
    asOf: '2026-02-14',
    expected: { principal: 10_000_000, interest: 50_000, penalty: 0, total: 10_050_000 },
  },
  {
    name: 'flat EDATE 31/01 + 1 tháng, ngày 28/02 = 100.000',
    excelFormula: '=10000000*1%*1',
    interest: {
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 1,
      startDate: '2026-01-31',
    },
    asOf: '2026-02-28',
    expected: { principal: 10_000_000, interest: 100_000, penalty: 0, total: 10_100_000 },
  },
  {
    name: 'compound quý 12%/năm, 4 quý = 12.550.881',
    excelFormula: '=ROUND(100000000*(1+12%/4)^4,0)-100000000',
    interest: {
      type: 'compound',
      rate: 120_000,
      rateUnit: 'percent_year',
      dayCountBasis: 365,
      compoundingPeriod: 'quarter',
      startDate: '2026-01-01',
    },
    principal: 100_000_000,
    asOf: '2027-01-01',
    expected: { principal: 100_000_000, interest: 12_550_881, penalty: 0, total: 112_550_881 },
  },
  {
    name: 'compound %/tháng ghép quý, 4 quý = 41.158.161',
    excelFormula: '=ROUND(100000000*(1+3%*3)^4,0)-100000000',
    interest: {
      type: 'compound',
      rate: 30_000,
      rateUnit: 'percent_month',
      dayCountBasis: 365,
      compoundingPeriod: 'quarter',
      startDate: '2026-01-01',
    },
    principal: 100_000_000,
    asOf: '2027-01-01',
    expected: { principal: 100_000_000, interest: 41_158_161, penalty: 0, total: 141_158_161 },
  },
  {
    name: 'compound ghép năm, 3 năm = 40.492.800',
    excelFormula: '=ROUND(100000000*(1+12%)^3,0)-100000000',
    interest: {
      type: 'compound',
      rate: 120_000,
      rateUnit: 'percent_year',
      dayCountBasis: 365,
      compoundingPeriod: 'year',
      startDate: '2026-01-01',
    },
    principal: 100_000_000,
    asOf: '2029-01-01',
    expected: { principal: 100_000_000, interest: 40_492_800, penalty: 0, total: 140_492_800 },
  },
  {
    name: 'compound tháng lẻ, basis 360 = 1.505.000',
    excelFormula: '=ROUND(100000000*(1+1%)*(1+12%*15/360),0)-100000000',
    interest: {
      type: 'compound',
      rate: 10_000,
      rateUnit: 'percent_month',
      dayCountBasis: 360,
      compoundingPeriod: 'month',
      startDate: '2026-01-01',
    },
    principal: 100_000_000,
    asOf: '2026-02-16',
    expected: { principal: 100_000_000, interest: 1_505_000, penalty: 0, total: 101_505_000 },
  },
  {
    name: 'compound tháng lẻ, basis 365 = 1.498.082',
    excelFormula: '=ROUND(100000000*(1+1%)*(1+12%*15/365),0)-100000000',
    interest: {
      type: 'compound',
      rate: 10_000,
      rateUnit: 'percent_month',
      dayCountBasis: 365,
      compoundingPeriod: 'month',
      startDate: '2026-01-01',
    },
    principal: 100_000_000,
    asOf: '2026-02-16',
    expected: { principal: 100_000_000, interest: 1_498_082, penalty: 0, total: 101_498_082 },
  },
  {
    name: 'phạt %/năm, basis 365 = 49.315',
    excelFormula: '=ROUND(10000000*18%*10/365,0)',
    interest: {
      type: 'fixed',
      rate: 0,
      rateUnit: 'percent_year',
      fixedAmount: 0,
      startDate: '2026-01-01',
      penalty: { rate: 180_000, rateUnit: 'percent_year' },
    },
    dueDate: '2026-01-01',
    asOf: '2026-01-11',
    expected: { principal: 10_000_000, interest: 0, penalty: 49_315, total: 10_049_315 },
  },
  {
    name: 'phạt %/năm, basis 360 = 50.000',
    excelFormula: '=ROUND(10000000*18%*10/360,0)',
    interest: {
      type: 'fixed',
      rate: 0,
      rateUnit: 'percent_year',
      fixedAmount: 0,
      dayCountBasis: 360,
      startDate: '2026-01-01',
      penalty: { rate: 180_000, rateUnit: 'percent_year' },
    },
    dueDate: '2026-01-01',
    asOf: '2026-01-11',
    expected: { principal: 10_000_000, interest: 0, penalty: 50_000, total: 10_050_000 },
  },
  {
    name: 'phạt theo đoạn sau trả gốc = 40.250',
    excelFormula:
      'Phạt 1 = ROUND(10000000*0.05%*10,0); gốc còn = 10000000-(2000000-Phạt 1); ' +
      'phạt 2 = ROUND(gốc còn*0.05%*10,0)',
    interest: {
      type: 'fixed',
      rate: 0,
      rateUnit: 'percent_year',
      fixedAmount: 0,
      startDate: '2026-01-01',
      penalty: { rate: 500, rateUnit: 'percent_day' },
    },
    dueDate: '2026-01-11',
    asOf: '2026-01-31',
    events: [{ type: 'payment', date: '2026-01-21', amount: 2_000_000 }],
    expected: { principal: 8_050_000, interest: 0, penalty: 40_250, total: 8_090_250 },
    eventAllocation: {
      index: 0,
      expected: { principal: 1_950_000, interest: 0, penalty: 50_000, total: 2_000_000 },
    },
  },
  {
    name: 'flat tất toán sớm 01/07 = 10.595.068',
    excelFormula: '=ROUND(10000000*1%*12*181/365,0)+10000000',
    interest: {
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 12,
      startDate: '2026-01-01',
    },
    asOf: '2026-07-01',
    expected: { principal: 10_000_000, interest: 595_068, penalty: 0, total: 10_595_068 },
  },
  {
    name: 'flat hết hạn 01/06/2027 = 11.200.000',
    excelFormula: '=10000000*1%*12+10000000',
    interest: {
      type: 'flat',
      rate: 10_000,
      rateUnit: 'percent_month',
      termMonths: 12,
      startDate: '2026-01-01',
    },
    asOf: '2027-06-01',
    expected: { principal: 10_000_000, interest: 1_200_000, penalty: 0, total: 11_200_000 },
  },
  {
    name: 'fixed phát sinh đủ 1.200.000 và phân bổ lãi trước',
    excelFormula: 'Lãi = 1200000; phân bổ = MIN(1000000,1200000)',
    interest: {
      type: 'fixed',
      rate: 0,
      rateUnit: 'percent_year',
      fixedAmount: 1_200_000,
      startDate: '2026-01-01',
    },
    dueDate: '2027-01-01',
    asOf: '2026-06-01',
    expected: { principal: 10_000_000, interest: 1_200_000, penalty: 0, total: 11_200_000 },
    allocation: {
      amount: 1_000_000,
      expected: { principal: 0, interest: 1_000_000, penalty: 0, total: 1_000_000 },
    },
  },
  {
    name: 'đổi lãi sau khi trả = 372.292',
    excelFormula:
      'Gốc sau trả = 10000000-(2000000-ROUND(10000000*12%*90/365,0)); ' +
      'lãi sau = ROUND(Gốc sau trả*18%*91/365,0)',
    interest: simpleYear,
    asOf: '2026-07-01',
    events: [
      { type: 'payment', date: '2026-04-01', amount: 2_000_000 },
      { type: 'rate_change', date: '2026-04-01', rate: 180_000, rateUnit: 'percent_year' },
    ],
    expected: { principal: 8_295_890, interest: 372_292, penalty: 0, total: 8_668_182 },
  },
  {
    name: 'simple %/ngày 0,05%/ngày × 30 ngày = 150.000',
    excelFormula: '=10000000*0.05%*30',
    interest: {
      type: 'simple',
      rate: 500,
      rateUnit: 'percent_day',
      startDate: '2026-01-01',
    },
    asOf: '2026-01-31',
    expected: { principal: 10_000_000, interest: 150_000, penalty: 0, total: 10_150_000 },
  },
  {
    name: 'compound có trả lãi, dư nợ 99.990.000',
    excelFormula:
      'Lãi tháng 1 = 100000000*1% = 1000000; trả 2000000 -> gốc 99000000; ' +
      'lãi tháng 2 = 99000000*1% = 990000',
    interest: {
      type: 'compound',
      rate: 120_000,
      rateUnit: 'percent_year',
      dayCountBasis: 365,
      compoundingPeriod: 'month',
      startDate: '2026-01-01',
    },
    principal: 100_000_000,
    asOf: '2026-03-01',
    events: [{ type: 'payment', date: '2026-02-01', amount: 2_000_000 }],
    expected: { principal: 99_000_000, interest: 990_000, penalty: 0, total: 99_990_000 },
    eventAllocation: {
      index: 0,
      expected: { principal: 1_000_000, interest: 1_000_000, penalty: 0, total: 2_000_000 },
    },
  },
  {
    name: 'đóng sổ: sau tất toán không phát sinh thêm',
    excelFormula: 'Sau khi tổng dư nợ = 0: lãi = 0, phạt = 0',
    interest: {
      ...simpleYear,
      penalty: { rate: 500, rateUnit: 'percent_day' },
    },
    dueDate: '2026-07-01',
    asOf: '2027-01-01',
    events: [
      { type: 'payment', date: '2026-04-01', amount: 1_000_000 },
      { type: 'payment', date: '2026-07-01', amount: 9_574_003 },
    ],
    expected: { principal: 0, interest: 0, penalty: 0, total: 0 },
  },
  {
    name: 'khoản cũ không lãi giữ nguyên paidAmount',
    excelFormula: '=5000000-2000000',
    interest: { type: 'none', rate: 0, rateUnit: 'percent_year', startDate: '2026-01-01' },
    principal: 5_000_000,
    paidAmount: 2_000_000,
    asOf: '2026-06-01',
    expected: { principal: 3_000_000, interest: 0, penalty: 0, total: 3_000_000 },
  },
  {
    name: 'ngày bắt đầu tương lai: chưa phát sinh lãi',
    excelFormula: '=10000000',
    interest: { ...simpleYear, startDate: '2026-12-01' },
    asOf: '2026-11-01',
    expected: { principal: 10_000_000, interest: 0, penalty: 0, total: 10_000_000 },
  },
  {
    name: 'bỏ qua sự kiện sau asOf = 193.973',
    excelFormula: '=ROUND(10000000*12%*59/365,0)',
    interest: simpleYear,
    asOf: '2026-03-01',
    events: [{ type: 'payment', date: '2026-04-01', amount: 1_000_000 }],
    expected: { principal: 10_000_000, interest: 193_973, penalty: 0, total: 10_193_973 },
  },
]

describe('debtInterest - bảng vector bổ sung (golden, table-driven)', () => {
  it.each(EXTRA_VECTOR_TABLE)('$name', (row) => {
    const debt = makeDebt(row.interest, {
      principal: row.principal ?? 10_000_000,
      paidAmount: row.paidAmount ?? 0,
      dueDate: row.dueDate ? vnDateToTimestampNoon(row.dueDate) : undefined,
    })
    const events = row.events ?? []
    const outstanding = getDebtOutstanding(debt, row.asOf, events)
    expect(outstanding, row.excelFormula).toEqual(row.expected)

    if (row.allocation) {
      expect(
        allocatePayment(debt, row.allocation.amount, row.asOf, events),
        row.excelFormula
      ).toEqual(row.allocation.expected)
    }

    if (row.eventAllocation) {
      expect(
        replayDebtLedger(debt, events).events[row.eventAllocation.index]?.allocation,
        row.excelFormula
      ).toEqual(row.eventAllocation.expected)
    }
  })
})

describe('debtInterest - giới hạn đầu vào', () => {
  const debtWith = (interest: DebtInterest, principal = 10_000_000): Debt =>
    makeDebt(interest, { principal })

  it('gốc phải là số nguyên dương ≤ 10^12', () => {
    for (const principal of [0, -1, 1.5, 1_000_000_000_001]) {
      expect(() => calculateAccruedInterest(debtWith(simpleYear, principal), '2026-02-01')).toThrow(
        /gốc.*10\^12/i
      )
    }
    expect(calculateAccruedInterest(debtWith(simpleYear, 1_000_000_000_000), '2026-01-02')).toBeGreaterThan(0)
  })

  it('mỗi khoản thanh toán phải là số nguyên dương ≤ 10^12', () => {
    const debt = debtWith(simpleYear, 1_000_000_000_000)
    for (const amount of [0, -1, 1.5, 1_000_000_000_001]) {
      expect(() => allocatePayment(debt, amount, '2026-01-02')).toThrow(/thanh toán.*10\^12/i)
    }
    expect(allocatePayment(debt, 1_000_000, '2026-01-02').total).toBe(1_000_000)
  })

  it('lãi suất phải > 0 và ≤ 1000%/năm tương đương', () => {
    expect(calculateAccruedInterest(debtWith({ ...simpleYear, rate: 10_000_000 }), '2026-01-02')).toBeGreaterThan(0)
    expect(() => calculateAccruedInterest(debtWith({ ...simpleYear, rate: 10_000_001 }), '2026-01-02')).toThrow(
      /1000%\/năm/i
    )
    expect(() =>
      calculateAccruedInterest(debtWith({ ...simpleYear, rate: 833_334, rateUnit: 'percent_month' }), '2026-01-02')
    ).toThrow(/1000%\/năm/i)
    expect(() =>
      calculateAccruedInterest(debtWith({ ...simpleYear, rate: 27_398, rateUnit: 'percent_day' }), '2026-01-02')
    ).toThrow(/1000%\/năm/i)
    expect(() =>
      calculateAccruedInterest(debtWith({ ...simpleYear, rate: 273_973, rateUnit: 'k_per_million_day' }), '2026-01-02')
    ).toThrow(/1000%\/năm/i)
    expect(() =>
      calculateAccruedInterest(
        debtWith({ ...simpleYear, rateHistory: { '2026-04-01': { rate: 10_000_001, rateUnit: 'percent_year' } } }),
        '2026-05-01'
      )
    ).toThrow(/1000%\/năm/i)
    expect(() =>
      calculateAccruedInterest(
        debtWith({ ...simpleYear, penalty: { rate: 27_398, rateUnit: 'percent_day' } }),
        '2026-02-01'
      )
    ).toThrow(/1000%\/năm/i)
  })

  it('khoảng ngày start → asOf ≤ 50 năm và compound ≤ 1.000 kỳ', () => {
    expect(() => calculateAccruedInterest(debtWith(simpleYear), addMonthsToDate('2026-01-01', 600))).not.toThrow()
    expect(() => calculateAccruedInterest(debtWith(simpleYear), addMonthsToDate('2026-01-01', 601))).toThrow(
      /50 năm/i
    )

    const compound: DebtInterest = {
      type: 'compound',
      rate: 120_000,
      rateUnit: 'percent_year',
      compoundingPeriod: 'month',
      startDate: '2026-01-01',
    }
    expect(() => calculateAccruedInterest(debtWith(compound), addMonthsToDate('2026-01-01', 1001))).toThrow(
      /1\.000 kỳ/i
    )
  })

  it('fixedAmount phải là số nguyên không âm ≤ 10^12', () => {
    const fixed: DebtInterest = {
      type: 'fixed',
      rate: 0,
      rateUnit: 'percent_year',
      fixedAmount: 1_200_000,
      startDate: '2026-01-01',
    }
    expect(() => calculateAccruedInterest(debtWith({ ...fixed, fixedAmount: -1 }), '2026-02-01')).toThrow(
      /lãi cố định/i
    )
    expect(() =>
      calculateAccruedInterest(debtWith({ ...fixed, fixedAmount: 1_000_000_000_001 }), '2026-02-01')
    ).toThrow(/lãi cố định/i)
  })
})

describe('debtInterest - lãi/phạt phát sinh trong kỳ', () => {
  const debt = makeDebt(
    { ...simpleYear, penalty: { rate: 500, rateUnit: 'percent_day' } },
    { dueDate: vnDateToTimestampNoon('2026-07-01') }
  )
  const firstPayment: DebtLedgerEvent = { type: 'payment', date: '2026-04-01', amount: 1_000_000 }
  const settle: DebtLedgerEvent = { type: 'payment', date: '2026-07-01', amount: 9_574_003 }

  const cases = [
    {
      name: 'tháng có thanh toán đúng ngày cuối kỳ',
      fromDate: '2026-03-01',
      toDate: '2026-04-01',
      events: [firstPayment],
      expected: { interest: 101_917, penalty: 0 },
      excelFormula:
        '=ROUND(10000000*12%*31/365,0) (lãi 01/03→01/04; thanh toán 01/04 trả toàn bộ lãi)',
    },
    {
      name: 'tháng không có thanh toán',
      fromDate: '2026-04-01',
      toDate: '2026-05-01',
      events: [firstPayment],
      expected: { interest: 91_685, penalty: 0 },
      excelFormula: '=ROUND(9295890*12%*30/365,0)',
    },
    {
      name: 'kỳ đóng sổ, thanh toán tất toán đúng ngày cuối kỳ',
      fromDate: '2026-04-01',
      toDate: '2026-07-01',
      events: [firstPayment, settle],
      expected: { interest: 278_113, penalty: 0 },
      excelFormula: '=ROUND(9295890*12%*91/365,0)',
    },
    {
      name: 'tháng có thanh toán phạt và lãi trong kỳ',
      fromDate: '2026-07-01',
      toDate: '2026-07-11',
      events: [firstPayment, { type: 'payment', date: '2026-07-11', amount: 100_000 }],
      expected: { interest: 30_561, penalty: 46_479 },
      excelFormula:
        'Lãi = ROUND(9295890*12%*10/365,0); phạt = ROUND(9295890*0.05%*10,0)',
    },
  ] as const

  it.each(cases)('$name', (row) => {
    expect(
      calculateInterestAccruedInPeriod(debt, [...row.events], row.fromDate, row.toDate),
      row.excelFormula
    ).toEqual(row.expected)
  })

  it('trả về 0 cho khoản không lãi và từ chối kỳ ngày ngược', () => {
    const legacy = makeDebt(simpleYear, { interest: undefined, principal: 5_000_000, paidAmount: 2_000_000 })
    expect(calculateInterestAccruedInPeriod(legacy, [], '2026-01-01', '2026-02-01')).toEqual({
      interest: 0,
      penalty: 0,
    })
    expect(() => calculateInterestAccruedInPeriod(debt, [], '2026-02-01', '2026-01-01')).toThrow(
      /không được sau/i
    )
  })
})

describe('debtInterest - bất biến với chuỗi thanh toán ngẫu nhiên', () => {
  function mulberry32(seed: number): () => number {
    let state = seed >>> 0
    return () => {
      state = (state + 0x6d2b79f5) >>> 0
      let value = state
      value = Math.imul(value ^ (value >>> 15), value | 1)
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
      return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
    }
  }

  it('bảo toàn gốc, paidAmount aggregate và replay lặp lại cho cùng snapshot', () => {
    const random = mulberry32(20260401)
    const debt = makeDebt(simpleYear, { principal: 10_000_000 })
    const events: DebtLedgerEvent[] = []
    let date = '2026-01-01'

    for (let index = 0; index < 24; index += 1) {
      date = addMonthsToDate(date, 1)
      const outstanding = getDebtOutstanding(debt, date, events)
      if (outstanding.total === 0) break
      const maxAmount = Math.min(750_000, outstanding.total)
      const amount = 1 + Math.floor(random() * maxAmount)
      events.push({ type: 'payment', date, amount })
    }

    const first = replayDebtLedger(debt, events)
    const second = replayDebtLedger(debt, events)
    expect(first.final).toEqual(second.final)
    expect(replayDebtLedger(debt, [...events].reverse()).final).toEqual(first.final)

    const principalPaidFromEvents = first.events.reduce(
      (sum, entry) => sum + (entry.allocation?.principal ?? 0),
      0
    )
    expect(principalPaidFromEvents).toBe(first.principalPaid)
    expect(first.final.principal + first.principalPaid).toBe(debt.principal)
  })
})

