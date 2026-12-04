import { addMonthsToDate, daysBetweenVnDates } from './debtInterest'

export type SavingsDayCountBasis = 360 | 365
export type SavingsInterestPayout = 'reinvest' | 'monthly_cash' | 'maturity_cash'

export interface SavingsCalculationInput {
  initialDeposit: number
  monthlyDeposit: number
  annualRatePercent: number
  termMonths: number
  depositAtBeginningOfMonth: boolean
  startDate: string
  dayCountBasis: SavingsDayCountBasis
  interestPayout: SavingsInterestPayout
  taxPercent: number
  feeAmount: number
}

export interface SavingsCalculationResult {
  finalAmount: number
  contributedAmount: number
  interestAmount: number
  taxAmount: number
  feeAmount: number
}

/**
 * Tính theo số ngày thực tế của từng kỳ tháng tính từ ngày bắt đầu gửi.
 * Lãi có thể tái tục vào gốc hoặc nhận bằng tiền; thuế và phí được trừ ở cuối kỳ.
 */
export function calculateSavingsFutureValue(input: SavingsCalculationInput): SavingsCalculationResult {
  const initialDeposit = Math.max(0, Math.round(input.initialDeposit))
  const monthlyDeposit = Math.max(0, Math.round(input.monthlyDeposit))
  const termMonths = Math.max(0, Math.floor(input.termMonths))
  const annualRate = Math.max(0, input.annualRatePercent) / 100
  const reinvest = input.interestPayout === 'reinvest'
  let balance = initialDeposit
  let accruedInterest = 0

  for (let period = 0; period < termMonths; period += 1) {
    const periodStart = addMonthsToDate(input.startDate, period)
    const periodEnd = addMonthsToDate(input.startDate, period + 1)
    if (input.depositAtBeginningOfMonth) balance += monthlyDeposit

    const days = daysBetweenVnDates(periodStart, periodEnd)
    const periodInterest = balance * annualRate * days / input.dayCountBasis
    accruedInterest += periodInterest
    if (reinvest) balance += periodInterest

    if (!input.depositAtBeginningOfMonth) balance += monthlyDeposit
  }

  const grossFinalAmount = balance + (reinvest ? 0 : accruedInterest)
  const contributedAmount = initialDeposit + monthlyDeposit * termMonths
  const grossInterest = grossFinalAmount - contributedAmount
  const taxAmount = Math.max(0, grossInterest) * Math.max(0, input.taxPercent) / 100
  const feeAmount = Math.max(0, Math.round(input.feeAmount))
  const finalAmount = Math.max(0, grossFinalAmount - taxAmount - feeAmount)

  return {
    finalAmount,
    contributedAmount,
    interestAmount: finalAmount - contributedAmount,
    taxAmount,
    feeAmount,
  }
}
