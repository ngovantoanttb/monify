import { auth, database } from '@/lib/firebase/client'
import { ref, get, update, remove, push, runTransaction } from 'firebase/database'
import type { Debt, DebtHistory, DebtHistoryType, Transaction, DebtInterest } from '@shared/types'
import type { DebtFormValues } from '../schemas/debtSchema'
import { withTimeout } from '@/lib/firebase/timeout'
import {
  calculateAccountBalance,
  calculateSettlementAmount,
  getDebtOutstanding,
  allocatePayment,
  isValidVnDate,
  toVnDate,
  vnDateToTimestampNoon,
  type DebtLedgerEvent,
  type DebtPaymentAllocation,
} from '@/lib/finance'

export interface DebtCashflowParams {
  uid: string
  debtId: string
  accountId: string
  amount: number
  mode: 'payment' | 'settle'
  /** Ngày thanh toán YYYY-MM-DD theo giờ Việt Nam. Mặc định hôm nay VN. */
  paymentDate?: string
  note?: string
  idempotencyKey?: string
}

export interface DebtCashflowResult {
  debt: Debt
  history: DebtHistory
  /** ID giao dịch gốc; nếu không có gốc thì ID giao dịch lãi/phạt. */
  transactionId: string
  /** ID giao dịch lãi/phạt đi kèm nếu có. */
  interestTransactionId?: string
  /** paymentId = id history; cả các transaction cùng payment chia sẻ. */
  paymentId: string
  deduplicated: boolean
}

export type CreateDebtInput = DebtFormValues & {
  accountId: string
  idempotencyKey?: string
}

const inFlightCashflowRequests = new Map<string, Promise<DebtCashflowResult>>()
const inFlightCreateRequests = new Map<string, Promise<Debt>>()

const PAYMENT_HISTORY_TYPES = new Set<DebtHistoryType>(['repay', 'collect', 'settle_repay', 'settle_collect'])
const DEBT_INTEREST_CATEGORIES = {
  expense: {
    id: 'cat_sys_debt_interest_expense',
    name: 'Lãi vay',
    type: 'expense',
    icon: 'TrendingDown',
    color: '#EF4444',
  },
  income: {
    id: 'cat_sys_debt_interest_income',
    name: 'Lãi cho vay',
    type: 'income',
    icon: 'TrendingUp',
    color: '#16A34A',
  },
} as const
const DEBT_INTEREST_CATEGORY_IDS: Set<string> = new Set(
  Object.values(DEBT_INTEREST_CATEGORIES).map((category) => category.id)
)

function assertDueDateIsNotBeforeToday(dueDate?: number | null): void {
  if (!dueDate) return
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (dueDate < today.getTime()) throw new Error('Ngày đến hạn không được nhỏ hơn ngày hiện tại')
}

function sanitizeDebtInterest(interest: DebtInterest): DebtInterest {
  return Object.fromEntries(
    Object.entries(interest).filter(([, value]) => value !== undefined)
  ) as DebtInterest
}

function isPaymentHistory(val: Record<string, unknown>): boolean {
  return PAYMENT_HISTORY_TYPES.has(val.type as DebtHistoryType)
}

function paymentDateForHistory(val: Record<string, unknown>): string {
  return typeof val.paymentDate === 'string'
    ? val.paymentDate
    : toVnDate(Number(val.createdAt || 0))
}

function buildDebtLedgerEvents(
  debt: Debt,
  histories: Record<string, Record<string, unknown>>
): DebtLedgerEvent[] {
  const paymentEvents: DebtLedgerEvent[] = []
  for (const [id, h] of Object.entries(histories)) {
    if (!h || !isPaymentHistory(h)) continue
    paymentEvents.push({
      type: 'payment',
      date: paymentDateForHistory(h),
      amount: Number(h.amount || 0),
      id,
    })
  }

  const rateEvents: DebtLedgerEvent[] = []
  for (const [date, change] of Object.entries(debt.interest?.rateHistory ?? {})) {
    rateEvents.push({
      type: 'rate_change',
      date,
      rate: change.rate,
      rateUnit: change.rateUnit,
    })
  }

  // `replayDebtLedger` sắp xếp theo ngày; payment trước rate_change cùng ngày, stable original.
  return [...paymentEvents, ...rateEvents]
}

function latestPaymentDate(events: DebtLedgerEvent[]): string | undefined {
  return events
    .filter((e): e is Extract<DebtLedgerEvent, { type: 'payment' }> => e.type === 'payment')
    .map((e) => e.date)
    .sort()
    .slice(-1)[0]
}

function assertAuthorizedUid(uid: string): void {
  if (!uid) {
    throw new Error('Không xác định được người dùng thực hiện giao dịch')
  }
  if (auth?.currentUser && auth.currentUser.uid !== uid) {
    throw new Error('Bạn không có quyền thao tác trên dữ liệu công nợ của người dùng khác')
  }
}

function mapDebtSnapshot(id: string, val: Record<string, unknown>): Debt {
  return {
    id,
    kind: val.kind as Debt['kind'],
    personName: String(val.personName || ''),
    content: String(val.content || ''),
    principal: Number(val.principal || 0),
    paidAmount: Number(val.paidAmount || 0),
    interestPaid: typeof val.interestPaid === 'number' ? val.interestPaid : undefined,
    penaltyPaid: typeof val.penaltyPaid === 'number' ? val.penaltyPaid : undefined,
    dueDate: typeof val.dueDate === 'number' ? val.dueDate : undefined,
    note: typeof val.note === 'string' ? val.note : '',
    createdAt: Number(val.createdAt || 0),
    updatedAt: Number(val.updatedAt || 0),
    interest: (val.interest as DebtInterest | undefined) ?? undefined,
  }
}

function mapDebtHistorySnapshot(id: string, val: Record<string, unknown>): DebtHistory {
  return {
    id,
    debtId: String(val.debtId || ''),
    transactionId: typeof val.transactionId === 'string' ? val.transactionId : undefined,
    idempotencyKey: typeof val.idempotencyKey === 'string' ? val.idempotencyKey : undefined,
    type: val.type as DebtHistoryType,
    hasCashFlow: Boolean(val.hasCashFlow),
    amount: Number(val.amount || 0),
    accountId: typeof val.accountId === 'string' ? val.accountId : undefined,
    accountName: typeof val.accountName === 'string' ? val.accountName : undefined,
    accountBalanceBefore:
      typeof val.accountBalanceBefore === 'number' ? val.accountBalanceBefore : undefined,
    accountBalanceAfter:
      typeof val.accountBalanceAfter === 'number' ? val.accountBalanceAfter : undefined,
    debtRemainingBefore: Number(val.debtRemainingBefore ?? 0),
    debtRemainingAfter: Number(val.debtRemainingAfter ?? 0),
    createdAt: Number(val.createdAt || 0),
    actorUid: String(val.actorUid || ''),
    note: typeof val.note === 'string' ? val.note : '',
    interestTransactionId: typeof val.interestTransactionId === 'string' ? val.interestTransactionId : undefined,
    paymentDate: typeof val.paymentDate === 'string'
      ? val.paymentDate
      : toVnDate(Number(val.createdAt || 0)),
    principalPaid: typeof val.principalPaid === 'number' ? val.principalPaid : undefined,
    interestPaid: typeof val.interestPaid === 'number' ? val.interestPaid : undefined,
    penaltyPaid: typeof val.penaltyPaid === 'number' ? val.penaltyPaid : undefined,
    principalBefore: typeof val.principalBefore === 'number' ? val.principalBefore : undefined,
    interestDueBefore: typeof val.interestDueBefore === 'number' ? val.interestDueBefore : undefined,
    penaltyDueBefore: typeof val.penaltyDueBefore === 'number' ? val.penaltyDueBefore : undefined,
    principalAfter: typeof val.principalAfter === 'number' ? val.principalAfter : undefined,
    interestDueAfter: typeof val.interestDueAfter === 'number' ? val.interestDueAfter : undefined,
    penaltyDueAfter: typeof val.penaltyDueAfter === 'number' ? val.penaltyDueAfter : undefined,
  }
}

export const debtsService = {
  /**
   * Lấy danh sách công nợ của người dùng
   */
  async getDebts(uid: string): Promise<Debt[]> {
    assertAuthorizedUid(uid)
    const snap = await withTimeout(get(ref(database, `financial/${uid}/debts`)), null, 3000)
    if (!snap || !snap.exists()) return []

    const list: Debt[] = []
    snap.forEach((child) => {
      list.push(mapDebtSnapshot(child.key!, child.val()))
    })

    // Sắp xếp: chưa tất toán trước, theo hạn gần nhất trước
    list.sort((a, b) => {
      const aSettled = a.paidAmount >= a.principal
      const bSettled = b.paidAmount >= b.principal
      if (aSettled !== bSettled) return aSettled ? 1 : -1

      if (a.dueDate && b.dueDate) return a.dueDate - b.dueDate
      if (a.dueDate && !b.dueDate) return -1
      if (!a.dueDate && b.dueDate) return 1
      return b.createdAt - a.createdAt
    })

    return list
  },

  /**
   * Lấy chi tiết một khoản công nợ
   */
  async getDebtById(uid: string, debtId: string): Promise<Debt | null> {
    assertAuthorizedUid(uid)
    if (!debtId) return null

    const snap = await withTimeout(
      get(ref(database, `financial/${uid}/debts/${debtId}`)),
      null,
      3000
    )
    if (!snap || !snap.exists()) return null
    return mapDebtSnapshot(snap.key || debtId, snap.val())
  },

  /**
   * Lấy lịch sử giao dịch công nợ (mới nhất lên đầu)
   */
  async getDebtHistories(uid: string, debtId?: string): Promise<DebtHistory[]> {
    assertAuthorizedUid(uid)
    const snap = await withTimeout(
      get(ref(database, `financial/${uid}/debtHistories`)),
      null,
      3000
    )
    if (!snap || !snap.exists()) return []

    const list: DebtHistory[] = []
    snap.forEach((child) => {
      const val = child.val()
      if (!val || (debtId && val.debtId !== debtId)) return
      list.push(mapDebtHistorySnapshot(child.key!, val))
    })

    list.sort((a, b) => b.createdAt - a.createdAt)
    return list
  },

  /**
   * Nạp debtHistories + rateHistory, chuẩn hóa và trả events sẵn sàng cho debtInterest.ts.
   */
  async getDebtEvents(uid: string, debtId: string): Promise<DebtLedgerEvent[]> {
    assertAuthorizedUid(uid)
    const [debtSnap, historiesSnap] = await Promise.all([
      get(ref(database, `financial/${uid}/debts/${debtId}`)),
      get(ref(database, `financial/${uid}/debtHistories`)),
    ])
    if (!debtSnap.exists()) return []
    const debt = mapDebtSnapshot(debtId, debtSnap.val())
    const histories: Record<string, Record<string, unknown>> = {}
    if (historiesSnap.exists()) {
      historiesSnap.forEach((child) => {
        const val = child.val()
        if (val && val.debtId === debtId) histories[child.key!] = val
      })
    }
    return buildDebtLedgerEvents(debt, histories)
  },

  /**
   * Tạo khoản nợ mới và tự động ghi nhận dòng tiền vào/ra nguồn tiền đã chọn trong cùng transaction nguyên tử:
   * - Tôi vay (borrowed): Cộng tiền vào tài khoản nhận
   * - Tôi cho vay (lent): Trừ tiền từ nguồn tiền (kiểm tra đủ số dư)
   */
  async createDebt(uid: string, values: CreateDebtInput): Promise<Debt> {
    assertAuthorizedUid(uid)
    assertDueDateIsNotBeforeToday(values.dueDate)

    if (!values.accountId) {
      throw new Error('Vui lòng chọn nguồn tiền để ghi nhận dòng tiền cho khoản công nợ')
    }

    const { idempotencyKey } = values
    if (idempotencyKey && inFlightCreateRequests.has(idempotencyKey)) {
      return inFlightCreateRequests.get(idempotencyKey)!
    }

    const run = async (): Promise<Debt> => {
      const statusSnap = await withTimeout(
        get(ref(database, `users/${uid}/status`)),
        null,
        2000
      ).catch(() => null)
      if (statusSnap && statusSnap.exists() && statusSnap.val() === 'locked') {
        throw new Error('Tài khoản của bạn đang bị khóa, không thể tạo khoản công nợ')
      }

      const financialRef = ref(database, `financial/${uid}`)
      const debtId = push(ref(database, `financial/${uid}/debts`)).key!
      const txId = push(ref(database, `financial/${uid}/transactions`)).key!
      const historyId = push(ref(database, `financial/${uid}/debtHistories`)).key!

      let validationError: Error | null = null
      let deduplicatedDebt: Debt | null = null
      let committedDebt: Debt | null = null

      const txResult = await runTransaction(financialRef, (currentData) => {
        validationError = null
        deduplicatedDebt = null
        committedDebt = null

        if (currentData === null) {
          return null
        }

        const historiesObj = (currentData.debtHistories || {}) as Record<
          string,
          Record<string, unknown>
        >
        if (idempotencyKey) {
          const dupEntry = Object.entries(historiesObj).find(
            ([, h]) => h && h.idempotencyKey === idempotencyKey
          )
          if (dupEntry) {
            const [, existingHistoryVal] = dupEntry
            const existingDebtId = String(existingHistoryVal.debtId || '')
            const existingDebtVal = currentData.debts?.[existingDebtId] as
              | Record<string, unknown>
              | undefined
            if (existingDebtVal) {
              deduplicatedDebt = mapDebtSnapshot(existingDebtId, existingDebtVal)
            } else {
              validationError = new Error('Khoản công nợ đã được tạo trước đó')
            }
            return
          }
        }

        const accountVal = currentData.accounts?.[values.accountId] as
          | Record<string, unknown>
          | undefined
        if (!accountVal) {
          validationError = new Error('Không tìm thấy nguồn tiền đã chọn')
          return
        }

        const principal = Math.round(values.principal)
        const paidAmount = Math.round(values.paidAmount || 0)
        if (!Number.isInteger(principal) || principal <= 0) {
          validationError = new Error('Số tiền gốc phải là số nguyên lớn hơn 0')
          return
        }
        if (!Number.isInteger(paidAmount) || paidAmount < 0 || paidAmount > principal) {
          validationError = new Error('Số tiền đã thanh toán trước đó không hợp lệ')
          return
        }
        if (values.interest && values.interest.type !== 'none' && paidAmount > 0) {
          validationError = new Error('Khoản nợ có lãi phải bắt đầu với số tiền đã thanh toán bằng 0')
          return
        }

        const cashFlowAmount = Math.max(0, principal - paidAmount)
        const transactionsObj = (currentData.transactions || {}) as Record<
          string,
          Record<string, unknown>
        >
        const serverTransactions: Transaction[] = Object.entries(transactionsObj)
          .filter(([, v]) => v && typeof v === 'object')
          .map(([id, v]) => ({
            id,
            type: v.type as Transaction['type'],
            amount: Number(v.amount || 0),
            date: Number(v.date || 0),
            accountId: String(v.accountId || ''),
            categoryId: typeof v.categoryId === 'string' ? v.categoryId : undefined,
            toAccountId: typeof v.toAccountId === 'string' ? v.toAccountId : undefined,
            note: typeof v.note === 'string' ? v.note : '',
            createdAt: Number(v.createdAt || 0),
            updatedAt: Number(v.updatedAt || 0),
          }))

        const accountBalanceBefore = calculateAccountBalance(
          Number(accountVal.openingBalance || 0),
          values.accountId,
          serverTransactions
        )

        const isBorrowed = values.kind === 'borrowed'
        if (!isBorrowed && cashFlowAmount > 0 && accountBalanceBefore < cashFlowAmount) {
          validationError = new Error(
            `Số dư nguồn tiền "${String(accountVal.name || '')}" không đủ để cho vay`
          )
          return
        }

        const now = Date.now()
        const cleanPerson = values.personName.trim()
        const cleanContent = values.content.trim()
        const cleanNote = values.note?.trim() || ''

        const newDebtData: Record<string, unknown> = {
          kind: values.kind,
          personName: cleanPerson,
          content: cleanContent,
          principal,
          paidAmount,
          createdAt: now,
          updatedAt: now,
        }
        if (values.dueDate) {
          newDebtData.dueDate = values.dueDate
        }
        if (cleanNote) {
          newDebtData.note = cleanNote
        }
        if (values.interest) {
          newDebtData.interest = sanitizeDebtInterest(values.interest as DebtInterest)
        }

        const nextTransactions = { ...transactionsObj }
        const nextHistories = { ...historiesObj }

        if (cashFlowAmount > 0) {
          const txType = isBorrowed ? 'income' : 'expense'
          const categoriesObj = (currentData.categories || {}) as Record<
            string,
            Record<string, unknown>
          >
          const preferredCatId = isBorrowed ? 'cat_13' : 'cat_8'
          let categoryId = preferredCatId
          if (categoriesObj[preferredCatId]?.type !== txType) {
            const matched = Object.entries(categoriesObj).find(
              ([id, category]) =>
                !DEBT_INTEREST_CATEGORY_IDS.has(id) &&
                category &&
                category.type === txType
            )
            if (matched) {
              categoryId = matched[0]
            }
          }

          const accountBalanceAfter = isBorrowed
            ? accountBalanceBefore + cashFlowAmount
            : accountBalanceBefore - cashFlowAmount

          const txPrefix = isBorrowed
            ? `[Vay tiền] ${cleanPerson}`
            : `[Cho vay] ${cleanPerson}`
          const txNote = cleanNote ? `${txPrefix} - ${cleanNote}` : `${txPrefix} (${cleanContent})`

          nextTransactions[txId] = {
            type: txType,
            amount: cashFlowAmount,
            date: now,
            accountId: values.accountId,
            categoryId,
            note: txNote.slice(0, 500),
            createdAt: now,
            updatedAt: now,
          }

          const historyData: Record<string, unknown> = {
            debtId,
            transactionId: txId,
            type: isBorrowed ? 'initial_borrow' : 'initial_lend',
            hasCashFlow: true,
            amount: cashFlowAmount,
            accountId: values.accountId,
            accountName: accountVal.name,
            accountBalanceBefore,
            accountBalanceAfter,
            debtRemainingBefore: 0,
            debtRemainingAfter: cashFlowAmount,
            createdAt: now,
            actorUid: uid,
          }
          if (idempotencyKey) {
            historyData.idempotencyKey = idempotencyKey
          }
          if (cleanNote) {
            historyData.note = cleanNote.slice(0, 500)
          }
          nextHistories[historyId] = historyData
        }

        committedDebt = {
          id: debtId,
          kind: values.kind,
          personName: cleanPerson,
          content: cleanContent,
          principal,
          paidAmount,
          dueDate: values.dueDate || undefined,
          note: cleanNote,
          createdAt: now,
          updatedAt: now,
          interest: values.interest
            ? sanitizeDebtInterest(values.interest as DebtInterest)
            : undefined,
        }

        return {
          ...currentData,
          transactions: nextTransactions,
          debts: {
            ...(currentData.debts || {}),
            [debtId]: newDebtData,
          },
          debtHistories: nextHistories,
        }
      })

      if (deduplicatedDebt) {
        return deduplicatedDebt
      }
      if (validationError) {
        throw validationError
      }
      if (!txResult.committed || !committedDebt) {
        throw new Error('Không thể tạo khoản công nợ. Vui lòng kiểm tra nguồn tiền và thử lại.')
      }

      return committedDebt
    }

    const promise = run().finally(() => {
      if (idempotencyKey) {
        inFlightCreateRequests.delete(idempotencyKey)
      }
    })

    if (idempotencyKey) {
      inFlightCreateRequests.set(idempotencyKey, promise)
    }

    return promise
  },

  /**
   * Điều chỉnh thông tin khoản nợ (không mặc định phát sinh dòng tiền)
   */
  async updateDebt(uid: string, debtId: string, values: DebtFormValues): Promise<void> {
    assertAuthorizedUid(uid)
    const debtRef = ref(database, `financial/${uid}/debts/${debtId}`)
    const prevSnap = await get(debtRef)
    if (!prevSnap.exists()) {
      throw new Error('Không tìm thấy khoản công nợ để cập nhật')
    }

    const prev = prevSnap.val()
    if (values.dueDate !== (typeof prev.dueDate === 'number' ? prev.dueDate : undefined)) {
      assertDueDateIsNotBeforeToday(values.dueDate)
    }
    const now = Date.now()
    const prevInterest = prev.interest as DebtInterest | undefined
    const isInterestDebt = Boolean(prevInterest && prevInterest.type !== 'none')
    const historiesSnap = await get(ref(database, `financial/${uid}/debtHistories`))
    let hasPaymentHistory = false
    if (historiesSnap.exists()) {
      historiesSnap.forEach((child) => {
        const val = child.val() as Record<string, unknown> | null
        if (val?.debtId === debtId && PAYMENT_HISTORY_TYPES.has(val.type as DebtHistoryType)) {
          hasPaymentHistory = true
        }
      })
    }
    const nextPrincipal = Math.round(values.principal)
    const nextPaid = isInterestDebt
      ? Math.round(prev.paidAmount || 0)
      : Math.round(values.paidAmount || 0)

    const prevRemaining = Math.max(0, Math.round(prev.principal || 0) - Math.round(prev.paidAmount || 0))
    const nextRemaining = Math.max(0, nextPrincipal - nextPaid)

    const nextInterest = values.interest as DebtInterest | undefined
    const nextType = nextInterest?.type ?? 'none'

    if (!isInterestDebt && nextInterest && nextInterest.type !== 'none' && nextPaid > 0) {
      throw new Error('Không thể chuyển khoản đã trả trước đó sang khoản có lãi')
    }

    const updates: Record<string, unknown> = {
      [`debts/${debtId}/kind`]: values.kind,
      [`debts/${debtId}/personName`]: values.personName.trim(),
      [`debts/${debtId}/content`]: values.content.trim(),
      [`debts/${debtId}/principal`]: nextPrincipal,
      [`debts/${debtId}/paidAmount`]: nextPaid,
      [`debts/${debtId}/note`]: values.note?.trim() || '',
      [`debts/${debtId}/updatedAt`]: now,
      [`debts/${debtId}/dueDate`]: values.dueDate ? values.dueDate : null,
      [`debts/${debtId}/interest`]: nextInterest ?? null,
    }

    const hasPayments = isInterestDebt && (Math.round(prev.paidAmount || 0) > 0 || hasPaymentHistory)
    if (hasPayments && prevInterest) {
      if (nextPrincipal !== Math.round(prev.principal || 0)) {
        throw new Error('Không thể sửa số tiền gốc khi khoản nợ đã có thanh toán')
      }
      if (nextType !== prevInterest.type) {
        throw new Error('Không thể đổi loại lãi khi khoản nợ đã có thanh toán')
      }
      if (nextInterest?.startDate !== prevInterest.startDate) {
        throw new Error('Không thể đổi ngày bắt đầu tính lãi khi khoản nợ đã có thanh toán')
      }
      if (nextInterest?.compoundingPeriod !== prevInterest.compoundingPeriod) {
        throw new Error('Không thể đổi chu kỳ ghép lãi khi khoản nợ đã có thanh toán')
      }
      if (nextInterest?.termMonths !== prevInterest.termMonths) {
        throw new Error('Không thể đổi số tháng của khoản lãi phẳng khi khoản nợ đã có thanh toán')
      }
    }

    // Nếu người dùng điều chỉnh số dư công nợ trực tiếp, ghi log điều chỉnh (không phát sinh dòng tiền)
    if (prevRemaining !== nextRemaining) {
      const historyId = push(ref(database, `financial/${uid}/debtHistories`)).key!
      updates[`debtHistories/${historyId}`] = {
        debtId,
        type: 'adjustment',
        hasCashFlow: false,
        amount: Math.abs(nextRemaining - prevRemaining),
        debtRemainingBefore: prevRemaining,
        debtRemainingAfter: nextRemaining,
        createdAt: now,
        actorUid: uid,
        note: 'Điều chỉnh thông tin công nợ (không phát sinh dòng tiền)',
      }
    }
    const previousDueDate = typeof prev.dueDate === 'number' ? prev.dueDate : undefined
    if (previousDueDate !== values.dueDate) {
      const historyId = push(ref(database, `financial/${uid}/debtHistories`)).key!
      updates[`debtHistories/${historyId}`] = {
        debtId,
        type: 'due_date_changed',
        hasCashFlow: false,
        amount: 0,
        debtRemainingBefore: prevRemaining,
        debtRemainingAfter: nextRemaining,
        previousDueDate: previousDueDate ?? null,
        newDueDate: values.dueDate ?? null,
        createdAt: now,
        actorUid: uid,
        note: `Thay đổi ngày đến hạn: ${previousDueDate ? toVnDate(previousDueDate) : 'Không có'} → ${values.dueDate ? toVnDate(values.dueDate) : 'Không có'}`,
      }
    }

    await update(ref(database, `financial/${uid}`), updates)
  },

  /**
   * Thực hiện trả nợ, thu hồi nợ hoặc tất toán công nợ trong cùng một transaction nguyên tử:
   * - Kiểm tra quyền và trạng thái tài khoản người dùng
   * - Kiểm tra số dư nguồn tiền mới nhất từ backend (RTDB)
   * - Chống ghi trùng giao dịch bằng idempotencyKey + in-flight lock
   * - Cập nhật đồng thời: giao dịch dòng tiền (transactions), số dư công nợ (debts), và lịch sử (debtHistories)
   */
  async executeDebtCashflow(params: DebtCashflowParams): Promise<DebtCashflowResult> {
    const { uid, debtId, accountId, amount, mode, paymentDate, note, idempotencyKey } = params
    assertAuthorizedUid(uid)

    if (!accountId) {
      throw new Error('Vui lòng chọn nguồn tiền để thực hiện giao dịch')
    }

    if (idempotencyKey && inFlightCashflowRequests.has(idempotencyKey)) {
      return inFlightCashflowRequests.get(idempotencyKey)!
    }

    const run = async (): Promise<DebtCashflowResult> => {
      // Kiểm tra trạng thái khóa của người dùng nếu có
      const statusSnap = await withTimeout(
        get(ref(database, `users/${uid}/status`)),
        null,
        2000
      ).catch(() => null)
      if (statusSnap && statusSnap.exists() && statusSnap.val() === 'locked') {
        throw new Error('Tài khoản của bạn đang bị khóa, không thể thực hiện giao dịch')
      }

      const financialRef = ref(database, `financial/${uid}`)
      const principalTxId = push(ref(database, `financial/${uid}/transactions`)).key!
      const interestTxId = push(ref(database, `financial/${uid}/transactions`)).key!
      const historyId = push(ref(database, `financial/${uid}/debtHistories`)).key!

      let validationError: Error | null = null
      let deduplicatedResult: DebtCashflowResult | null = null
      let committedResult: DebtCashflowResult | null = null

      const txResult = await runTransaction(financialRef, (currentData) => {
        validationError = null
        deduplicatedResult = null
        committedResult = null

        if (currentData === null) {
          return null
        }

        const historiesObj = (currentData.debtHistories || {}) as Record<
          string,
          Record<string, unknown>
        >
        if (idempotencyKey) {
          const dupEntry = Object.entries(historiesObj).find(
            ([, h]) => h && h.idempotencyKey === idempotencyKey
          )
          if (dupEntry) {
            const [existingHistoryId, existingHistoryVal] = dupEntry
            const existingDebtVal = currentData.debts?.[debtId] as
              | Record<string, unknown>
              | undefined
            if (existingDebtVal) {
              deduplicatedResult = {
                debt: mapDebtSnapshot(debtId, existingDebtVal),
                history: mapDebtHistorySnapshot(existingHistoryId, existingHistoryVal),
                transactionId:
                  typeof existingHistoryVal.transactionId === 'string'
                    ? existingHistoryVal.transactionId
                    : '',
                interestTransactionId:
                  typeof existingHistoryVal.interestTransactionId === 'string'
                    ? existingHistoryVal.interestTransactionId
                    : undefined,
                paymentId: existingHistoryId,
                deduplicated: true,
              }
            } else {
              validationError = new Error('Giao dịch đã được ghi nhận trước đó')
            }
            return
          }
        }

        const debtVal = currentData.debts?.[debtId] as Record<string, unknown> | undefined
        if (!debtVal) {
          validationError = new Error('Không tìm thấy khoản công nợ')
          return
        }

        const debt = mapDebtSnapshot(debtId, debtVal)
        const principal = debt.principal

        const events = buildDebtLedgerEvents(debt, historiesObj)
        const effectivePaymentDate = (paymentDate || toVnDate(Date.now())).trim()
        if (!isValidVnDate(effectivePaymentDate)) {
          validationError = new Error('Ngày thanh toán phải có định dạng YYYY-MM-DD hợp lệ')
          return
        }

        const todayVn = toVnDate(Date.now())
        if (effectivePaymentDate > todayVn) {
          validationError = new Error('Ngày thanh toán không được sau hôm nay theo giờ Việt Nam')
          return
        }

        if (effectivePaymentDate < toVnDate(debt.createdAt)) {
          validationError = new Error('Ngày thanh toán không được trước ngày cho vay')
          return
        }

        const interest = debt.interest
        const isInterestDebt = Boolean(interest && interest.type !== 'none')
        if (isInterestDebt && interest) {
          if (effectivePaymentDate < interest.startDate) {
            validationError = new Error('Ngày thanh toán không được trước ngày bắt đầu tính lãi')
            return
          }
          const latest = latestPaymentDate(events)
          if (latest && effectivePaymentDate < latest) {
            validationError = new Error('Ngày thanh toán không được trước lần thanh toán gần nhất')
            return
          }
        }

        const before = getDebtOutstanding(debt, effectivePaymentDate, events)
        const debtRemainingBefore = before.total

        if (debtRemainingBefore <= 0) {
          validationError = new Error('Khoản công nợ này đã được tất toán hoàn toàn')
          return
        }

        const effectiveAmount =
          mode === 'settle' ? calculateSettlementAmount(debt, effectivePaymentDate, events) : Math.round(amount)
        if (!Number.isInteger(effectiveAmount) || effectiveAmount <= 0) {
          validationError = new Error('Số tiền giao dịch phải là số nguyên lớn hơn 0')
          return
        }

        if (effectiveAmount > debtRemainingBefore) {
          validationError = new Error('Số tiền giao dịch không được vượt quá số dư công nợ còn lại')
          return
        }

        let allocation: DebtPaymentAllocation
        try {
          allocation = allocatePayment(debt, effectiveAmount, effectivePaymentDate, events)
        } catch (err) {
          validationError = err instanceof Error ? err : new Error('Không thể phân bổ thanh toán')
          return
        }

        const accountVal = currentData.accounts?.[accountId] as
          | Record<string, unknown>
          | undefined
        if (!accountVal) {
          validationError = new Error('Không tìm thấy nguồn tiền đã chọn')
          return
        }

        const transactionsObj = (currentData.transactions || {}) as Record<
          string,
          Record<string, unknown>
        >
        const serverTransactions: Transaction[] = Object.entries(transactionsObj)
          .filter(([, v]) => v && typeof v === 'object')
          .map(([id, v]) => ({
            id,
            type: v.type as Transaction['type'],
            amount: Number(v.amount || 0),
            date: Number(v.date || 0),
            accountId: String(v.accountId || ''),
            categoryId: typeof v.categoryId === 'string' ? v.categoryId : undefined,
            toAccountId: typeof v.toAccountId === 'string' ? v.toAccountId : undefined,
            note: typeof v.note === 'string' ? v.note : '',
            createdAt: Number(v.createdAt || 0),
            updatedAt: Number(v.updatedAt || 0),
          }))

        const accountBalanceBefore = calculateAccountBalance(
          Number(accountVal.openingBalance || 0),
          accountId,
          serverTransactions
        )

        const isBorrowed = debtVal.kind === 'borrowed'
        if (isBorrowed && accountBalanceBefore < effectiveAmount) {
          validationError = new Error(
            `Số dư nguồn tiền "${String(accountVal.name || '')}" không đủ để thanh toán`
          )
          return
        }

        const accountBalanceAfter = isBorrowed
          ? accountBalanceBefore - effectiveAmount
          : accountBalanceBefore + effectiveAmount

        if (isBorrowed && accountBalanceAfter < 0) {
          validationError = new Error('Hệ thống không hỗ trợ số dư nguồn tiền âm')
          return
        }

        const txType = isBorrowed ? 'expense' : 'income'
        const categoriesObj = (currentData.categories || {}) as Record<
          string,
          Record<string, unknown>
        >
        const preferredCatId = isBorrowed ? 'cat_8' : 'cat_13'
        let categoryId = preferredCatId
        if (categoriesObj[preferredCatId]?.type !== txType) {
          const matched = Object.entries(categoriesObj).find(
            ([id, category]) =>
              !DEBT_INTEREST_CATEGORY_IDS.has(id) &&
              category &&
              category.type === txType
          )
          if (matched) {
            categoryId = matched[0]
          }
        }
        const interestCategory = isBorrowed
          ? DEBT_INTEREST_CATEGORIES.expense
          : DEBT_INTEREST_CATEGORIES.income
        const interestCategoryId = interestCategory.id

        const principalAfter = before.principal - allocation.principal
        const interestDueAfter = before.interest - allocation.interest
        const penaltyDueAfter = before.penalty - allocation.penalty
        const debtRemainingAfter = Math.max(0, principalAfter + interestDueAfter + penaltyDueAfter)
        const paidAfter = principal - principalAfter

        const historyType: DebtHistoryType =
          mode === 'settle'
            ? isBorrowed
              ? 'settle_repay'
              : 'settle_collect'
            : isBorrowed
              ? 'repay'
              : 'collect'

        const cleanNote = note?.trim() || ''
        const txLabel =
          historyType === 'settle_repay'
            ? `[Tất toán nợ] ${debtVal.personName}`
            : historyType === 'settle_collect'
              ? `[Tất toán thu nợ] ${debtVal.personName}`
              : isBorrowed
                ? `[Trả nợ] ${debtVal.personName}`
                : `[Thu hồi nợ] ${debtVal.personName}`
        const txNote = cleanNote
          ? `${txLabel} - ${cleanNote}`
          : `${txLabel} (${debtVal.content})`

        const principalAmount = allocation.principal
        const interestAmount = allocation.interest + allocation.penalty
        const transactionDate = vnDateToTimestampNoon(effectivePaymentDate)
        const now = Date.now()
        const nextCategories = { ...categoriesObj }
        if (interestAmount > 0) {
          for (const category of Object.values(DEBT_INTEREST_CATEGORIES)) {
            if (!nextCategories[category.id]) {
              nextCategories[category.id] = {
                name: category.name,
                type: category.type,
                icon: category.icon,
                color: category.color,
                isDefault: true,
                createdAt: now,
                updatedAt: now,
              }
            }
          }
        }

        const newTransactions: Record<string, unknown> = {}
        if (principalAmount > 0) {
          newTransactions[principalTxId] = {
            type: txType,
            amount: principalAmount,
            date: transactionDate,
            accountId,
            categoryId,
            note: txNote.slice(0, 500),
            debtId,
            paymentId: historyId,
            kind: 'principal',
            createdAt: now,
            updatedAt: now,
          }
        }
        if (interestAmount > 0) {
          newTransactions[interestTxId] = {
            type: txType,
            amount: interestAmount,
            date: transactionDate,
            accountId,
            categoryId: interestCategoryId,
            note: txNote.slice(0, 500),
            debtId,
            paymentId: historyId,
            kind: 'interest',
            createdAt: now,
            updatedAt: now,
          }
        }

        const legacyTransactionId = principalAmount > 0 ? principalTxId : interestTxId
        const interestTransactionId = interestAmount > 0 ? interestTxId : undefined

        const newHistoryData: Record<string, unknown> = {
          debtId,
          transactionId: legacyTransactionId,
          type: historyType,
          hasCashFlow: true,
          amount: effectiveAmount,
          accountId,
          accountName: accountVal.name,
          accountBalanceBefore,
          accountBalanceAfter,
          debtRemainingBefore,
          debtRemainingAfter,
          createdAt: now,
          actorUid: uid,
          paymentDate: effectivePaymentDate,
          principalPaid: allocation.principal,
          interestPaid: allocation.interest,
          penaltyPaid: allocation.penalty,
          principalBefore: before.principal,
          interestDueBefore: before.interest,
          penaltyDueBefore: before.penalty,
          principalAfter,
          interestDueAfter,
          penaltyDueAfter,
        }

        if (interestAmount > 0) {
          newHistoryData.interestTransactionId = interestTxId
        }
        if (idempotencyKey) {
          newHistoryData.idempotencyKey = idempotencyKey
        }
        if (cleanNote) {
          newHistoryData.note = cleanNote.slice(0, 500)
        }

        const updatedDebtData = {
          ...debtVal,
          paidAmount: paidAfter,
          interestPaid: Math.round(Number(debtVal.interestPaid || 0)) + allocation.interest,
          penaltyPaid: Math.round(Number(debtVal.penaltyPaid || 0)) + allocation.penalty,
          updatedAt: now,
        }

        const nextFinancialData = {
          ...currentData,
          categories: nextCategories,
          transactions: {
            ...transactionsObj,
            ...newTransactions,
          },
          debts: {
            ...(currentData.debts || {}),
            [debtId]: updatedDebtData,
          },
          debtHistories: {
            ...historiesObj,
            [historyId]: newHistoryData,
          },
        }

        committedResult = {
          debt: mapDebtSnapshot(debtId, updatedDebtData),
          history: mapDebtHistorySnapshot(historyId, newHistoryData),
          transactionId: legacyTransactionId,
          interestTransactionId,
          paymentId: historyId,
          deduplicated: false,
        }

        return nextFinancialData
      })

      if (deduplicatedResult) {
        return deduplicatedResult
      }
      if (validationError) {
        throw validationError
      }
      if (!txResult.committed || !committedResult) {
        throw new Error('Giao dịch công nợ không thành công. Dữ liệu đã được giữ nguyên.')
      }

      return committedResult
    }

    const promise = run().finally(() => {
      if (idempotencyKey) {
        inFlightCashflowRequests.delete(idempotencyKey)
      }
    })

    if (idempotencyKey) {
      inFlightCashflowRequests.set(idempotencyKey, promise)
    }

    return promise
  },

  /**
   * Ghi nhận thanh toán/thu hồi hoặc tất toán khoản nợ (yêu cầu chọn nguồn tiền)
   */
  async recordPayment(
    uid: string,
    debtId: string,
    additionalAmount: number,
    options: {
      accountId: string
      /** Ngày thanh toán YYYY-MM-DD; mặc định hôm nay VN. */
      paymentDate?: string
      note?: string
      mode?: 'payment' | 'settle'
      idempotencyKey?: string
    }
  ): Promise<DebtCashflowResult> {
    return debtsService.executeDebtCashflow({
      uid,
      debtId,
      accountId: options.accountId,
      amount: additionalAmount,
      mode: options.mode || 'payment',
      paymentDate: options.paymentDate,
      note: options.note,
      idempotencyKey: options.idempotencyKey,
    })
  },

  /**
   * Xóa khoản nợ (không xóa lịch sử giao dịch đã phát sinh)
   */
  async deleteDebt(uid: string, debtId: string): Promise<void> {
    assertAuthorizedUid(uid)
    const debtRef = ref(database, `financial/${uid}/debts/${debtId}`)
    await remove(debtRef)
  },
}
