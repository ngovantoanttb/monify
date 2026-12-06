import { auth, database } from '@/lib/firebase/client'
import { get, push, ref, remove, set, update, serverTimestamp, runTransaction } from 'firebase/database'
import type { Account, SavingsPlan, SavingsDepositTiming, SavingsDayCountBasis, SavingsInterestPayout } from '@shared/types'
import { calculateAccountBalance } from '@/lib/finance'
import { calculateDailyWalletYield, type DailyWalletTransaction } from '@/lib/finance/savings'
import { toVnDate } from '@/lib/finance/debtInterest'

export interface DailyWallet {
  id: string
  name: string
  accountId: string
  annualRatePercent: number
  startDate: string
  endDate: string
  archived?: boolean
  closedDate?: string
  createdAt: number
  updatedAt: number
}

export interface SavingsPlanInput {
  name: string
  initialDeposit: number
  monthlyDeposit: number
  annualRatePercent: number
  termMonths: number
  depositTiming: SavingsDepositTiming
  startDate: string
  dayCountBasis: SavingsDayCountBasis
  interestPayout: SavingsInterestPayout
  taxPercent: number
  feeAmount: number
}

function assertAuthorizedUid(uid: string): void {
  if (!uid) throw new Error('Không xác định được người dùng')
  if (auth.currentUser && auth.currentUser.uid !== uid) {
    throw new Error('Bạn không có quyền thao tác dữ liệu của người dùng khác')
  }
}

function mapPlan(id: string, value: Record<string, unknown>): SavingsPlan {
  return {
    id,
    name: String(value.name || ''),
    initialDeposit: Number(value.initialDeposit || 0),
    monthlyDeposit: Number(value.monthlyDeposit || 0),
    annualRatePercent: Number(value.annualRatePercent || 0),
    termMonths: Number(value.termMonths || 0),
    depositTiming: value.depositTiming === 'beginning' ? 'beginning' : 'end',
    startDate: String(value.startDate || ''),
    dayCountBasis: value.dayCountBasis === 360 ? 360 : 365,
    interestPayout: value.interestPayout === 'monthly_cash' || value.interestPayout === 'maturity_cash' ? value.interestPayout : 'reinvest',
    taxPercent: Number(value.taxPercent || 0),
    feeAmount: Number(value.feeAmount || 0),
    createdAt: Number(value.createdAt || 0),
    updatedAt: Number(value.updatedAt || 0),
  }
}

export const savingsService = {
  /** Persist completed-day interest before balances are read by report or wallet pages. */
  async ensureDailyWalletInterestRecorded(uid: string, today: string = toVnDate(Date.now())): Promise<void> {
    assertAuthorizedUid(uid)
    const wallets = await savingsService.getDailyWallets(uid)
    if (wallets.length === 0) return

    const transactionsSnapshot = await get(ref(database, `financial/${uid}/transactions`))
    const yesterday = new Date(`${today}T00:00:00+07:00`)
    yesterday.setDate(yesterday.getDate() - 1)
    const completedThrough = toVnDate(yesterday.getTime())

    for (const wallet of wallets) {
      const flows: DailyWalletTransaction[] = []
      const existingInterestIds = new Set<string>()
      transactionsSnapshot.forEach((child) => {
        const value = child.val() as Record<string, unknown> | null
        if (child.key?.startsWith(`dailyWalletInterest_${wallet.id}_`)) {
          existingInterestIds.add(child.key)
        }
        if (!value || value.type !== 'transfer') return
        const accountId = String(value.accountId || '')
        const toAccountId = typeof value.toAccountId === 'string' ? value.toAccountId : ''
        if (accountId !== wallet.accountId && toAccountId !== wallet.accountId) return
        flows.push({
          id: child.key!,
          date: toVnDate(Number(value.date || 0)),
          type: toAccountId === wallet.accountId ? 'deposit' : 'withdrawal',
          amount: Number(value.amount || 0),
        })
      })

      const through = wallet.archived && wallet.closedDate && wallet.closedDate < completedThrough
        ? wallet.closedDate
        : wallet.endDate < completedThrough ? wallet.endDate : completedThrough
      if (through < wallet.startDate) continue

      const accrued = calculateDailyWalletYield({
        openingBalance: 0,
        annualRatePercent: wallet.annualRatePercent,
        startDate: wallet.startDate,
        endDate: through,
        transactions: flows,
      })
      if (accrued.error) {
        throw new Error(`Không thể tính lãi cho túi "${wallet.name}": ${accrued.error}`)
      }
      for (const entry of accrued.dailyInterestEntries || []) {
        const transactionId = `dailyWalletInterest_${wallet.id}_${entry.date}`
        if (existingInterestIds.has(transactionId)) continue
        try {
          await savingsService.recordDailyWalletInterest(uid, wallet.id, wallet.accountId, entry.date, entry.amount)
          existingInterestIds.add(transactionId)
        } catch (error) {
          const message = error instanceof Error ? error.message : ''
          throw new Error(
            message
              ? `Không thể ghi nhận lãi cho túi "${wallet.name}" ngày ${entry.date}: ${message}`
              : `Không thể ghi nhận lãi cho túi "${wallet.name}" ngày ${entry.date}.`
          )
        }
      }
    }
  },

  async recordDailyWalletInterest(uid: string, walletId: string, accountId: string, date: string, amount: number): Promise<void> {
    assertAuthorizedUid(uid)
    if (!Number.isSafeInteger(amount) || amount <= 0) return
    const [year = 1970, month = 1, day = 1] = date.split('-').map(Number)
    const txDate = new Date(Date.UTC(year, month - 1, day, 17)).getTime()
    const id = `dailyWalletInterest_${walletId}_${date}`
    const txRef = ref(database, `financial/${uid}/transactions/${id}`)
    await runTransaction(txRef, (current) => current ?? {
      type: 'income', amount, date: txDate, accountId, kind: 'daily_wallet_interest',
      note: `Lãi Túi Thần Tài · ${date}`, createdAt: Date.now(), updatedAt: Date.now(),
    })
  },
  async getDailyWallets(uid: string): Promise<DailyWallet[]> {
    assertAuthorizedUid(uid)
    const snapshot = await get(ref(database, `financial/${uid}/dailyWallets`))
    if (!snapshot.exists()) return []
    const wallets: DailyWallet[] = []
    snapshot.forEach((child) => {
      const value = child.val() as Record<string, unknown>
      wallets.push({
        id: child.key!,
        name: String(value.name || ''),
        accountId: String(value.accountId || ''),
        annualRatePercent: Number(value.annualRatePercent ?? 4),
        startDate: String(value.startDate || ''),
        endDate: String(value.endDate || value.startDate || ''),
        archived: value.archived === true,
        closedDate: typeof value.closedDate === 'string' ? value.closedDate : undefined,
        createdAt: Number(value.createdAt || 0),
        updatedAt: Number(value.updatedAt || 0),
      })
    })
    return wallets.sort((a, b) => b.createdAt - a.createdAt)
  },

  async createDailyWallet(uid: string, input: { name: string; annualRatePercent: number; startDate: string; endDate: string; initialAmount: number; sourceAccountId: string }): Promise<{ wallet: DailyWallet; account: Account; initialTransactionId: string }> {
    assertAuthorizedUid(uid)
    const [accountsSnapshot, transactionsSnapshot] = await Promise.all([
      get(ref(database, `financial/${uid}/accounts`)),
      get(ref(database, `financial/${uid}/transactions`)),
    ])
    const source = accountsSnapshot.child(input.sourceAccountId).val() as Record<string, unknown> | null
    if (!source) throw new Error('Không tìm thấy ví nguồn')
    const currentTransactions: import('@shared/types').Transaction[] = []
    transactionsSnapshot.forEach((child) => {
      const value = child.val()
      currentTransactions.push({ id: child.key!, type: value.type, amount: Number(value.amount || 0), date: Number(value.date || 0), accountId: String(value.accountId || ''), toAccountId: value.toAccountId, categoryId: value.categoryId, createdAt: Number(value.createdAt || 0), updatedAt: Number(value.updatedAt || 0), kind: value.kind })
    })
    const sourceBalance = calculateAccountBalance(Number(source.openingBalance || 0), input.sourceAccountId, currentTransactions)
    if (input.initialAmount > sourceBalance) throw new Error(`Số dư ví nguồn chỉ còn ${new Intl.NumberFormat('vi-VN').format(Math.max(0, sourceBalance))} ₫`)
    const walletRef = push(ref(database, `financial/${uid}/dailyWallets`))
    const accountRef = push(ref(database, `financial/${uid}/accounts`))
    const transactionRef = push(ref(database, `financial/${uid}/transactions`))
    const walletId = walletRef.key!
    const accountId = accountRef.key!
    const now = Date.now()
    const name = input.name.trim()
    const wallet: DailyWallet = { id: walletId, name, accountId, annualRatePercent: input.annualRatePercent, startDate: input.startDate, endDate: input.endDate, createdAt: now, updatedAt: now }
    const account: Account = {
      id: accountId,
      name: `${name} · Túi Thần Tài`.slice(0, 60),
      type: 'savings',
      openingBalance: 0,
      note: 'Ví được quản lý bởi tính năng Túi Thần Tài',
      managedBy: 'dailyWallet',
      createdAt: now,
      updatedAt: now,
    }
    await update(ref(database, `financial/${uid}`), {
      [`dailyWallets/${walletId}`]: { name, accountId, annualRatePercent: input.annualRatePercent, startDate: input.startDate, endDate: input.endDate, createdAt: now, updatedAt: now },
      [`accounts/${accountId}`]: { name: account.name, type: account.type, openingBalance: 0, note: account.note, managedBy: 'dailyWallet', createdAt: now, updatedAt: now },
      [`transactions/${transactionRef.key}`]: { type: 'transfer', amount: Math.round(input.initialAmount), date: new Date(`${input.startDate}T${new Date(now).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}:00+07:00`).getTime(), accountId: input.sourceAccountId, toAccountId: accountId, note: `Nạp ban đầu vào ${name} · Túi Thần Tài`, createdAt: now, updatedAt: now },
    })
    return { wallet, account, initialTransactionId: transactionRef.key! }
  },

  async setDailyWalletArchived(uid: string, walletId: string, archived: boolean, closedDate?: string): Promise<void> {
    assertAuthorizedUid(uid)
    await update(ref(database, `financial/${uid}/dailyWallets/${walletId}`), { archived, closedDate: archived ? closedDate : null, updatedAt: Date.now() })
  },

  async getPlans(uid: string): Promise<SavingsPlan[]> {
    assertAuthorizedUid(uid)
    const snapshot = await get(ref(database, `financial/${uid}/savingsPlans`))
    if (!snapshot.exists()) return []
    const plans: SavingsPlan[] = []
    snapshot.forEach((child) => {
      plans.push(mapPlan(child.key!, child.val()))
    })
    return plans.sort((a, b) => b.updatedAt - a.updatedAt)
  },

  async createPlan(uid: string, input: SavingsPlanInput): Promise<SavingsPlan> {
    assertAuthorizedUid(uid)
    const planRef = push(ref(database, `financial/${uid}/savingsPlans`))
    const now = Date.now()
    const data = {
      name: input.name.trim(),
      initialDeposit: Math.round(input.initialDeposit),
      monthlyDeposit: Math.round(input.monthlyDeposit),
      annualRatePercent: input.annualRatePercent,
      termMonths: Math.floor(input.termMonths),
      depositTiming: input.depositTiming,
      startDate: input.startDate,
      dayCountBasis: input.dayCountBasis,
      interestPayout: input.interestPayout,
      taxPercent: input.taxPercent,
      feeAmount: Math.round(input.feeAmount),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
    await set(planRef, data)
    return { id: planRef.key!, ...data, createdAt: now, updatedAt: now }
  },

  async deletePlan(uid: string, planId: string): Promise<void> {
    assertAuthorizedUid(uid)
    await remove(ref(database, `financial/${uid}/savingsPlans/${planId}`))
  },
}
