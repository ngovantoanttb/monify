import React from 'react'
import { Archive, ArrowDownLeft, ArrowUpRight, ChevronRight, CircleDollarSign, Loader2, Plus, Wallet as WalletIcon, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SearchInput } from '@/components/ui/search-input'
import { Skeleton } from '@/components/ui/skeleton'
import { Label } from '@/components/ui/label'
import { MoneyInputFrame } from '@/components/shared/MoneyInputFrame'
import { formatVndInput, parseVndInput } from '@/lib/finance/currencyInput'
import { calculateAccountBalance, formatCurrency, isDailyWalletInterestTransaction } from '@/lib/finance'
import { calculateDailyWalletYield, type DailyWalletTransaction } from '@/lib/finance/savings'
import { toVnDate } from '@/lib/finance/debtInterest'
import { Pagination } from '@/components/shared/Pagination'
import { accountsService } from '@/features/accounts/services/accounts'
import { transactionsService } from '@/features/transactions/services/transactions'
import { savingsService, type DailyWallet } from '@/features/savings/services/savings'
import type { Account, Transaction } from '@shared/types'
import { useAuthStore } from '@/stores/auth'
import { toast } from 'sonner'
import { useSearchParams } from 'react-router-dom'

type FlowType = 'deposit' | 'withdrawal'
type WalletStatusTab = 'active' | 'archived'

function formatMoneyInput(value: string): string {
  const amount = parseVndInput(value)
  return amount > 0 ? formatVndInput(amount) : ''
}

function dateLabel(value: string): string {
  return value ? value.split('-').reverse().join('/') : '—'
}

function vnDateTimeToTimestamp(date: string): number {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number)
  const now = Date.now()
  const localTime = timeLabel(now).split(':').map(Number)
  return Date.UTC(year, month - 1, day, (localTime[0] || 0) - 7, localTime[1] || 0)
}

function timeLabel(timestamp: number): string {
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(timestamp)
}

function getDailyWalletErrorMessage(error: unknown, fallback: string): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code).toUpperCase() : ''
  if (code.includes('PERMISSION_DENIED') || code.includes('PERMISSION-DENIED')) {
    return 'Firebase từ chối quyền cập nhật. Hãy publish database.rules.json mới lên Realtime Database rồi thử lại.'
  }
  const message = error instanceof Error ? error.message.trim() : ''
  return message || fallback
}

export function DailyWalletsPage() {
  const user = useAuthStore((state) => state.user)
  const today = React.useMemo(() => toVnDate(Date.now()), [])
  const [wallets, setWallets] = React.useState<DailyWallet[]>([])
  const [accounts, setAccounts] = React.useState<Account[]>([])
  const [transactions, setTransactions] = React.useState<Transaction[]>([])
  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedWalletId, setSelectedWalletId] = React.useState('')
  const [walletStatusTab, setWalletStatusTab] = React.useState<WalletStatusTab>('active')
  const [walletName, setWalletName] = React.useState('')
  const [rate, setRate] = React.useState('4')
  const [initialAmount, setInitialAmount] = React.useState('')
  const [balanceError, setBalanceError] = React.useState('')
  const [sourceAccountId, setSourceAccountId] = React.useState('')
  const [startDate, setStartDate] = React.useState(today)
  const [endDate, setEndDate] = React.useState('')
  const [flowType, setFlowType] = React.useState<FlowType>('deposit')
  const [flowWalletId, setFlowWalletId] = React.useState('')
  const [flowDate, setFlowDate] = React.useState(today)
  const [flowAmount, setFlowAmount] = React.useState('')
  const [flowBalanceError, setFlowBalanceError] = React.useState('')
  const [isLoading, setIsLoading] = React.useState(true)
  const [isCreating, setIsCreating] = React.useState(false)
  const [isSavingFlow, setIsSavingFlow] = React.useState(false)
  const createWalletLock = React.useRef(false)
  const saveFlowLock = React.useRef(false)
  const [historyPages, setHistoryPages] = React.useState<Record<string, number>>({})
  const historyPageSize = 8
  const walletsPageSize = 5
  const searchQuery = searchParams.get('q') || ''
  const walletsPage = Math.max(1, Number(searchParams.get('page')) || 1)
  const activeWalletCount = wallets.filter((wallet) => !wallet.archived).length
  const archivedWalletCount = wallets.filter((wallet) => wallet.archived).length
  const filteredWallets = wallets.filter((wallet) => {
    if ((walletStatusTab === 'archived') !== Boolean(wallet.archived)) return false
    const accountName = accounts.find((account) => account.id === wallet.accountId)?.name || ''
    const query = searchQuery.trim().toLocaleLowerCase('vi')
    return !query || `${wallet.name} ${accountName}`.toLocaleLowerCase('vi').includes(query)
  })
  const walletsTotalPages = Math.max(1, Math.ceil(filteredWallets.length / walletsPageSize))
  const visibleWallets = filteredWallets.slice((walletsPage - 1) * walletsPageSize, walletsPage * walletsPageSize)
  const updateWalletQuery = (query: string, page = 1) => {
    const next = new URLSearchParams(searchParams)
    if (query.trim()) next.set('q', query)
    else next.delete('q')
    if (page > 1) next.set('page', String(page))
    else next.delete('page')
    setSearchParams(next)
  }

  const loadData = React.useCallback(async () => {
    if (!user?.uid) return
    setIsLoading(true)
    try {
      const sync = await savingsService.syncBeforePageLoad(user.uid, {
        dailyWalletInterest: true,
        savingsPlans: false,
        today,
      })
      if (!sync.ok) {
        toast.warning(`Không thể đồng bộ lãi Túi Thần Tài; số dư có thể chưa mới nhất. ${sync.message}`)
      }
      const [savedWallets, savedAccounts, savedTransactions] = await Promise.all([
        savingsService.getDailyWallets(user.uid),
        accountsService.getAccounts(user.uid),
        transactionsService.getAllTransactions(user.uid),
      ])
      setWallets(savedWallets)
      setAccounts(savedAccounts)
      setTransactions(savedTransactions)
      const availableAccounts = savedAccounts.filter((account) => !account.managedBy)
      setFlowWalletId((current) => availableAccounts.some((account) => account.id === current) ? current : availableAccounts[0]?.id || '')
      setSourceAccountId((current) => availableAccounts.some((account) => account.id === current) ? current : availableAccounts[0]?.id || '')
      setSelectedWalletId((current) => savedWallets.some((wallet) => wallet.id === current) ? current : savedWallets[0]?.id || '')
    } catch {
      toast.error('Không thể tải danh sách Túi Thần Tài và ví.')
    } finally {
      setIsLoading(false)
    }
  }, [user?.uid, today])

  React.useEffect(() => { void loadData() }, [loadData])

  const availableAccounts = accounts.filter((account) => !account.managedBy)
  const selectedWallet = wallets.find((wallet) => wallet.id === selectedWalletId)
  const walletAccount = selectedWallet ? accounts.find((account) => account.id === selectedWallet.accountId) : undefined
  const createWallet = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!user?.uid || !walletName.trim()) return
    const parsedRate = Number(rate.replace(',', '.'))
    const amount = parseVndInput(initialAmount)
    if (!sourceAccountId || amount <= 0 || !Number.isSafeInteger(amount)) {
      toast.error('Nhập số tiền ban đầu và chọn ví nguồn.')
      return
    }
    if (!startDate || startDate > today || (endDate && endDate < startDate)) {
      toast.error('Ngày bắt đầu không được ở tương lai và ngày kết thúc (nếu có) phải từ ngày bắt đầu trở đi.')
      return
    }
    if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 1000) {
      toast.error('Lãi suất phải nằm trong khoảng 0–1.000%/năm.')
      return
    }
    const sourceAccount = accounts.find((account) => account.id === sourceAccountId)
    if (sourceAccount) {
      const sourceBalance = calculateAccountBalance(sourceAccount.openingBalance, sourceAccount.id, transactions)
      if (amount > sourceBalance) {
        setBalanceError(`Số dư ví nguồn "${sourceAccount.name}" chỉ còn ${formatCurrency(Math.max(0, sourceBalance))}, không đủ cho ${formatCurrency(amount)}.`)
        return
      }
    }
    setBalanceError('')
    if (createWalletLock.current) return
    createWalletLock.current = true
    setIsCreating(true)
    try {
      const created = await savingsService.createDailyWallet(user.uid, { name: walletName.trim(), annualRatePercent: parsedRate, startDate, endDate, initialAmount: amount, sourceAccountId })
      setWalletName('')
      setInitialAmount('')
      setRate('4')
      setEndDate('')
      setSelectedWalletId(created.wallet.id)
      await loadData()
      toast.success(`Đã tạo mục “${created.wallet.name}”.`)
    } catch (error) {
      toast.error(getDailyWalletErrorMessage(error, 'Không thể tạo mục Túi Thần Tài. Vui lòng thử lại.'))
    } finally {
      createWalletLock.current = false
      setIsCreating(false)
    }
  }

  const saveFlow = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!user?.uid || !selectedWallet || !walletAccount || !flowWalletId) {
      toast.error('Hãy chọn mục Túi Thần Tài và ví giao dịch.')
      return
    }
    if (selectedWallet.archived && flowType === 'deposit') {
      toast.error('Túi đã lưu trữ, chỉ có thể rút tiền. Hãy kích hoạt lại nếu muốn nạp.')
      return
    }
    const amount = parseVndInput(flowAmount)
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      toast.error('Số tiền phải lớn hơn 0.')
      return
    }
    const timestamp = vnDateTimeToTimestamp(flowDate)
    if (timestamp > Date.now()) {
      toast.error('Ngày nạp/rút không được ở tương lai.')
      return
    }
    if (flowDate < selectedWallet.startDate) {
      toast.error(`Ngày giao dịch phải từ ${dateLabel(selectedWallet.startDate)} trở đi.`)
      return
    }
    const effectiveEndDate = selectedWallet.archived ? today : selectedWallet.endDate
    if (effectiveEndDate && flowDate > effectiveEndDate) {
      toast.error(`Ngày giao dịch không được sau ngày ${selectedWallet.archived ? 'ngừng sử dụng' : 'kết thúc'} ${dateLabel(effectiveEndDate)}.`)
      return
    }
    if (flowType === 'withdrawal') {
      const balanceBeforeFlow = calculateAccountBalance(
        walletAccount.openingBalance,
        walletAccount.id,
        transactions.filter((transaction) => transaction.date <= timestamp),
      )
      if (amount > balanceBeforeFlow) {
        setFlowBalanceError(`Số dư gốc trong mục này chỉ còn ${formatCurrency(Math.max(0, balanceBeforeFlow))}.`)
        return
      }
    }
    setFlowBalanceError('')
    if (saveFlowLock.current) return
    saveFlowLock.current = true
    setIsSavingFlow(true)
    try {
      await transactionsService.createTransaction(user.uid, {
        type: 'transfer',
        amount,
        date: timestamp,
        accountId: flowType === 'deposit' ? flowWalletId : selectedWallet.accountId,
        toAccountId: flowType === 'deposit' ? selectedWallet.accountId : flowWalletId,
        note: `${flowType === 'deposit' ? 'Nạp vào' : 'Rút từ'} ${selectedWallet.name} · Túi Thần Tài`,
      })
      setFlowAmount('')
      await loadData()
      toast.success(flowType === 'deposit' ? 'Đã ghi nhận nạp tiền và trừ số dư ví.' : 'Đã ghi nhận rút tiền và cộng vào ví.')
    } catch (error) {
      const message = getDailyWalletErrorMessage(error, 'Không thể lưu giao dịch nạp/rút. Vui lòng thử lại.')
      if (message.includes('Số dư ví nguồn')) setFlowBalanceError(message)
      else toast.error(message)
    } finally {
      saveFlowLock.current = false
      setIsSavingFlow(false)
    }
  }

  const toggleArchived = async (wallet: DailyWallet) => {
    if (!user?.uid) return
    try {
      await savingsService.setDailyWalletArchived(user.uid, wallet.id, !wallet.archived, today)
      await loadData()
      toast.success(wallet.archived ? 'Đã kích hoạt lại túi.' : 'Đã lưu trữ túi. Lịch sử được giữ nguyên; vẫn có thể rút tiền còn lại.')
    } catch (error) {
      toast.error(getDailyWalletErrorMessage(error, 'Không thể cập nhật trạng thái túi.'))
    }
  }

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-border/50 bg-muted/20 pb-4">
          <CardTitle className="flex items-center gap-2 text-base"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Plus className="h-4 w-4" /></span> Tạo túi mới</CardTitle>
          <p className="text-sm text-muted-foreground">Nhập số dư ban đầu và chọn ví nguồn; thao tác sẽ được ghi vào lịch sử chuyển ví.</p>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={createWallet} className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="daily-wallet-name">Tên mục</Label>
              <Input id="daily-wallet-name" value={walletName} onChange={(event) => setWalletName(event.target.value)} maxLength={60} placeholder="Ví dụ: Túi Thần Tài MoMo" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="daily-wallet-rate">Lãi suất (%/năm)</Label>
              <Input id="daily-wallet-rate" type="number" inputMode="decimal" min={0} max={1000} step="0.01" value={rate} onChange={(event) => setRate(event.target.value)} required />
            </div>
            <div className="space-y-1.5"><Label htmlFor="daily-wallet-initial-amount">Số tiền ban đầu</Label><MoneyInputFrame><Input id="daily-wallet-initial-amount" inputMode="numeric" value={initialAmount} onChange={(event) => { setInitialAmount(formatMoneyInput(event.target.value)); setBalanceError('') }} placeholder="Ví dụ: 1.000.000" className="h-11 py-2" required /></MoneyInputFrame>{balanceError && <p role="alert" className="text-xs text-destructive">{balanceError}</p>}</div>
            <div className="space-y-1.5"><Label htmlFor="daily-wallet-source">Trừ từ ví</Label><select id="daily-wallet-source" value={sourceAccountId} onChange={(event) => setSourceAccountId(event.target.value)} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm" required>{availableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} ({formatCurrency(calculateAccountBalance(account.openingBalance, account.id, transactions))})</option>)}</select></div>
            <div className="space-y-1.5"><Label htmlFor="daily-wallet-start-date">Ngày bắt đầu</Label><Input id="daily-wallet-start-date" type="date" max={today} value={startDate} onChange={(event) => setStartDate(event.target.value)} required /></div>
            <div className="space-y-1.5"><Label htmlFor="daily-wallet-end-date">Ngày kết thúc (không bắt buộc)</Label><div className="relative"><Input id="daily-wallet-end-date" type="date" min={startDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} className={endDate ? 'pr-12 sm:pr-20' : ''} />{endDate && <button type="button" onClick={() => setEndDate('')} aria-label="Xóa ngày kết thúc" className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"><X className="h-4 w-4" /></button>}</div></div>
            <Button type="submit" disabled={isCreating || !user?.uid || !availableAccounts.length} className="w-full sm:col-span-2 lg:col-span-3">
              {isCreating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              Tạo mục
            </Button>
          </form>
        </CardContent>
      </Card>

      {selectedWallet && (
        <details className="group rounded-xl border border-primary/20 bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><WalletIcon className="h-4 w-4" /></span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">Ghi nhận nạp hoặc rút</span><span className="block text-xs text-muted-foreground">{selectedWallet.name} · chọn để mở biểu mẫu</span></span>
            <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-90" />
          </summary>
        <Card>
          <CardContent>
            <form onSubmit={saveFlow} className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="flow-daily-wallet">Mục</Label>
                <select id="flow-daily-wallet" value={selectedWalletId} onChange={(event) => { const wallet = wallets.find((item) => item.id === event.target.value); setSelectedWalletId(event.target.value); if (wallet?.archived) setFlowType('withdrawal') }} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="flow-type">Loại giao dịch</Label>
                <select id="flow-type" value={flowType} onChange={(event) => setFlowType(event.target.value as FlowType)} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  {!selectedWallet.archived && <option value="deposit">Nạp vào túi</option>}<option value="withdrawal">Rút khỏi túi</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="flow-account">{flowType === 'deposit' ? 'Trừ từ ví' : 'Cộng vào ví'}</Label>
                <select id="flow-account" value={flowWalletId} onChange={(event) => setFlowWalletId(event.target.value)} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm" required>
                  {availableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} ({formatCurrency(calculateAccountBalance(account.openingBalance, account.id, transactions))})</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="flow-date">Ngày giao dịch</Label>
                <Input id="flow-date" type="date" min={selectedWallet?.startDate} max={selectedWallet?.archived ? today : selectedWallet?.endDate || today} value={flowDate} onChange={(event) => setFlowDate(event.target.value)} required />
              </div>
              <div className="flex items-start gap-2 sm:col-span-2 lg:col-span-1">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Label htmlFor="flow-amount">Số tiền</Label>
                  <MoneyInputFrame><Input id="flow-amount" inputMode="numeric" value={flowAmount} onChange={(event) => { setFlowAmount(formatMoneyInput(event.target.value)); setFlowBalanceError('') }} placeholder="0" className="h-11 py-2" required /></MoneyInputFrame>
                  {flowBalanceError && <p role="alert" className="text-xs text-destructive">{flowBalanceError}</p>}
                </div>
                <Button type="submit" disabled={isSavingFlow || !availableAccounts.length} className="mt-[1.875rem] h-11 shrink-0 px-5" aria-label="Lưu giao dịch nạp rút" data-hover-background>
                  {isSavingFlow ? <Loader2 className="h-4 w-4 animate-spin" /> : flowType === 'deposit' ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                </Button>
              </div>
            </form>
            {!availableAccounts.length && <p className="mt-3 text-sm text-destructive">Bạn cần tạo một ví thường trước khi ghi nạp/rút.</p>}
          </CardContent>
        </Card>
        </details>
      )}

      {isLoading ? <div className="space-y-4 py-2" aria-busy="true" aria-label="Đang tải dữ liệu Túi Thần Tài"><Skeleton className="h-10 w-56 rounded-xl" /><div className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-12 rounded-full" /><Skeleton className="h-12 rounded-full" /></div><Skeleton className="h-36 w-full rounded-2xl" /><Skeleton className="h-52 w-full rounded-2xl" /></div> : wallets.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center gap-2 py-12 text-center"><CircleDollarSign className="h-10 w-10 text-primary" /><p className="font-semibold">Chưa có mục theo dõi nào</p><p className="text-sm text-muted-foreground">Tạo mục ở trên, sau đó ghi từng lần nạp/rút kèm ví và ngày giao dịch.</p></CardContent></Card>
      ) : (
        <section className="space-y-3" aria-label="Các mục Túi Thần Tài">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-semibold">Túi Thần Tài</h2>
            <SearchInput
              aria-label="Tìm Túi Thần Tài"
              placeholder="Tìm theo tên túi hoặc ví liên kết…"
              value={searchQuery}
              onValueChange={(query) => updateWalletQuery(query)}
              wrapperClassName="sm:max-w-xs"
            />
          </div>
          <div role="tablist" aria-label="Trạng thái túi Thần Tài" className="flex flex-wrap gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={walletStatusTab === 'active'}
              onClick={() => { setWalletStatusTab('active'); updateWalletQuery(searchQuery, 1) }}
              className={`rounded-full px-5 py-3 text-xs font-medium transition-colors ${walletStatusTab === 'active' ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-card text-muted-foreground hover:text-foreground'}`}
            >
              Đang hoạt động <span className="ml-1 text-xs">{activeWalletCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={walletStatusTab === 'archived'}
              onClick={() => { setWalletStatusTab('archived'); updateWalletQuery(searchQuery, 1) }}
              className={`rounded-full px-5 py-3 text-xs font-medium transition-colors ${walletStatusTab === 'archived' ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-card text-muted-foreground hover:text-foreground'}`}
            >
              Đã lưu trữ <span className="ml-1 text-xs">{archivedWalletCount}</span>
            </button>
          </div>
          {filteredWallets.length === 0 && <p className="rounded-lg border border-border/60 p-4 text-sm text-muted-foreground text-center">{searchQuery.trim() ? `Không tìm thấy túi phù hợp với “${searchQuery}”.` : 'Không có túi Thần Tài nào.'}</p>}
          {visibleWallets.map((wallet) => {
            const account = accounts.find((item) => item.id === wallet.accountId)
            const history = transactions
              .filter((transaction) => transaction.type === 'transfer' && (transaction.accountId === wallet.accountId || transaction.toAccountId === wallet.accountId))
              .sort((a, b) => b.date - a.date)
            const yieldInput: DailyWalletTransaction[] = [...history].sort((a, b) => a.date - b.date || a.createdAt - b.createdAt).map((transaction) => ({
              id: transaction.id,
              date: toVnDate(transaction.date),
              type: transaction.toAccountId === wallet.accountId ? 'deposit' : 'withdrawal',
              amount: transaction.amount,
            }))
            const accruedThrough = wallet.archived && wallet.closedDate
              ? (wallet.endDate && wallet.closedDate > wallet.endDate ? wallet.endDate : wallet.closedDate)
              : (wallet.endDate && wallet.endDate < today ? wallet.endDate : today)
            const result = calculateDailyWalletYield({
              openingBalance: account?.openingBalance || 0,
              annualRatePercent: wallet.annualRatePercent,
              startDate: wallet.startDate,
              endDate: accruedThrough,
              transactions: yieldInput,
            })
            const periodResult = wallet.endDate && accruedThrough < wallet.endDate
              ? calculateDailyWalletYield({
                openingBalance: account?.openingBalance || 0,
                annualRatePercent: wallet.annualRatePercent,
                startDate: wallet.startDate,
                endDate: wallet.endDate,
                transactions: yieldInput,
              })
              : result
            const walletTransactions = transactions.filter(
              (transaction) =>
                transaction.date <= vnDateTimeToTimestamp(today) &&
                (transaction.accountId === wallet.accountId || transaction.toAccountId === wallet.accountId),
            )
            const principal = account
              ? calculateAccountBalance(
                account.openingBalance,
                account.id,
                walletTransactions.filter((transaction) => !isDailyWalletInterestTransaction(transaction)),
              )
              : 0
            const availableBalance = account
              ? calculateAccountBalance(account.openingBalance, account.id, walletTransactions)
              : 0
            const currentPage = Math.min(historyPages[wallet.id] || 1, Math.max(1, Math.ceil(history.length / historyPageSize)))
            const pageHistory = history.slice((currentPage - 1) * historyPageSize, currentPage * historyPageSize)
            const lastInterestEntry = result.dailyInterestEntries?.[result.dailyInterestEntries.length - 1]
            const dailyInterestAmount = lastInterestEntry?.amount || 0
            return (
              <Card key={wallet.id} className="overflow-hidden transition-shadow hover:shadow-md">
                <CardHeader className="min-w-0 pb-3">
                  <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <CardTitle className="truncate text-base">{wallet.name}</CardTitle>
                      <p className="mt-1 text-xs text-muted-foreground">{wallet.annualRatePercent}%/năm · {dateLabel(wallet.startDate)} – {wallet.endDate ? dateLabel(wallet.endDate) : 'Chưa xác định'}{wallet.archived && wallet.closedDate ? ` · lãi tính đến ${dateLabel(accruedThrough)}` : ''} · ví theo dõi: {account?.name || 'không tìm thấy'}</p>
                    </div>
                    <div className="grid min-w-0 grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap sm:justify-end">
                      {/* <span className={`col-span-2 justify-self-start whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium sm:col-span-1 sm:justify-self-auto ${wallet.archived ? 'bg-muted text-muted-foreground' : 'bg-emerald-500/10 text-emerald-600'}`}>{wallet.archived ? 'Đã lưu trữ' : 'Đang hoạt động'}</span> */}
                      <Button type="button" size="sm" className="min-w-0 whitespace-nowrap" variant={selectedWalletId === wallet.id ? 'default' : 'outline'} onClick={() => setSelectedWalletId(wallet.id)}>
                        {selectedWalletId === wallet.id ? 'Đang chọn' : 'Nạp/rút'}
                      </Button>
                      <Button type="button" size="sm" className="min-w-0 whitespace-nowrap hover:bg-transparent hover:text-red-500" variant="ghost" onClick={() => void toggleArchived(wallet)} title={wallet.archived ? 'Kích hoạt lại' : 'Lưu trữ túi'}><Archive className="mr-1 h-4 w-4 shrink-0" />{wallet.archived ? 'Mở lại' : 'Ngừng dùng'}</Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {result.error ? <p role="alert" className="text-sm text-destructive">{result.error}</p> : (
                    <div className="grid gap-3 rounded-xl border border-primary/10 bg-gradient-to-br from-primary/5 to-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-6">
                      <div className="space-y-1"><p className="text-xs text-muted-foreground">Gốc</p><strong className="text-base">{formatCurrency(Math.max(0, principal))}</strong></div>
                      <div className="space-y-1"><p className="text-xs text-muted-foreground">Lãi ước tính mỗi ngày</p><strong className="text-base text-amber-600">{formatCurrency(dailyInterestAmount)}</strong></div>
                      <div className="space-y-1"><p className="text-xs text-muted-foreground">Tổng nạp / rút</p><strong className="text-base">{formatCurrency(result.deposits)} / {formatCurrency(result.withdrawals)}</strong></div>
                      <div className="space-y-1"><p className="text-xs text-muted-foreground">Số dư ước tính hết hôm nay</p><strong className="text-base text-primary">{formatCurrency(result.endingBalance)}</strong></div>
                      <div className="space-y-1"><p className="text-xs text-muted-foreground">Số dư có thể rút</p><strong className="text-base text-primary">{formatCurrency(Math.max(0, availableBalance))}</strong></div>
                      <div className="space-y-1"><p className="text-xs text-muted-foreground">Số dư ước tính cuối kỳ</p><strong className="text-base text-primary">{wallet.endDate ? formatCurrency(periodResult.endingBalance) : 'Chưa xác định'}</strong></div>
                    </div>
                  )}
                  <div>
                    <details className="group">
                    <summary className="mb-2 flex cursor-pointer list-none items-center gap-2 text-sm font-semibold"><ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />Lịch sử nạp/rút ({history.length})</summary>
                    {history.length === 0 ? <p className="rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">Chưa có giao dịch. Hãy chọn mục này ở phần ghi nhận nạp/rút.</p> : (
                      <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                        {pageHistory.map((transaction) => {
                          const isDeposit = transaction.toAccountId === wallet.accountId
                          const otherAccountId = isDeposit ? transaction.accountId : transaction.toAccountId
                          const otherAccount = accounts.find((item) => item.id === otherAccountId)
                          return <li key={transaction.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"><div className="flex min-w-0 items-center gap-2">{isDeposit ? <ArrowDownLeft className="h-4 w-4 shrink-0 text-emerald-500" /> : <ArrowUpRight className="h-4 w-4 shrink-0 text-amber-500" />}<div className="min-w-0"><p className="font-medium">{isDeposit ? 'Nạp từ' : 'Rút về'} {otherAccount?.name || 'ví không xác định'}</p><p className="text-xs text-muted-foreground">{dateLabel(toVnDate(transaction.date))} · {timeLabel(transaction.date)}</p></div></div><strong className={isDeposit ? 'shrink-0 text-emerald-600' : 'shrink-0 text-amber-600'}>{isDeposit ? '+' : '−'}{formatCurrency(transaction.amount)}</strong></li>
                        })}
                      </ul>
                    )}
                    {history.length > historyPageSize && <Pagination currentPage={currentPage} totalPages={Math.ceil(history.length / historyPageSize)} onPageChange={(page) => setHistoryPages((pages) => ({ ...pages, [wallet.id]: page }))} />}
                    </details>
                  </div>
                  <p className="text-xs text-muted-foreground">Tiền lãi chỉ là ước tính theo lãi kép hằng ngày; số dư trong ví Monify phản ánh các lần nạp/rút gốc và không thay thế số liệu thực tế từ MoMo.</p>
                </CardContent>
              </Card>
            )
          })}
          <Pagination
            currentPage={Math.min(walletsPage, walletsTotalPages)}
            totalPages={walletsTotalPages}
            onPageChange={(page) => updateWalletQuery(searchQuery, page)}
            hideOnSinglePage
          />
        </section>
      )}
    </div>
  )
}
