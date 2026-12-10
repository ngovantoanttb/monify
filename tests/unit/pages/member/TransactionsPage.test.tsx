import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TransactionsPage } from '@/pages/member/TransactionsPage'
import { transactionsService } from '@/features/transactions/services/transactions'
import { savingsService } from '@/features/savings/services/savings'
import { useTransactionFilterStore } from '@/stores/transactionFilter'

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
      {
        id: 'acc_savings',
        name: 'Quỹ học phí · Tiết kiệm',
        type: 'savings',
        openingBalance: 0,
        managedBy: 'savingsPlan',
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
        createdAt: txDate - 30000,
        updatedAt: txDate - 30000,
      },
      {
        id: 'tx_repay_debt_id',
        type: 'expense',
        amount: 300000,
        date: txDate,
        accountId: 'acc_1',
        categoryId: 'cat_8',
        debtId: 'debt_1',
        note: '[Trả nợ] Bạn A - Trả phần gốc',
        createdAt: txDate - 20000,
        updatedAt: txDate - 20000,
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
      {
        id: 'tx_dw_withdrawal',
        type: 'transfer',
        amount: 800000,
        date: txDate,
        accountId: 'acc_dw',
        toAccountId: 'acc_1',
        note: 'Rút tiền từ Quỹ khẩn cấp · Túi Thần Tài',
        createdAt: 7,
        updatedAt: 7,
      },
      {
        id: 'dailyWalletInterest_w1_2026-12-06',
        type: 'income',
        amount: 2500,
        date: txDate,
        accountId: 'acc_dw',
        kind: 'daily_wallet_interest',
        note: 'Lãi Túi Thần Tài · 2026-12-06',
        createdAt: 8,
        updatedAt: 8,
      },
      {
        id: 'savingsPlanInitial_plan_1',
        type: 'transfer',
        amount: 3000000,
        date: txDate - 60000,
        accountId: 'acc_1',
        toAccountId: 'acc_savings',
        note: 'Gửi ban đầu vào kế hoạch Quỹ học phí',
        createdAt: 9,
        updatedAt: 9,
      },
      {
        id: 'savingsPlanMaturity_plan_1',
        type: 'transfer',
        amount: 3100000,
        date: txDate,
        accountId: 'acc_savings',
        toAccountId: 'acc_1',
        note: 'Hoàn vốn kế hoạch Quỹ học phí',
        createdAt: 10,
        updatedAt: 10,
      },
      {
        id: 'savingsPlanInterest_plan_1_1',
        type: 'income',
        amount: 1000,
        date: txDate,
        accountId: 'acc_savings',
        kind: 'savings_interest',
        note: 'Lãi kỳ 1 · Quỹ học phí',
        createdAt: 11,
        updatedAt: 11,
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
    syncBeforePageLoad: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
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
    useTransactionFilterStore.getState().resetFilters()
  })

  it('hiển thị lãi và nạp/rút Túi Thần Tài, Tiết kiệm; không tính chuyển tiền vào chi tiêu', async () => {
    render(
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Ăn uống')).toBeInTheDocument()
    })
    expect(savingsService.syncBeforePageLoad).toHaveBeenCalledWith('u1', {
      dailyWalletInterest: true,
      savingsPlans: true,
    })
    expect(vi.mocked(savingsService.syncBeforePageLoad).mock.invocationCallOrder[0]!)
      .toBeLessThan(vi.mocked(transactionsService.getAllTransactions).mock.invocationCallOrder[0]!)

    // Giao dịch thông thường vẫn hiển thị
    expect(screen.getByText('Bún bò')).toBeInTheDocument()
    expect(screen.getByText('Lương tháng 12')).toBeInTheDocument()
    expect(
      screen.getByText('Lương tháng 12').compareDocumentPosition(screen.getByText('Bún bò')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()

    // Giao dịch công nợ hiển thị tên theo đúng loại nghiệp vụ, không lấy tên danh mục tùy ý.
    expect(screen.getByRole('heading', { name: 'Cho vay' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Trả nợ' })).toBeInTheDocument()
    expect(screen.getByText('[Cho vay] Bạn A')).toBeInTheDocument()
    expect(screen.getByText('[Trả nợ] Bạn A - Trả phần gốc')).toBeInTheDocument()
    expect(screen.queryByText('Chi phí khác')).not.toBeInTheDocument()

    // Tiền lãi và các khoản nạp/rút của hai loại ví đều hiển thị.
    expect(screen.getAllByRole('heading', { name: 'Lãi Túi Thần Tài' })).toHaveLength(2)
    expect(screen.getByText(/Nạp ban đầu vào Quỹ khẩn cấp/)).toBeInTheDocument()
    expect(screen.getByText(/Rút tiền từ Quỹ khẩn cấp/)).toBeInTheDocument()
    expect(screen.getByText('2.000.000 ₫')).toBeInTheDocument()
    expect(screen.getByText(/Hoàn vốn kế hoạch Quỹ học phí/)).toBeInTheDocument()
    expect(screen.getByText(/Lãi kỳ 1 · Quỹ học phí/)).toBeInTheDocument()

    // Chuyển tiền không làm tăng chi tiêu; tiền lãi được tính vào thu nhập.
    expect(screen.getByText('-50.000 ₫')).toBeInTheDocument()
    expect(screen.getByText('+10.006.000 ₫')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }))
    expect(screen.getByText(/Gửi ban đầu vào kế hoạch Quỹ học phí/)).toBeInTheDocument()
    expect(screen.getByText('3.000.000 ₫')).toBeInTheDocument()
  })

  it('xóa nhanh nội dung tìm kiếm trong sổ giao dịch', async () => {
    render(
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    )

    const searchInput = await screen.findByPlaceholderText('Tìm theo ghi chú...')
    fireEvent.change(searchInput, { target: { value: 'ghi chú cần xóa' } })

    fireEvent.click(screen.getByRole('button', { name: 'Xóa nội dung tìm kiếm' }))

    expect(searchInput).toHaveValue('')
  })

  it('bỏ qua kết quả tải cũ khi khoảng ngày thay đổi', async () => {
    type Transactions = Awaited<ReturnType<typeof transactionsService.getAllTransactions>>
    let resolveInitialRequest!: (transactions: Transactions) => void
    const initialRequest = new Promise<Transactions>((resolve) => {
      resolveInitialRequest = resolve
    })
    vi.mocked(transactionsService.getAllTransactions).mockImplementationOnce(() => initialRequest)

    render(
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(transactionsService.getAllTransactions).toHaveBeenCalledTimes(1)
    })
    await act(async () => {
      useTransactionFilterStore.getState().setFilters({
        startDate: txDate - 1000,
        endDate: txDate + 1000,
      })
    })
    await waitFor(() => {
      expect(transactionsService.getAllTransactions).toHaveBeenCalledTimes(2)
    })

    expect(await screen.findByText('Bún bò')).toBeInTheDocument()
    await act(async () => {
      resolveInitialRequest([])
      await initialRequest
    })
    expect(screen.getByText('Bún bò')).toBeInTheDocument()
  })

  it('giữ đúng nội dung khi nhập tiếng Việt bằng bộ gõ IME', async () => {
    render(
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    )

    const searchInput = await screen.findByPlaceholderText('Tìm theo ghi chú...')
    fireEvent.compositionStart(searchInput)
    fireEvent.change(searchInput, { target: { value: 't' } })
    fireEvent.change(searchInput, { target: { value: 'te' } })
    fireEvent.change(searchInput, { target: { value: 'tét' } })
    fireEvent.compositionEnd(searchInput, { data: 'tét' })

    await waitFor(() => expect(searchInput).toHaveValue('tét'))
  })

  it('lọc Công nợ để hiện tất cả giao dịch vay, cho vay và trả nợ', async () => {
    render(
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    )

    await screen.findByText('Bún bò')
    fireEvent.click(screen.getByRole('button', { name: /Bộ lọc/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Công nợ' }))

    expect(await screen.findByRole('heading', { name: 'Cho vay' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Trả nợ' })).toBeInTheDocument()
    expect(screen.getByText('[Cho vay] Bạn A')).toBeInTheDocument()
    expect(screen.getByText(/\[Trả nợ\].*Trả phần gốc/)).toBeInTheDocument()
    expect(screen.queryByText('Bún bò')).not.toBeInTheDocument()
  })
})
