export interface SavingsCalculationInput {
  initialDeposit: number
  monthlyDeposit: number
  annualRatePercent: number
  termMonths: number
  depositAtBeginningOfMonth: boolean
}

export interface SavingsCalculationResult {
  finalAmount: number
  contributedAmount: number
  interestAmount: number
}

/**
 * Tính giá trị tương lai của khoản gửi ban đầu cộng tiền nộp đều hàng tháng.
 * Lãi suất nhập là %/năm, nhập lãi hàng tháng; tiền nộp có thể đầu hoặc cuối tháng.
 */
export function calculateSavingsFutureValue(input: SavingsCalculationInput): SavingsCalculationResult {
  const initialDeposit = Math.max(0, Math.round(input.initialDeposit))
  const monthlyDeposit = Math.max(0, Math.round(input.monthlyDeposit))
  const termMonths = Math.max(0, Math.floor(input.termMonths))
  const monthlyRate = Math.max(0, input.annualRatePercent) / 100 / 12
  const growth = Math.pow(1 + monthlyRate, termMonths)

  const depositGrowth = monthlyRate === 0
    ? termMonths
    : ((growth - 1) / monthlyRate) * (input.depositAtBeginningOfMonth ? 1 + monthlyRate : 1)
  const finalAmount = initialDeposit * growth + monthlyDeposit * depositGrowth
  const contributedAmount = initialDeposit + monthlyDeposit * termMonths

  return {
    finalAmount,
    contributedAmount,
    interestAmount: finalAmount - contributedAmount,
  }
}
