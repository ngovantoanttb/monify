import { addMonthsToDate, daysBetweenVnDates } from './debtInterest'

export interface DailyWalletTransaction {
  id: string
  date: string
  type: 'deposit' | 'withdrawal'
  amount: number
}

export interface DailyWalletYieldInput {
  openingBalance: number
  startDate: string
  endDate: string
  annualRatePercent: number
  transactions: DailyWalletTransaction[]
}

export interface DailyWalletYieldResult {
  days: number
  deposits: number
  withdrawals: number
  interest: number
  endingBalance: number
  dailyInterestEntries?: Array<{ date: string; amount: number }>
  error?: string
}

/** Calculates daily yield on the opening balance; deposits apply after that day's interest and withdrawals at the end of the day. */
export function calculateDailyWalletYield(input: DailyWalletYieldInput): DailyWalletYieldResult {
  const daysBetween = daysBetweenVnDates(input.startDate, input.endDate)
  if (!Number.isFinite(daysBetween) || daysBetween < 0) {
    return { days: 0, deposits: 0, withdrawals: 0, interest: 0, endingBalance: 0, error: 'Ngày kết thúc phải từ ngày bắt đầu trở đi.' }
  }

  if (!Number.isFinite(input.openingBalance) || input.openingBalance < 0 || !Number.isFinite(input.annualRatePercent) || input.annualRatePercent < 0) {
    return { days: 0, deposits: 0, withdrawals: 0, interest: 0, endingBalance: 0, error: 'Số dư và lãi suất phải là số không âm hợp lệ.' }
  }

  const entriesByDate = new Map<string, DailyWalletTransaction[]>()
  for (const transaction of input.transactions) {
    if (!Number.isFinite(transaction.amount) || transaction.amount < 0) {
      return { days: 0, deposits: 0, withdrawals: 0, interest: 0, endingBalance: 0, error: 'Số tiền nạp/rút không hợp lệ.' }
    }
    if (transaction.date < input.startDate || transaction.date > input.endDate) continue
    const entries = entriesByDate.get(transaction.date) ?? []
    entries.push(transaction)
    entriesByDate.set(transaction.date, entries)
  }

  let balance = Math.round(input.openingBalance)
  let deposits = 0
  let withdrawals = 0
  let interest = 0
  const dailyInterestEntries: Array<{ date: string; amount: number }> = []
  const days = daysBetween + 1
  const dailyRate = input.annualRatePercent / 100 / 365

  for (let dayOffset = 0; dayOffset < days; dayOffset += 1) {
    const date = new Date(`${input.startDate}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate() + dayOffset)
    const dateKey = date.toISOString().slice(0, 10)

    let dayDeposits = 0
    let dayWithdrawals = 0
    for (const transaction of entriesByDate.get(dateKey) ?? []) {
      const amount = Math.round(transaction.amount)
      if (transaction.type === 'withdrawal') {
        dayWithdrawals += amount
      } else {
        dayDeposits += amount
      }
    }

    const dailyInterest = Math.round(balance * dailyRate)
    balance += dailyInterest
    interest += dailyInterest
    if (dailyInterest > 0) dailyInterestEntries.push({ date: dateKey, amount: dailyInterest })

    if (dayDeposits > 0) {
      balance += dayDeposits
      deposits += dayDeposits
    }

    if (dayWithdrawals > balance) {
      return { days, deposits, withdrawals, interest, endingBalance: balance, error: `Số dư không đủ để rút ngày ${dateKey}.` }
    }
    if (dayWithdrawals > 0) {
      balance -= dayWithdrawals
      withdrawals += dayWithdrawals
    }
  }

  return { days, deposits, withdrawals, interest, endingBalance: balance, dailyInterestEntries }
}

export type SavingsDayCountBasis = 360 | 365 | 366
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

export interface SavingsScheduleRow {
  period: number
  startDate: string
  endDate: string
  depositAmount: number
  interestAmount: number
  endingBalance: number
}

function calculateSchedule(input: SavingsCalculationInput): SavingsScheduleRow[] {
  const initialDeposit = Math.max(0, Math.round(input.initialDeposit))
  const monthlyDeposit = Math.max(0, Math.round(input.monthlyDeposit))
  const termMonths = Math.max(0, Math.floor(input.termMonths))
  const annualRate = Math.max(0, input.annualRatePercent) / 100
  const reinvest = input.interestPayout === 'reinvest'
  let balance = initialDeposit
  const rows: SavingsScheduleRow[] = []

  for (let period = 0; period < termMonths; period += 1) {
    const periodStart = addMonthsToDate(input.startDate, period)
    const periodEnd = addMonthsToDate(input.startDate, period + 1)
    const depositAmount = monthlyDeposit
    if (input.depositAtBeginningOfMonth) balance += depositAmount
    const days = daysBetweenVnDates(periodStart, periodEnd)
    const interestAmount = balance * annualRate * days / input.dayCountBasis
    if (reinvest) balance += interestAmount
    if (!input.depositAtBeginningOfMonth) balance += depositAmount
    rows.push({ period: period + 1, startDate: periodStart, endDate: periodEnd, depositAmount, interestAmount, endingBalance: balance })
  }

  return rows
}

export function calculateSavingsSchedule(input: SavingsCalculationInput): SavingsScheduleRow[] {
  return calculateSchedule(input)
}

/**
 * Tính theo số ngày thực tế của từng kỳ tháng tính từ ngày bắt đầu gửi.
 * Lãi có thể tái tục vào gốc hoặc nhận bằng tiền; thuế và phí được trừ ở cuối kỳ.
 */
export function calculateSavingsFutureValue(input: SavingsCalculationInput): SavingsCalculationResult {
  const initialDeposit = Math.max(0, Math.round(input.initialDeposit))
  const monthlyDeposit = Math.max(0, Math.round(input.monthlyDeposit))
  const termMonths = Math.max(0, Math.floor(input.termMonths))
  const rows = calculateSchedule(input)
  const reinvest = input.interestPayout === 'reinvest'
  const balance = rows[rows.length - 1]?.endingBalance ?? initialDeposit
  const accruedInterest = rows.reduce((sum, row) => sum + row.interestAmount, 0)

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
