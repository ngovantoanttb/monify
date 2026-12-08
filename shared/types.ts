// Shared Types between Client and Server

export type UserRole = 'admin' | 'member'
export type UserStatus = 'active' | 'locked'

export interface UserProfile {
  uid: string
  email: string
  displayName: string
  photoURL?: string | null
  photoURLSource?: 'google' | 'project'
  role: UserRole
  status: UserStatus
  providerId?: string
  createdAt: number
  updatedAt: number
}

export type AccountType = 'cash' | 'bank' | 'ewallet' | 'savings'

export interface Account {
  id: string
  name: string
  type: AccountType
  openingBalance: number
  note?: string
  managedBy?: 'dailyWallet' | 'savingsPlan'
  createdAt: number
  updatedAt: number
}

export type CategoryType = 'income' | 'expense'

export interface Category {
  id: string
  name: string
  type: CategoryType
  icon: string
  color: string
  isDefault: boolean
  createdAt: number
  updatedAt: number
}

export type TransactionType = 'income' | 'expense' | 'transfer'

export type TransactionKind =
  | 'principal'
  | 'interest'
  | 'daily_wallet_interest'
  | 'savings_interest'
  | 'savings_tax'
  | 'savings_fee'

export type DebtTransactionKind = TransactionKind

export interface Transaction {
  id: string
  type: TransactionType
  amount: number
  date: number
  accountId: string
  categoryId?: string
  toAccountId?: string
  note?: string
  debtId?: string
  paymentId?: string
  kind?: TransactionKind
  createdAt: number
  updatedAt: number
}

export interface Budget {
  id: string // `${month}_${categoryId}`
  month: string // yyyy-MM
  categoryId: string
  amount: number
  createdAt: number
  updatedAt: number
}

export interface Goal {
  id: string
  name: string
  targetAmount: number
  savedAmount: number
  deadline?: number
  note?: string
  createdAt: number
  updatedAt: number
}

export type DebtKind = 'borrowed' | 'lent'

export type DebtHistoryType =
  | 'initial_borrow'
  | 'initial_lend'
  | 'repay'
  | 'collect'
  | 'settle_repay'
  | 'settle_collect'
  | 'adjustment'
  | 'due_date_changed'

export type DebtInterestType = 'none' | 'simple' | 'compound' | 'flat' | 'fixed'

/** Cách hoàn trả khoản vay có lãi kép. */
export type DebtRepaymentMethod = 'lump_sum' | 'amortized'

export type DebtRateUnit =
  | 'percent_year'
  | 'percent_month'
  | 'percent_day'
  | 'k_per_million_day'

export type DebtCompoundingPeriod = 'day' | 'month' | 'quarter' | 'year'

export type DebtDayCountBasis = 360 | 365

export type DebtPenaltyRateUnit = 'percent_year' | 'percent_day'

export interface DebtPenalty {
  /** Lãi suất phạt × 10^4 (ví dụ 0,05%/ngày = 500). */
  rate: number
  rateUnit: DebtPenaltyRateUnit
}

export interface DebtRateChange {
  /** Lãi suất × 10^4. */
  rate: number
  rateUnit: DebtRateUnit
}

export interface DebtInterest {
  type: DebtInterestType
  /** Lãi suất × 10^4 (ví dụ 12%/năm = 120000). */
  rate: number
  rateUnit: DebtRateUnit
  dayCountBasis?: DebtDayCountBasis
  compoundingPeriod?: DebtCompoundingPeriod
  /** Cuối kỳ hoặc trả góp đều theo công thức PMT. */
  repaymentMethod?: DebtRepaymentMethod
  termMonths?: number
  fixedAmount?: number
  /** Ngày bắt đầu tính lãi, định dạng YYYY-MM-DD theo giờ Việt Nam. */
  startDate: string
  penalty?: DebtPenalty
  /**
   * Các lần đổi lãi suất, key là effectiveFrom (YYYY-MM-DD).
   * Lãi suất ban đầu nằm ở `rate`; object này chỉ chứa các lần đổi.
   */
  rateHistory?: Record<string, DebtRateChange>
}

export interface Debt {
  id: string
  kind: DebtKind
  personName: string
  content: string
  principal: number
  /** Giá trị gốc đã trả; `paidAmount` chỉ tính gốc, không tính lãi/phạt. */
  paidAmount: number
  interestPaid?: number
  penaltyPaid?: number
  dueDate?: number
  note?: string
  interest?: DebtInterest
  createdAt: number
  updatedAt: number
}

export type SavingsDepositTiming = 'beginning' | 'end'
export type SavingsDayCountBasis = 360 | 365 | 366
export type SavingsInterestPayout = 'reinvest' | 'monthly_cash' | 'maturity_cash'

export interface SavingsPlan {
  id: string
  name: string
  initialDeposit: number
  monthlyDeposit: number
  annualRatePercent: number
  termMonths: number
  depositTiming: SavingsDepositTiming
  startDate: string
  sourceAccountId?: string
  accountId?: string
  dayCountBasis: SavingsDayCountBasis
  interestPayout: SavingsInterestPayout
  taxPercent: number
  feeAmount: number
  createdAt: number
  updatedAt: number
}

export interface DebtHistory {
  id: string
  debtId: string
  transactionId?: string
  /** Giao dịch lãi/phạt đi kèm (nếu payment có trả lãi/phạt). */
  interestTransactionId?: string
  idempotencyKey?: string
  type: DebtHistoryType
  hasCashFlow: boolean
  amount: number
  accountId?: string
  accountName?: string
  accountBalanceBefore?: number
  accountBalanceAfter?: number
  debtRemainingBefore: number
  debtRemainingAfter: number
  /** Ngày thanh toán YYYY-MM-DD theo giờ Việt Nam; history cũ fallback createdAt. */
  paymentDate?: string
  principalPaid?: number
  interestPaid?: number
  penaltyPaid?: number
  principalBefore?: number
  interestDueBefore?: number
  penaltyDueBefore?: number
  principalAfter?: number
  interestDueAfter?: number
  penaltyDueAfter?: number
  previousDueDate?: number
  newDueDate?: number
  createdAt: number
  actorUid: string
  note?: string
}

export interface SystemConfig {
  budgetWarningThreshold: number // 0.5 to 1.0
  updatedAt: number
}

export interface AdminAuditLog {
  id: string
  actorUid: string
  action: string
  targetUid: string
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  createdAt: number
}

export interface JWTPayloadCustom {
  iss: string
  aud: string
  sub: string // uid
  sid: string // session id
  role: UserRole
  iat?: number
  exp?: number
}
