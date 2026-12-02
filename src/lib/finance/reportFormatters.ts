import type { Account } from '@shared/types'
import { evaluateBudgetStatus, evaluateDebtStatus, formatCurrency } from './index'

export const ACCOUNT_TYPE_LABELS: Record<Account['type'], string> = {
  cash: 'Tiền mặt',
  bank: 'Ngân hàng',
  ewallet: 'Ví điện tử',
  savings: 'Sổ tiết kiệm',
}

export const BUDGET_STATUS_LABELS: Record<ReturnType<typeof evaluateBudgetStatus>['status'], string> = {
  exceeded: 'Vượt hạn mức',
  reached: 'Đã chạm ngưỡng',
  warning: 'Sắp vượt hạn mức',
  normal: 'Trong hạn mức',
  unbudgeted: 'Chưa đặt hạn mức',
}

export const DEBT_STATUS_LABELS: Record<ReturnType<typeof evaluateDebtStatus>['status'], string> = {
  settled: 'Đã tất toán',
  overdue: 'Quá hạn',
  active: 'Đang theo dõi',
  no_due_date: 'Không có hạn',
}

export function formatDateVi(timestamp?: number): string {
  if (!timestamp) return ''
  return new Date(timestamp).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export function formatTimeVi(timestamp?: number): string {
  if (!timestamp) return ''
  return new Date(timestamp).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDateTimeVi(timestamp: number): string {
  return `${formatDateVi(timestamp)} ${formatTimeVi(timestamp)}`
}

export function formatSignedCurrency(amount: number): string {
  const rounded = Math.round(amount)
  if (rounded > 0) return `+${formatCurrency(rounded)}`
  return formatCurrency(rounded)
}

