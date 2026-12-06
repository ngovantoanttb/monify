import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { BudgetsPage } from '@/pages/member/BudgetsPage'

const { year, month, monthKey, txDate } = vi.hoisted(() => {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth() + 1
  return {
    year: y,
    month: m,
    monthKey: `${y}-${String(m).padStart(2, '0')}`,
    txDate: new Date(y, m - 1, 10, 12, 0, 0).getTime(),
  }
})

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({
    user: {
      uid: 'u1',
      email: 'test@example.com',
      displayName: 'Test',
      role: 'member',
      status: 'active',
    },
  }),
}))

vi.mock('@/stores/viewPeriod', () => ({
  useViewPeriodStore: () => ({
    year,
    month,
    setPeriod: vi.fn(),
    prevMonth: vi.fn(),
    nextMonth: vi.fn(),
  }),
}))

vi.mock('@/features/categories/services/categories', () => ({
  categoriesService: {
    getCategories: vi.fn().mockResolvedValue([
      {
        id: 'cat_8',
        name: 'Chi phí khác',
        type: 'expense',
        icon: 'MoreHorizontal',
        color: '#6B7280',
        isDefault: true,
        createdAt: 1,
        updatedAt: 1,
      },
    ]),
  },
}))

vi.mock('@/features/budgets/services/budgets', () => ({
  budgetsService: {
    getBudgets: vi.fn().mockResolvedValue([
      {
        id: `${monthKey}_cat_8`,
        month: monthKey,
        categoryId: 'cat_8',
        amount: 1000000,
        createdAt: 1,
        updatedAt: 1,
      },
    ]),
    getSystemConfig: vi.fn().mockResolvedValue({
      budgetWarningThreshold: 0.8,
      updatedAt: 1,
    }),
  },
}))

vi.mock('@/features/transactions/services/transactions', () => ({
  transactionsService: {
    getTransactions: vi.fn().mockResolvedValue({
      transactions: [
        {
          id: 'tx_regular',
          type: 'expense',
          amount: 200000,
          date: txDate,
          accountId: 'acc_1',
          categoryId: 'cat_8',
          note: 'Mua đồ dùng',
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'tx_lend',
          type: 'expense',
          amount: 500000,
          date: txDate,
          accountId: 'acc_1',
          categoryId: 'cat_8',
          note: '[Cho vay] Bạn A',
          createdAt: 2,
          updatedAt: 2,
        },
        {
          id: 'tx_linked_custom',
          type: 'expense',
          amount: 300000,
          date: txDate,
          accountId: 'acc_1',
          categoryId: 'cat_8',
          note: 'Ghi chú tùy chỉnh nhưng thuộc lịch sử công nợ',
          createdAt: 3,
          updatedAt: 3,
        },
      ],
      hasMore: false,
    }),
  },
}))

vi.mock('@/features/debts/services/debts', () => ({
  debtsService: {
    getDebtHistories: vi.fn().mockResolvedValue([
      {
        id: 'h1',
        debtId: 'd1',
        transactionId: 'tx_lend',
        type: 'initial_lend',
        hasCashFlow: true,
        amount: 500000,
        debtRemainingBefore: 0,
        debtRemainingAfter: 500000,
        createdAt: txDate,
        actorUid: 'u1',
      },
      {
        id: 'h2',
        debtId: 'd2',
        transactionId: 'tx_linked_custom',
        type: 'repay',
        hasCashFlow: true,
        amount: 300000,
        debtRemainingBefore: 300000,
        debtRemainingAfter: 0,
        createdAt: txDate,
        actorUid: 'u1',
      },
    ]),
  },
}))

describe('BudgetsPage debt exclusion tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('không tính các giao dịch phát sinh từ công nợ (Cho vay, Trả nợ) vào số tiền đã chi của ngân sách', async () => {
    render(
      <MemoryRouter>
        <BudgetsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Chi phí khác')).toBeInTheDocument()
    })

    // Chỉ tính giao dịch chi tiêu thông thường (200.000 ₫), loại trừ 500.000 ₫ cho vay và 300.000 ₫ trả nợ
    expect(screen.getAllByText(/200\.000/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/800\.000/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Trong ngân sách').length).toBeGreaterThan(0)
  })
})

