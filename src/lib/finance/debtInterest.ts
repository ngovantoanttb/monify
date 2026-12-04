import type { Debt, DebtInterest, DebtRateUnit } from '@shared/types'

/**
 * Module tính lãi công nợ duy nhất của ứng dụng.
 *
 * Quy ước:
 * - Tiền là số nguyên VND; mọi phép tính trung gian dùng BigInt phân số.
 * - Ngày nghiệp vụ là chuỗi YYYY-MM-DD theo giờ Việt Nam (UTC+7).
 * - days(a, b) = b - a (tính ngày đầu, không tính ngày cuối).
 * - EDATE luôn neo vào ngày bắt đầu đoạn và kẹp về ngày cuối tháng.
 * - Mỗi đoạn chỉ làm tròn half-up đúng một lần.
 */

const MS_PER_DAY = 86_400_000
const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const ONE_MILLION = 1_000_000
const MAX_MONEY_VND = 1_000_000_000_000
const MAX_ANNUAL_RATE_PERCENT = 1000
const MAX_RANGE_MONTHS = 600
const MAX_COMPOUND_PERIODS = 1000

export type DebtLedgerEvent =
  | {
      type: 'payment'
      /** Ngày thanh toán YYYY-MM-DD theo giờ Việt Nam. */
      date: string
      /** Tổng số tiền thanh toán (gốc + lãi + phạt). */
      amount: number
      id?: string
    }
  | {
      type: 'rate_change'
      /** Ngày lãi suất mới có hiệu lực YYYY-MM-DD. */
      date: string
      rate: number
      rateUnit: DebtRateUnit
    }

export interface DebtOutstanding {
  principal: number
  interest: number
  penalty: number
  total: number
}

export interface DebtPaymentAllocation extends DebtOutstanding {
  principal: number
  interest: number
  penalty: number
  total: number
}

export interface DebtLedgerSnapshot extends DebtOutstanding {
  date: string
  principalPaid: number
  interestPaid: number
  penaltyPaid: number
  closed: boolean
}

export interface DebtLedgerEventResult {
  event: DebtLedgerEvent
  before: DebtLedgerSnapshot
  after: DebtLedgerSnapshot
  allocation?: DebtPaymentAllocation
}

export interface DebtLedgerReplayResult {
  events: DebtLedgerEventResult[]
  final: DebtLedgerSnapshot
  principalPaid: number
  interestPaid: number
  penaltyPaid: number
}

interface DateParts {
  year: number
  month: number
  day: number
}

interface MutableLedgerState {
  principal: number
  interestDue: number
  penaltyDue: number
  principalPaid: number
  interestPaid: number
  penaltyPaid: number
  lastDate: string
  closed: boolean
  rate: number
  rateUnit: DebtRateUnit
  /** Số dư chịu lãi ghép, không bao gồm phần lãi lẻ của kỳ đang chạy. */
  compoundBase: number
  /** Phần lãi ghép đã phát sinh nhưng chưa tới mốc để nhập vào gốc chịu lãi. */
  compoundPending: number
  /** Lãi gộp đã phát sinh trong kỳ neo hiện tại, gồm cả phần đã thanh toán. */
  compoundPeriodAccrued: number
  /** Số dư chịu lãi tại đầu kỳ neo hiện tại. */
  compoundPeriodBase: number
  /** Có thay đổi số dư chịu lãi giữa kỳ, không thể áp dụng trọn kỳ theo mốc gốc. */
  compoundPeriodChanged: boolean
}

function pad2(value: number): string {
  return value.toString().padStart(2, '0')
}

function formatDate(parts: DateParts): string {
  return `${parts.year.toString().padStart(4, '0')}-${pad2(parts.month)}-${pad2(parts.day)}`
}

function parseVnDate(value: string): DateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) {
    throw new Error(`Ngày không hợp lệ: ${value}`)
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`Ngày không hợp lệ: ${value}`)
  }

  return { year, month, day }
}

/** Kiểm tra một chuỗi có phải ngày YYYY-MM-DD có thật hay không. */
export function isValidVnDate(value: string): boolean {
  try {
    parseVnDate(value)
    return true
  } catch {
    return false
  }
}

function dateToEpochDay(parts: DateParts): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY)
}

/** Chuyển timestamp (ms) sang ngày YYYY-MM-DD theo múi giờ Việt Nam. */
export function toVnDate(timestamp: number): string {
  const shifted = new Date(timestamp + VN_OFFSET_MS)
  return formatDate({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  })
}

/** Chuyển ngày YYYY-MM-DD (giờ Việt Nam) sang timestamp 12:00 trưa giờ Việt Nam. */
export function vnDateToTimestampNoon(value: string): number {
  const { year, month, day } = parseVnDate(value)
  return Date.UTC(year, month - 1, day, 5, 0, 0, 0)
}

/** Số ngày từ start đến end (tính ngày đầu, không tính ngày cuối). */
export function daysBetweenVnDates(start: string, end: string): number {
  return dateToEpochDay(parseVnDate(end)) - dateToEpochDay(parseVnDate(start))
}

/** EDATE(start, months), kẹp về ngày cuối tháng và luôn neo vào start. */
export function addMonthsToDate(value: string, months: number): string {
  const { year, month, day } = parseVnDate(value)
  const totalMonths = year * 12 + (month - 1) + months
  const nextYear = Math.floor(totalMonths / 12)
  const nextMonth = (totalMonths % 12) + 1
  const daysInMonth = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate()
  return formatDate({
    year: nextYear,
    month: nextMonth,
    day: Math.min(day, daysInMonth),
  })
}

function splitCalendarMonths(
  start: string,
  end: string,
  stepMonths: number
): { periods: number; remainderDays: number; anchor: string } {
  const startParts = parseVnDate(start)
  const endParts = parseVnDate(end)
  const monthDiff = (endParts.year - startParts.year) * 12 + (endParts.month - startParts.month)
  let periods = Math.max(0, Math.floor(monthDiff / stepMonths))

  while (periods > 0 && daysBetweenVnDates(addMonthsToDate(start, periods * stepMonths), end) < 0) {
    periods -= 1
  }

  const anchor = addMonthsToDate(start, periods * stepMonths)
  return {
    periods,
    remainderDays: daysBetweenVnDates(anchor, end),
    anchor,
  }
}

function roundHalfUp(numerator: bigint, denominator: bigint): number {
  return Number((2n * numerator + denominator) / (2n * denominator))
}

function periodsPerYear(compoundingPeriod: DebtInterest['compoundingPeriod']): number {
  switch (compoundingPeriod) {
    case 'month':
      return 12
    case 'quarter':
      return 4
    case 'year':
      return 1
    default:
      throw new Error('Lãi ghép chỉ hỗ trợ chu kỳ tháng, quý hoặc năm')
  }
}

function annualRateFactor(rateUnit: DebtRateUnit): number {
  return rateUnit === 'percent_month' ? 12 : 1
}

function isInterestEnabled(interest: DebtInterest | undefined): interest is DebtInterest {
  return Boolean(interest && interest.type !== 'none')
}

function dayCountBasis(interest: DebtInterest): number {
  return interest.dayCountBasis ?? 365
}

/** Quy đổi lãi suất về %/năm (chỉ dùng để kiểm tra giới hạn và hiển thị APR). */
function annualRatePercent(rate: number, rateUnit: DebtRateUnit): number {
  switch (rateUnit) {
    case 'percent_year':
      return rate / 10_000
    case 'percent_month':
      return (rate / 10_000) * 12
    case 'percent_day':
      return (rate / 10_000) * 365
    case 'k_per_million_day':
      return (rate / 10_000 / 10) * 365
  }
}

function assertPrincipal(value: number): void {
  if (!Number.isInteger(value) || value <= 0 || value > MAX_MONEY_VND) {
    throw new Error('Số tiền gốc phải là số nguyên dương không vượt quá 10^12 VND')
  }
}

function assertPaymentAmount(value: number): void {
  if (!Number.isInteger(value) || value <= 0 || value > MAX_MONEY_VND) {
    throw new Error('Số tiền thanh toán phải là số nguyên dương không vượt quá 10^12 VND')
  }
}

function assertRate(rate: number, rateUnit: DebtRateUnit, label: string): void {
  if (!Number.isInteger(rate) || rate <= 0) {
    throw new Error(`${label} phải là số nguyên dương`)
  }
  if (annualRatePercent(rate, rateUnit) > MAX_ANNUAL_RATE_PERCENT) {
    throw new Error(`${label} không được vượt quá 1000%/năm tương đương`)
  }
}

function assertInterestConfig(interest: DebtInterest): void {
  if (interest.type === 'compound' && interest.rateUnit !== 'percent_year' && interest.rateUnit !== 'percent_month') {
    throw new Error('Lãi kép chỉ hỗ trợ lãi suất %/năm hoặc %/tháng')
  }
  if (interest.type === 'flat' && interest.rateUnit !== 'percent_year' && interest.rateUnit !== 'percent_month') {
    throw new Error('Lãi phẳng chỉ hỗ trợ lãi suất %/năm hoặc %/tháng')
  }
  if (interest.type === 'fixed') {
    const fixedAmount = interest.fixedAmount ?? 0
    if (!Number.isInteger(fixedAmount) || fixedAmount < 0 || fixedAmount > MAX_MONEY_VND) {
      throw new Error('Số tiền lãi cố định phải là số nguyên không âm không vượt quá 10^12 VND')
    }
  } else {
    assertRate(interest.rate, interest.rateUnit, 'Lãi suất')
  }

  if (interest.penalty && interest.penalty.rate > 0) {
    assertRate(interest.penalty.rate, interest.penalty.rateUnit, 'Lãi phạt')
  }

  for (const change of Object.values(interest.rateHistory ?? {})) {
    assertRate(change.rate, change.rateUnit, 'Lãi suất sau khi đổi')
  }
}

function assertDateRange(start: string, asOf: string): void {
  if (asOf > addMonthsToDate(start, MAX_RANGE_MONTHS)) {
    throw new Error('Khoảng thời gian tính lãi không được vượt quá 50 năm')
  }
}

function assertCompoundPeriodLimit(interest: DebtInterest, asOf: string): void {
  if (interest.type !== 'compound' || asOf < interest.startDate) return
  const stepMonths = 12 / periodsPerYear(interest.compoundingPeriod)
  const { periods } = splitCalendarMonths(interest.startDate, asOf, stepMonths)
  if (periods > MAX_COMPOUND_PERIODS) {
    throw new Error('Số kỳ ghép lãi không được vượt quá 1.000 kỳ')
  }
}

function monthUnits(anchor: string, date: string): number {
  const { periods, remainderDays } = splitCalendarMonths(anchor, date, 1)
  return periods * 30 + remainderDays
}

function calculateSimpleInterest(
  principal: number,
  rate: number,
  rateUnit: DebtRateUnit,
  basis: number,
  start: string,
  end: string,
  anchor: string = start
): number {
  const days = daysBetweenVnDates(start, end)
  const base = BigInt(principal) * BigInt(rate)

  switch (rateUnit) {
    case 'percent_year':
      return roundHalfUp(base * BigInt(days), BigInt(ONE_MILLION * basis))
    case 'percent_month': {
      const endUnits = monthUnits(anchor, end)
      const startUnits = monthUnits(anchor, start)
      return roundHalfUp(base * BigInt(endUnits - startUnits), BigInt(ONE_MILLION * 30))
    }
    case 'percent_day':
      return roundHalfUp(base * BigInt(days), BigInt(ONE_MILLION))
    case 'k_per_million_day':
      return roundHalfUp(base * BigInt(days), BigInt(ONE_MILLION * 10))
  }
}

function calculateCompoundInterest(
  baseAmount: number,
  rate: number,
  rateUnit: DebtRateUnit,
  basis: number,
  compoundingPeriod: DebtInterest['compoundingPeriod'],
  start: string,
  end: string,
  anchor: string = start
): number {
  if (rateUnit !== 'percent_year' && rateUnit !== 'percent_month') {
    throw new Error('Lãi ghép chỉ hỗ trợ lãi suất %/năm hoặc %/tháng')
  }

  const periodsPerYearValue = periodsPerYear(compoundingPeriod)
  const stepMonths = 12 / periodsPerYearValue
  const endSplit = splitCalendarMonths(anchor, end, stepMonths)
  const startSplit = splitCalendarMonths(anchor, start, stepMonths)
  const periods = endSplit.periods - startSplit.periods
  const remainderDays = endSplit.remainderDays

  const annualNumerator = BigInt(rate * annualRateFactor(rateUnit))
  const denominatorBase = BigInt(ONE_MILLION * periodsPerYearValue)
  const growthNumerator = denominatorBase + annualNumerator
  const growthDenominator = denominatorBase

  const periodNumerator = growthNumerator ** BigInt(periods)
  const periodDenominator = growthDenominator ** BigInt(periods)

  const oddNumerator = BigInt(ONE_MILLION * basis) + annualNumerator * BigInt(remainderDays)
  const oddDenominator = BigInt(ONE_MILLION * basis)

  const amount = roundHalfUp(BigInt(baseAmount) * periodNumerator * oddNumerator, periodDenominator * oddDenominator)

  return amount - baseAmount
}

function calculateFlatTotal(principal: number, interest: DebtInterest, termMonths: number): number {
  const annualNumerator = BigInt(interest.rate * annualRateFactor(interest.rateUnit))
  return roundHalfUp(BigInt(principal) * annualNumerator * BigInt(termMonths), BigInt(ONE_MILLION * 12))
}

function calculateFlatCumulative(principal: number, interest: DebtInterest, date: string): number {
  const termMonths = interest.termMonths ?? 0
  if (termMonths <= 0) return 0

  const termEnd = addMonthsToDate(interest.startDate, termMonths)
  const termDays = daysBetweenVnDates(interest.startDate, termEnd)
  const elapsedDays = daysBetweenVnDates(interest.startDate, date)
  if (elapsedDays >= termDays) return calculateFlatTotal(principal, interest, termMonths)

  const total = calculateFlatTotal(principal, interest, termMonths)
  return roundHalfUp(BigInt(total) * BigInt(elapsedDays), BigInt(termDays))
}

function calculatePenaltySegment(
  principal: number,
  interest: DebtInterest,
  basis: number,
  start: string,
  end: string,
  dueDate: string | undefined
): number {
  const penalty = interest.penalty
  if (!penalty || !dueDate || penalty.rate <= 0) return 0

  const penaltyStart = daysBetweenVnDates(start, dueDate) > 0 ? dueDate : start
  const overdueDays = daysBetweenVnDates(penaltyStart, end)
  if (overdueDays <= 0) return 0

  const numerator = BigInt(principal) * BigInt(penalty.rate) * BigInt(overdueDays)
  if (penalty.rateUnit === 'percent_year') {
    return roundHalfUp(numerator, BigInt(ONE_MILLION * basis))
  }
  return roundHalfUp(numerator, BigInt(ONE_MILLION))
}

function createInitialState(debt: Debt, interest: DebtInterest): MutableLedgerState {
  const principal = Math.round(debt.principal)
  return {
    principal,
    interestDue: interest.type === 'fixed' ? (interest.fixedAmount ?? 0) : 0,
    penaltyDue: 0,
    principalPaid: 0,
    interestPaid: 0,
    penaltyPaid: 0,
    lastDate: interest.startDate,
    closed: false,
    rate: interest.rate,
    rateUnit: interest.rateUnit,
    compoundBase: principal,
    compoundPending: 0,
    compoundPeriodAccrued: 0,
    compoundPeriodBase: principal,
    compoundPeriodChanged: false,
  }
}

function toSnapshot(state: MutableLedgerState, date: string): DebtLedgerSnapshot {
  return {
    date,
    principal: state.principal,
    interest: state.interestDue,
    penalty: state.penaltyDue,
    total: state.principal + state.interestDue + state.penaltyDue,
    principalPaid: state.principalPaid,
    interestPaid: state.interestPaid,
    penaltyPaid: state.penaltyPaid,
    closed: state.closed,
  }
}

function accrueTo(
  state: MutableLedgerState,
  debt: Debt,
  interest: DebtInterest,
  date: string,
  dueDate: string | undefined
): void {
  if (state.closed || date <= state.lastDate) return

  const basis = dayCountBasis(interest)
  const segmentStart = state.lastDate

  if (interest.type === 'simple') {
    state.interestDue += calculateSimpleInterest(state.principal, state.rate, state.rateUnit, basis, segmentStart, date, interest.startDate)
  } else if (interest.type === 'compound') {
    accrueCompoundInterest(state, basis, interest.compoundingPeriod, segmentStart, date, interest.startDate)
  } else if (interest.type === 'flat') {
    state.interestDue = Math.max(0, calculateFlatCumulative(debt.principal, interest, date) - state.interestPaid)
  } else if (interest.type === 'fixed') {
    state.interestDue = Math.max(0, (interest.fixedAmount ?? 0) - state.interestPaid)
  }

  state.penaltyDue += calculatePenaltySegment(state.principal, interest, basis, segmentStart, date, dueDate)
  state.lastDate = date
}

function accrueCompoundInterest(
  state: MutableLedgerState,
  basis: number,
  compoundingPeriod: DebtInterest['compoundingPeriod'],
  start: string,
  end: string,
  anchor: string
): void {
  if (start >= end) return
  if (state.rateUnit !== 'percent_year' && state.rateUnit !== 'percent_month') {
    throw new Error('Lãi ghép chỉ hỗ trợ lãi suất %/năm hoặc %/tháng')
  }

  const periodsPerYearValue = periodsPerYear(compoundingPeriod)
  const stepMonths = 12 / periodsPerYearValue
  const annualNumerator = BigInt(state.rate * annualRateFactor(state.rateUnit))
  const fullPeriodDenominator = BigInt(ONE_MILLION * periodsPerYearValue)
  const startSplit = splitCalendarMonths(anchor, start, stepMonths)
  const endSplit = splitCalendarMonths(anchor, end, stepMonths)

  // Giữ phép lũy thừa phân số nguyên bản cho các đoạn trọn kỳ; cách này
  // tránh sai số 1 đồng do làm tròn từng kỳ riêng lẻ.
  if (
    startSplit.remainderDays === 0 &&
    endSplit.remainderDays === 0 &&
    state.compoundPeriodAccrued === 0 &&
    !state.compoundPeriodChanged &&
    state.compoundPending === 0
  ) {
    const accrued = calculateCompoundInterest(
      state.compoundBase,
      state.rate,
      state.rateUnit,
      basis,
      compoundingPeriod,
      start,
      end,
      anchor
    )
    state.interestDue += accrued
    state.compoundBase += accrued
    return
  }

  let cursor = start

  while (cursor < end) {
    const cursorSplit = splitCalendarMonths(anchor, cursor, stepMonths)
    const nextBoundary = addMonthsToDate(anchor, (cursorSplit.periods + 1) * stepMonths)
    const isAtBoundary = cursorSplit.remainderDays === 0

    if (isAtBoundary && end >= nextBoundary) {
      if (state.compoundPeriodAccrued === 0) {
        const periodInterest = roundHalfUp(
          BigInt(Math.max(0, Math.round(state.compoundBase))) * annualNumerator,
          fullPeriodDenominator
        )
        state.interestDue += periodInterest
        state.compoundPending += periodInterest
        state.compoundPeriodAccrued = periodInterest
      } else if (!state.compoundPeriodChanged) {
        const targetInterest = roundHalfUp(
          BigInt(Math.max(0, Math.round(state.compoundPeriodBase))) * annualNumerator,
          fullPeriodDenominator
        )
        const correction = targetInterest - state.compoundPeriodAccrued
        state.interestDue += correction
        state.compoundPending += correction
        state.compoundPeriodAccrued = targetInterest
      }
      state.compoundBase += state.compoundPending
      state.compoundPending = 0
      state.compoundPeriodBase = state.compoundBase
      state.compoundPeriodAccrued = 0
      state.compoundPeriodChanged = false
      cursor = nextBoundary
      continue
    }

    const segmentEnd = end < nextBoundary ? end : nextBoundary
    const days = daysBetweenVnDates(cursor, segmentEnd)
    if (days > 0) {
      const partialInterest = roundHalfUp(
        BigInt(Math.max(0, Math.round(state.compoundBase))) * annualNumerator * BigInt(days),
        BigInt(ONE_MILLION * basis)
      )
      state.interestDue += partialInterest
      state.compoundPending += partialInterest
      state.compoundPeriodAccrued += partialInterest
    }

    cursor = segmentEnd
    if (cursor === nextBoundary) {
      if (!state.compoundPeriodChanged) {
        const targetInterest = roundHalfUp(
          BigInt(Math.max(0, Math.round(state.compoundPeriodBase))) * annualNumerator,
          fullPeriodDenominator
        )
        const correction = targetInterest - state.compoundPeriodAccrued
        state.interestDue += correction
        state.compoundPending += correction
        state.compoundPeriodAccrued = targetInterest
      }
      state.compoundBase += state.compoundPending
      state.compoundPending = 0
      state.compoundPeriodBase = state.compoundBase
      state.compoundPeriodAccrued = 0
      state.compoundPeriodChanged = false
    }
  }
}

function allocateFromState(state: MutableLedgerState, amount: number): DebtPaymentAllocation {
  assertPaymentAmount(amount)

  const total = state.principal + state.interestDue + state.penaltyDue
  if (amount > total) {
    throw new Error('Số tiền thanh toán không được vượt quá tổng dư nợ')
  }

  let remaining = amount
  const penalty = Math.min(remaining, state.penaltyDue)
  remaining -= penalty
  const interest = Math.min(remaining, state.interestDue)
  remaining -= interest
  const principal = Math.min(remaining, state.principal)

  state.penaltyDue -= penalty
  state.interestDue -= interest
  state.principal -= principal
  state.penaltyPaid += penalty
  state.interestPaid += interest
  state.principalPaid += principal
  if (state.compoundBase > 0) {
    const pendingInterestPaid = Math.min(state.compoundPending, interest)
    state.compoundPending -= pendingInterestPaid
    const capitalizedInterestPaid = interest - pendingInterestPaid
    state.compoundBase = Math.max(0, state.compoundBase - capitalizedInterestPaid - principal)
    if (capitalizedInterestPaid > 0 || principal > 0) {
      state.compoundPeriodChanged = true
    }
  }

  if (state.principal === 0 && state.interestDue === 0 && state.penaltyDue === 0) {
    state.closed = true
  }

  return { principal, interest, penalty, total: amount }
}

function sortEvents(events: DebtLedgerEvent[]): DebtLedgerEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      if (a.event.date !== b.event.date) {
        return a.event.date < b.event.date ? -1 : 1
      }
      if (a.event.type !== b.event.type) {
        return a.event.type === 'payment' ? -1 : 1
      }
      return a.index - b.index
    })
    .map((entry) => entry.event)
}

interface ComputeResult {
  events: DebtLedgerEventResult[]
  final: DebtLedgerSnapshot
}

function computeLedger(debt: Debt, asOf: string, events: DebtLedgerEvent[]): ComputeResult {
  const interest = debt.interest
  if (!isInterestEnabled(interest)) {
    const principal = Math.max(0, Math.round(debt.principal) - Math.round(debt.paidAmount))
    const paid = Math.min(principal, Math.max(0, Math.round(debt.paidAmount)))
    return {
      events: [],
      final: {
        date: asOf,
        principal,
        interest: 0,
        penalty: 0,
        total: principal,
        principalPaid: paid,
        interestPaid: 0,
        penaltyPaid: 0,
        closed: principal === 0,
      },
    }
  }

  assertPrincipal(debt.principal)
  assertInterestConfig(interest)

  if (asOf < interest.startDate) {
    const principal = Math.round(debt.principal)
    return {
      events: [],
      final: {
        date: asOf,
        principal,
        interest: 0,
        penalty: 0,
        total: principal,
        principalPaid: 0,
        interestPaid: 0,
        penaltyPaid: 0,
        closed: false,
      },
    }
  }

  assertCompoundPeriodLimit(interest, asOf)
  assertDateRange(interest.startDate, asOf)

  const state = createInitialState(debt, interest)
  const dueDate = debt.dueDate ? toVnDate(debt.dueDate) : undefined
  const sortedEvents = sortEvents(events)
  const results: DebtLedgerEventResult[] = []

  for (const event of sortedEvents) {
    if (event.date > asOf) break
    if (event.date < interest.startDate) {
      throw new Error('Sự kiện công nợ không được xảy ra trước ngày bắt đầu tính lãi')
    }

    accrueTo(state, debt, interest, event.date, dueDate)
    const before = toSnapshot(state, event.date)

    if (event.type === 'payment') {
      if (state.closed) {
        throw new Error('Không thể thanh toán cho khoản công nợ đã tất toán')
      }
      const allocation = allocateFromState(state, event.amount)
      results.push({
        event,
        before,
        after: toSnapshot(state, event.date),
        allocation,
      })
    } else {
      const rateChanged = state.rate !== event.rate || state.rateUnit !== event.rateUnit
      state.rate = event.rate
      state.rateUnit = event.rateUnit
      // Nếu đổi lãi giữa một kỳ ghép đang chạy, không được hiệu chỉnh
      // toàn bộ kỳ theo lãi suất mới. Phần trước ngày đổi đã được tính theo
      // lãi suất cũ; chỉ cần chốt phần lãi thực tế đã cộng dồn trong kỳ.
      if (
        rateChanged &&
        interest.type === 'compound' &&
        (state.compoundPeriodAccrued > 0 || state.compoundPending > 0)
      ) {
        state.compoundPeriodChanged = true
      }
      results.push({
        event,
        before,
        after: toSnapshot(state, event.date),
      })
    }
  }

  accrueTo(state, debt, interest, asOf, dueDate)

  return {
    events: results,
    final: toSnapshot(state, asOf),
  }
}

function toOutstanding(snapshot: DebtLedgerSnapshot): DebtOutstanding {
  return {
    principal: snapshot.principal,
    interest: snapshot.interest,
    penalty: snapshot.penalty,
    total: snapshot.total,
  }
}

/**
 * Lãi còn phải trả tại asOf sau khi phát lại toàn bộ sự kiện và phân bổ thanh toán.
 *
 * Đây KHÔNG phải lãi lũy kế gộp: các khoản lãi đã được trả sẽ không còn trong kết quả.
 * Muốn biết lãi phát sinh trong một kỳ (kể cả phần đã trả), dùng
 * {@link calculateInterestAccruedInPeriod}.
 */
export function calculateAccruedInterest(debt: Debt, asOf: string, events: DebtLedgerEvent[] = []): number {
  return computeLedger(debt, asOf, events).final.interest
}

export interface DebtPeriodAccrual {
  /** Lãi phát sinh trong kỳ, gồm cả lãi đã được trả trong kỳ. */
  interest: number
  /** Phạt phát sinh trong kỳ, gồm cả phạt đã được trả trong kỳ. */
  penalty: number
}

/**
 * Lãi và phạt phát sinh trong kỳ (fromDate, toDate].
 *
 * Công thức: (due cuối kỳ − due đầu kỳ) + Σ đã trả trong kỳ.
 * Thanh toán đúng ngày fromDate không được tính lại vì due đầu kỳ đã phản ánh
 * khoản thanh toán đó; thanh toán đúng ngày toDate được tính trong kỳ.
 */
export function calculateInterestAccruedInPeriod(
  debt: Debt,
  events: DebtLedgerEvent[],
  fromDate: string,
  toDate: string
): DebtPeriodAccrual {
  if (fromDate > toDate) {
    throw new Error('Ngày bắt đầu kỳ không được sau ngày kết thúc kỳ')
  }

  const start = getDebtOutstanding(debt, fromDate, events)
  const end = getDebtOutstanding(debt, toDate, events)
  const eventsUpToEnd = events.filter((event) => event.date <= toDate)
  const replay = replayDebtLedger(debt, eventsUpToEnd)

  let interestPaid = 0
  let penaltyPaid = 0
  for (const entry of replay.events) {
    if (entry.event.type === 'payment' && entry.event.date > fromDate && entry.allocation) {
      interestPaid += entry.allocation.interest
      penaltyPaid += entry.allocation.penalty
    }
  }

  return {
    interest: end.interest - start.interest + interestPaid,
    penalty: end.penalty - start.penalty + penaltyPaid,
  }
}

/**
 * Phạt còn phải trả tại asOf sau khi phát lại toàn bộ sự kiện.
 */
export function calculatePenalty(debt: Debt, asOf: string, events: DebtLedgerEvent[] = []): number {
  return computeLedger(debt, asOf, events).final.penalty
}

/**
 * Dư nợ tại asOf: gốc còn lại + lãi còn phải trả + phạt còn phải trả.
 */
export function getDebtOutstanding(debt: Debt, asOf: string, events: DebtLedgerEvent[] = []): DebtOutstanding {
  return toOutstanding(computeLedger(debt, asOf, events).final)
}

/**
 * Khoản trả đều theo công thức PMT cho khoản lãi kép ghép theo tháng.
 * Tính trên dư nợ hiện tại và số kỳ còn lại đến hạn; kỳ cuối có thể cần
 * điều chỉnh phần lẻ do tiền VND chỉ lưu số nguyên.
 */
export function calculateCompoundMonthlyPayment(
  debt: Debt,
  asOf: string,
  events: DebtLedgerEvent[] = []
): number | null {
  const interest = debt.interest
  if (
    !interest ||
    interest.type !== 'compound' ||
    interest.repaymentMethod !== 'amortized' ||
    interest.compoundingPeriod !== 'month' ||
    !debt.dueDate
  ) {
    return null
  }
  if (interest.rateUnit !== 'percent_year' && interest.rateUnit !== 'percent_month') {
    return null
  }

  const dueDate = toVnDate(debt.dueDate)
  const scheduleStart = asOf < interest.startDate ? interest.startDate : asOf
  if (scheduleStart >= dueDate) return null

  const split = splitCalendarMonths(scheduleStart, dueDate, 1)
  const periods = Math.max(1, split.periods + (split.remainderDays > 0 ? 1 : 0))
  const balance = asOf < interest.startDate
    ? Math.round(debt.principal)
    : getDebtOutstanding(debt, asOf, events).total
  if (balance <= 0) return 0

  const monthlyRate = interest.rateUnit === 'percent_month'
    ? interest.rate / ONE_MILLION
    : interest.rate / (ONE_MILLION * 12)
  if (monthlyRate <= 0) return Math.ceil(balance / periods)

  const payment = (balance * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -periods))
  return Math.ceil(payment)
}

/**
 * Phân bổ một khoản thanh toán tại asOf: phạt → lãi → gốc.
 * Ném lỗi nếu số tiền vượt quá tổng dư nợ.
 */
export function allocatePayment(
  debt: Debt,
  amount: number,
  asOf: string,
  events: DebtLedgerEvent[] = []
): DebtPaymentAllocation {
  const interest = debt.interest
  if (!isInterestEnabled(interest)) {
    const principal = Math.max(0, Math.round(debt.principal) - Math.round(debt.paidAmount))
    assertPaymentAmount(amount)
    if (amount > principal) {
      throw new Error('Số tiền thanh toán không được vượt quá tổng dư nợ')
    }
    return { principal: amount, interest: 0, penalty: 0, total: amount }
  }

  const result = computeLedger(debt, asOf, events)
  const state: MutableLedgerState = {
    principal: result.final.principal,
    interestDue: result.final.interest,
    penaltyDue: result.final.penalty,
    principalPaid: result.final.principalPaid,
    interestPaid: result.final.interestPaid,
    penaltyPaid: result.final.penaltyPaid,
    lastDate: asOf,
    closed: result.final.closed,
    rate: interest.rate,
    rateUnit: interest.rateUnit,
    compoundBase: result.final.principal + result.final.interest,
    compoundPending: 0,
    compoundPeriodAccrued: 0,
    compoundPeriodBase: result.final.principal + result.final.interest,
    compoundPeriodChanged: false,
  }
  return allocateFromState(state, amount)
}

/**
 * Tổng số tiền cần để tất toán tại asOf.
 */
export function calculateSettlementAmount(debt: Debt, asOf: string, events: DebtLedgerEvent[] = []): number {
  return getDebtOutstanding(debt, asOf, events).total
}

/**
 * Phát lại sổ công nợ theo thứ tự ngày và trả về snapshot từng sự kiện.
 * Với khoản không lãi, trả về dư nợ gốc hiện tại theo paidAmount (tương thích cũ).
 */
export function replayDebtLedger(debt: Debt, events: DebtLedgerEvent[] = []): DebtLedgerReplayResult {
  const interest = debt.interest
  if (!isInterestEnabled(interest)) {
    const asOf = toVnDate(debt.updatedAt || debt.createdAt)
    const result = computeLedger(debt, asOf, [])
    return {
      events: [],
      final: result.final,
      principalPaid: result.final.principalPaid,
      interestPaid: 0,
      penaltyPaid: 0,
    }
  }

  const sortedEvents = sortEvents(events)
  const lastEventDate = sortedEvents.length ? sortedEvents[sortedEvents.length - 1]!.date : interest.startDate
  const asOf = lastEventDate > interest.startDate ? lastEventDate : interest.startDate
  const result = computeLedger(debt, asOf, sortedEvents)

  return {
    events: result.events,
    final: result.final,
    principalPaid: result.final.principalPaid,
    interestPaid: result.final.interestPaid,
    penaltyPaid: result.final.penaltyPaid,
  }
}

function solveMonthlyIrr(principal: number, monthlyPayment: number, periods: number): number {
  let low = 0
  let high = 10
  for (let i = 0; i < 200; i += 1) {
    const mid = (low + high) / 2
    const presentValue = (monthlyPayment * (1 - Math.pow(1 + mid, -periods))) / mid
    if (presentValue > principal) {
      low = mid
    } else {
      high = mid
    }
  }
  return (low + high) / 2
}

/**
 * Lãi suất %/năm tương đương để hiển thị/cảnh báo. Chỉ dùng number cho IRR/APR,
 * không tham gia bất kỳ phép tính tiền nào.
 */
export function toAnnualEquivalentPercent(debt: Pick<Debt, 'principal' | 'dueDate' | 'interest'>): number | null {
  const interest = debt.interest
  if (!isInterestEnabled(interest) || interest.rate === undefined) return null

  if (interest.type === 'simple') {
    if (!Number.isFinite(interest.rate) || interest.rate <= 0) return null
    return annualRatePercent(interest.rate, interest.rateUnit)
  }

  if (interest.type === 'compound') {
    if (!Number.isFinite(interest.rate) || interest.rate <= 0) return null
    if (interest.rateUnit !== 'percent_year' && interest.rateUnit !== 'percent_month') {
      return null
    }
    const periods = periodsPerYear(interest.compoundingPeriod)
    const nominalAnnualRate = (interest.rate / 1_000_000) * annualRateFactor(interest.rateUnit)
    return (Math.pow(1 + nominalAnnualRate / periods, periods) - 1) * 100
  }

  if (interest.type === 'flat') {
    if (!Number.isFinite(interest.rate) || interest.rate <= 0) return null
    if (interest.rateUnit !== 'percent_year' && interest.rateUnit !== 'percent_month') {
      return null
    }
    if (debt.principal <= 0) return null
    const termMonths = interest.termMonths ?? 0
    if (termMonths <= 0) return null
    const totalInterest = calculateFlatTotal(debt.principal, interest, termMonths)
    const monthlyPayment = (debt.principal + totalInterest) / termMonths
    const monthlyRate = solveMonthlyIrr(debt.principal, monthlyPayment, termMonths)
    return monthlyRate * 12 * 100
  }

  if (interest.type === 'fixed') {
    if (!debt.dueDate) return null
    if (debt.principal <= 0) return null
    const dueDate = toVnDate(debt.dueDate)
    const days = daysBetweenVnDates(interest.startDate, dueDate)
    if (days <= 0) return null
    return ((interest.fixedAmount ?? 0) / debt.principal) * (365 / days) * 100
  }

  return null
}
