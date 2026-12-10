import { beforeEach, describe, expect, it, vi } from 'vitest'
import { transactionsService } from '@/features/transactions/services/transactions'

interface MockTransaction {
  id: string
  type: 'income' | 'expense' | 'transfer'
  amount: number
  date: number
  accountId: string
  createdAt: number
  updatedAt: number
}

const state = vi.hoisted(() => ({
  rows: [] as MockTransaction[],
  constraints: [] as unknown[],
  queryCount: 0,
}))

vi.mock('@/lib/firebase/client', () => ({ database: {} }))

vi.mock('firebase/database', () => {
  const snapshot = (rows: MockTransaction[]) => ({
    exists: () => rows.length > 0,
    forEach: (callback: (child: { key: string; val: () => MockTransaction }) => void) => {
      rows.forEach((row) => callback({ key: row.id, val: () => row }))
    },
  })

  return {
    ref: vi.fn((_: unknown, path: string) => ({ path })),
    get: vi.fn(async () => snapshot(state.rows)),
    set: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    push: vi.fn(),
    orderByChild: vi.fn((key: string) => ({ type: 'orderByChild', key })),
    startAt: vi.fn((value: number) => ({ type: 'startAt', value })),
    endAt: vi.fn((value: number) => ({ type: 'endAt', value })),
    limitToLast: vi.fn(),
    query: vi.fn((...args: unknown[]) => {
      state.constraints = args.slice(1)
      state.queryCount += 1
      return { ref: args[0], constraints: args.slice(1) }
    }),
  }
})

describe('transactionsService.getAllTransactions', () => {
  beforeEach(() => {
    state.rows = [
      { id: 'before', type: 'expense', amount: 10, date: 99, accountId: 'wallet', createdAt: 1, updatedAt: 1 },
      { id: 'start', type: 'expense', amount: 20, date: 100, accountId: 'wallet', createdAt: 1, updatedAt: 1 },
      { id: 'inside', type: 'income', amount: 30, date: 150, accountId: 'wallet', createdAt: 1, updatedAt: 1 },
      { id: 'end', type: 'expense', amount: 40, date: 200, accountId: 'wallet', createdAt: 1, updatedAt: 1 },
      { id: 'after', type: 'income', amount: 50, date: 201, accountId: 'wallet', createdAt: 1, updatedAt: 1 },
    ]
    state.constraints = []
    state.queryCount = 0
  })

  it('uses the date index and keeps both range boundaries inclusive', async () => {
    const transactions = await transactionsService.getAllTransactions('user_1', 100, 200)

    expect(state.constraints).toEqual([
      { type: 'orderByChild', key: 'date' },
      { type: 'startAt', value: 100 },
      { type: 'endAt', value: 200 },
    ])
    expect(transactions.map((transaction) => transaction.id)).toEqual(['end', 'inside', 'start'])
  })

  it('returns no transactions for a reversed date range without querying the database', async () => {
    const transactions = await transactionsService.getAllTransactions('user_1', 200, 100)

    expect(transactions).toEqual([])
    expect(state.queryCount).toBe(0)
  })
})
