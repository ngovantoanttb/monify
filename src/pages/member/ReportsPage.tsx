import React from 'react'
import { useAuthStore } from '@/stores/auth'
import { transactionsService } from '@/features/transactions/services/transactions'
import { categoriesService } from '@/features/categories/services/categories'
import { accountsService } from '@/features/accounts/services/accounts'
import { budgetsService } from '@/features/budgets/services/budgets'
import { goalsService } from '@/features/goals/services/goals'
import { debtsService } from '@/features/debts/services/debts'
import { savingsService } from '@/features/savings/services/savings'
import { exportTransactionsToCsv, downloadCsv } from '@/lib/finance/exportCsv'
import { exportFinancialReportToXlsx, downloadXlsx } from '@/lib/finance/exportExcel'
import {
  calculateSavingsRate,
  calculateAccountBalance,
  DEBT_CASH_FLOW_LABELS,
  filterRegularTransactions,
  formatCurrency,
  summarizeDebtInterest,
  sortTransactionsNewestFirst,
  summarizeDebtCashFlows,
} from '@/lib/finance'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/shared/EmptyState'
import { FilterPills } from '@/components/shared/FilterPills'
import {
  Download,
  Calendar,
  TrendingUp,
  TrendingDown,
  PiggyBank,
  Percent,
  FileBarChart,
  Tag,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Transaction, Category, Account, Budget, Goal, Debt } from '@shared/types'
import { useSearchParams } from 'react-router-dom'

type PeriodPreset = 'this-month' | 'last-month' | 'this-quarter' | 'this-year' | 'custom'
const REPORT_PERIODS: PeriodPreset[] = ['this-month', 'last-month', 'this-quarter', 'this-year', 'custom']

function getDateParamOrDefault(value: string | null, endOfMonth = false): string {
  if (value) return value
  const d = new Date()
  if (endOfMonth) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

export function ReportsPage() {
  const { user } = useAuthStore()
  const [searchParams, setSearchParams] = useSearchParams()

  const urlPeriod = searchParams.get('period') as PeriodPreset | null
  const period: PeriodPreset = urlPeriod && REPORT_PERIODS.includes(urlPeriod) ? urlPeriod : 'this-month'
  const [customStart, setCustomStart] = React.useState(() => getDateParamOrDefault(searchParams.get('start')))
  const [customEnd, setCustomEnd] = React.useState(() => getDateParamOrDefault(searchParams.get('end'), true))
  const [appliedCustomStart, setAppliedCustomStart] = React.useState(() => getDateParamOrDefault(searchParams.get('start')))
  const [appliedCustomEnd, setAppliedCustomEnd] = React.useState(() => getDateParamOrDefault(searchParams.get('end'), true))

  const [allTransactions, setAllTransactions] = React.useState<Transaction[]>([])
  const [categories, setCategories] = React.useState<Category[]>([])
  const [accounts, setAccounts] = React.useState<Account[]>([])
  const [managedWalletAccountIds, setManagedWalletAccountIds] = React.useState<Set<string>>(() => new Set())
  const [budgets, setBudgets] = React.useState<Budget[]>([])
  const [goals, setGoals] = React.useState<Goal[]>([])
  const [debts, setDebts] = React.useState<Debt[]>([])
  const [isLoading, setIsLoading] = React.useState(true)

  const updatePeriod = (value: PeriodPreset) => {
    const next = new URLSearchParams(searchParams)
    next.set('period', value)
    setSearchParams(next)
  }

  React.useEffect(() => {
    if (!searchParams.get('period')) {
      const next = new URLSearchParams(searchParams)
      next.set('period', 'this-month')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  React.useEffect(() => {
    const start = searchParams.get('start')
    const end = searchParams.get('end')
    if (start) {
      setCustomStart(start)
      setAppliedCustomStart(start)
    }
    if (end) {
      setCustomEnd(end)
      setAppliedCustomEnd(end)
    }
  }, [searchParams])

  const applyCustomPeriod = () => {
    if (!customStart || !customEnd || customStart > customEnd) return
    setAppliedCustomStart(customStart)
    setAppliedCustomEnd(customEnd)
    const next = new URLSearchParams(searchParams)
    next.set('period', 'custom')
    next.set('start', customStart)
    next.set('end', customEnd)
    setSearchParams(next)
  }

  // Tính toán khoảng thời gian (startDate, endDate) theo period
  const dateRange = React.useMemo(() => {
    const now = new Date()
    const year = now.getFullYear()
    const month = now.getMonth() // 0-indexed

    if (period === 'this-month') {
      const start = new Date(year, month, 1, 0, 0, 0, 0).getTime()
      const end = new Date(year, month + 1, 0, 23, 59, 59, 999).getTime()
      return { start, end, label: `Tháng ${month + 1}/${year}` }
    }

    if (period === 'last-month') {
      const start = new Date(year, month - 1, 1, 0, 0, 0, 0).getTime()
      const end = new Date(year, month, 0, 23, 59, 59, 999).getTime()
      const lastMonthNum = month === 0 ? 12 : month
      const lastMonthYear = month === 0 ? year - 1 : year
      return { start, end, label: `Tháng ${lastMonthNum}/${lastMonthYear}` }
    }

    if (period === 'this-quarter') {
      const quarter = Math.floor(month / 3) // 0: Q1, 1: Q2, 2: Q3, 3: Q4
      const start = new Date(year, quarter * 3, 1, 0, 0, 0, 0).getTime()
      const end = new Date(year, quarter * 3 + 3, 0, 23, 59, 59, 999).getTime()
      return { start, end, label: `Quý ${quarter + 1}/${year}` }
    }

    if (period === 'this-year') {
      const start = new Date(year, 0, 1, 0, 0, 0, 0).getTime()
      const end = new Date(year, 11, 31, 23, 59, 59, 999).getTime()
      return { start, end, label: `Năm ${year}` }
    }

    // Custom
    const start = new Date(`${appliedCustomStart}T00:00:00`).getTime()
    const end = new Date(`${appliedCustomEnd}T23:59:59.999`).getTime()
    return { start, end, label: `${appliedCustomStart} đến ${appliedCustomEnd}` }
  }, [period, appliedCustomStart, appliedCustomEnd])

  const loadData = React.useCallback(async () => {
    if (!user) return
    setIsLoading(true)
    try {
      const sync = await savingsService.syncBeforePageLoad(user.uid, {
        dailyWalletInterest: true,
        savingsPlans: true,
      })
      if (sync.ok) {
        sync.warnings.forEach((warning) => toast.warning(warning))
      } else {
        toast.warning(`Không thể đồng bộ lãi/tiết kiệm; số dư có thể chưa mới nhất. ${sync.message}`)
      }
      const [allTxs, cats, accs, userBudgets, userGoals, userDebts] = await Promise.all([
        transactionsService.getAllTransactions(user.uid),
        categoriesService.getCategories(user.uid),
        accountsService.getAccounts(user.uid),
        budgetsService.getBudgets(user.uid).catch(() => []),
        goalsService.getGoals(user.uid).catch(() => []),
        debtsService.getDebts(user.uid).catch(() => []),
      ])
      setAllTransactions(allTxs)
      setCategories(cats)
      setAccounts(accs)
      setManagedWalletAccountIds(new Set(
        accs.filter((account) => account.managedBy).map((account) => account.id)
      ))
      setBudgets(userBudgets)
      setGoals(userGoals)
      setDebts(userDebts)
    } catch (error) {
      const message = error instanceof Error ? error.message.trim() : ''
      toast.error(message ? `Không thể cập nhật dữ liệu báo cáo: ${message}` : 'Không thể tải dữ liệu báo cáo')
    } finally {
      setIsLoading(false)
    }
  }, [user])

  React.useEffect(() => {
    loadData()
  }, [loadData])

  const transactions = React.useMemo(() => {
    const filtered = allTransactions.filter((tx) => {
      if (tx.date < dateRange.start || tx.date > dateRange.end) return false
      const isManagedWalletTransfer = tx.type === 'transfer' && (
        managedWalletAccountIds.has(tx.accountId) ||
        (tx.toAccountId ? managedWalletAccountIds.has(tx.toAccountId) : false)
      )
      if (isManagedWalletTransfer) return true
      return (
        !tx.id.startsWith('savingsPlan') &&
        !tx.kind?.startsWith('savings_') &&
        !managedWalletAccountIds.has(tx.accountId) &&
        (!tx.toAccountId || !managedWalletAccountIds.has(tx.toAccountId))
      )
    })
    return sortTransactionsNewestFirst(filtered)
  }, [allTransactions, dateRange.start, dateRange.end, managedWalletAccountIds])

  const receivedInterest = React.useMemo(() => {
    let dailyWallet = 0
    let savingsPlan = 0
    const transactions: Transaction[] = []

    for (const transaction of allTransactions) {
      if (
        transaction.type !== 'income' ||
        transaction.date < dateRange.start ||
        transaction.date > dateRange.end
      ) {
        continue
      }

      if (transaction.kind === 'daily_wallet_interest') {
        dailyWallet += transaction.amount
        transactions.push(transaction)
      } else if (transaction.kind === 'savings_interest') {
        savingsPlan += transaction.amount
        transactions.push(transaction)
      }
    }

    return { dailyWallet, savingsPlan, transactions }
  }, [allTransactions, dateRange.start, dateRange.end])

  // Tổng hợp số liệu
  const summary = React.useMemo(() => {
    let totalIncome = 0
    let totalExpense = 0

    const expenseByCategory: Record<string, number> = {}
    const incomeByCategory: Record<string, number> = {}
    const regularTransactions = filterRegularTransactions(transactions)

    for (const tx of regularTransactions) {
      if (tx.type === 'income') {
        totalIncome += Math.round(tx.amount)
        const catId = tx.categoryId || 'other'
        incomeByCategory[catId] = (incomeByCategory[catId] || 0) + Math.round(tx.amount)
      } else if (tx.type === 'expense') {
        totalExpense += Math.round(tx.amount)
        const catId = tx.categoryId || 'other'
        expenseByCategory[catId] = (expenseByCategory[catId] || 0) + Math.round(tx.amount)
      }
    }

    totalIncome += receivedInterest.transactions.reduce(
      (total, transaction) => total + Math.round(transaction.amount),
      0
    )
    const netSavings = totalIncome - totalExpense
    const savingsRate = calculateSavingsRate(totalIncome, netSavings)

    return {
      totalIncome,
      totalExpense,
      netSavings,
      savingsRate,
      expenseByCategory,
      incomeByCategory,
      debtInterest: summarizeDebtInterest(transactions),
      debtCashFlows: summarizeDebtCashFlows(transactions),
    }
  }, [transactions, receivedInterest.transactions])

  const totalCurrentBalance = React.useMemo(
    () =>
      accounts.reduce(
        (total, account) =>
          total + calculateAccountBalance(account.openingBalance, account.id, allTransactions),
        0
      ),
    [accounts, allTransactions]
  )

  const categoryMap = React.useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  // Top chi tiêu theo danh mục
  const sortedExpenses = React.useMemo(() => {
    return Object.entries(summary.expenseByCategory)
      .map(([catId, amount]) => {
        const cat = categoryMap.get(catId)
        return {
          id: catId,
          name: cat?.name || 'Chưa phân loại',
          color: cat?.color || '#64748B',
          amount,
          percent: summary.totalExpense > 0 ? (amount / summary.totalExpense) * 100 : 0,
        }
      })
      .sort((a, b) => b.amount - a.amount)
  }, [summary.expenseByCategory, summary.totalExpense, categoryMap])

  const hasAnyExportData =
    transactions.length > 0 ||
    accounts.length > 0 ||
    budgets.length > 0 ||
    goals.length > 0 ||
    debts.length > 0

  const exportOptions = {
    periodLabel: dateRange.label,
    userName: user?.displayName || undefined,
    userEmail: user?.email || undefined,
    allTransactions,
    receivedInterest,
    interestTransactions: receivedInterest.transactions,
    budgets,
    goals,
    debts,
  }

  // Xử lý xuất Excel (.xlsx) có định dạng UI đẹp & phân cách số tiền
  const handleExportExcel = () => {
    if (!hasAnyExportData) {
      toast.error('Không có dữ liệu nào trong kỳ này để xuất')
      return
    }

    const xlsxBytes = exportFinancialReportToXlsx(transactions, categories, accounts, exportOptions)
    const fileName = `monify_bao_cao_${period}_${new Date().toISOString().slice(0, 10)}.xlsx`
    downloadXlsx(xlsxBytes, fileName)
    toast.success(`Đã xuất báo cáo Excel (${transactions.length} giao dịch)`)
  }

  // Xử lý xuất CSV
  const handleExportCsv = () => {
    if (!hasAnyExportData) {
      toast.error('Không có dữ liệu nào trong kỳ này để xuất')
      return
    }

    const csvContent = exportTransactionsToCsv(transactions, categories, accounts, exportOptions)
    const fileName = `monify_bao_cao_${period}_${new Date().toISOString().slice(0, 10)}.csv`
    downloadCsv(csvContent, fileName)
    toast.success(`Đã xuất báo cáo (${transactions.length} giao dịch) ra file CSV`)
  }

  return (
    <div className="space-y-6 pb-16 md:pb-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            Báo cáo Tài chính
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Tổng hợp thu chi, phân tích danh mục và xuất dữ liệu ({dateRange.label})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            onClick={handleExportExcel}
            disabled={isLoading || !hasAnyExportData}
            className="gap-2 touch-target"
          >
            <Download className="w-4 h-4" />
            Xuất file Excel (.xlsx)
          </Button>
          <Button
            variant="outline"
            onClick={handleExportCsv}
            disabled={isLoading || !hasAnyExportData}
            className="gap-2 touch-target"
          >
            <Download className="w-4 h-4" />
            Xuất CSV
          </Button>
        </div>
      </div>

      {/* Bộ chọn kỳ báo cáo */}
      <div className="space-y-3">
        <FilterPills
          selected={period}
          onSelect={updatePeriod}
          options={[
            { value: 'this-month', label: 'Tháng này' },
            { value: 'last-month', label: 'Tháng trước' },
            { value: 'this-quarter', label: 'Quý này' },
            { value: 'this-year', label: 'Năm nay' },
            { value: 'custom', label: 'Tùy chọn' },
          ]}
        />

        {/* Ô chọn ngày tùy chọn */}
        {period === 'custom' && (
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 p-3 bg-card border rounded-xl">
            <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium">
              <Calendar className="w-4 h-4 shrink-0" />
              <span>Khoảng thời gian tùy chọn</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full sm:w-auto">
              <div className="flex items-center gap-2 text-xs min-w-0">
                <span className="shrink-0">Từ ngày:</span>
                <Input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-full sm:w-auto h-10 text-xs"
                />
              </div>
              <div className="flex items-center gap-2 text-xs min-w-0">
                <span className="shrink-0">Đến ngày:</span>
                <Input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-full sm:w-auto h-10 text-xs"
                />
              </div>
            </div>
            <Button
              type="button"
              variant="brand"
              onClick={applyCustomPeriod}
              disabled={!customStart || !customEnd || customStart > customEnd}
              className="h-10 shrink-0"
            >
              Lọc
            </Button>
          </div>
        )}
      </div>

      {/* Thẻ tóm tắt */}
      {isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4">
          {/* Tổng thu */}
          <Card className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Tổng thu nhập</span>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="text-lg md:text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrency(summary.totalIncome)}
            </div>
          </Card>

          {/* Tổng chi */}
          <Card className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Tổng chi tiêu</span>
              <div className="w-8 h-8 rounded-lg bg-destructive/10 text-destructive flex items-center justify-center">
                <TrendingDown className="w-4 h-4" />
              </div>
            </div>
            <div className="text-lg md:text-xl font-bold text-destructive">
              {formatCurrency(summary.totalExpense)}
            </div>
          </Card>

          {/* Tiết kiệm ròng */}
          <Card className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Tiết kiệm ròng</span>
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <PiggyBank className="w-4 h-4" />
              </div>
            </div>
            <div
              className={`text-lg md:text-xl font-bold ${
                summary.netSavings >= 0 ? 'text-primary' : 'text-destructive'
              }`}
            >
              {formatCurrency(summary.netSavings)}
            </div>
          </Card>

          {/* Tỷ lệ tiết kiệm */}
          <Card className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Tỷ lệ tiết kiệm</span>
              <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-600 flex items-center justify-center">
                <Percent className="w-4 h-4" />
              </div>
            </div>
            <div className="text-lg md:text-xl font-bold text-blue-600 dark:text-blue-400">
              {(summary.savingsRate * 100).toFixed(1)}%
            </div>
          </Card>

          <Card className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Tổng số dư hiện tại</span>
              <div className="w-8 h-8 rounded-lg bg-cyan-500/10 text-cyan-600 flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
            </div>
            <div className="text-lg md:text-xl font-bold text-cyan-600 dark:text-cyan-400">
              {formatCurrency(totalCurrentBalance)}
            </div>
            <span className="text-xs text-muted-foreground">{accounts.length} ví</span>
          </Card>

          <Card className="p-4 space-y-2">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Lãi nhận trong kỳ</span>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Túi Thần Tài</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(receivedInterest.dailyWallet)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Gửi tiết kiệm</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(receivedInterest.savingsPlan)}
                </span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {!isLoading && (
        <section className="space-y-3" aria-label="Dòng tiền công nợ">
          <h3 className="text-sm font-semibold text-foreground">
            Dòng tiền công nợ <span className="font-normal text-muted-foreground">(không tính vào thu nhập/chi tiêu)</span>
          </h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
            {([
              ['borrowed', DEBT_CASH_FLOW_LABELS.borrowed],
              ['repaid', DEBT_CASH_FLOW_LABELS.repaid],
              ['lent', DEBT_CASH_FLOW_LABELS.lent],
              ['collected', DEBT_CASH_FLOW_LABELS.collected],
            ] as const).map(([kind, label]) => (
              <Card key={kind} className="p-4 space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">{label}</span>
                <div className="text-lg font-bold text-foreground">
                  {formatCurrency(summary.debtCashFlows[kind].amount)}
                </div>
                <span className="text-xs text-muted-foreground">
                  {summary.debtCashFlows[kind].count} giao dịch
                </span>
              </Card>
            ))}
          </div>
        </section>
      )}

      {!isLoading && (
        <section className="space-y-3" aria-label="Lãi công nợ trong kỳ">
          <h3 className="text-sm font-semibold text-foreground">Lãi công nợ trong kỳ</h3>
          <div className="grid grid-cols-2 gap-3 md:gap-4">
            <Card className="p-4 space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Lãi cho vay đã nhận</span>
              <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {formatCurrency(summary.debtInterest.received)}
              </div>
            </Card>
            <Card className="p-4 space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Lãi đi vay đã trả</span>
              <div className="text-lg font-bold text-destructive">
                {formatCurrency(summary.debtInterest.paid)}
              </div>
            </Card>
          </div>
        </section>
      )}

      {/* Phân tích Chi tiêu theo Danh mục */}
      <Card className="border-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Tag className="w-4 h-4 text-primary" />
            Cơ cấu chi tiêu theo danh mục
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          ) : sortedExpenses.length === 0 ? (
            <EmptyState
              title="Không có khoản chi nào trong kỳ này"
              description="Hãy chọn kỳ báo cáo khác hoặc ghi nhận các giao dịch chi tiêu mới."
              icon={FileBarChart}
            />
          ) : (
            <div className="space-y-4">
              {sortedExpenses.map((item) => (
                <div key={item.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-medium text-foreground truncate">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 ml-2">
                      <span className="font-bold text-foreground">{formatCurrency(item.amount)}</span>
                      <span className="text-xs text-muted-foreground w-10 text-right">
                        {item.percent.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  {/* Thanh tiến độ */}
                  <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${item.percent}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
