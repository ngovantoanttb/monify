import { beforeEach, describe, expect, it, vi } from 'vitest'
import { calculateAccountBalance } from '@/lib/finance'
import { savingsService } from '@/features/savings/services/savings'
import type { Transaction } from '@shared/types'

const state = vi.hoisted(() => ({
  database: {} as Record<string, unknown>,
  failTransactionWrites: false,
}))

vi.mock('@/lib/firebase/client', () => ({
  auth: { currentUser: { uid: 'user_1' } },
  database: {},
}))

vi.mock('firebase/database', () => {
  const getAtPath = (path: string): unknown => path.split('/').filter(Boolean).reduce<unknown>((value, key) => {
    if (!value || typeof value !== 'object') return undefined
    return (value as Record<string, unknown>)[key]
  }, state.database)

  const setAtPath = (path: string, value: unknown) => {
    const parts = path.split('/').filter(Boolean)
    const key = parts.pop()
    if (!key) return
    let parent = state.database
    for (const part of parts) {
      const next = parent[part]
      if (!next || typeof next !== 'object') parent[part] = {}
      parent = parent[part] as Record<string, unknown>
    }
    parent[key] = value
  }

  type MockSnapshot = {
    key: string | null
    val: () => unknown
    exists: () => boolean
    child: (childKey: string) => MockSnapshot
    forEach: (callback: (child: MockSnapshot) => void) => void
  }

  const snapshot = (value: unknown, key: string | null): MockSnapshot => ({
    key,
    val: () => value,
    exists: () => value !== undefined && value !== null,
    child: (childKey: string) => snapshot(
      value && typeof value === 'object' ? (value as Record<string, unknown>)[childKey] : undefined,
      childKey
    ),
    forEach: (callback: (child: ReturnType<typeof snapshot>) => void) => {
      if (!value || typeof value !== 'object') return
      Object.entries(value).forEach(([childKey, childValue]) => callback(snapshot(childValue, childKey)))
    },
  })

  return {
    ref: (_database: unknown, path: string) => ({ path, key: path.split('/').filter(Boolean).slice(-1)[0] || null }),
    get: async (reference: { path: string; key: string | null }) => snapshot(getAtPath(reference.path), reference.key),
    push: (reference: { path: string }) => ({ path: `${reference.path}/generated`, key: 'generated' }),
    update: async (reference: { path: string }, values: Record<string, unknown>) => {
      Object.entries(values).forEach(([path, value]) => setAtPath(`${reference.path}/${path}`, value))
    },
    remove: async (reference: { path: string }) => setAtPath(reference.path, undefined),
    serverTimestamp: () => Date.now(),
    runTransaction: async (reference: { path: string; key: string | null }, updater: (current: unknown) => unknown) => {
      if (state.failTransactionWrites) throw new Error('PERMISSION_DENIED')
      const value = updater(getAtPath(reference.path))
      if (value !== undefined) setAtPath(reference.path, value)
      return { committed: true, snapshot: snapshot(getAtPath(reference.path), reference.key) }
    },
  }
})

describe('savings plan account synchronization', () => {
  beforeEach(() => {
    state.failTransactionWrites = false
    state.database = {
      financial: {
        user_1: {
          savingsPlans: {
            plan_1: {
              name: 'Quỹ dự phòng',
              initialDeposit: 1_000_000,
              monthlyDeposit: 0,
              annualRatePercent: 12,
              termMonths: 2,
              depositTiming: 'end',
              startDate: '2026-01-01',
              sourceAccountId: 'source',
              accountId: 'savings',
              dayCountBasis: 365,
              interestPayout: 'reinvest',
              taxPercent: 0,
              feeAmount: 0,
              createdAt: 1,
              updatedAt: 1,
            },
          },
          accounts: {
            source: { name: 'Ngân hàng', type: 'bank', openingBalance: 10_000_000, createdAt: 1, updatedAt: 1 },
            savings: { name: 'Quỹ dự phòng · Tiết kiệm', type: 'savings', openingBalance: 0, managedBy: 'savingsPlan', createdAt: 1, updatedAt: 1 },
          },
          transactions: {},
        },
      },
    }
  })

  it('records interest and returns the maturity balance exactly once', async () => {
    await savingsService.ensureSavingsPlansUpdated('user_1', '2026-03-01')
    const transactions = Object.entries(
      ((state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>).transactions as Record<string, Record<string, unknown>>
    ).map(([id, value]) => ({ id, ...value })) as Transaction[]

    const savingsBalance = calculateAccountBalance(0, 'savings', transactions)
    const sourceBalance = calculateAccountBalance(10_000_000, 'source', transactions)
    const totalInterest = transactions
      .filter((transaction) => transaction.kind === 'savings_interest')
      .reduce((sum, transaction) => sum + transaction.amount, 0)

    expect(savingsBalance).toBe(0)
    expect(totalInterest).toBeGreaterThan(0)
    expect(sourceBalance).toBe(10_000_000 + totalInterest)

    const transactionCount = transactions.length
    await savingsService.ensureSavingsPlansUpdated('user_1', '2026-03-01')
    const savedTransactions = (
      ((state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>).transactions as Record<string, unknown>
    )
    expect(Object.keys(savedTransactions)).toHaveLength(transactionCount)
  })

  it('does not make the savings account negative when the source cannot fund the initial deposit', async () => {
    const userData = (state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>
    const accounts = userData.accounts as Record<string, Record<string, unknown>>
    accounts.source!.openingBalance = 500_000

    const warnings = await savingsService.ensureSavingsPlansUpdated('user_1', '2026-01-01')
    const transactions = (userData.transactions || {}) as Record<string, unknown>

    expect(warnings).toHaveLength(1)
    expect(Object.keys(transactions)).toHaveLength(0)
  })

  it('does not store the transaction id as an extra database field', async () => {
    await savingsService.ensureSavingsPlansUpdated('user_1', '2026-01-01')
    const userData = (state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>
    const transactions = Object.values(userData.transactions as Record<string, Record<string, unknown>>)

    expect(transactions.length).toBeGreaterThan(0)
    expect(transactions.every((transaction) => !('id' in transaction))).toBe(true)
  })

  it('places a scheduled savings deposit at the start of its date for chronological ordering', async () => {
    await savingsService.ensureSavingsPlansUpdated('user_1', '2026-01-01')
    const userData = (state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>
    const transactions = userData.transactions as Record<string, Record<string, unknown>>
    const initialDeposit = transactions.savingsPlanInitial_plan_1

    expect(initialDeposit?.date).toBe(Date.parse('2025-12-31T17:00:00.000Z'))
  })

  it('does not use source funds received after the scheduled deposit date', async () => {
    const userData = (state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>
    const accounts = userData.accounts as Record<string, Record<string, unknown>>
    accounts.source!.openingBalance = 0
    userData.transactions = {
      later_income: {
        type: 'income',
        amount: 2_000_000,
        date: new Date('2026-01-02T12:00:00+07:00').getTime(),
        accountId: 'source',
      },
    }

    const warnings = await savingsService.ensureSavingsPlansUpdated('user_1', '2026-01-02')
    const transactions = userData.transactions as Record<string, unknown>

    expect(warnings).toHaveLength(1)
    expect(Object.keys(transactions)).toEqual(['later_income'])
  })

  it('returns scheduled-sync failures for callers to surface without throwing', async () => {
    state.failTransactionWrites = true

    const result = await savingsService.syncBeforePageLoad('user_1', { dailyWalletInterest: false })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toBe('PERMISSION_DENIED')
  })

  it.each(['monthly_cash', 'maturity_cash'] as const)('pays %s interest on its configured schedule', async (interestPayout) => {
    const userData = (state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>
    const plan = (userData.savingsPlans as Record<string, Record<string, unknown>>).plan_1!
    plan.interestPayout = interestPayout

    await savingsService.ensureSavingsPlansUpdated('user_1', '2026-03-01')
    const transactions = Object.entries(userData.transactions as Record<string, Record<string, unknown>>)
      .map(([id, value]) => ({ id, ...value })) as Transaction[]
    const interestTransactions = transactions.filter((transaction) => transaction.kind === 'savings_interest')
    const payoutTransactions = transactions.filter((transaction) => transaction.id.startsWith('savingsPlanPayout_'))

    expect(interestTransactions.length).toBe(interestPayout === 'monthly_cash' ? 2 : 1)
    expect(payoutTransactions.length).toBe(interestPayout === 'monthly_cash' ? 2 : 0)
    expect(calculateAccountBalance(0, 'savings', transactions)).toBe(0)
  })

  it('records interest through yesterday for an open-ended wallet with a past start date', async () => {
    const userData = (state.database.financial as Record<string, unknown>).user_1 as Record<string, unknown>
    userData.dailyWallets = {
      wallet_1: {
        name: 'Túi Thần Tài',
        accountId: 'wallet_account',
        annualRatePercent: 36.5,
        startDate: '2026-01-01',
        endDate: '',
        createdAt: 1,
        updatedAt: 1,
      },
    }
    userData.accounts = {
      wallet_account: {
        name: 'Túi Thần Tài',
        type: 'savings',
        openingBalance: 0,
        managedBy: 'dailyWallet',
      },
    }
    userData.transactions = {
      initial_deposit: {
        type: 'transfer',
        amount: 1_000_000,
        date: new Date('2026-01-01T10:00:00+07:00').getTime(),
        accountId: 'source',
        toAccountId: 'wallet_account',
      },
    }

    await savingsService.ensureDailyWalletInterestRecorded('user_1', '2026-01-04')

    const transactions = Object.entries(userData.transactions as Record<string, Record<string, unknown>>)
      .map(([id, value]) => ({ id, ...value })) as Transaction[]
    const interestTransactions = transactions.filter((transaction) => transaction.kind === 'daily_wallet_interest')

    expect(interestTransactions.map((transaction) => transaction.id).sort()).toEqual([
      'dailyWalletInterest_wallet_1_2026-01-01',
      'dailyWalletInterest_wallet_1_2026-01-02',
      'dailyWalletInterest_wallet_1_2026-01-03',
    ])
    expect(calculateAccountBalance(0, 'wallet_account', transactions)).toBe(1_003_003)
  })
})
