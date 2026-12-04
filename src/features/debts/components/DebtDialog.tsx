import React from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  debtSchema,
  createDebtSchema,
  type DebtFormValues,
  type DebtInterestFormValues,
} from '../schemas/debtSchema'
import { BottomSheet } from '@/components/shared/BottomSheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import {
  formatCurrency,
  calculateAccruedInterest,
  calculateInterestAccruedInPeriod,
  toAnnualEquivalentPercent,
  addMonthsToDate,
  toVnDate,
  vnDateToTimestampNoon,
} from '@/lib/finance'
import { AlertCircle, Wallet } from 'lucide-react'
import type {
  Account,
  Debt,
  DebtKind,
  DebtInterest,
  DebtInterestType,
  DebtPenaltyRateUnit,
  DebtRateUnit,
  DebtCompoundingPeriod,
} from '@shared/types'
import { useAuthStore } from '@/stores/auth'
import { useUserSettingsStore, resolveDefaultAccountId, sortAccountsWithDefault } from '@/stores/userSettings'

export type DebtDialogSubmitValues = DebtFormValues & {
  accountId?: string
  idempotencyKey?: string
}

interface DebtDialogProps {
  isOpen: boolean
  onClose: () => void
  initialData?: Debt | null
  accounts?: Account[]
  accountBalances?: Record<string, number>
  /** Khoản đã có payment (kể cả chỉ trả lãi): khóa sửa gốc/loại lãi/ngày bắt đầu... */
  hasPayments?: boolean
  onSubmit: (data: DebtDialogSubmitValues) => Promise<void>
}

function generateAttemptKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `debt_create_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

const INTEREST_TYPES: DebtInterestType[] = ['none', 'simple', 'compound', 'flat', 'fixed']
const SIMPLE_RATE_UNITS: DebtRateUnit[] = ['percent_year', 'percent_month', 'percent_day', 'k_per_million_day']
const COMPOUND_RATE_UNITS: DebtRateUnit[] = ['percent_year', 'percent_month']
const FLAT_RATE_UNITS: DebtRateUnit[] = ['percent_year', 'percent_month']
const COMPOUNDING_PERIODS: DebtCompoundingPeriod[] = ['month', 'quarter', 'year']
const RATE_UNIT_LABELS: Record<DebtRateUnit, string> = {
  percent_year: '%/năm',
  percent_month: '%/tháng',
  percent_day: '%/ngày',
  k_per_million_day: 'k/triệu/ngày',
}

function parsePositiveInteger(raw: string): number {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return 0
  const num = parseInt(digits, 10)
  return Number.isFinite(num) ? num : 0
}

function parseNumberInput(raw: string): number {
  const normalized = raw.replace(/\s/g, '').replace(',', '.')
  const value = Number(normalized)
  return Number.isFinite(value) ? value : 0
}

function storedRateToDisplay(rate: number): number {
  // k/triệu/ngày lưu k × 10^4; kiểu `k` hiển thị đúng đơn vị k.
  return rate / 10_000
}

function displayToStoredRate(display: number, _unit: DebtRateUnit): number {
  if (!Number.isFinite(display) || display <= 0) return 0
  // k/triệu/ngày: k × 10^4; các kiểu phần trăm: % × 10^4.
  return Math.round(display * 10_000)
}

function defaultInterest(type: DebtInterestType, startDate: string): DebtInterestFormValues {
  const base = {
    type,
    rate: type === 'fixed' ? 0 : 10_000,
    rateUnit: 'percent_year' as DebtRateUnit,
    dayCountBasis: 365 as const,
    startDate,
  }
  if (type === 'compound') {
    return {
      ...base,
      compoundingPeriod: 'month' as DebtCompoundingPeriod,
      repaymentMethod: 'lump_sum',
    }
  }
  if (type === 'flat') {
    return { ...base, rate: 10_000, rateUnit: 'percent_month', termMonths: 12 }
  }
  if (type === 'fixed') {
    return { ...base, rate: 0, fixedAmount: 1_000_000 }
  }
  return base
}

function syncFlatDueDate(
  interest: DebtInterestFormValues,
  setValue: (name: 'dueDate', value: number | undefined) => void,
  setDateInputVal: (value: string) => void
): void {
  if (interest.type !== 'flat' || !interest.startDate || !interest.termMonths) return
  const termEnd = addMonthsToDate(interest.startDate, interest.termMonths)
  setValue('dueDate', vnDateToTimestampNoon(termEnd))
  setDateInputVal(termEnd)
}

function parseRateText(raw: string): number | null {
  if (raw.trim() === '') return null
  const normalized = raw.trim().replace(/\s/g, '').replace(',', '.')
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

function formatRateInput(value: number): string {
  return Number.isFinite(value) ? String(value) : ''
}

function DecimalRateInput({
  id,
  value,
  onChange,
  label,
  unitLabel,
}: {
  id: string
  value: number
  onChange: (value: number) => void
  label: string
  unitLabel?: string
}) {
  const [text, setText] = React.useState(formatRateInput(value))
  const focusedRef = React.useRef(false)

  React.useEffect(() => {
    if (!focusedRef.current) setText(formatRateInput(value))
  }, [value])

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      value={text}
      onFocus={() => {
        focusedRef.current = true
      }}
      onBlur={() => {
        focusedRef.current = false
        setText(formatRateInput(value))
      }}
      onChange={(e) => {
        const raw = e.target.value
        focusedRef.current = true
        setText(raw)
        const parsed = parseRateText(raw)
        if (raw.trim() === '') {
          onChange(0)
          return
        }
        if (parsed !== null) onChange(parsed)
      }}
      className="flex h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-base font-semibold focus:outline-none focus-visible:outline-none"
      data-unit={unitLabel}
    />
  )
}

export function DebtDialog({
  isOpen,
  onClose,
  initialData,
  accounts = [],
  accountBalances = {},
  hasPayments = false,
  onSubmit,
}: DebtDialogProps) {
  const isEditing = Boolean(initialData)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    clearErrors,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<DebtDialogSubmitValues>({
    resolver: zodResolver(isEditing ? debtSchema : createDebtSchema),
    defaultValues: {
      kind: 'borrowed',
      personName: '',
      content: '',
      principal: 0,
      paidAmount: 0,
      dueDate: undefined,
      note: '',
      accountId: '',
    },
  })

  const selectedKind = watch('kind')
  const principalVal = watch('principal') || 0
  const paidVal = watch('paidAmount') || 0
  const selectedAccountId = watch('accountId') || ''
  const watchedInterest = watch('interest')
  const watchedDueDate = watch('dueDate')
  const interestType = watchedInterest?.type ?? 'none'
  const isInterestDebt = interestType !== 'none'
  const hasPaymentsEffective = hasPayments || (isEditing && (initialData?.paidAmount ?? 0) > 0)
  const canEditInterestCore = !hasPaymentsEffective

  const [formattedPrincipal, setFormattedPrincipal] = React.useState('')
  const [formattedPaid, setFormattedPaid] = React.useState('')
  const [formattedFixed, setFormattedFixed] = React.useState('')
  const [dateInputVal, setDateInputVal] = React.useState('')
  const [newRateChangeDate, setNewRateChangeDate] = React.useState('')
  const [newRateChangeValue, setNewRateChangeValue] = React.useState('')
  const [newRateChangeUnit, setNewRateChangeUnit] = React.useState<DebtRateUnit>('percent_year')
  const [showRateChangeForm, setShowRateChangeForm] = React.useState(false)

  const user = useAuthStore((s) => s.user)
  const defaultAccountId = useUserSettingsStore((s) => s.defaultAccountId)
  const loadedUid = useUserSettingsStore((s) => s.loadedUid)
  const loadSettings = useUserSettingsStore((s) => s.loadSettings)

  React.useEffect(() => {
    if (isOpen && user?.uid && loadedUid !== user.uid) {
      loadSettings(user.uid).catch(() => {})
    }
  }, [isOpen, user?.uid, loadedUid, loadSettings])

  const resolvedDefaultAccountId = React.useMemo(
    () => resolveDefaultAccountId(accounts, defaultAccountId),
    [accounts, defaultAccountId]
  )
  const orderedAccounts = React.useMemo(
    () => sortAccountsWithDefault(accounts, defaultAccountId),
    [accounts, defaultAccountId]
  )

  const isSubmittingRef = React.useRef(false)
  const idempotencyKeyRef = React.useRef(generateAttemptKey())

  React.useEffect(() => {
    if (isOpen) {
      isSubmittingRef.current = false
      idempotencyKeyRef.current = generateAttemptKey()
      setShowRateChangeForm(false)
      if (initialData) {
        reset({
          kind: initialData.kind,
          personName: initialData.personName,
          content: initialData.content,
          principal: initialData.principal,
          paidAmount: initialData.paidAmount,
          dueDate: initialData.dueDate,
          note: initialData.note || '',
          accountId: '',
          interest: initialData.interest ? { ...initialData.interest } : undefined,
        })
        setFormattedPrincipal(new Intl.NumberFormat('vi-VN').format(initialData.principal))
        setFormattedPaid(
          initialData.paidAmount > 0 ? new Intl.NumberFormat('vi-VN').format(initialData.paidAmount) : ''
        )
        if (initialData.dueDate) {
          const d = new Date(initialData.dueDate)
          setDateInputVal(d.toISOString().split('T')[0] || '')
        } else {
          setDateInputVal('')
        }
        setFormattedFixed(
          initialData.interest?.fixedAmount
            ? new Intl.NumberFormat('vi-VN').format(initialData.interest.fixedAmount)
            : ''
        )
      } else {
        reset({
          kind: 'borrowed',
          personName: '',
          content: '',
          principal: 0,
          paidAmount: 0,
          dueDate: undefined,
          note: '',
          accountId: resolvedDefaultAccountId,
          interest: undefined,
        })
        setFormattedPrincipal('')
        setFormattedPaid('')
        setFormattedFixed('')
        setDateInputVal('')
      }
    }
  }, [isOpen, initialData, resolvedDefaultAccountId, reset])

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || null
  const selectedAccountBalance =
    selectedAccountId && accountBalances[selectedAccountId] !== undefined
      ? accountBalances[selectedAccountId]!
      : (selectedAccount?.openingBalance ?? 0)

  const initialCashFlowAmount = Math.max(0, Math.round(principalVal) - Math.round(paidVal))
  const isBorrowed = selectedKind === 'borrowed'
  const projectedBalance = isBorrowed
    ? selectedAccountBalance + initialCashFlowAmount
    : selectedAccountBalance - initialCashFlowAmount
  const isInsufficientBalance =
    !isEditing &&
    !isBorrowed &&
    Boolean(selectedAccountId) &&
    initialCashFlowAmount > 0 &&
    selectedAccountBalance < initialCashFlowAmount

  const handleKindSelect = (k: DebtKind) => {
    setValue('kind', k)
  }

  const interestPreview = React.useMemo(() => {
    if (!isInterestDebt || !watchedInterest) return null
    const startDate = watchedInterest.startDate
    if (!startDate) return null
    const principal = Math.max(0, Math.round(principalVal || 0))
    if (principal <= 0) return null
    const today = toVnDate(Date.now())
    const dueDateMs = watchedDueDate
    const dueDate = dueDateMs ? toVnDate(dueDateMs) : undefined
    const type = watchedInterest.type
    // Khi người dùng vừa xóa ô lãi suất để nhập lại, giá trị tạm thời là 0.
    // Không chạy bộ tính lãi trong trạng thái này vì nó yêu cầu rate dương.
    if (type !== 'fixed' && (!Number.isInteger(watchedInterest.rate) || (watchedInterest.rate ?? 0) <= 0)) {
      return null
    }
    const interest = watchedInterest as DebtInterest
    const debtLike: Debt = {
      id: 'preview',
      kind: 'borrowed',
      personName: '',
      content: '',
      principal,
      paidAmount: 0,
      dueDate: dueDateMs ?? undefined,
      interest,
      createdAt: 0,
      updatedAt: 0,
    }

    const targetDate =
      type === 'fixed'
        ? today
        : dueDate ??
          (type === 'flat' && watchedInterest.termMonths
            ? addMonthsToDate(startDate, watchedInterest.termMonths)
            : undefined)

    const estimatedInterest =
      targetDate ? calculateAccruedInterest(debtLike, targetDate, []) : null

    const noDueDate = (type === 'simple' || type === 'compound') && !dueDate
    const noDueMonthly = noDueDate
      ? calculateInterestAccruedInPeriod(debtLike, [], today, addMonthsToDate(today, 1)).interest
      : null

    const annualEquivalentPercent = toAnnualEquivalentPercent({
      principal,
      dueDate: dueDateMs ?? undefined,
      interest,
    })
    const highRateWarning = annualEquivalentPercent != null && annualEquivalentPercent > 20

    return { estimatedInterest, noDueDate, noDueMonthly, annualEquivalentPercent, highRateWarning }
  }, [isInterestDebt, watchedInterest, watchedDueDate, principalVal])

  const handlePrincipalChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.replace(/\D/g, '')
    if (!rawVal) {
      setValue('principal', 0)
      setFormattedPrincipal('')
      return
    }
    const num = parseInt(rawVal, 10)
    setValue('principal', num)
    setFormattedPrincipal(new Intl.NumberFormat('vi-VN').format(num))
  }

  const handlePaidChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.replace(/\D/g, '')
    if (!rawVal) {
      setValue('paidAmount', 0)
      setFormattedPaid('')
      return
    }
    const num = parseInt(rawVal, 10)
    setValue('paidAmount', num)
    setFormattedPaid(new Intl.NumberFormat('vi-VN').format(num))
  }

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDateInputVal(e.target.value)
    if (e.target.value) {
      const ms = new Date(e.target.value).getTime()
      setValue('dueDate', ms)
    } else {
      setValue('dueDate', undefined)
    }
  }

  const setInterest = (next: DebtInterestFormValues | undefined) => {
    // Cho phép người dùng xóa tạm nội dung để nhập lại mà không hiện lỗi ngay lập tức.
    // Việc kiểm tra đầy đủ vẫn được thực hiện khi submit.
    clearErrors('interest')
    setValue('interest', next, { shouldValidate: false })
    if (next?.type === 'flat') {
      syncFlatDueDate(next, setValue, setDateInputVal)
    }
  }

  const updateInterest = (patch: Partial<DebtInterestFormValues>) => {
    const base = watchedInterest ?? defaultInterest('simple', dateInputVal || '2026-01-01')
    setInterest({ ...base, ...patch } as DebtInterestFormValues)
  }

  const handleInterestTypeChange = (type: DebtInterestType) => {
    if (!canEditInterestCore) return
    if (type === 'none') {
      setInterest(undefined)
      return
    }
    const startDate = watchedInterest?.startDate || dateInputVal || toVnDate(Date.now())
    const base = watchedInterest ?? defaultInterest(type, startDate)
    const next: DebtInterestFormValues = {
      ...defaultInterest(type, startDate),
      ...base,
      type,
      startDate,
    }
    if ((type === 'compound' || type === 'flat') && next.rateUnit !== 'percent_year' && next.rateUnit !== 'percent_month') {
      next.rateUnit = 'percent_year'
    }
    if (type === 'flat' || type === 'fixed') {
      next.rateHistory = undefined
    }
    if (type === 'flat' && !next.termMonths) next.termMonths = 12
    if (type === 'fixed' && !next.fixedAmount) next.fixedAmount = 1_000_000
    setInterest(next)
  }

  const handleRateUnitChange = (unit: DebtRateUnit) => {
    updateInterest({ rateUnit: unit })
  }

  const handleFixedChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const num = parsePositiveInteger(e.target.value)
    setFormattedFixed(num > 0 ? new Intl.NumberFormat('vi-VN').format(num) : '')
    updateInterest({ fixedAmount: num })
  }

  const addRateChange = () => {
    if (!watchedInterest || !newRateChangeDate) return
    if (watchedInterest.type !== 'simple' && watchedInterest.type !== 'compound') return
    const unit = newRateChangeUnit
    const rate = displayToStoredRate(parseNumberInput(newRateChangeValue), unit)
    if (rate <= 0) return
    const nextRateHistory = { ...(watchedInterest.rateHistory ?? {}), [newRateChangeDate]: { rate, rateUnit: unit } }
    updateInterest({ rateHistory: nextRateHistory })
    setNewRateChangeDate('')
    setNewRateChangeValue('')
  }

  const removeRateChange = (effectiveFrom: string) => {
    if (!watchedInterest?.rateHistory) return
    const nextRateHistory = { ...watchedInterest.rateHistory }
    delete nextRateHistory[effectiveFrom]
    updateInterest({ rateHistory: nextRateHistory })
  }

  const handleFormSubmit = async (data: DebtDialogSubmitValues) => {
    if (isSubmittingRef.current || isInsufficientBalance) return
    isSubmittingRef.current = true
    try {
      await onSubmit({
        ...data,
        idempotencyKey: !isEditing ? idempotencyKeyRef.current : undefined,
      })
      onClose()
    } catch {
      idempotencyKeyRef.current = generateAttemptKey()
    } finally {
      isSubmittingRef.current = false
    }
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose()
      }}
      title={initialData ? 'Sửa thông tin khoản nợ' : 'Thêm khoản nợ mới'}
    >
      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4 w-full min-w-0">
        {/* Chọn loại khoản nợ: Tôi vay vs Tôi cho vay */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-muted rounded-xl">
          <button
            type="button"
            onClick={() => handleKindSelect('borrowed')}
            className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors touch-target text-center truncate px-1.5 ${
              selectedKind === 'borrowed'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Tôi vay (Phải trả)
          </button>
          <button
            type="button"
            onClick={() => handleKindSelect('lent')}
            className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors touch-target text-center truncate px-1.5 ${
              selectedKind === 'lent'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Tôi cho vay (Phải thu)
          </button>
        </div>

        {/* Người liên quan */}
        <div className="space-y-1.5">
          <Label htmlFor="person-name">
            {selectedKind === 'borrowed' ? 'Người cho tôi vay *' : 'Người vay tiền của tôi *'}
          </Label>
          <Input
            id="person-name"
            placeholder="Ví dụ: Anh Nam, Ngân hàng, Bạn Tuấn..."
            {...register('personName')}
            className="h-11 rounded-xl text-base focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          {errors.personName && <p className="text-xs text-destructive">{errors.personName.message}</p>}
        </div>

        {/* Nội dung khoản nợ */}
        <div className="space-y-1.5">
          <Label htmlFor="debt-content">Nội dung khoản nợ *</Label>
          <Input
            id="debt-content"
            placeholder="Ví dụ: Vay mua xe, Tiền học phí, Vay tiêu dùng..."
            {...register('content')}
            className="h-11 rounded-xl text-base focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          {errors.content && <p className="text-xs text-destructive">{errors.content.message}</p>}
        </div>

        {/* Số tiền gốc */}
        <div className="space-y-1.5">
          <Label htmlFor="principal-amount">Số tiền gốc (đ) *</Label>
          <div className="relative">
            <input
              id="principal-amount"
              type="text"
              inputMode="numeric"
              placeholder="0"
              value={formattedPrincipal}
              onChange={handlePrincipalChange}
              disabled={isInterestDebt && hasPaymentsEffective}
              className="flex h-12 w-full rounded-xl border border-input bg-background px-3 py-2 text-lg font-bold text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none"
            />
            <span className="absolute right-3.5 top-3 text-sm font-semibold text-muted-foreground pointer-events-none">
              VND
            </span>
          </div>
          {errors.principal && <p className="text-xs text-destructive">{errors.principal.message}</p>}
        </div>

        {/* Nguồn tiền cộng/trừ khi tạo mới */}
        {!isEditing && (
          <div className="space-y-1.5">
            <Label htmlFor="debt-account">
              {isBorrowed ? 'Nguồn tiền nhận khoản vay (cộng vào ví) *' : 'Nguồn tiền cho vay (trừ khỏi ví) *'}
            </Label>
            {accounts.length === 0 ? (
              <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-xs text-destructive">
                Bạn chưa có tài khoản/ví nào. Vui lòng tạo ví trong mục Ví trước khi tạo khoản công nợ.
              </div>
            ) : (
              <>
                <select
                  id="debt-account"
                  value={selectedAccountId}
                  onChange={(e) => setValue('accountId', e.target.value, { shouldValidate: true })}
                  className="block h-11 w-full min-w-0 max-w-full box-border rounded-xl border border-input bg-background px-3 py-2 text-sm sm:text-base touch-target focus:outline-none focus-visible:outline-none"
                >
                  <option value="">-- Chọn nguồn tiền --</option>
                  {orderedAccounts.map((acc) => {
                    const bal = accountBalances[acc.id] !== undefined ? accountBalances[acc.id]! : acc.openingBalance
                    return (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatCurrency(bal)}){acc.id === defaultAccountId ? ' (Mặc định)' : ''}
                      </option>
                    )
                  })}
                </select>
                {errors.accountId && <p className="text-xs text-destructive">{errors.accountId.message}</p>}

                {selectedAccount && (
                  <div
                    className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                      isInsufficientBalance
                        ? 'bg-destructive/10 border-destructive/30 text-destructive'
                        : 'bg-muted/40 border-border/60 text-muted-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Wallet className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Số dư hiện tại:{' '}
                        <strong className="text-foreground">{formatCurrency(selectedAccountBalance)}</strong>
                      </span>
                    </div>
                    {initialCashFlowAmount > 0 && (
                      <span className="shrink-0 font-medium">
                        Sau tạo:{' '}
                        <strong
                          className={
                            isInsufficientBalance
                              ? 'text-destructive'
                              : isBorrowed
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {formatCurrency(projectedBalance)}
                        </strong>
                      </span>
                    )}
                  </div>
                )}

                {isInsufficientBalance && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs font-medium flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Số dư nguồn tiền "{selectedAccount?.name}" không đủ để cho vay{' '}
                      {formatCurrency(initialCashFlowAmount)} (hiện có {formatCurrency(selectedAccountBalance)}).
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Đã thanh toán trước đó */}
        <div className="space-y-1.5">
          <Label htmlFor="paid-amount">
            {selectedKind === 'borrowed' ? 'Đã trả trước đó (đ)' : 'Đã thu trước đó (đ)'}
          </Label>
          <div className="relative">
            <input
              id="paid-amount"
              type="text"
              inputMode="numeric"
              placeholder="0"
              value={formattedPaid}
              onChange={handlePaidChange}
              disabled={isInterestDebt}
              className="flex h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-base font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none"
            />
            <span className="absolute right-3.5 top-2.5 text-sm font-semibold text-muted-foreground pointer-events-none">
              VND
            </span>
          </div>
          {errors.paidAmount && <p className="text-xs text-destructive">{errors.paidAmount.message}</p>}
        </div>

        {/* Lãi */}
        <section aria-labelledby="interest-title" className="space-y-3 rounded-2xl border border-border/60 bg-card p-3 sm:p-4">
          <div className="space-y-1.5">
            <h3 id="interest-title" className="text-sm font-semibold text-foreground">Cấu hình lãi</h3>
            <Label htmlFor="interest-type">Loại lãi</Label>
            <select
              id="interest-type"
              value={interestType}
              disabled={hasPaymentsEffective}
              onChange={(e) => handleInterestTypeChange(e.target.value as DebtInterestType)}
              className="block h-11 w-full min-w-0 max-w-full box-border rounded-xl border border-input bg-background px-3 py-2 text-sm sm:text-base touch-target focus:outline-none focus-visible:outline-none"
            >
              {INTEREST_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === 'none'
                    ? 'Không lãi'
                    : t === 'simple'
                      ? 'Lãi đơn'
                      : t === 'compound'
                        ? 'Lãi kép'
                        : t === 'flat'
                          ? 'Lãi phẳng'
                          : 'Lãi cố định'}
                </option>
              ))}
            </select>
          </div>

          {isInterestDebt && watchedInterest && (
            <>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="interest-start-date">Ngày bắt đầu tính lãi *</Label>
                  <Input
                    id="interest-start-date"
                    type="date"
                    value={watchedInterest.startDate || ''}
                    disabled={!canEditInterestCore}
                    onChange={(e) => updateInterest({ startDate: e.target.value })}
                    className="h-11 rounded-xl"
                  />
                </div>
                {(watchedInterest.type === 'simple' || watchedInterest.type === 'compound') && (
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="day-count-basis">Căn cứ ngày</Label>
                    <select
                      id="day-count-basis"
                      value={watchedInterest.dayCountBasis ?? 365}
                      onChange={(e) => updateInterest({ dayCountBasis: Number(e.target.value) as 360 | 365 })}
                      className="block h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3"
                    >
                      <option value={365}>365</option>
                      <option value={360}>360</option>
                    </select>
                  </div>
                )}
              </div>

              {watchedInterest.type === 'fixed' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="fixed-amount">Số tiền lãi cố định (đ) *</Label>
                  <input
                    id="fixed-amount"
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={formattedFixed}
                    onChange={handleFixedChange}
                    className="flex h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-base font-semibold"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,0.5fr)]">
                  <div className="space-y-1.5 min-w-0">
                    <Label htmlFor="interest-rate">
                      {watchedInterest.rateUnit === 'k_per_million_day' ? 'k/triệu/ngày (k)' : `Lãi suất (${RATE_UNIT_LABELS[watchedInterest.rateUnit ?? 'percent_year']})`}
                    </Label>
                    <DecimalRateInput
                      id="interest-rate"
                      value={storedRateToDisplay(watchedInterest.rate ?? 0)}
                      onChange={(display) => {
                        updateInterest({ rate: displayToStoredRate(display, watchedInterest.rateUnit ?? 'percent_year') })
                      }}
                      label={watchedInterest.rateUnit === 'k_per_million_day' ? 'k/triệu/ngày (k)' : `Lãi suất (${RATE_UNIT_LABELS[watchedInterest.rateUnit ?? 'percent_year']})`}
                    />
                    <p className="text-[11px] text-muted-foreground">Nhập số thập phân, ví dụ 12.5 hoặc 0.05.</p>
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <Label htmlFor="rate-unit">Đơn vị</Label>
                    <select
                      id="rate-unit"
                      value={watchedInterest.rateUnit}
                      onChange={(e) => handleRateUnitChange(e.target.value as DebtRateUnit)}
                      className="h-11 w-full rounded-xl border border-input bg-background px-3"
                    >
                      {(watchedInterest.type === 'compound' ? COMPOUND_RATE_UNITS : watchedInterest.type === 'flat' ? FLAT_RATE_UNITS : SIMPLE_RATE_UNITS).map((u) => (
                        <option key={u} value={u}>{RATE_UNIT_LABELS[u]}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {watchedInterest.type === 'compound' && (
                <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted/30 p-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="compounding-period">Chu kỳ ghép lãi</Label>
                    <select
                      id="compounding-period"
                      value={watchedInterest.compoundingPeriod ?? 'month'}
                      disabled={!canEditInterestCore}
                      onChange={(e) => updateInterest({ compoundingPeriod: e.target.value as DebtCompoundingPeriod })}
                      className="block h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3"
                    >
                      {COMPOUNDING_PERIODS.map((p) => (
                        <option key={p} value={p}>
                          {p === 'month' ? 'Tháng' : p === 'quarter' ? 'Quý' : 'Năm'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="repayment-method">Hình thức trả</Label>
                    <select
                      id="repayment-method"
                      value={watchedInterest.repaymentMethod ?? 'lump_sum'}
                      disabled={!canEditInterestCore}
                      onChange={(e) => updateInterest({ repaymentMethod: e.target.value as 'lump_sum' | 'amortized' })}
                      className="block h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3"
                    >
                      <option value="lump_sum">Cuối kỳ</option>
                      <option value="amortized">Trả góp đều (PMT)</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-2 rounded-xl bg-destructive/5 p-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <input
                    type="checkbox"
                    checked={Boolean(watchedInterest.penalty)}
                    disabled={!canEditInterestCore}
                    onChange={(e) => updateInterest({
                      penalty: e.target.checked
                        ? { rate: 500, rateUnit: 'percent_day' as DebtPenaltyRateUnit }
                        : undefined,
                    })}
                  />
                  Có phạt quá hạn
                </label>
                {watchedInterest.penalty && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="penalty-rate">Mức phạt</Label>
                      <DecimalRateInput
                        id="penalty-rate"
                        value={storedRateToDisplay(watchedInterest.penalty.rate)}
                        onChange={(display) => updateInterest({
                          penalty: {
                            ...watchedInterest.penalty!,
                            rate: displayToStoredRate(display, watchedInterest.penalty!.rateUnit),
                          },
                        })}
                        label="Mức phạt quá hạn"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="penalty-unit">Đơn vị phạt</Label>
                      <select
                        id="penalty-unit"
                        value={watchedInterest.penalty.rateUnit}
                        onChange={(e) => updateInterest({
                          penalty: {
                            ...watchedInterest.penalty!,
                            rateUnit: e.target.value as DebtPenaltyRateUnit,
                          },
                        })}
                        className="h-11 w-full rounded-xl border border-input bg-background px-3"
                      >
                        <option value="percent_day">%/ngày</option>
                        <option value="percent_year">%/năm</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {watchedInterest.type === 'flat' && (
                <div className="space-y-1.5">
                  <Label htmlFor="term-months">Số tháng lãi phẳng *</Label>
                  <Input
                    id="term-months"
                    type="number"
                    min={1}
                    value={watchedInterest.termMonths ?? 12}
                    disabled={!canEditInterestCore}
                    onChange={(e) => {
                      const termMonths = Math.max(1, parsePositiveInteger(e.target.value))
                      const next = { ...watchedInterest, termMonths }
                      setValue('interest', next, { shouldValidate: true })
                      syncFlatDueDate(next, setValue, setDateInputVal)
                    }}
                    className="h-11 rounded-xl"
                  />
                </div>
              )}

              {/* Đổi lãi suất chỉ có cho simple/compound; ẩn/khóa với flat/fixed. */}
              {(watchedInterest.type === 'simple' || watchedInterest.type === 'compound') && (
                <div className="space-y-3 rounded-xl bg-muted/40 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <Label>Đổi lãi suất</Label>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Đổi lãi suất"
                      aria-checked={showRateChangeForm}
                      onClick={() => setShowRateChangeForm((visible) => !visible)}
                      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        showRateChangeForm ? 'bg-primary' : 'bg-muted-foreground/40'
                      }`}
                    >
                      <span
                        className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          showRateChangeForm ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  {showRateChangeForm && <div className="grid min-w-0 grid-cols-2 gap-2">
                    <div className="space-y-1 min-w-0">
                      <Label htmlFor="rate-change-date">Có hiệu lực</Label>
                      <Input
                        id="rate-change-date"
                        type="date"
                        value={newRateChangeDate}
                        onChange={(e) => setNewRateChangeDate(e.target.value)}
                        className="h-10 rounded-lg"
                      />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <Label htmlFor="rate-change-value">Lãi suất mới</Label>
                      <Input
                        id="rate-change-value"
                        type="text"
                        inputMode="decimal"
                        placeholder="12.5"
                        value={newRateChangeValue}
                        onChange={(e) => setNewRateChangeValue(e.target.value)}
                        className="h-10 rounded-lg"
                      />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <Label htmlFor="rate-change-unit">Đơn vị mới</Label>
                      <select
                        id="rate-change-unit"
                        value={newRateChangeUnit}
                        onChange={(e) => setNewRateChangeUnit(e.target.value as DebtRateUnit)}
                        className="h-10 w-full rounded-lg border border-input bg-background px-3"
                      >
                        {(watchedInterest.type === 'compound' ? COMPOUND_RATE_UNITS : SIMPLE_RATE_UNITS).map((u) => (
                          <option key={u} value={u}>{RATE_UNIT_LABELS[u]}</option>
                        ))}
                      </select>
                    </div>
                    <Button type="button" variant="outline" onClick={addRateChange} className="col-span-2 h-10 w-full min-w-0 px-3">
                      Thêm
                    </Button>
                  </div>}
                  {Object.entries(watchedInterest.rateHistory ?? {}).length > 0 && (
                    <ul className="space-y-1 text-xs">
                      {Object.entries(watchedInterest.rateHistory ?? {}).map(([effectiveFrom, change]) => (
                        <li key={effectiveFrom} className="flex flex-col gap-1 rounded-lg bg-background p-2 sm:flex-row sm:items-center sm:justify-between">
                          <span className="min-w-0 break-words">{effectiveFrom}: {storedRateToDisplay(change.rate)} {RATE_UNIT_LABELS[change.rateUnit ?? 'percent_year']}</span>
                          <button type="button" onClick={() => removeRateChange(effectiveFrom)} className="self-start text-destructive underline sm:self-center">Xóa</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {interestPreview && (
                <div className="space-y-1 rounded-xl bg-muted/50 p-3 text-xs" role="status" aria-live="polite">
                  <div className="font-semibold text-foreground">Lãi ước tính đến hạn</div>
                  {interestPreview.noDueDate ? (
                    <div className="break-words text-muted-foreground">
                      Lãi dự kiến theo ngày/tháng
                      {interestPreview.noDueMonthly != null ? `: ${formatCurrency(interestPreview.noDueMonthly)}/tháng` : ''}
                    </div>
                  ) : (
                    <div className="break-words text-muted-foreground">
                      {interestPreview.estimatedInterest != null ? formatCurrency(interestPreview.estimatedInterest) : 'Chưa đủ dữ liệu'}
                    </div>
                  )}
                  {interestPreview.highRateWarning && (
                    <div role="alert" className="break-words text-amber-600 dark:text-amber-400">
                      Cảnh báo: lãi suất tương đương {interestPreview.annualEquivalentPercent!.toFixed(1)}%/năm (&gt; 20%).
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {errors.interest && <p className="text-xs text-destructive">{errors.interest.message}</p>}
        </section>

        {/* Ngày đến hạn */}
        <div className="space-y-1.5">
          <Label htmlFor="due-date">Ngày đến hạn (không bắt buộc)</Label>
          <DateInput
            id="due-date"
            value={dateInputVal}
            onChange={handleDateChange}
            disabled={interestType === 'flat'}
            className="h-11 rounded-xl text-base focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
            onClear={() => handleDateChange({ target: { value: '' } } as React.ChangeEvent<HTMLInputElement>)}
          />
        </div>

        {/* Ghi chú */}
        <div className="space-y-1.5">
          <Label htmlFor="debt-note">Ghi chú</Label>
          <Input
            id="debt-note"
            placeholder="Lãi suất, hẹn trả, điều khoản..."
            {...register('note')}
            className="h-11 rounded-xl text-base focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          {errors.note && <p className="text-xs text-destructive">{errors.note.message}</p>}
        </div>

        {initialData && (
          <div className="p-2.5 rounded-xl bg-muted/50 border border-border/60 text-xs text-muted-foreground">
            Lưu ý: Chỉnh sửa tại đây là điều chỉnh thông tin công nợ và không làm thay đổi số dư nguồn tiền. Để trả nợ
            hoặc thu hồi nợ có phát sinh dòng tiền, hãy dùng chức năng Ghi nhận trả/thu nợ hoặc Tất toán.
          </div>
        )}

        {/* Buttons */}
        <div className="pt-2 flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={onClose}
            className="h-11 px-4 touch-target"
          >
            Hủy
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting || (!isEditing && (accounts.length === 0 || isInsufficientBalance))}
            className="h-11 px-6 font-semibold touch-target"
          >
            {isSubmitting ? 'Đang lưu...' : initialData ? 'Lưu cập nhật' : 'Thêm khoản nợ'}
          </Button>
        </div>
      </form>
    </BottomSheet>
  )
}
