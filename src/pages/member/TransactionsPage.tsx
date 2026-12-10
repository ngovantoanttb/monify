import React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { transactionsService } from '@/features/transactions/services/transactions'
import { accountsService } from '@/features/accounts/services/accounts'
import { categoriesService } from '@/features/categories/services/categories'
import { savingsService } from '@/features/savings/services/savings'
import {
  isDebtTransaction,
  isSavingsOrDailyWalletTransaction,
  sortTransactionsByDisplayTimestampNewestFirst,
} from '@/lib/finance'
import { TransactionCard } from '@/features/transactions/components/TransactionCard'
import { TransactionDialog } from '@/features/transactions/components/TransactionDialog'
import { TransactionFiltersSheet } from '@/features/transactions/components/TransactionFiltersSheet'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { Pagination } from '@/components/shared/Pagination'
import { FilterPills } from '@/components/shared/FilterPills'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/search-input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuthStore } from '@/stores/auth'
import { useTransactionFilterStore } from '@/stores/transactionFilter'
import { formatCurrency } from '@/lib/finance'
import { Plus, ReceiptText, SlidersHorizontal, Calendar, X } from 'lucide-react'
import { toast } from 'sonner'
import type { Transaction, Account, Category } from '@shared/types'
import type { TransactionFormValues } from '@/features/transactions/schemas/transactionSchema'
import { toSlug } from '@/lib/slug'

const PAGE_SIZE = 10

function formatDateParam(value?: number): string | undefined {
  if (!value) return undefined
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function parseDateParam(value: string | null, endOfDay = false): number | undefined {
  if (!value) return undefined
  // Support old timestamp links while writing the new readable format.
  if (/^\d+$/.test(value)) return Number(value)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const [year = 0, month = 0, day = 0] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0)
  return Number.isNaN(date.getTime()) ? undefined : date.getTime()
}

function formatDateFilterLabel(startDate?: number, endDate?: number): string {
  if (!startDate && !endDate) return ''

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime()
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime()

  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const yestStart = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 0, 0, 0, 0).getTime()
  const yestEnd = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 23, 59, 59, 999).getTime()

  if (startDate === todayStart && endDate === todayEnd) {
    return `Hôm nay (${now.getDate()}/${now.getMonth() + 1})`
  }
  if (startDate === yestStart && endDate === yestEnd) {
    return `Hôm qua (${yest.getDate()}/${yest.getMonth() + 1})`
  }

  if (startDate && endDate) {
    const s = new Date(startDate)
    const e = new Date(endDate)

    // Cùng 1 ngày
    if (s.toDateString() === e.toDateString()) {
      return `Ngày ${s.getDate()}/${s.getMonth() + 1}/${s.getFullYear()}`
    }

    // Cả tháng
    const isFirstDay = s.getDate() === 1
    const lastDayOfMonth = new Date(s.getFullYear(), s.getMonth() + 1, 0).getDate()
    const isLastDay = e.getDate() === lastDayOfMonth
    if (isFirstDay && isLastDay && s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear()) {
      return `Tháng ${s.getMonth() + 1}/${s.getFullYear()}`
    }

    // Khoảng ngày
    return `${s.getDate()}/${s.getMonth() + 1} - ${e.getDate()}/${e.getMonth() + 1}/${e.getFullYear()}`
  }

  if (startDate) {
    const s = new Date(startDate)
    return `Từ ${s.getDate()}/${s.getMonth() + 1}/${s.getFullYear()}`
  }

  if (endDate) {
    const e = new Date(endDate)
    return `Đến ${e.getDate()}/${e.getMonth() + 1}/${e.getFullYear()}`
  }

  return ''
}

export function TransactionsPage() {
  const { user } = useAuthStore()
  const navigate = useNavigate()
  const { filters, setFilters, resetFilters } = useTransactionFilterStore()
  const [searchParams, setSearchParams] = useSearchParams()

  const [transactions, setTransactions] = React.useState<Transaction[]>([])
  const [accounts, setAccounts] = React.useState<Account[]>([])
  const [categories, setCategories] = React.useState<Category[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [isSubmittingTransaction, setIsSubmittingTransaction] = React.useState(false)
  const transactionSubmitLock = React.useRef(false)
  const loadRequestRef = React.useRef(0)
  const syncedUidRef = React.useRef<string | null>(null)
  const syncRequestRef = React.useRef<{ uid: string; promise: Promise<void> } | null>(null)
  const [currentPage, setCurrentPage] = React.useState(1)
  const [isFilterSheetOpen, setIsFilterSheetOpen] = React.useState(false)
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [editingTx, setEditingTx] = React.useState<Transaction | null>(null)
  const [deletingTx, setDeletingTx] = React.useState<Transaction | null>(null)
  const filtersInitialized = React.useRef(false)
  const skipNextFilterSync = React.useRef(false)

  React.useEffect(() => {
    if (filtersInitialized.current) return
    // Chờ danh sách tham chiếu để đổi tên trên URL thành đúng ID nội bộ.
    if (searchParams.get('account') && searchParams.get('account') !== 'all' && accounts.length === 0) return
    if (searchParams.get('category') && searchParams.get('category') !== 'all' && categories.length === 0) return
    const accountParam = searchParams.get('account')
    const categoryParam = searchParams.get('category')
    const account = accounts.find((item) => item.id === accountParam || toSlug(item.name) === accountParam)
    const category = categories.find((item) => item.id === categoryParam || toSlug(item.name) === categoryParam)
    const fromUrl: Partial<typeof filters> = {
      type: searchParams.get('type') && searchParams.get('type') !== 'all' ? (searchParams.get('type') as typeof filters.type) : undefined,
      accountId: accountParam && accountParam !== 'all' ? account?.id : undefined,
      categoryId: categoryParam && categoryParam !== 'all' ? category?.id : undefined,
      search: searchParams.get('q') || '',
      startDate: parseDateParam(searchParams.get('start')),
      endDate: parseDateParam(searchParams.get('end'), true),
    }
    skipNextFilterSync.current = true
    setFilters(fromUrl)
    filtersInitialized.current = true
  // URL is the source of truth when entering the page.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, categories])

  React.useEffect(() => {
    if (!filtersInitialized.current) return
    if (skipNextFilterSync.current) {
      skipNextFilterSync.current = false
      return
    }
    const next = new URLSearchParams(searchParams)
    const accountName = filters.accountId ? accounts.find((item) => item.id === filters.accountId)?.name : undefined
    const categoryName = filters.categoryId ? categories.find((item) => item.id === filters.categoryId)?.name : undefined
    const currentAccountParam = searchParams.get('account')
    const currentCategoryParam = searchParams.get('category')
    const values: Record<string, string | undefined> = {
      type: filters.type || 'all',
      account: filters.accountId ? (accountName ? toSlug(accountName) : currentAccountParam || 'all') : 'all',
      category: filters.categoryId ? (categoryName ? toSlug(categoryName) : currentCategoryParam || 'all') : 'all',
      q: filters.search?.trim() || undefined,
      start: formatDateParam(filters.startDate),
      end: formatDateParam(filters.endDate),
      date: filters.startDate || filters.endDate ? 'custom' : 'all',
    }
    Object.entries(values).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key))
    setSearchParams(next, { replace: true })
  }, [accounts, categories, filters, searchParams, setSearchParams])

  React.useEffect(() => {
    if (searchParams.get('action') === 'new') {
      setEditingTx(null)
      setIsDialogOpen(true)
      // Xóa query param để không mở lại khi refresh
      const next = new URLSearchParams(searchParams)
      next.delete('action')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const loadData = React.useCallback(async () => {
    const requestId = ++loadRequestRef.current
    if (!user?.uid) {
      setIsLoading(false)
      return
    }
    setIsLoading(true)
    try {
      if (syncedUidRef.current !== user.uid) {
        let syncRequest = syncRequestRef.current
        if (!syncRequest || syncRequest.uid !== user.uid) {
          const promise = (async () => {
            const sync = await savingsService.syncBeforePageLoad(user.uid, {
              dailyWalletInterest: true,
              savingsPlans: true,
            })
            if (sync.ok) {
              sync.warnings.forEach((warning) => toast.warning(warning))
            } else {
              toast.warning(`Không thể đồng bộ lãi/tiết kiệm; số dư có thể chưa mới nhất. ${sync.message}`)
            }
            syncedUidRef.current = user.uid
          })()
          syncRequest = { uid: user.uid, promise }
          syncRequestRef.current = syncRequest
        }
        try {
          await syncRequest.promise
        } finally {
          if (syncRequestRef.current === syncRequest) syncRequestRef.current = null
        }
      }
      const [accs, cats, allTxs] = await Promise.all([
        accountsService.getAccounts(user.uid),
        categoriesService.getCategories(user.uid),
        transactionsService.getAllTransactions(user.uid, filters.startDate, filters.endDate),
      ])
      if (requestId !== loadRequestRef.current) return
      setAccounts(accs)
      setCategories(cats)
      setTransactions(allTxs)
    } catch (error) {
      if (requestId !== loadRequestRef.current) return
      toast.error(error instanceof Error ? `Không thể tải danh sách giao dịch: ${error.message}` : 'Không thể tải danh sách giao dịch')
    } finally {
      if (requestId === loadRequestRef.current) setIsLoading(false)
    }
  }, [filters.startDate, filters.endDate, user?.uid])

  React.useEffect(() => {
    loadData()
  }, [loadData])

  React.useEffect(() => {
    setCurrentPage(1)
  }, [filters])

  const handleCreateOrUpdate = async (values: TransactionFormValues) => {
    if (!user?.uid) return
    if (transactionSubmitLock.current) return
    transactionSubmitLock.current = true
    setIsSubmittingTransaction(true)
    try {
      if (editingTx) {
        await transactionsService.updateTransaction(user.uid, editingTx.id, values)
        toast.success('Cập nhật giao dịch thành công')
      } else {
        await transactionsService.createTransaction(user.uid, values)
        toast.success('Đã lưu giao dịch mới')
      }
      loadData()
    } finally {
      transactionSubmitLock.current = false
      setIsSubmittingTransaction(false)
    }
  }

  const handleDelete = async () => {
    if (!user?.uid || !deletingTx) return
    await transactionsService.deleteTransaction(user.uid, deletingTx.id)
    toast.success('Đã xóa giao dịch')
    setDeletingTx(null)
    loadData()
  }

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime()
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime()

  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const yestStart = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 0, 0, 0, 0).getTime()
  const yestEnd = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 23, 59, 59, 999).getTime()

  const sevenDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0).getTime()

  const curMonthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime()
  const curMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime()

  const quickDatePills = [
    {
      key: 'all',
      label: 'Tất cả ngày',
      isActive: !filters.startDate && !filters.endDate,
      onClick: () => setFilters({ startDate: undefined, endDate: undefined }),
    },
    {
      key: 'today',
      label: 'Hôm nay',
      isActive: filters.startDate === todayStart && filters.endDate === todayEnd,
      onClick: () => setFilters({ startDate: todayStart, endDate: todayEnd }),
    },
    {
      key: 'yesterday',
      label: 'Hôm qua',
      isActive: filters.startDate === yestStart && filters.endDate === yestEnd,
      onClick: () => setFilters({ startDate: yestStart, endDate: yestEnd }),
    },
    {
      key: '7days',
      label: '7 ngày qua',
      isActive: filters.startDate === sevenDaysAgo && filters.endDate === todayEnd,
      onClick: () => setFilters({ startDate: sevenDaysAgo, endDate: todayEnd }),
    },
    {
      key: 'thisMonth',
      label: 'Tháng này',
      isActive: filters.startDate === curMonthStart && filters.endDate === curMonthEnd,
      onClick: () => setFilters({ startDate: curMonthStart, endDate: curMonthEnd }),
    },
  ]

  const activeFiltersCount = [
    filters.type,
    filters.accountId,
    filters.categoryId,
    filters.search,
    filters.startDate || filters.endDate,
  ].filter(Boolean).length

  // Hiển thị lãi và giao dịch nạp/rút ví quản lý; chuyển khoản không tính vào thu/chi.
  // Debt cash-flow transactions (borrow/lend/repayment/collection) are stored
  // in the regular transactions branch and should appear in this ledger too.
  const ledgerTransactions = transactions

  const filteredTransactions = React.useMemo(() => {
    let result = ledgerTransactions
    if (filters.type === 'debt') {
      result = result.filter((t) => isDebtTransaction(t))
    } else if (filters.type) {
      result = result.filter((t) => t.type === filters.type)
    }
    if (filters.accountId) {
      result = result.filter((t) => t.accountId === filters.accountId || t.toAccountId === filters.accountId)
    }
    if (filters.categoryId) {
      result = result.filter((t) => t.categoryId === filters.categoryId)
    }
    if (filters.search) {
      const q = filters.search.toLowerCase()
      result = result.filter((t) => (t.note || '').toLowerCase().includes(q))
    }
    if (filters.startDate) {
      result = result.filter((t) => t.date >= filters.startDate!)
    }
    if (filters.endDate) {
      result = result.filter((t) => t.date <= filters.endDate!)
    }
    return sortTransactionsByDisplayTimestampNewestFirst(result)
  }, [ledgerTransactions, filters])

  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / PAGE_SIZE))
  const safePage = Math.min(currentPage, totalPages)

  const paginatedTransactions = React.useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredTransactions.slice(start, start + PAGE_SIZE)
  }, [filteredTransactions, safePage])

  const summary = React.useMemo(() => {
    return filteredTransactions.reduce(
      (acc, tx) => {
        if (tx.type === 'expense') {
          acc.expense += tx.amount
        } else if (tx.type === 'income') {
          acc.income += tx.amount
        }
        return acc
      },
      { expense: 0, income: 0 }
    )
  }, [filteredTransactions])

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Sổ giao dịch</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">Theo dõi mọi khoản thu, chi và chuyển tiền</p>
        </div>
        <Button
          onClick={() => {
            setEditingTx(null)
            setIsDialogOpen(true)
          }}
          variant="brand"
          className="flex items-center gap-1.5 sm:gap-2 touch-target shrink-0 h-9 sm:h-10 px-3 sm:px-4 text-xs sm:text-sm"
        >
          <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
          <span>Thêm giao dịch</span>
        </Button>
      </div>

      {/* Sticky Search & Filter Bar */}
      <div className="sticky top-[57px] lg:top-0 z-20 bg-background/95 backdrop-blur py-2 space-y-4">
        <div className="flex items-center gap-2">
          <SearchInput
            aria-label="Tìm theo ghi chú"
            placeholder="Tìm theo ghi chú..."
            value={filters.search || ''}
            onValueChange={(search) => setFilters({ search })}
            wrapperClassName="min-w-0 flex-1"
          />
          <Button
            variant="outline"
            onClick={() => setIsFilterSheetOpen(true)}
            className="flex items-center gap-2 h-11 px-3 touch-target shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Bộ lọc</span>
            {activeFiltersCount > 0 && (
              <span className="w-5 h-5 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center font-bold">
                {activeFiltersCount}
              </span>
            )}
          </Button>
        </div>

        {/* Thanh chọn ngày nhanh (Quick Date Filter Pills) */}
        <FilterPills
          scrollable
          selected={quickDatePills.find((pill) => pill.isActive)?.key}
          onSelect={(key) => quickDatePills.find((pill) => pill.key === key)?.onClick()}
          options={quickDatePills.map((pill) => ({ value: pill.key, label: pill.label }))}
        />
      </div>

      {/* Active Filter Chips */}
      {activeFiltersCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(filters.startDate || filters.endDate) && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold border border-primary/20">
              <Calendar className="w-3.5 h-3.5" />
              <span>{formatDateFilterLabel(filters.startDate, filters.endDate)}</span>
              <button
                type="button"
                onClick={() => setFilters({ startDate: undefined, endDate: undefined })}
                className="hover:opacity-75 p-0.5"
                title="Bỏ lọc thời gian"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {filters.type && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary text-secondary-foreground text-xs font-medium border border-border">
              <span>
                {filters.type === 'debt'
                  ? 'Công nợ'
                  : filters.type === 'expense'
                    ? 'Chi tiêu'
                    : filters.type === 'income'
                      ? 'Thu nhập'
                      : 'Chuyển ví'}
              </span>
              <button
                type="button"
                onClick={() => setFilters({ type: undefined })}
                className="hover:opacity-75 p-0.5"
                title="Bỏ lọc loại"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {filters.accountId && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary text-secondary-foreground text-xs font-medium border border-border">
              <span>{accounts.find((a) => a.id === filters.accountId)?.name || 'Ví'}</span>
              <button
                type="button"
                onClick={() => setFilters({ accountId: undefined })}
                className="hover:opacity-75 p-0.5"
                title="Bỏ lọc ví"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {filters.categoryId && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary text-secondary-foreground text-xs font-medium border border-border">
              <span>{categories.find((c) => c.id === filters.categoryId)?.name || 'Danh mục'}</span>
              <button
                type="button"
                onClick={() => setFilters({ categoryId: undefined })}
                className="hover:opacity-75 p-0.5"
                title="Bỏ lọc danh mục"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs text-muted-foreground hover:text-foreground underline pl-1 touch-target py-1"
          >
            Đặt lại tất cả
          </button>
        </div>
      )}

      {/* Summary Box (Thu & Chi theo bộ lọc hiện tại) */}
      {ledgerTransactions.length > 0 && (
        <div className="grid grid-cols-2 gap-3 p-3 sm:p-3.5 rounded-xl bg-card border border-border shadow-xs text-sm">
          <div className="min-w-0">
            <span className="text-xs text-muted-foreground block font-medium">Tổng chi tiêu</span>
            <span className="text-sm sm:text-base font-bold text-destructive truncate block">
              -{formatCurrency(summary.expense)}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-xs text-muted-foreground block font-medium">Tổng thu nhập</span>
            <span className="text-sm sm:text-base font-bold text-emerald-500 truncate block">
              +{formatCurrency(summary.income)}
            </span>
          </div>
        </div>
      )}

      {/* Transaction List */}
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-16 rounded-xl" />
        </div>
      ) : filteredTransactions.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="Không tìm thấy giao dịch nào"
          description={activeFiltersCount > 0 ? 'Thử thay đổi hoặc đặt lại bộ lọc tìm kiếm.' : 'Ghi nhận giao dịch đầu tiên ngay.'}
          actionLabel={activeFiltersCount > 0 ? 'Đặt lại bộ lọc' : 'Thêm giao dịch'}
          onAction={
            activeFiltersCount > 0
              ? resetFilters
              : () => {
                  setEditingTx(null)
                  setIsDialogOpen(true)
                }
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2.5">
            {paginatedTransactions.map((tx) => (
              (() => {
                const debt = isDebtTransaction(tx)
                const savings = !debt && isSavingsOrDailyWalletTransaction(tx)
                return (
              <TransactionCard
                key={tx.id}
                transaction={tx}
                accounts={accounts}
                categories={categories}
                canModify={!debt && !savings}
                systemLabel={debt ? 'Công nợ' : tx.id.startsWith('dailyWallet') || (tx.note || '').includes('Túi Thần Tài') ? 'Túi Thần Tài' : savings ? 'Tiết kiệm' : undefined}
                onSystemClick={debt ? () => navigate('/debts') : tx.id.startsWith('dailyWallet') || (tx.note || '').includes('Túi Thần Tài') ? () => navigate('/daily-wallets') : savings ? () => navigate('/savings') : undefined}
                onEdit={(t) => {
                  setEditingTx(t)
                  setIsDialogOpen(true)
                }}
                onDelete={(t) => setDeletingTx(t)}
              />
                )
              })()
            ))}
          </div>

          {/* Thanh phân trang trung tâm (Pagination Control) */}
          <div className="pt-4 border-t border-border flex items-center justify-center">
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          </div>
        </div>
      )}

      {/* Add / Edit Transaction Form */}
      <TransactionDialog
        isOpen={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
        onSubmit={handleCreateOrUpdate}
        initialData={editingTx}
        accounts={accounts}
        categories={categories}
        transactions={transactions}
        isLoading={isSubmittingTransaction}
      />

      {/* Filter Bottom Sheet */}
      <TransactionFiltersSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        filters={filters}
        onApplyFilters={setFilters}
        onResetFilters={resetFilters}
        accounts={accounts}
        categories={categories}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deletingTx}
        onClose={() => setDeletingTx(null)}
        onConfirm={handleDelete}
        title="Xóa giao dịch"
        description="Bạn có chắc chắn muốn xóa giao dịch này? Số dư ví sẽ tự động được cập nhật lại tương ứng."
        confirmText="Xác nhận xóa"
      />
    </div>
  )
}
