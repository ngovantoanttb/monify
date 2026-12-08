import { z } from 'zod'

export const DEBT_INTEREST_TYPES = ['none', 'simple', 'compound', 'flat', 'fixed'] as const
export const DEBT_RATE_UNITS = [
  'percent_year',
  'percent_month',
  'percent_day',
  'k_per_million_day',
] as const
export const DEBT_COMPOUNDING_PERIODS = ['day', 'month', 'quarter', 'year'] as const
export const DEBT_REPAYMENT_METHODS = ['lump_sum', 'amortized'] as const
export const DEBT_PENALTY_RATE_UNITS = ['percent_year', 'percent_day'] as const

const MAX_DEBT_MONEY = 1_000_000_000_000
const MAX_ANNUAL_RATE_PERCENT = 1000

function annualRatePercent(rate: number, rateUnit: (typeof DEBT_RATE_UNITS)[number]): number {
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

/**
 * Kiểm tra chuỗi ngày nghiệp vụ theo định dạng YYYY-MM-DD và là ngày có thật.
 */
export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export const dateStringSchema = z
  .string()
  .refine(isValidDateString, 'Ngày phải có định dạng YYYY-MM-DD hợp lệ')

const rateSchema = z
  .number({ error: 'Vui lòng nhập lãi suất' })
  .int('Lãi suất phải là số nguyên × 10^4')
  .min(0, 'Lãi suất không được âm')

const rateUnitSchema = z.enum(DEBT_RATE_UNITS, {
  error: (issue) => issue.input === undefined
    ? 'Vui lòng chọn đơn vị lãi suất'
    : 'Đơn vị lãi suất không hợp lệ',
})

const penaltySchema = z.object({
  rate: rateSchema,
  rateUnit: z.enum(DEBT_PENALTY_RATE_UNITS, {
    error: (issue) => issue.input === undefined
      ? 'Vui lòng chọn đơn vị lãi phạt'
      : 'Đơn vị lãi phạt không hợp lệ',
  }),
})

const rateChangeSchema = z.object({
  rate: rateSchema,
  rateUnit: rateUnitSchema,
})

export const debtInterestSchema = z
  .object({
    type: z.enum(DEBT_INTEREST_TYPES, {
      error: (issue) => issue.input === undefined
        ? 'Vui lòng chọn loại lãi'
        : 'Loại lãi không hợp lệ',
    }),
    rate: rateSchema.optional(),
    rateUnit: rateUnitSchema.optional(),
    dayCountBasis: z.union([z.literal(360), z.literal(365)]).optional(),
    compoundingPeriod: z.enum(DEBT_COMPOUNDING_PERIODS).optional(),
    repaymentMethod: z.enum(DEBT_REPAYMENT_METHODS).optional(),
    termMonths: z
      .number({ error: 'Vui lòng nhập số tháng' })
      .int('Số tháng phải là số nguyên')
      .positive('Số tháng phải lớn hơn 0')
      .max(600, 'Số tháng không được vượt quá 600 (50 năm)')
      .optional(),
    fixedAmount: z
      .number({ error: 'Vui lòng nhập số tiền lãi cố định' })
      .int('Số tiền lãi cố định phải là số nguyên')
      .positive('Số tiền lãi cố định phải lớn hơn 0')
      .max(MAX_DEBT_MONEY, 'Số tiền lãi cố định không được vượt quá 10^12 VND')
      .optional(),
    startDate: dateStringSchema.optional(),
    penalty: penaltySchema.optional(),
    rateHistory: z.record(dateStringSchema, rateChangeSchema).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'none') return

    if (!data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'Vui lòng chọn ngày bắt đầu tính lãi',
      })
    }

    if (data.rate === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rate'],
        message: 'Vui lòng nhập lãi suất',
      })
    } else if (data.type !== 'fixed' && data.rate <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rate'],
        message: 'Lãi suất phải lớn hơn 0',
      })
    }

    if (
      data.type !== 'fixed' &&
      data.rate !== undefined &&
      data.rateUnit &&
      annualRatePercent(data.rate, data.rateUnit) > MAX_ANNUAL_RATE_PERCENT
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rate'],
        message: 'Lãi suất không được vượt quá 1000%/năm tương đương',
      })
    }

    if (
      data.penalty &&
      data.penalty.rate > 0 &&
      annualRatePercent(data.penalty.rate, data.penalty.rateUnit) > MAX_ANNUAL_RATE_PERCENT
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['penalty', 'rate'],
        message: 'Lãi phạt không được vượt quá 1000%/năm tương đương',
      })
    }

    if (!data.rateUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rateUnit'],
        message: 'Vui lòng chọn đơn vị lãi suất',
      })
    }

    if (data.type === 'compound' || data.type === 'flat') {
      if (
        data.rateUnit &&
        data.rateUnit !== 'percent_year' &&
        data.rateUnit !== 'percent_month'
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rateUnit'],
          message: 'Lãi ghép và lãi phẳng chỉ hỗ trợ %/năm hoặc %/tháng',
        })
      }
    }

    if (data.type === 'compound') {
      if (!data.compoundingPeriod) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['compoundingPeriod'],
          message: 'Vui lòng chọn chu kỳ ghép lãi',
        })
      } else if (data.compoundingPeriod === 'day') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['compoundingPeriod'],
          message: 'Đợt này chưa hỗ trợ lãi ghép theo ngày',
        })
      }
    }

    if (data.type === 'flat') {
      if (!data.termMonths) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['termMonths'],
          message: 'Vui lòng nhập số tháng của khoản lãi phẳng',
        })
      }
    }

    if (data.type === 'fixed' && !data.fixedAmount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fixedAmount'],
        message: 'Vui lòng nhập số tiền lãi cố định',
      })
    }

    if (data.rateHistory && data.startDate) {
      for (const [effectiveFrom, change] of Object.entries(data.rateHistory)) {
        if (effectiveFrom <= data.startDate) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['rateHistory', effectiveFrom],
            message: 'Ngày đổi lãi suất phải sau ngày bắt đầu tính lãi',
          })
        }
        if (change.rate <= 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['rateHistory', effectiveFrom, 'rate'],
            message: 'Lãi suất sau khi đổi phải lớn hơn 0',
          })
        } else if (annualRatePercent(change.rate, change.rateUnit) > MAX_ANNUAL_RATE_PERCENT) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['rateHistory', effectiveFrom, 'rate'],
            message: 'Lãi suất sau khi đổi không được vượt quá 1000%/năm tương đương',
          })
        }
      }
    }

    for (const [effectiveFrom, change] of Object.entries(data.rateHistory ?? {})) {
      if (data.type === 'flat' || data.type === 'fixed') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rateHistory', effectiveFrom],
          message: 'Lãi phẳng và lãi cố định không hỗ trợ đổi lãi suất',
        })
      } else if (
        data.type === 'compound' &&
        change.rateUnit !== 'percent_year' &&
        change.rateUnit !== 'percent_month'
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rateHistory', effectiveFrom, 'rateUnit'],
          message: 'Lãi ghép chỉ hỗ trợ đổi sang %/năm hoặc %/tháng',
        })
      }
    }
  })

export type DebtInterestFormValues = z.infer<typeof debtInterestSchema>

export const debtSchema = z
  .object({
    kind: z.enum(['borrowed', 'lent'], {
      error: 'Vui lòng chọn loại khoản nợ (Tôi vay hoặc Tôi cho vay)',
    }),
    personName: z
      .string()
      .min(1, 'Vui lòng nhập tên người liên quan')
      .max(100, 'Tên người liên quan tối đa 100 ký tự'),
    content: z
      .string()
      .min(1, 'Vui lòng nhập nội dung khoản nợ')
      .max(300, 'Nội dung tối đa 300 ký tự'),
    principal: z
      .number({ error: 'Vui lòng nhập số tiền gốc' })
      .int('Số tiền gốc phải là số nguyên')
      .positive('Số tiền gốc phải lớn hơn 0')
      .max(MAX_DEBT_MONEY, 'Số tiền gốc không được vượt quá 10^12 VND'),
    paidAmount: z
      .number({ error: 'Vui lòng nhập số tiền đã thanh toán' })
      .int('Số tiền đã thanh toán phải là số nguyên')
      .min(0, 'Số tiền đã thanh toán không được âm')
      .max(MAX_DEBT_MONEY, 'Số tiền đã thanh toán không được vượt quá 10^12 VND'),
    dueDate: z.number().optional().nullable(),
    note: z.string().max(300, 'Ghi chú tối đa 300 ký tự').optional().or(z.literal('')),
    interest: debtInterestSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.paidAmount > data.principal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidAmount'],
        message: 'Số tiền đã thanh toán không được vượt quá số tiền gốc',
      })
    }
    if (data.dueDate) {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      if (data.dueDate < today.getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dueDate'],
          message: 'Ngày đến hạn không được nhỏ hơn ngày hiện tại',
        })
      }
    }
  })

export type DebtFormValues = z.infer<typeof debtSchema>

export const createDebtSchema = debtSchema.and(
  z.object({
    accountId: z.string().min(1, 'Vui lòng chọn nguồn tiền để cộng/trừ'),
  })
).superRefine((data, ctx) => {
  if (data.interest && data.interest.type !== 'none' && data.paidAmount > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['paidAmount'],
      message: 'Khoản nợ có lãi phải bắt đầu với số tiền đã thanh toán bằng 0',
    })
  }
})

export type CreateDebtFormValues = z.infer<typeof createDebtSchema>

export const debtPaymentSchema = z.object({
  accountId: z.string().min(1, 'Vui lòng chọn nguồn tiền'),
  mode: z.enum(['payment', 'settle']),
  amount: z
    .number({ error: 'Vui lòng nhập số tiền giao dịch' })
    .int('Số tiền phải là số nguyên')
    .positive('Số tiền giao dịch phải lớn hơn 0')
    .max(MAX_DEBT_MONEY, 'Số tiền giao dịch không được vượt quá 10^12 VND'),
  paymentDate: dateStringSchema.optional(),
  note: z.string().max(500, 'Ghi chú tối đa 500 ký tự').optional().or(z.literal('')),
})

export type DebtPaymentFormValues = z.infer<typeof debtPaymentSchema>
