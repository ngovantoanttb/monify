import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TransactionsPage } from '@/pages/member/TransactionsPage'

const { txDate } = vi.hoisted(() => ({
  txDate: new Date().getTime(),
}))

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

vi.mock('@/features/accounts/services/accounts', () => ({
  accountsService: {
    getAccounts: vi.fn().mockResolvedValue([
      {
        id: 'acc_1',
        name: 'Ngân hàng',
        type: 'bank',
        openingBalance: 10000000,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'acc_dw',
        name: 'Quỹ khẩn cấp · Túi Thần Tài',
        type: 'savings',
        openingBalance: 0,
        managedBy: 'dailyWallet',
        createdAt: 1,
        updatedAt: 1,
      },
    ]),
  },
}))

vi.mock('@/features/categories/services/categories', () => ({
  categoriesService: {
    getCategories: vi.fn().mockResolvedValue([
      {
        id: 'cat_1',
        name: 'Ăn uống',
        type: 'expense',
        icon: 'Utensils',
        color: '#EF4444',
        isDefault: true,
        createdAt: 1,
        updatedAt: 1,
      },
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
      {
        id: 'cat_9',
        name: 'Lương',
        type: 'income',
        icon: 'Banknote',
        color: '#16A34A',
        isDefault: true,
        createdAt: 1,
        updatedAt: 1,
      },
    ]),
  },
}))

vi.mock('@/features/transactions/services/transactions', () => ({
  transactionsService: {
    getAllTransactions: vi.fn().mockResolvedValue([
      {
        id: 'tx_food',
        type: 'expense',
        amount: 50000,
        date: txDate,
        accountId: 'acc_1',
        categoryId: 'cat_1',
        note: 'Bún bò',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'tx_salary',
        type: 'income',
        amount: 10000000,
        date: txDate,
        accountId: 'acc_1',
        categoryId: 'cat_9',
        note: 'Lương tháng 12',
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: 'tx_lend',
        type: 'expense',
        amount: 500000,
        date: txDate,
        accountId: 'acc_1',
        categoryId: 'cat_8',
        note: '[Cho vay] Bạn A',
        createdAt: 3,
        updatedAt: 3,
      },
      {
        id: 'tx_repay_debt_id',
        type: 'expense',
        amount: 300000,
        date: txDate,
        accountId: 'acc_1',
        categoryId: 'cat_8',
        debtId: 'debt_1',
        note: 'Trả phần gốc',
        createdAt: 4,
        updatedAt: 4,
      },
      {
        id: 'dailyWalletInterest_w1_2026-12-05',
        type: 'income',
        amount: 2500,
        date: txDate,
        accountId: 'acc_dw',
        kind: 'daily_wallet_interest',
        note: 'Lãi Túi Thần Tài · 2026-12-05',
        createdAt: 5,
        updatedAt: 5,
      },
      {
        id: 'tx_dw_deposit',
        type: 'transfer',
        amount: 2000000,
        date: txDate,
        accountId: 'acc_1',
        toAccountId: 'acc_dw',
        note: 'Nạp ban đầu vào Quỹ khẩn cấp · Túi Thần Tài',
        createdAt: 6,
        updatedAt: 6,
      },
    ]),
  },
}))

vi.mock('@/features/debts/services/debts', () => ({
  debtsService: {
    getDebtHistories: vi.fn().mockResolvedValue([
      {
        id: 'h1',
        debtId: 'debt_1',
        transactionId: 'tx_lend',
        type: 'initial_lend',
        hasCashFlow: true,
        amount: 500000,
        debtRemainingBefore: 0,
        debtRemainingAfter: 500000,
        createdAt: txDate,
        actorUid: 'u1',
      },
    ]),
  },
}))

vi.mock('@/features/savings/services/savings', () => ({
  savingsService: {
    getDailyWallets: vi.fn().mockResolvedValue([
      {
        id: 'w1',
        name: 'Quỹ khẩn cấp',
        accountId: 'acc_dw',
        annualRatePercent: 4,
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        createdAt: 1,
        updatedAt: 1,
      },
    ]),
  },
}))

describe('TransactionsPage transaction visibility tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('ẩn lãi Túi Thần Tài nhưng vẫn hiển thị giao dịch chuyển và loại trừ công nợ', async () => {
    render(
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Ăn uống')).toBeInTheDocument()
    })

    // Giao dịch thông thường vẫn hiển thị
    expect(screen.getByText('Bún bò')).toBeInTheDocument()
    expect(screen.getByText('Lương tháng 12')).toBeInTheDocument()

    // Không hiển thị giao dịch công nợ
    expect(screen.queryByText('[Cho vay] Bạn A')).not.toBeInTheDocument()
    expect(screen.queryByText('Trả phần gốc')).not.toBeInTheDocument()
    expect(screen.queryByText('Chi phí khác')).not.toBeInTheDocument()

    // Chỉ ẩn giao dịch lãi, vẫn hiển thị khoản nạp vào Túi Thần Tài
    expect(screen.queryByText(/Lãi Túi Thần Tài/)).not.toBeInTheDocument()
    expect(screen.getByText(/Nạp ban đầu vào Quỹ khẩn cấp/)).toBeInTheDocument()
    expect(screen.getByText('2.000.000 ₫')).toBeInTheDocument()

    // Tổng thu nhập trong sổ không bao gồm tiền lãi Túi Thần Tài.
    expect(screen.getAllByText('-50.000 ₫')).toHaveLength(2)
    expect(screen.getAllByText('+10.000.000 ₫')).toHaveLength(2)
    expect(screen.queryByText('+10.002.500 ₫')).not.toBeInTheDocument()
  })
})
