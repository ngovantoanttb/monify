import { auth, database } from '@/lib/firebase/client'
import { get, push, ref, update, serverTimestamp, runTransaction } from 'firebase/database'
import type { Account, SavingsPlan, SavingsDepositTiming, SavingsDayCountBasis, SavingsInterestPayout } from '@shared/types'
import { calculateAccountBalance } from '@/lib/finance'
import { calculateDailyWalletYield, calculateSavingsSchedule, type DailyWalletTransaction } from '@/lib/finance/savings'
import { daysBetweenVnDates, toVnDate } from '@/lib/finance/debtInterest'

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
  sourceAccountId: string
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
    dayCountBasis: value.dayCountBasis === 360 || value.dayCountBasis === 366 ? value.dayCountBasis : 365,
    interestPayout: value.interestPayout === 'monthly_cash' || value.interestPayout === 'maturity_cash' ? value.interestPayout : 'reinvest',
    taxPercent: Number(value.taxPercent || 0),
    feeAmount: Number(value.feeAmount || 0),
    sourceAccountId: typeof value.sourceAccountId === 'string' ? value.sourceAccountId : undefined,
    accountId: typeof value.accountId === 'string' ? value.accountId : undefined,
    createdAt: Number(value.createdAt || 0),
    updatedAt: Number(value.updatedAt || 0),
  }
}

function dateTimestamp(date: string, endOfDay = false): number {
  return new Date(`${date}T${endOfDay ? '23:59:59.999' : '00:00:00'}+07:00`).getTime()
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

      let through = completedThrough
      if (wallet.endDate && wallet.endDate < through) through = wallet.endDate
      if (wallet.archived && wallet.closedDate && wallet.closedDate < through) {
        through = wallet.closedDate
      }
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

  async ensureSavingsPlansUpdated(uid: string, today: string = toVnDate(Date.now())): Promise<string[]> {
    assertAuthorizedUid(uid)
    const plans = await savingsService.getPlans(uid)
    if (plans.length === 0) return []

    const [accountsSnapshot, transactionsSnapshot] = await Promise.all([
      get(ref(database, `financial/${uid}/accounts`)),
      get(ref(database, `financial/${uid}/transactions`)),
    ])
    const accounts = new Map<string, Account>()
    accountsSnapshot.forEach((child) => {
      const value = child.val() as Record<string, unknown>
      accounts.set(child.key!, {
        id: child.key!,
        name: String(value.name || ''),
        type: value.type as Account['type'],
        openingBalance: Number(value.openingBalance || 0),
        note: typeof value.note === 'string' ? value.note : undefined,
        managedBy: value.managedBy === 'dailyWallet' || value.managedBy === 'savingsPlan' ? value.managedBy : undefined,
        createdAt: Number(value.createdAt || 0),
        updatedAt: Number(value.updatedAt || 0),
      })
    })

    const knownTransactions = new Map<string, import('@shared/types').Transaction>()
    transactionsSnapshot.forEach((child) => {
      const value = child.val() as Record<string, unknown>
      knownTransactions.set(child.key!, {
        id: child.key!,
        type: value.type as import('@shared/types').Transaction['type'],
        amount: Number(value.amount || 0),
        date: Number(value.date || 0),
        accountId: String(value.accountId || ''),
        toAccountId: typeof value.toAccountId === 'string' ? value.toAccountId : undefined,
        categoryId: typeof value.categoryId === 'string' ? value.categoryId : undefined,
        note: typeof value.note === 'string' ? value.note : undefined,
        kind: value.kind as import('@shared/types').Transaction['kind'],
        createdAt: Number(value.createdAt || 0),
        updatedAt: Number(value.updatedAt || 0),
      })
    })
    const warnings: string[] = []

    const recordEvent = async (
      id: string,
      event: Omit<import('@shared/types').Transaction, 'id' | 'createdAt' | 'updatedAt'>
    ): Promise<boolean> => {
      if (knownTransactions.has(id)) return true
      if (!Number.isSafeInteger(event.amount) || event.amount <= 0) return true
      if (event.type === 'transfer') {
        const source = accounts.get(event.accountId)
        if (!source) throw new Error('Không tìm thấy ví nguồn của kế hoạch tiết kiệm')
        const sourceBalance = calculateAccountBalance(
          source.openingBalance,
          source.id,
          [...knownTransactions.values()].filter((transaction) => transaction.date <= event.date)
        )
        if (event.amount > sourceBalance) return false
      }

      const now = Date.now()
      const transaction = { ...event, createdAt: now, updatedAt: now }
      const result = await runTransaction(
        ref(database, `financial/${uid}/transactions/${id}`),
        (current) => current ?? transaction
      )
      const saved = result.snapshot.val() as Record<string, unknown> | null
      if (!saved) throw new Error(`Không thể ghi giao dịch tiết kiệm ${id}`)
      knownTransactions.set(id, {
        ...transaction,
        id,
        type: saved.type as import('@shared/types').Transaction['type'],
        amount: Number(saved.amount || 0),
        date: Number(saved.date || 0),
        accountId: String(saved.accountId || ''),
        toAccountId: typeof saved.toAccountId === 'string' ? saved.toAccountId : undefined,
        categoryId: typeof saved.categoryId === 'string' ? saved.categoryId : undefined,
        note: typeof saved.note === 'string' ? saved.note : undefined,
        kind: saved.kind as import('@shared/types').Transaction['kind'],
      })
      return true
    }

    for (const plan of plans) {
      if (!plan.accountId || !plan.sourceAccountId) continue
      const savingsAccount = accounts.get(plan.accountId)
      const sourceAccount = accounts.get(plan.sourceAccountId)
      if (!savingsAccount || !sourceAccount) {
        warnings.push(`Kế hoạch "${plan.name}" chưa liên kết đủ ví nguồn và ví tiết kiệm.`)
        continue
      }

      const rows = calculateSavingsSchedule({
        initialDeposit: plan.initialDeposit,
        monthlyDeposit: plan.monthlyDeposit,
        annualRatePercent: plan.annualRatePercent,
        termMonths: plan.termMonths,
        depositAtBeginningOfMonth: plan.depositTiming === 'beginning',
        startDate: plan.startDate,
        dayCountBasis: plan.dayCountBasis,
        interestPayout: plan.interestPayout,
        taxPercent: plan.taxPercent,
        feeAmount: plan.feeAmount,
      })

      if (plan.startDate <= today && plan.initialDeposit > 0) {
        const funded = await recordEvent(`savingsPlanInitial_${plan.id}`, {
          type: 'transfer',
          amount: Math.round(plan.initialDeposit),
          date: dateTimestamp(plan.startDate),
          accountId: sourceAccount.id,
          toAccountId: savingsAccount.id,
          note: `Gửi ban đầu vào kế hoạch ${plan.name}`,
        })
        if (!funded) warnings.push(`Ví "${sourceAccount.name}" không đủ tiền để gửi ban đầu cho "${plan.name}".`)
        if (!funded) continue
      }

      for (const row of rows) {
        if (row.startDate > today) break
        const scheduledDepositDate = row.startDate
        if (plan.depositTiming === 'beginning' && plan.monthlyDeposit > 0 && scheduledDepositDate <= today) {
          const depositId = `savingsPlanDeposit_${plan.id}_${row.period}`
          const deposited = await recordEvent(depositId, {
            type: 'transfer',
            amount: Math.round(plan.monthlyDeposit),
            date: dateTimestamp(scheduledDepositDate),
            accountId: sourceAccount.id,
            toAccountId: savingsAccount.id,
            note: `Nộp kỳ ${row.period} vào kế hoạch ${plan.name}`,
          })
          if (!deposited) {
            warnings.push(`Ví "${sourceAccount.name}" không đủ tiền để nộp kỳ ${row.period} của "${plan.name}".`)
          }
        }

        if (row.endDate > today) continue
        const startBalance = calculateAccountBalance(
          savingsAccount.openingBalance,
          savingsAccount.id,
          [...knownTransactions.values()].filter((transaction) => transaction.date <= dateTimestamp(row.startDate, true))
        )
        const periodDays = daysBetweenVnDates(row.startDate, row.endDate)
        const interestAmount = Math.max(
          0,
          Math.round(startBalance * plan.annualRatePercent / 100 * periodDays / plan.dayCountBasis)
        )
        const interestId = `savingsPlanInterest_${plan.id}_${row.period}`
        if (plan.interestPayout !== 'maturity_cash' && interestAmount > 0) {
          await recordEvent(interestId, {
            type: 'income',
            amount: interestAmount,
            date: dateTimestamp(row.endDate, true),
            accountId: savingsAccount.id,
            kind: 'savings_interest',
            note: `Lãi kỳ ${row.period} · ${plan.name}`,
          })
        }

        const actualInterest = plan.interestPayout === 'maturity_cash'
          ? interestAmount
          : knownTransactions.get(interestId)?.amount || 0
        if (plan.interestPayout === 'monthly_cash' && actualInterest > 0) {
          const currentSavingsBalance = calculateAccountBalance(
            savingsAccount.openingBalance,
            savingsAccount.id,
            [...knownTransactions.values()]
          )
          const taxAmount = Math.min(
            currentSavingsBalance,
            Math.round(actualInterest * plan.taxPercent / 100)
          )
          await recordEvent(`savingsPlanTax_${plan.id}_${row.period}`, {
            type: 'expense',
            amount: taxAmount,
            date: dateTimestamp(row.endDate, true),
            accountId: savingsAccount.id,
            kind: 'savings_tax',
            note: `Thuế lãi kỳ ${row.period} · ${plan.name}`,
          })
          const netInterest = actualInterest - taxAmount
          const paid = await recordEvent(`savingsPlanPayout_${plan.id}_${row.period}`, {
            type: 'transfer',
            amount: netInterest,
            date: dateTimestamp(row.endDate, true),
            accountId: savingsAccount.id,
            toAccountId: sourceAccount.id,
            note: `Trả lãi kỳ ${row.period} từ ${plan.name}`,
          })
          if (!paid) warnings.push(`Không thể chuyển lãi kỳ ${row.period} của "${plan.name}" về ví nguồn.`)
        }

        if (plan.depositTiming === 'end' && plan.monthlyDeposit > 0) {
          const depositId = `savingsPlanDeposit_${plan.id}_${row.period}`
          const deposited = await recordEvent(depositId, {
            type: 'transfer',
            amount: Math.round(plan.monthlyDeposit),
            date: dateTimestamp(row.endDate, true),
            accountId: sourceAccount.id,
            toAccountId: savingsAccount.id,
            note: `Nộp kỳ ${row.period} vào kế hoạch ${plan.name}`,
          })
          if (!deposited) {
            warnings.push(`Ví "${sourceAccount.name}" không đủ tiền để nộp kỳ ${row.period} của "${plan.name}".`)
          }
        }

        if (row.period === rows.length) {
          if (plan.interestPayout !== 'monthly_cash') {
            const totalInterest = plan.interestPayout === 'maturity_cash'
              ? rows.reduce((sum, period) => {
                const periodBalance = calculateAccountBalance(
                  savingsAccount.openingBalance,
                  savingsAccount.id,
                  [...knownTransactions.values()].filter((transaction) => transaction.date <= dateTimestamp(period.startDate, true))
                )
                const days = daysBetweenVnDates(period.startDate, period.endDate)
                return sum + Math.max(
                  0,
                  Math.round(periodBalance * plan.annualRatePercent / 100 * days / plan.dayCountBasis)
                )
              }, 0)
              : [...knownTransactions.values()]
                .filter((transaction) => transaction.id.startsWith(`savingsPlanInterest_${plan.id}_`))
                .reduce((sum, transaction) => sum + transaction.amount, 0)
            if (plan.interestPayout === 'maturity_cash') {
              await recordEvent(`savingsPlanInterest_${plan.id}_maturity`, {
                type: 'income',
                amount: totalInterest,
                date: dateTimestamp(row.endDate, true),
                accountId: savingsAccount.id,
                kind: 'savings_interest',
                note: `Lãi đáo hạn · ${plan.name}`,
              })
            }
            const currentSavingsBalance = calculateAccountBalance(
              savingsAccount.openingBalance,
              savingsAccount.id,
              [...knownTransactions.values()]
            )
            const taxAmount = Math.min(
              currentSavingsBalance,
              Math.round(totalInterest * plan.taxPercent / 100)
            )
            await recordEvent(`savingsPlanTax_${plan.id}_maturity`, {
              type: 'expense',
              amount: taxAmount,
              date: dateTimestamp(row.endDate, true),
              accountId: savingsAccount.id,
              kind: 'savings_tax',
              note: `Thuế lãi đáo hạn · ${plan.name}`,
            })
          }
          const balanceBeforeFee = calculateAccountBalance(
            savingsAccount.openingBalance,
            savingsAccount.id,
            [...knownTransactions.values()]
          )
          await recordEvent(`savingsPlanFee_${plan.id}`, {
            type: 'expense',
            amount: Math.min(balanceBeforeFee, Math.round(plan.feeAmount)),
            date: dateTimestamp(row.endDate, true),
            accountId: savingsAccount.id,
            kind: 'savings_fee',
            note: `Phí tất toán · ${plan.name}`,
          })
          const maturityBalance = calculateAccountBalance(
            savingsAccount.openingBalance,
            savingsAccount.id,
            [...knownTransactions.values()].filter((transaction) => transaction.date <= dateTimestamp(row.endDate, true))
          )
          const returned = await recordEvent(`savingsPlanMaturity_${plan.id}`, {
            type: 'transfer',
            amount: maturityBalance,
            date: dateTimestamp(row.endDate, true),
            accountId: savingsAccount.id,
            toAccountId: sourceAccount.id,
            note: `Hoàn vốn đáo hạn · ${plan.name}`,
          })
          if (!returned) warnings.push(`Không thể hoàn vốn đáo hạn của "${plan.name}" về ví nguồn.`)
        }
      }
    }
    return warnings
  },

  async syncBeforePageLoad(
    uid: string,
    options: { dailyWalletInterest?: boolean; savingsPlans?: boolean; today?: string } = {}
  ): Promise<{ ok: true; warnings: string[] } | { ok: false; error: unknown; message: string }> {
    assertAuthorizedUid(uid)
    try {
      if (options.dailyWalletInterest) {
        await savingsService.ensureDailyWalletInterestRecorded(uid, options.today)
      }
      const warnings = options.savingsPlans === false
        ? []
        : await savingsService.ensureSavingsPlansUpdated(uid, options.today)
      return { ok: true, warnings }
    } catch (error) {
      return {
        ok: false,
        error,
        message: error instanceof Error ? error.message : String(error),
      }
    }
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
        endDate: String(value.endDate || ''),
        archived: value.archived === true,
        closedDate: typeof value.closedDate === 'string' ? value.closedDate : undefined,
        createdAt: Number(value.createdAt || 0),
        updatedAt: Number(value.updatedAt || 0),
      })
    })
    return wallets.sort((a, b) => b.createdAt - a.createdAt)
  },

  async createDailyWallet(uid: string, input: { name: string; annualRatePercent: number; startDate: string; endDate?: string; initialAmount: number; sourceAccountId: string }): Promise<{ wallet: DailyWallet; account: Account; initialTransactionId: string }> {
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
    const wallet: DailyWallet = { id: walletId, name, accountId, annualRatePercent: input.annualRatePercent, startDate: input.startDate, endDate: input.endDate || '', createdAt: now, updatedAt: now }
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
      [`dailyWallets/${walletId}`]: { name, accountId, annualRatePercent: input.annualRatePercent, startDate: input.startDate, ...(input.endDate ? { endDate: input.endDate } : {}), createdAt: now, updatedAt: now },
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
    if (!input.sourceAccountId) throw new Error('Vui lòng chọn ví nguồn')
    if (input.startDate < toVnDate(Date.now())) {
      throw new Error('Ngày bắt đầu gửi không thể ở quá khứ khi kế hoạch sẽ tự trừ tiền từ ví nguồn.')
    }
    const accountsSnapshot = await get(ref(database, `financial/${uid}/accounts`))
    const source = accountsSnapshot.child(input.sourceAccountId).val() as Record<string, unknown> | null
    if (!source) throw new Error('Không tìm thấy ví nguồn')
    if (source.managedBy) throw new Error('Hãy chọn ví cá nhân làm ví nguồn')
    const planRef = push(ref(database, `financial/${uid}/savingsPlans`))
    const accountRef = push(ref(database, `financial/${uid}/accounts`))
    const planId = planRef.key!
    const accountId = accountRef.key!
    const now = Date.now()
    const name = input.name.trim()
    const account: Account = {
      id: accountId,
      name: `${name} · Tiết kiệm`.slice(0, 60),
      type: 'savings',
      openingBalance: 0,
      note: 'Ví được quản lý bởi kế hoạch gửi tiết kiệm',
      managedBy: 'savingsPlan',
      createdAt: now,
      updatedAt: now,
    }
    const data = {
      name,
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
      sourceAccountId: input.sourceAccountId,
      accountId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
    await update(ref(database, `financial/${uid}`), {
      [`savingsPlans/${planId}`]: data,
      [`accounts/${accountId}`]: {
        name: account.name,
        type: account.type,
        openingBalance: 0,
        note: account.note,
        managedBy: account.managedBy,
        createdAt: now,
        updatedAt: now,
      },
    })
    return {
      id: planId,
      ...data,
      createdAt: now,
      updatedAt: now,
    }
  },

  async deletePlan(uid: string, planId: string): Promise<void> {
    assertAuthorizedUid(uid)
    const [planSnapshot, accountsSnapshot, transactionsSnapshot] = await Promise.all([
      get(ref(database, `financial/${uid}/savingsPlans/${planId}`)),
      get(ref(database, `financial/${uid}/accounts`)),
      get(ref(database, `financial/${uid}/transactions`)),
    ])
    if (!planSnapshot.exists()) return

    const plan = mapPlan(planId, planSnapshot.val() as Record<string, unknown>)
    if (plan.accountId) {
      const accountValue = accountsSnapshot.child(plan.accountId).val() as Record<string, unknown> | null
      if (accountValue) {
        const account: Account = {
          id: plan.accountId,
          name: String(accountValue.name || ''),
          type: accountValue.type as Account['type'],
          openingBalance: Number(accountValue.openingBalance || 0),
          createdAt: Number(accountValue.createdAt || 0),
          updatedAt: Number(accountValue.updatedAt || 0),
        }
        const transactions: import('@shared/types').Transaction[] = []
        transactionsSnapshot.forEach((child) => {
          const value = child.val() as Record<string, unknown>
          transactions.push({
            id: child.key!,
            type: value.type as import('@shared/types').Transaction['type'],
            amount: Number(value.amount || 0),
            date: Number(value.date || 0),
            accountId: String(value.accountId || ''),
            toAccountId: typeof value.toAccountId === 'string' ? value.toAccountId : undefined,
            createdAt: Number(value.createdAt || 0),
            updatedAt: Number(value.updatedAt || 0),
            kind: value.kind as import('@shared/types').Transaction['kind'],
          })
        })
        const balance = calculateAccountBalance(account.openingBalance, account.id, transactions)
        if (balance !== 0) {
          throw new Error(`Chưa thể xóa kế hoạch còn số dư ${new Intl.NumberFormat('vi-VN').format(balance)} ₫. Hãy đợi đáo hạn để tiền được chuyển về ví nguồn.`)
        }
      }
    }

    const removals: Record<string, null> = { [`savingsPlans/${planId}`]: null }
    if (plan.accountId) removals[`accounts/${plan.accountId}`] = null
    await update(ref(database, `financial/${uid}`), removals)
  },
}
