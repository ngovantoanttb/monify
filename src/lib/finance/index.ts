import { startOfMonth, endOfMonth, isWithinInterval } from 'date-fns'
import type { Account, Transaction, Debt, Goal } from '@shared/types'
import { DEFAULT_BUDGET_WARNING_THRESHOLD } from '@shared/constants'
import { getDebtOutstanding, toVnDate } from './debtInterest'

/**
 * Định dạng số tiền VND theo chuẩn tiếng Việt (vi-VN)
 * @example formatCurrency(1500000) => "1.500.000 ₫"
 */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 6,
  }).format(amount)
}

export function sortTransactionsNewestFirst(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort(
    (a, b) => b.date - a.date || b.createdAt - a.createdAt || b.id.localeCompare(a.id)
  )
}

export function getTransactionDisplayTimestamp(transaction: Transaction): number {
  return getDebtCashFlowKind(transaction) && transaction.createdAt > 0
    ? transaction.createdAt
    : transaction.date
}

export function sortTransactionsByDisplayTimestampNewestFirst(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort(
    (a, b) =>
      getTransactionDisplayTimestamp(b) - getTransactionDisplayTimestamp(a) ||
      b.createdAt - a.createdAt ||
      b.id.localeCompare(a.id)
  )
}

export function getSavingsTransactionLabel(kind: Transaction['kind']): string | undefined {
  switch (kind) {
    case 'daily_wallet_interest':
      return 'Lãi Túi Thần Tài'
    case 'savings_interest':
      return 'Lãi tiết kiệm'
    case 'savings_tax':
      return 'Thuế lãi tiết kiệm'
    case 'savings_fee':
      return 'Phí tất toán tiết kiệm'
    default:
      return undefined
  }
}

/**
 * Rút gọn số tiền lớn cho các thẻ hiển thị nhỏ
 * @example formatCompactCurrency(1500000) => "1,5 tr"
 */
export function formatCompactCurrency(amount: number): string {
  const abs = Math.abs(amount)
  const sign = amount < 0 ? '-' : ''
  if (abs >= 1_000_000_000) {
    const val = (abs / 1_000_000_000).toFixed(1).replace('.0', '').replace('.', ',')
    return `${sign}${val} tỷ`
  }
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(1).replace('.0', '').replace('.', ',')
    return `${sign}${val} tr`
  }
  if (abs >= 1_000) {
    const val = (abs / 1_000).toFixed(0)
    return `${sign}${val} k`
  }
  return `${amount} ₫`
}

/**
 * Tính tổng thu nhập trong một khoảng thời gian hoặc danh sách giao dịch
 */
export function calculateTotalIncome(transactions: Transaction[], dateInterval?: { start: Date; end: Date }): number {
  return transactions
    .filter((t) => t.type === 'income')
    .filter((t) => (!dateInterval ? true : isWithinInterval(new Date(t.date), dateInterval)))
    .reduce((sum, t) => sum + Math.round(t.amount), 0)
}

/**
 * Tính tổng chi tiêu trong một khoảng thời gian hoặc danh sách giao dịch
 */
export function calculateTotalExpense(transactions: Transaction[], dateInterval?: { start: Date; end: Date }): number {
  return transactions
    .filter((t) => t.type === 'expense')
    .filter((t) => (!dateInterval ? true : isWithinInterval(new Date(t.date), dateInterval)))
    .reduce((sum, t) => sum + Math.round(t.amount), 0)
}

/**
 * Tính số dư trong kỳ (Tổng thu - Tổng chi)
 */
export function calculateNetBalance(totalIncome: number, totalExpense: number): number {
  return Math.round(totalIncome) - Math.round(totalExpense)
}

/**
 * Tính tỷ lệ tiết kiệm (Số dư / Tổng thu)
 * Nếu tổng thu <= 0 hoặc số dư <= 0, tỷ lệ là 0
 */
export function calculateSavingsRate(totalIncome: number, netBalance: number): number {
  if (totalIncome <= 0 || netBalance <= 0) return 0
  return Number((netBalance / totalIncome).toFixed(4))
}

/**
 * Tính số dư hiện tại của một ví cụ thể:
 * Số dư = Số dư đầu + Tổng thu vào ví - Tổng chi từ ví + Chuyển đến ví - Chuyển đi từ ví
 */
export function calculateAccountBalance(
  openingBalance: number,
  accountId: string,
  transactions: Transaction[]
): number {
  let balance = Math.round(openingBalance)

  for (const t of transactions) {
    const amount = Math.round(t.amount)
    if (t.accountId === accountId) {
      if (t.type === 'income') {
        balance += amount
      } else if (t.type === 'expense') {
        balance -= amount
      } else if (t.type === 'transfer') {
        balance -= amount
      }
    }
    if (t.type === 'transfer' && t.toAccountId === accountId) {
      balance += amount
    }
  }

  return balance
}

export function calculateAccountBalances(
  accounts: Pick<Account, 'id' | 'openingBalance'>[],
  transactions: Transaction[]
): Record<string, number> {
  const balances: Record<string, number> = {}
  for (const account of accounts) {
    balances[account.id] = Math.round(account.openingBalance)
  }

  for (const transaction of transactions) {
    const amount = Math.round(transaction.amount)
    const sourceBalance = balances[transaction.accountId]
    if (sourceBalance !== undefined) {
      if (transaction.type === 'income') {
        balances[transaction.accountId] = sourceBalance + amount
      } else {
        balances[transaction.accountId] = sourceBalance - amount
      }
    }

    const destinationBalance = transaction.toAccountId ? balances[transaction.toAccountId] : undefined
    if (transaction.type === 'transfer' && destinationBalance !== undefined && transaction.toAccountId) {
      balances[transaction.toAccountId] = destinationBalance + amount
    }
  }

  return balances
}

export type BudgetStatus = 'unbudgeted' | 'exceeded' | 'reached' | 'warning' | 'normal'

/**
 * Đánh giá trạng thái của ngân sách danh mục
 */
export function evaluateBudgetStatus(
  budgetLimit: number,
  spentAmount: number,
  warningThreshold: number = DEFAULT_BUDGET_WARNING_THRESHOLD
): {
  spent: number
  remaining: number
  percentage: number
  status: BudgetStatus
} {
  const limit = Math.round(budgetLimit)
  const spent = Math.round(spentAmount)
  const remaining = limit - spent

  if (limit <= 0) {
    return {
      spent,
      remaining,
      percentage: 0,
      status: 'unbudgeted',
    }
  }

  const percentage = Number((spent / limit).toFixed(4))

  let status: BudgetStatus = 'normal'
  if (spent > limit) {
    status = 'exceeded'
  } else if (spent === limit) {
    status = 'reached'
  } else if (percentage >= warningThreshold) {
    status = 'warning'
  }

  return {
    spent,
    remaining,
    percentage,
    status,
  }
}

/**
 * Tính toán tiến độ mục tiêu tiết kiệm
 */
export function evaluateGoalProgress(goal: Pick<Goal, 'targetAmount' | 'savedAmount'>): {
  remainingAmount: number
  progressRate: number
  isCompleted: boolean
} {
  const target = Math.round(goal.targetAmount)
  const saved = Math.max(0, Math.round(goal.savedAmount))
  const remaining = Math.max(0, target - saved)
  const rate = target <= 0 ? 0 : Number((saved / target).toFixed(4))

  return {
    remainingAmount: remaining,
    progressRate: rate,
    isCompleted: target > 0 && saved >= target,
  }
}

export type DebtStatus = 'settled' | 'no_due_date' | 'overdue' | 'active'

/**
 * Đánh giá trạng thái công nợ
 */
export function evaluateDebtStatus(
  debt: Pick<Debt, 'principal' | 'paidAmount' | 'dueDate'> & { interest?: Debt['interest'] },
  nowMs: number = Date.now()
): {
  remainingAmount: number
  status: DebtStatus
} {
  const remaining = getDebtOutstanding(debt as Debt, toVnDate(nowMs)).total

  if (remaining === 0) {
    return { remainingAmount: 0, status: 'settled' }
  }

  if (!debt.dueDate) {
    return { remainingAmount: remaining, status: 'no_due_date' }
  }

  // So sánh ngày đến hạn với ngày hiện tại (múi giờ địa phương)
  const dueDateEndOfDay = new Date(debt.dueDate)
  dueDateEndOfDay.setHours(23, 59, 59, 999)

  if (nowMs > dueDateEndOfDay.getTime()) {
    return { remainingAmount: remaining, status: 'overdue' }
  }

  return { remainingAmount: remaining, status: 'active' }
}

/**
 * Sinh ID chuẩn cho budget document: `${yyyy-MM}_${categoryId}`
 */
export function formatBudgetId(year: number, month: number, categoryId: string): string {
  const formattedMonth = month.toString().padStart(2, '0')
  return `${year}-${formattedMonth}_${categoryId}`
}

/**
 * Lấy khoảng thời gian của một tháng cụ thể
 */
export function getMonthInterval(year: number, month: number): { start: Date; end: Date } {
  const date = new Date(year, month - 1, 1)
  return {
    start: startOfMonth(date),
    end: endOfMonth(date),
  }
}

const DEBT_TRANSACTION_NOTE_PREFIXES = [
  '[Vay tiền]',
  '[Cho vay]',
  '[Trả nợ]',
  '[Thu hồi nợ]',
  '[Tất toán nợ]',
  '[Tất toán thu nợ]',
]

/**
 * Kiểm tra giao dịch có phát sinh từ nghiệp vụ Công nợ hay không
 */
export function isDebtTransaction(
  transaction: Pick<Transaction, 'id' | 'note' | 'debtId'>,
  debtTransactionIds?: Set<string>
): boolean {
  if (transaction.debtId) {
    return true
  }
  if (debtTransactionIds && debtTransactionIds.has(transaction.id)) {
    return true
  }
  const note = (transaction.note || '').trim()
  return DEBT_TRANSACTION_NOTE_PREFIXES.some((prefix) => note.startsWith(prefix))
}

export type DebtCashFlowKind = 'borrowed' | 'lent' | 'repaid' | 'collected' | 'other'

export const DEBT_TRANSACTION_LABELS: Record<DebtCashFlowKind, string> = {
  borrowed: 'Vay',
  lent: 'Cho vay',
  repaid: 'Trả nợ',
  collected: 'Thu hồi',
  other: 'Công nợ',
}

export const DEBT_CASH_FLOW_LABELS = DEBT_TRANSACTION_LABELS

export interface DebtCashFlowTotal {
  amount: number
  count: number
}

export type DebtCashFlowSummary = Record<DebtCashFlowKind, DebtCashFlowTotal>

export function getDebtCashFlowKind(
  transaction: Pick<Transaction, 'id' | 'note' | 'debtId'>
): DebtCashFlowKind | undefined {
  const note = (transaction.note || '').trim()
  if (note.startsWith('[Vay tiền]')) return 'borrowed'
  if (note.startsWith('[Cho vay]')) return 'lent'
  if (note.startsWith('[Trả nợ]') || note.startsWith('[Tất toán nợ]')) return 'repaid'
  if (note.startsWith('[Thu hồi nợ]') || note.startsWith('[Tất toán thu nợ]')) return 'collected'
  return isDebtTransaction(transaction) ? 'other' : undefined
}

export function summarizeDebtCashFlows(transactions: Transaction[]): DebtCashFlowSummary {
  const summary: DebtCashFlowSummary = {
    borrowed: { amount: 0, count: 0 },
    lent: { amount: 0, count: 0 },
    repaid: { amount: 0, count: 0 },
    collected: { amount: 0, count: 0 },
    other: { amount: 0, count: 0 },
  }

  for (const transaction of transactions) {
    const kind = getDebtCashFlowKind(transaction)
    if (!kind) continue
    summary[kind].amount += Math.round(transaction.amount)
    summary[kind].count += 1
  }

  return summary
}

export interface DebtInterestSummary {
  received: number
  paid: number
}

export function getDebtInterestTransactionLabel(
  transaction: Pick<Transaction, 'id' | 'note' | 'debtId' | 'kind' | 'type'>
): string | undefined {
  if (transaction.kind !== 'interest' || !isDebtTransaction(transaction)) return undefined
  if (transaction.type === 'income') return 'Lãi cho vay'
  if (transaction.type === 'expense') return 'Lãi đi vay'
  return undefined
}

export function summarizeDebtInterest(transactions: Transaction[]): DebtInterestSummary {
  const summary: DebtInterestSummary = { received: 0, paid: 0 }

  for (const transaction of transactions) {
    const label = getDebtInterestTransactionLabel(transaction)
    if (label === 'Lãi cho vay') {
      summary.received += Math.round(transaction.amount)
    } else if (label === 'Lãi đi vay') {
      summary.paid += Math.round(transaction.amount)
    }
  }

  return summary
}

/**
 * Lọc danh sách giao dịch để chỉ giữ lại các giao dịch thu/chi/chuyển ví thông thường (không tính công nợ)
 */
export function filterRegularTransactions(
  transactions: Transaction[],
  debtTransactionIds?: Set<string>
): Transaction[] {
  return transactions.filter((t) => !isDebtTransaction(t, debtTransactionIds))
}

const DAILY_WALLET_NOTE_MARKERS = ['· Túi Thần Tài']

export function isDailyWalletInterestTransaction(
  transaction: Pick<Transaction, 'id' | 'kind' | 'note'>
): boolean {
  return (
    transaction.kind === 'daily_wallet_interest' ||
    transaction.id.startsWith('dailyWalletInterest_') ||
    (transaction.note || '').includes('Lãi Túi Thần Tài')
  )
}

/**
 * Kiểm tra giao dịch có phát sinh từ Túi Thần Tài / Tiết kiệm (cộng lãi hằng ngày, nạp/rút túi...) hay không
 */
export function isSavingsOrDailyWalletTransaction(
  transaction: Pick<Transaction, 'id' | 'kind' | 'note' | 'accountId' | 'toAccountId'>,
  dailyWalletAccountIds?: Set<string>
): boolean {
  if (isDailyWalletInterestTransaction(transaction)) return true
  if (
    transaction.id.startsWith('dailyWallet') ||
    transaction.id.startsWith('savingsPlan') ||
    transaction.kind === 'savings_interest' ||
    transaction.kind === 'savings_tax' ||
    transaction.kind === 'savings_fee'
  ) {
    return true
  }
  if (
    dailyWalletAccountIds &&
    (dailyWalletAccountIds.has(transaction.accountId) ||
      (transaction.toAccountId ? dailyWalletAccountIds.has(transaction.toAccountId) : false))
  ) {
    return true
  }
  const note = (transaction.note || '').trim()
  return DAILY_WALLET_NOTE_MARKERS.some((marker) => note.includes(marker))
}

/**
 * Lọc danh sách giao dịch hiển thị trên Sổ giao dịch:
 * loại trừ các giao dịch phát sinh từ Công nợ và Túi Thần Tài / Tiết kiệm
 */
export function filterLedgerTransactions(
  transactions: Transaction[],
  debtTransactionIds?: Set<string>,
  dailyWalletAccountIds?: Set<string>
): Transaction[] {
  return transactions.filter(
    (t) =>
      !isDebtTransaction(t, debtTransactionIds) &&
      !isSavingsOrDailyWalletTransaction(t, dailyWalletAccountIds)
  )
}

export * from './debtInterest'
export * from './savings'
