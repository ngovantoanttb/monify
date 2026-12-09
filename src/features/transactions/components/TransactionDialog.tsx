import React from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { transactionSchema, type TransactionFormInput, type TransactionFormValues } from '../schemas/transactionSchema'
import { BottomSheet } from '@/components/shared/BottomSheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Account, Category, Transaction, TransactionType } from '@shared/types'
import { formatVndInput, parseVndInput } from '@/lib/finance/currencyInput'
import { MoneyInputFrame } from '@/components/shared/MoneyInputFrame'
import { useAuthStore } from '@/stores/auth'
import { calculateAccountBalance, formatCurrency } from '@/lib/finance'
import {
  useUserSettingsStore,
  resolveDefaultAccountId,
  sortAccountsWithDefault,
} from '@/stores/userSettings'

interface TransactionDialogProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (values: TransactionFormValues) => Promise<void>
  initialData?: Transaction | null
  accounts: Account[]
  categories: Category[]
  transactions?: Transaction[]
  isLoading?: boolean
}

export function TransactionDialog({
  isOpen,
  onClose,
  onSubmit,
  initialData,
  accounts,
  categories,
  transactions = [],
  isLoading = false,
}: TransactionDialogProps) {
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
    () => resolveDefaultAccountId(accounts, defaultAccountId, [initialData?.accountId || '', initialData?.toAccountId || '']),
    [accounts, defaultAccountId, initialData?.accountId, initialData?.toAccountId]
  )
  const orderedAccounts = React.useMemo(
    () => sortAccountsWithDefault(accounts, defaultAccountId, [initialData?.accountId || '', initialData?.toAccountId || '']),
    [accounts, defaultAccountId, initialData?.accountId, initialData?.toAccountId]
  )

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<TransactionFormInput, unknown, TransactionFormValues>({
    resolver: zodResolver(transactionSchema),
    defaultValues: {
      type: 'expense',
      amount: 0,
      date: Date.now(),
      accountId: resolvedDefaultAccountId,
      categoryId: categories.find((c) => c.type === 'expense')?.id || '',
      toAccountId: '',
      note: '',
    },
  })

  const selectedType = watch('type')
  const [formattedAmount, setFormattedAmount] = React.useState('')
  const [submitError, setSubmitError] = React.useState('')
  const submitLock = React.useRef(false)

  React.useEffect(() => {
    if (initialData) {
      reset({
        type: initialData.type,
        amount: initialData.amount,
        date: initialData.date,
        accountId: initialData.accountId,
        categoryId: initialData.categoryId || '',
        toAccountId: initialData.toAccountId || '',
        note: initialData.note || '',
      })
      setFormattedAmount(formatVndInput(initialData.amount))
    } else {
      const fallbackToAccount = accounts.find((a) => a.id !== resolvedDefaultAccountId)?.id || ''
      reset({
        type: 'expense',
        amount: 0,
        date: Date.now(),
        accountId: resolvedDefaultAccountId,
        categoryId: categories.find((c) => c.type === 'expense')?.id || '',
        toAccountId: fallbackToAccount,
        note: '',
      })
      setFormattedAmount('')
    }
  }, [initialData, accounts, categories, resolvedDefaultAccountId, reset, isOpen])

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const num = parseVndInput(e.target.value)
    setValue('amount', num)
    setFormattedAmount(num ? formatVndInput(num) : '')
  }

  const handleTypeSelect = (type: TransactionType) => {
    setSubmitError('')
    setValue('type', type)
    if (type !== 'transfer') {
      const defaultCat = categories.find((c) => c.type === type)?.id || ''
      setValue('categoryId', defaultCat)
    }
  }

  const handleFormSubmit = async (data: TransactionFormValues) => {
    if (submitLock.current || isLoading) return
    submitLock.current = true
    setSubmitError('')
    try {
      await onSubmit(data)
      onClose()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Không thể lưu giao dịch. Vui lòng thử lại.')
    } finally {
      submitLock.current = false
    }
  }

  const filteredCategories = categories.filter((c) => c.type === selectedType)

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={initialData ? 'Sửa giao dịch' : 'Thêm giao dịch mới'}>
      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4 w-full min-w-0">
        {/* Loại giao dịch: 3 nút chọn nhanh */}
        <div className="grid grid-cols-3 gap-2 p-1 bg-muted rounded-xl">
          <button
            type="button"
            onClick={() => handleTypeSelect('expense')}
            className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors touch-target text-center truncate px-1 ${
              selectedType === 'expense'
                ? 'bg-red-600 text-white shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Chi tiêu
          </button>
          <button
            type="button"
            onClick={() => handleTypeSelect('income')}
            className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors touch-target text-center truncate px-1 ${
              selectedType === 'income'
                ? 'bg-green-600 text-white shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Thu nhập
          </button>
          <button
            type="button"
            onClick={() => handleTypeSelect('transfer')}
            className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors touch-target text-center truncate px-1 ${
              selectedType === 'transfer'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Chuyển ví
          </button>
        </div>

        {/* Ô số tiền lớn ở đầu form (Mobile first UX) */}
        <div className="space-y-1">
          <Label htmlFor="amount-display">Số tiền (₫) *</Label>
          <MoneyInputFrame>
            <input
              id="amount-display"
              type="text"
              inputMode="numeric"
              placeholder="0"
              value={formattedAmount}
              onChange={handleAmountChange}
              className="h-14 py-2 text-2xl tracking-tight text-foreground"
            />
          </MoneyInputFrame>
          {errors.amount && <p className="text-xs text-destructive">{errors.amount.message}</p>}
          {submitError && <p role="alert" className="text-xs text-destructive">{submitError}</p>}
        </div>

        {/* Danh mục (chỉ hiện khi Thu hoặc Chi) */}
        {selectedType !== 'transfer' && (
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="tx-category">Danh mục *</Label>
            <select
              id="tx-category"
              className="block h-11 w-full min-w-0 max-w-full box-border rounded-lg border border-input bg-background px-3 py-2 text-base touch-target"
              {...register('categoryId')}
            >
              <option value="">-- Chọn danh mục --</option>
              {filteredCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
            {errors.categoryId && <p className="text-xs text-destructive">{errors.categoryId.message}</p>}
          </div>
        )}

        {/* Ví thanh toán (hoặc Ví nguồn nếu là Chuyển khoản) */}
        <div className="space-y-1.5 min-w-0">
          <Label htmlFor="tx-account">{selectedType === 'transfer' ? 'Từ ví *' : 'Ví thanh toán *'}</Label>
          <select
            id="tx-account"
            onFocus={() => setSubmitError('')}
            className="block h-11 w-full min-w-0 max-w-full box-border rounded-lg border border-input bg-background px-3 py-2 text-base touch-target"
            {...register('accountId')}
          >
            <option value="">-- Chọn ví --</option>
            {orderedAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({formatCurrency(calculateAccountBalance(acc.openingBalance, acc.id, transactions))})
                {acc.id === defaultAccountId ? ' (Mặc định)' : ''}
              </option>
            ))}
          </select>
          {errors.accountId && <p className="text-xs text-destructive">{errors.accountId.message}</p>}
        </div>

        {/* Ví đích (chỉ khi Chuyển ví) */}
        {selectedType === 'transfer' && (
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="tx-to-account">Đến ví *</Label>
            <select
              id="tx-to-account"
              onFocus={() => setSubmitError('')}
              className="block h-11 w-full min-w-0 max-w-full box-border rounded-lg border border-input bg-background px-3 py-2 text-base touch-target"
              {...register('toAccountId')}
            >
              <option value="">-- Chọn ví nhận --</option>
              {orderedAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatCurrency(calculateAccountBalance(acc.openingBalance, acc.id, transactions))})
                </option>
              ))}
            </select>
            {errors.toAccountId && <p className="text-xs text-destructive">{errors.toAccountId.message}</p>}
          </div>
        )}

        {/* Ngày giao dịch */}
        <div className="space-y-1.5 min-w-0">
          <Label htmlFor="tx-date">Ngày và giờ giao dịch *</Label>
          <Controller
            control={control}
            name="date"
            render={({ field }) => {
              const dateValue = typeof field.value === 'number' || typeof field.value === 'string'
                ? field.value
                : Date.now()
              const dateObj = new Date(dateValue)
              const dateString = [
                dateObj.getFullYear(),
                String(dateObj.getMonth() + 1).padStart(2, '0'),
                String(dateObj.getDate()).padStart(2, '0'),
              ].join('-')
              const timeString = [
                String(dateObj.getHours()).padStart(2, '0'),
                String(dateObj.getMinutes()).padStart(2, '0'),
              ].join(':')
              return (
                <Input
                  id="tx-date"
                  type="datetime-local"
                  value={`${dateString}T${timeString}`}
                  onChange={(e) => {
                    const parsed = new Date(e.target.value).getTime()
                    field.onChange(parsed || Date.now())
                  }}
                  className="touch-target"
                />
              )
            }}
          />
          {errors.date && <p className="text-xs text-destructive">{errors.date.message}</p>}
        </div>

        {/* Ghi chú */}
        <div className="space-y-1.5">
          <Label htmlFor="tx-note">Ghi chú</Label>
          <Input id="tx-note" placeholder="Mua gì, ở đâu, với ai... (không bắt buộc)" {...register('note')} />
          {errors.note && <p className="text-xs text-destructive">{errors.note.message}</p>}
        </div>

        {/* Submit Actions */}
        <div className="flex items-center justify-end gap-3 pt-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={isLoading} className="touch-target">
            Hủy
          </Button>
          <Button type="submit" variant="brand" disabled={isLoading} className="touch-target">
            {isLoading ? 'Đang lưu...' : initialData ? 'Cập nhật' : 'Lưu giao dịch'}
          </Button>
        </div>
      </form>
    </BottomSheet>
  )
}

