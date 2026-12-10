import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ReportsPage } from '@/pages/member/ReportsPage'
import { useAuthStore } from '@/stores/auth'
import { transactionsService } from '@/features/transactions/services/transactions'
import { categoriesService } from '@/features/categories/services/categories'
import { accountsService } from '@/features/accounts/services/accounts'
import { budgetsService } from '@/features/budgets/services/budgets'
import { goalsService } from '@/features/goals/services/goals'
import { debtsService } from '@/features/debts/services/debts'
import { savingsService } from '@/features/savings/services/savings'
import * as exportCsvModule from '@/lib/finance/exportCsv'
import * as exportExcelModule from '@/lib/finance/exportExcel'
import { createAuthState } from '../../helpers/authState'

vi.mock('@/stores/auth', () => ({
  useAuthStore: vi.fn(),
}))

vi.mock('@/features/transactions/services/transactions', () => ({
  transactionsService: {
    getAllTransactions: vi.fn(),
  },
}))

vi.mock('@/features/categories/services/categories', () => ({
  categoriesService: {
    getCategories: vi.fn(),
  },
}))

vi.mock('@/features/accounts/services/accounts', () => ({
  accountsService: {
    getAccounts: vi.fn(),
  },
}))

vi.mock('@/features/budgets/services/budgets', () => ({
  budgetsService: {
    getBudgets: vi.fn(),
  },
}))

vi.mock('@/features/goals/services/goals', () => ({
  goalsService: {
    getGoals: vi.fn(),
  },
}))

vi.mock('@/features/debts/services/debts', () => ({
  debtsService: {
    getDebts: vi.fn(),
  },
}))

vi.mock('@/features/savings/services/savings', () => ({
  savingsService: {
    syncBeforePageLoad: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
  },
}))

vi.mock('@/lib/finance/exportCsv', async () => {
  const actual = await vi.importActual<typeof import('@/lib/finance/exportCsv')>('@/lib/finance/exportCsv')
  return {
    ...actual,
    downloadCsv: vi.fn(),
  }
})

vi.mock('@/lib/finance/exportExcel', async () => {
  const actual = await vi.importActual<typeof import('@/lib/finance/exportExcel')>('@/lib/finance/exportExcel')
  return {
    ...actual,
    downloadXlsx: vi.fn(),
  }
})

describe('ReportsPage Component Test', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    vi.mocked(useAuthStore).mockReturnValue(createAuthState({
      user: {
        uid: 'user_1',
        email: 'test@monify.vn',
        displayName: 'Test User',
        role: 'member',
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
      },
    }))

    vi.mocked(transactionsService.getAllTransactions).mockResolvedValue([
      {
        id: 'tx_1',
        type: 'income',
        amount: 20000000,
        date: Date.now(),
        accountId: 'acc_1',
        categoryId: 'cat_salary',
        note: 'Tiền lương',
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'tx_2',
        type: 'expense',
        amount: 5000000,
        date: Date.now(),
        accountId: 'acc_1',
        categoryId: 'cat_food',
        note: 'Ăn uống cả tháng',
        createdAt: 2000,
        updatedAt: 2000,
      },
      {
        id: 'tx_savings_deposit',
        type: 'transfer',
        amount: 3000000,
        date: Date.now() - 86400000,
        accountId: 'acc_1',
        toAccountId: 'acc_savings',
        note: 'Nộp vào kế hoạch Quỹ học phí',
        createdAt: 3000,
        updatedAt: 3000,
      },
      {
        id: 'tx_savings_interest',
        type: 'income',
        amount: 50000,
        date: Date.now(),
        accountId: 'acc_savings',
        kind: 'savings_interest',
        note: 'Lãi kỳ 1 · Quỹ học phí',
        createdAt: 4000,
        updatedAt: 4000,
      },
      {
        id: 'tx_daily_wallet_deposit',
        type: 'transfer',
        amount: 1000000,
        date: Date.now(),
        accountId: 'acc_1',
        toAccountId: 'acc_daily',
        note: 'Nạp vào Túi Thần Tài',
        createdAt: 5000,
        updatedAt: 5000,
      },
      {
        id: 'tx_daily_wallet_withdrawal',
        type: 'transfer',
        amount: 200000,
        date: Date.now(),
        accountId: 'acc_daily',
        toAccountId: 'acc_1',
        note: 'Rút từ Túi Thần Tài',
        createdAt: 6000,
        updatedAt: 6000,
      },
      {
        id: 'tx_daily_wallet_interest',
        type: 'income',
        amount: 1000,
        date: Date.now(),
        accountId: 'acc_daily',
        kind: 'daily_wallet_interest',
        note: 'Lãi Túi Thần Tài',
        createdAt: 7000,
        updatedAt: 7000,
      },
      {
        id: 'tx_debt_interest_paid',
        type: 'expense',
        amount: 12000,
        date: Date.now(),
        accountId: 'acc_1',
        debtId: 'debt_borrowed',
        kind: 'interest',
        note: '[Trả nợ] Ngân hàng',
        createdAt: 8000,
        updatedAt: 8000,
      },
      {
        id: 'tx_debt_interest_received',
        type: 'income',
        amount: 7000,
        date: Date.now(),
        accountId: 'acc_1',
        debtId: 'debt_lent',
        kind: 'interest',
        note: '[Thu hồi nợ] Bạn Tuấn',
        createdAt: 9000,
        updatedAt: 9000,
      },
    ])

    vi.mocked(categoriesService.getCategories).mockResolvedValue([
      {
        id: 'cat_salary',
        name: 'Tiền lương',
        type: 'income',
        icon: 'Banknote',
        color: '#10B981',
        isDefault: true,
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'cat_food',
        name: 'Ăn uống',
        type: 'expense',
        icon: 'Utensils',
        color: '#EF4444',
        isDefault: true,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ])

    vi.mocked(accountsService.getAccounts).mockResolvedValue([
      {
        id: 'acc_1',
        name: 'Ví chính',
        type: 'cash',
        openingBalance: 10000000,
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'acc_savings',
        name: 'Quỹ học phí · Tiết kiệm',
        type: 'savings',
        openingBalance: 0,
        managedBy: 'savingsPlan',
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'acc_daily',
        name: 'Túi dự phòng · Túi Thần Tài',
        type: 'savings',
        openingBalance: 0,
        managedBy: 'dailyWallet',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ])

    vi.mocked(budgetsService.getBudgets).mockResolvedValue([])
    vi.mocked(goalsService.getGoals).mockResolvedValue([])
    vi.mocked(debtsService.getDebts).mockResolvedValue([])
  })

  it('hiển thị tiêu đề trang, bộ chọn kỳ và tổng hợp tài chính', async () => {
    render(
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    )

    expect(screen.getByText('Báo cáo Tài chính')).toBeInTheDocument()
    expect(screen.getByText('Tháng này')).toBeInTheDocument()
    expect(screen.getByText('Tháng trước')).toBeInTheDocument()
    expect(screen.getByText('Quý này')).toBeInTheDocument()
    expect(screen.getByText('Năm nay')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText(/20\.051\.000/i)).toBeInTheDocument() // Tổng thu gồm lãi
      expect(screen.getAllByText(/5\.000\.000/i).length).toBeGreaterThanOrEqual(2) // Tổng chi & Danh mục
      expect(screen.getByText(/15\.051\.000/i)).toBeInTheDocument() // Tiết kiệm ròng
      expect(screen.getByText('75.1%')).toBeInTheDocument() // Tỷ lệ tiết kiệm
      expect(screen.getByText('Túi Thần Tài')).toBeInTheDocument()
      expect(screen.getByText('Gửi tiết kiệm')).toBeInTheDocument()
      expect(screen.getByText('1.000 ₫')).toBeInTheDocument()
      expect(screen.getByText('50.000 ₫')).toBeInTheDocument()
    })
    expect(savingsService.syncBeforePageLoad).toHaveBeenCalledWith('user_1', {
      dailyWalletInterest: true,
      savingsPlans: true,
    })
    expect(vi.mocked(savingsService.syncBeforePageLoad).mock.invocationCallOrder[0]!)
      .toBeLessThan(vi.mocked(transactionsService.getAllTransactions).mock.invocationCallOrder[0]!)
  })

  it('hiện lãi gửi tiết kiệm bằng 0 khi kỳ này chưa nhận được lãi', async () => {
    vi.mocked(transactionsService.getAllTransactions).mockResolvedValue([
      {
        id: 'tx_daily_wallet_interest',
        type: 'income',
        amount: 2000,
        date: Date.now(),
        accountId: 'acc_daily',
        kind: 'daily_wallet_interest',
        createdAt: 1,
        updatedAt: 1,
      },
    ])

    render(
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Túi Thần Tài')).toBeInTheDocument()
      expect(screen.getAllByText('2.000 ₫').length).toBeGreaterThan(0)
    })
    const savingsInterestRow = screen.getByText('Gửi tiết kiệm').parentElement
    expect(savingsInterestRow).not.toBeNull()
    expect(savingsInterestRow?.textContent).toContain('0 ₫')
  })

  it('hiển thị danh mục chi tiêu theo tỷ lệ', async () => {
    render(
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Ăn uống')).toBeInTheDocument()
      expect(screen.getByText('100.0%')).toBeInTheDocument()
    })
  })

  it('hiển thị lãi đã nhận từ cho vay và lãi đã trả khi đi vay', async () => {
    render(
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Lãi công nợ trong kỳ')).toBeInTheDocument()
      expect(screen.getByText('Lãi cho vay đã nhận').parentElement).toHaveTextContent('7.000')
      expect(screen.getByText('Lãi đi vay đã trả').parentElement).toHaveTextContent('12.000')
    })
  })

  it('gọi hàm downloadXlsx và downloadCsv khi nhấn các nút xuất báo cáo', async () => {
    const exportExcelSpy = vi.spyOn(exportExcelModule, 'exportFinancialReportToXlsx')
    render(
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('20.051.000 ₫')).toBeInTheDocument()
    })

    const exportExcelBtn = screen.getByRole('button', { name: /Xuất file Excel/i })
    expect(exportExcelBtn).not.toBeDisabled()
    fireEvent.click(exportExcelBtn)
    expect(exportExcelModule.downloadXlsx).toHaveBeenCalled()
    const excelCall = exportExcelSpy.mock.calls.slice(-1)[0]
    const excelTransactions = excelCall?.[0] || []
    expect(excelCall?.[3]).toMatchObject({
      receivedInterest: { dailyWallet: 1000, savingsPlan: 50000 },
      interestTransactions: expect.arrayContaining([
        expect.objectContaining({ id: 'tx_daily_wallet_interest' }),
        expect.objectContaining({ id: 'tx_savings_interest' }),
      ]),
    })
    expect(excelTransactions).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'tx_savings_deposit' }),
      expect.objectContaining({ id: 'tx_daily_wallet_deposit' }),
      expect.objectContaining({ id: 'tx_daily_wallet_withdrawal' }),
    ]))
    expect(excelTransactions.findIndex((tx) => tx.id === 'tx_1'))
      .toBeLessThan(excelTransactions.findIndex((tx) => tx.id === 'tx_savings_deposit'))

    const exportCsvBtn = screen.getByRole('button', { name: /Xuất CSV/i })
    expect(exportCsvBtn).not.toBeDisabled()
    fireEvent.click(exportCsvBtn)
    expect(exportCsvModule.downloadCsv).toHaveBeenCalled()
    const csv = vi.mocked(exportCsvModule.downloadCsv).mock.calls.slice(-1)[0]?.[0] || ''
    expect(csv).toContain('"Tổng thu nhập",20051000,"VND"')
    expect(csv).toContain('LÃI NHẬN TRONG KỲ')
    expect(csv).toContain('"Túi Thần Tài",1000,"VND","1.000\u00a0₫"')
    expect(csv).toContain('"Gửi tiết kiệm",50000,"VND","50.000\u00a0₫"')
    expect(csv).toContain('"Lãi Túi Thần Tài"')
    expect(csv).toContain('"Lãi tiết kiệm"')
    expect(csv).toContain('"Lãi cho vay đã nhận",7000,"VND"')
    expect(csv).toContain('"Lãi đi vay đã trả",12000,"VND"')
    expect(csv).toContain('"Lãi cho vay"')
    expect(csv).toContain('"Lãi đi vay"')
    expect(csv).toContain('Nộp vào kế hoạch Quỹ học phí')
    expect(csv).toContain('Nạp vào Túi Thần Tài')
    expect(csv).toContain('Rút từ Túi Thần Tài')
    expect(csv).toContain('Lãi kỳ 1 · Quỹ học phí')
    expect(csv).toContain('Lãi Túi Thần Tài')
    expect(csv.indexOf('tx_1')).toBeLessThan(csv.indexOf('tx_savings_deposit'))
  })
})
