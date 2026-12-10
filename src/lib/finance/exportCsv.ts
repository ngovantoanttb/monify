import type { Transaction, Category, Account, Budget, Goal, Debt } from '@shared/types'
import {
  calculateAccountBalance,
  calculateNetBalance,
  calculateSavingsRate,
  calculateTotalExpense,
  calculateTotalIncome,
  DEBT_CASH_FLOW_LABELS,
  DEBT_TRANSACTION_LABELS,
  evaluateBudgetStatus,
  evaluateDebtStatus,
  filterRegularTransactions,
  evaluateGoalProgress,
  formatCurrency,
  getDebtCashFlowKind,
  getDebtInterestTransactionLabel,
  getTransactionDisplayTimestamp,
  getSavingsTransactionLabel,
  sortTransactionsByDisplayTimestampNewestFirst,
  summarizeDebtInterest,
  summarizeDebtCashFlows,
} from './index'
import {
  ACCOUNT_TYPE_LABELS,
  BUDGET_STATUS_LABELS,
  DEBT_STATUS_LABELS,
  formatDateTimeVi,
  formatDateVi,
  formatSignedCurrency,
  formatTimeVi,
} from './reportFormatters'

export interface ExportReportOptions {
  periodLabel?: string
  userName?: string
  userEmail?: string
  allTransactions?: Transaction[]
  receivedInterest?: { dailyWallet: number; savingsPlan: number }
  interestTransactions?: Transaction[]
  budgets?: Budget[]
  goals?: Goal[]
  debts?: Debt[]
  exportedAt?: number
}

function csvCell(value: string | number | undefined | null): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0'
  }
  const str = String(value ?? '').replace(/"/g, '""')
  return `"${str}"`
}

function csvRow(cells: Array<string | number | undefined | null>): string {
  return cells.map(csvCell).join(',')
}

const SECTION_DIVIDER = '------------------------------------------------------------'

/**
 * Xuất báo cáo tài chính đầy đủ ra chuỗi CSV định dạng UTF-8 có BOM (Byte Order Mark)
 * Đồng bộ cấu trúc 8 phần như bản Excel (.xlsx), bổ sung đầy đủ cột tiền phân cách hàng nghìn.
 */
export function exportTransactionsToCsv(
  transactions: Transaction[],
  categories: Category[],
  accounts: Account[],
  options: ExportReportOptions = {}
): string {
  const categoryMap = new Map(categories.map((c) => [c.id, c]))
  const accountMap = new Map(accounts.map((a) => [a.id, a]))
  const exportedAt = options.exportedAt ?? Date.now()
  const balanceSourceTransactions = options.allTransactions ?? transactions
  const totalCurrentBalance = accounts.reduce(
    (total, account) =>
      total + calculateAccountBalance(account.openingBalance, account.id, balanceSourceTransactions),
    0
  )

  const transactionIds = new Set(transactions.map((transaction) => transaction.id))
  const detailInterestTransactions = (options.interestTransactions || []).filter(
    (transaction) =>
      transaction.type === 'income' &&
      (transaction.kind === 'daily_wallet_interest' || transaction.kind === 'savings_interest') &&
      !transactionIds.has(transaction.id)
  )
  const detailTransactions = sortTransactionsByDisplayTimestampNewestFirst([
    ...transactions,
    ...detailInterestTransactions,
  ])
  const detailIncome = calculateTotalIncome(detailTransactions)
  const detailExpense = calculateTotalExpense(detailTransactions)
  const detailNetCashFlow = calculateNetBalance(detailIncome, detailExpense)

  const regularTransactions = filterRegularTransactions(transactions)
  const totalIncome =
    calculateTotalIncome(regularTransactions) + calculateTotalIncome(detailInterestTransactions)
  const totalExpense = calculateTotalExpense(regularTransactions)
  const netSavings = calculateNetBalance(totalIncome, totalExpense)
  const savingsRatePct = Math.round(calculateSavingsRate(totalIncome, netSavings) * 1000) / 10

  const incomeCount =
    regularTransactions.filter((t) => t.type === 'income').length + detailInterestTransactions.length
  const expenseCount = regularTransactions.filter((t) => t.type === 'expense').length
  const transferCount = transactions.filter((t) => t.type === 'transfer').length
  const debtCashFlows = summarizeDebtCashFlows(transactions)
  const debtInterest = summarizeDebtInterest(transactions)

  const lines: string[] = []

  // Banner & Thông tin báo cáo
  lines.push(csvRow(['BÁO CÁO TÀI CHÍNH MONIFY']))
  if (options.periodLabel) {
    lines.push(csvRow(['Kỳ báo cáo', options.periodLabel]))
  }
  if (options.userName || options.userEmail) {
    const userDisplay = [options.userName, options.userEmail].filter(Boolean).join(' - ')
    lines.push(csvRow(['Người dùng', userDisplay]))
  }
  lines.push(csvRow(['Thời gian xuất', formatDateTimeVi(exportedAt)]))
  lines.push(csvRow([SECTION_DIVIDER]))

  // I. Tổng hợp tài chính trong kỳ
  lines.push(csvRow(['I. TỔNG HỢP TÀI CHÍNH TRONG KỲ']))
  lines.push(csvRow(['Chỉ tiêu', 'Giá trị', 'Đơn vị / Ghi chú', 'Hiển thị']))
  lines.push(csvRow(['Tổng thu nhập', totalIncome, 'VND', formatCurrency(totalIncome)]))
  lines.push(csvRow(['Tổng chi tiêu', totalExpense, 'VND', formatCurrency(totalExpense)]))
  if (options.receivedInterest) {
    lines.push(csvRow(['LÃI NHẬN TRONG KỲ']))
    lines.push(csvRow([
      'Túi Thần Tài',
      options.receivedInterest.dailyWallet,
      'VND',
      formatCurrency(options.receivedInterest.dailyWallet),
    ]))
    lines.push(csvRow([
      'Gửi tiết kiệm',
      options.receivedInterest.savingsPlan,
      'VND',
      formatCurrency(options.receivedInterest.savingsPlan),
    ]))
  }
  lines.push(csvRow(['DÒNG TIỀN CÔNG NỢ (không tính vào thu nhập/chi tiêu)']))
  for (const kind of ['borrowed', 'repaid', 'lent', 'collected'] as const) {
    const total = debtCashFlows[kind]
    lines.push(csvRow([DEBT_CASH_FLOW_LABELS[kind], total.amount, `${total.count} giao dịch`, formatCurrency(total.amount)]))
  }
  lines.push(csvRow(['LÃI CÔNG NỢ TRONG KỲ']))
  lines.push(csvRow(['Lãi cho vay đã nhận', debtInterest.received, 'VND', formatCurrency(debtInterest.received)]))
  lines.push(csvRow(['Lãi đi vay đã trả', debtInterest.paid, 'VND', formatCurrency(debtInterest.paid)]))
  lines.push(csvRow(['Tiết kiệm ròng (Thu - Chi)', netSavings, 'VND', formatSignedCurrency(netSavings)]))
  lines.push(csvRow(['Tỷ lệ tiết kiệm', `${savingsRatePct}%`, '% trên tổng thu nhập', `${savingsRatePct}%`]))
  lines.push(csvRow(['Tổng số dư hiện tại', totalCurrentBalance, `${accounts.length} ví`, formatCurrency(totalCurrentBalance)]))
  lines.push(
    csvRow([
      'Tổng số giao dịch',
      detailTransactions.length,
      `Thu thường: ${incomeCount} | Chi thường: ${expenseCount} | Chuyển ví: ${transferCount} | Lãi nhận: ${detailInterestTransactions.length}`,
      `${detailTransactions.length} giao dịch`,
    ])
  )
  lines.push(csvRow([SECTION_DIVIDER]))

  // II. Cơ cấu chi tiêu theo danh mục
  const expenseByCat = new Map<string, { amount: number; count: number }>()
  const incomeByCat = new Map<string, { amount: number; count: number }>()

  for (const tx of regularTransactions) {
    if (getSavingsTransactionLabel(tx.kind)) continue
    if (tx.type === 'expense') {
      const key = tx.categoryId || 'uncategorized'
      const prev = expenseByCat.get(key) || { amount: 0, count: 0 }
      expenseByCat.set(key, { amount: prev.amount + Math.round(tx.amount), count: prev.count + 1 })
    } else if (tx.type === 'income') {
      const key = tx.categoryId || 'uncategorized'
      const prev = incomeByCat.get(key) || { amount: 0, count: 0 }
      incomeByCat.set(key, { amount: prev.amount + Math.round(tx.amount), count: prev.count + 1 })
    }
  }

  const categoryExpenseTotal = Array.from(expenseByCat.values()).reduce((sum, item) => sum + item.amount, 0)
  const categoryExpenseCount = Array.from(expenseByCat.values()).reduce((sum, item) => sum + item.count, 0)
  const categoryIncomeTotal = Array.from(incomeByCat.values()).reduce((sum, item) => sum + item.amount, 0)
  const categoryIncomeCount = Array.from(incomeByCat.values()).reduce((sum, item) => sum + item.count, 0)

  lines.push(csvRow(['II. CƠ CẤU CHI TIÊU THEO DANH MỤC']))
  lines.push(csvRow(['Danh mục', 'Số tiền hiển thị', 'Số tiền (VND)', 'Tỷ trọng (%)', 'Số giao dịch']))
  if (expenseByCat.size === 0) {
    lines.push(csvRow(['Không có khoản chi theo danh mục nào trong kỳ', formatCurrency(0), 0, '0.0%', 0]))
  } else {
    const sortedExpenseCats = Array.from(expenseByCat.entries()).sort((a, b) => b[1].amount - a[1].amount)
    for (const [catId, stat] of sortedExpenseCats) {
      const catName = catId === 'uncategorized' ? 'Chưa phân loại' : categoryMap.get(catId)?.name || 'Khác'
      const pct = categoryExpenseTotal > 0 ? ((stat.amount / categoryExpenseTotal) * 100).toFixed(1) : '0.0'
      lines.push(csvRow([catName, formatCurrency(stat.amount), stat.amount, `${pct}%`, stat.count]))
    }
    lines.push(csvRow([
      'Tổng chi tiêu theo danh mục',
      formatCurrency(categoryExpenseTotal),
      categoryExpenseTotal,
      '100.0%',
      categoryExpenseCount,
    ]))
  }
  lines.push(csvRow([SECTION_DIVIDER]))

  // III. Cơ cấu thu nhập theo danh mục
  if (incomeByCat.size > 0) {
    lines.push(csvRow(['III. CƠ CẤU THU NHẬP THEO DANH MỤC']))
    lines.push(csvRow(['Danh mục', 'Số tiền hiển thị', 'Số tiền (VND)', 'Tỷ trọng (%)', 'Số giao dịch']))
    const sortedIncomeCats = Array.from(incomeByCat.entries()).sort((a, b) => b[1].amount - a[1].amount)
    for (const [catId, stat] of sortedIncomeCats) {
      const catName = catId === 'uncategorized' ? 'Chưa phân loại' : categoryMap.get(catId)?.name || 'Khác'
      const pct = categoryIncomeTotal > 0 ? ((stat.amount / categoryIncomeTotal) * 100).toFixed(1) : '0.0'
      lines.push(csvRow([catName, formatCurrency(stat.amount), stat.amount, `${pct}%`, stat.count]))
    }
    lines.push(csvRow([
      'Tổng thu nhập theo danh mục',
      formatCurrency(categoryIncomeTotal),
      categoryIncomeTotal,
      '100.0%',
      categoryIncomeCount,
    ]))
    lines.push(csvRow([SECTION_DIVIDER]))
  }

  // IV. Tổng hợp tài khoản / ví
  if (accounts.length > 0) {
    lines.push(csvRow(['IV. TỔNG HỢP TÀI KHOẢN / VÍ']))
    lines.push(
      csvRow([
        'Tên ví',
        'Loại ví',
        'Số dư ban đầu',
        'Thu trong kỳ',
        'Chi trong kỳ',
        'Chuyển đến',
        'Chuyển đi',
        'Số dư hiện tại',
        'Số dư hiện tại (VND)',
        'Ghi chú',
      ])
    )

    for (const acc of accounts) {
      let periodIncome = 0
      let periodExpense = 0
      let periodTransferIn = 0
      let periodTransferOut = 0

      for (const tx of transactions) {
        const amt = Math.round(tx.amount)
        if (tx.accountId === acc.id) {
          if (tx.type === 'income') periodIncome += amt
          else if (tx.type === 'expense') periodExpense += amt
          else if (tx.type === 'transfer') periodTransferOut += amt
        }
        if (tx.type === 'transfer' && tx.toAccountId === acc.id) {
          periodTransferIn += amt
        }
      }

      const currentBalance = calculateAccountBalance(acc.openingBalance, acc.id, balanceSourceTransactions)

      lines.push(
        csvRow([
          acc.name,
          ACCOUNT_TYPE_LABELS[acc.type] || acc.type,
          formatCurrency(acc.openingBalance),
          formatCurrency(periodIncome),
          formatCurrency(periodExpense),
          formatCurrency(periodTransferIn),
          formatCurrency(periodTransferOut),
          formatCurrency(currentBalance),
          currentBalance,
          acc.note || '',
        ])
      )
    }

    lines.push(
      csvRow([
        'Tổng số dư các ví',
        undefined,
        '',
        '',
        '',
        '',
        '',
        formatCurrency(totalCurrentBalance),
        totalCurrentBalance,
        '',
      ])
    )
    lines.push(csvRow([SECTION_DIVIDER]))
  }

  // V. Hạn mức ngân sách
  if (options.budgets && options.budgets.length > 0) {
    const allTxsForBudget = options.allTransactions ?? transactions
    lines.push(csvRow(['V. HẠN MỨC NGÂN SÁCH']))
    lines.push(
      csvRow([
        'Tháng',
        'Danh mục',
        'Hạn mức',
        'Đã chi',
        'Còn lại',
        'Sử dụng (%)',
        'Trạng thái',
        'Hạn mức (VND)',
        'Đã chi (VND)',
      ])
    )

    const sortedBudgets = [...options.budgets].sort((a, b) => b.month.localeCompare(a.month))
    for (const b of sortedBudgets) {
      const spent = filterRegularTransactions(allTxsForBudget)
        .filter((t) => {
          if (t.type !== 'expense' || t.categoryId !== b.categoryId) return false
          const d = new Date(t.date)
          const txMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
          return txMonth === b.month
        })
        .reduce((sum, t) => sum + Math.round(t.amount), 0)

      const evalRes = evaluateBudgetStatus(b.amount, spent)
      const catName = categoryMap.get(b.categoryId)?.name || 'Khác'
      lines.push(
        csvRow([
          b.month,
          catName,
          formatCurrency(b.amount),
          formatCurrency(evalRes.spent),
          formatCurrency(evalRes.remaining),
          `${(evalRes.percentage * 100).toFixed(1)}%`,
          BUDGET_STATUS_LABELS[evalRes.status],
          Math.round(b.amount),
          evalRes.spent,
        ])
      )
    }
    lines.push(csvRow([SECTION_DIVIDER]))
  }

  // VI. Mục tiêu tiết kiệm
  if (options.goals && options.goals.length > 0) {
    lines.push(csvRow(['VI. MỤC TIÊU TIẾT KIỆM']))
    lines.push(
      csvRow([
        'Tên mục tiêu',
        'Mục tiêu',
        'Đã tích lũy',
        'Còn thiếu',
        'Tiến độ (%)',
        'Hạn hoàn thành',
        'Trạng thái',
        'Ghi chú',
      ])
    )

    for (const g of options.goals) {
      const progress = evaluateGoalProgress(g)
      lines.push(
        csvRow([
          g.name,
          formatCurrency(g.targetAmount),
          formatCurrency(g.savedAmount),
          formatCurrency(progress.remainingAmount),
          `${(progress.progressRate * 100).toFixed(1)}%`,
          formatDateVi(g.deadline),
          progress.isCompleted ? 'Đã hoàn thành' : 'Đang tích lũy',
          g.note || '',
        ])
      )
    }
    lines.push(csvRow([SECTION_DIVIDER]))
  }

  // VII. Sổ công nợ
  if (options.debts && options.debts.length > 0) {
    lines.push(csvRow(['VII. SỔ CÔNG NỢ']))
    lines.push(
      csvRow([
        'Loại',
        'Đối tác',
        'Nội dung',
        'Số tiền gốc',
        'Đã thanh toán',
        'Còn lại',
        'Ngày đến hạn',
        'Trạng thái',
        'Ghi chú',
      ])
    )

    for (const d of options.debts) {
      const evalDebt = evaluateDebtStatus(d, exportedAt)
      lines.push(
        csvRow([
          d.kind === 'borrowed' ? 'Tôi vay (Phải trả)' : 'Tôi cho vay (Phải thu)',
          d.personName,
          d.content,
          formatCurrency(d.principal),
          formatCurrency(d.paidAmount),
          formatCurrency(evalDebt.remainingAmount),
          formatDateVi(d.dueDate),
          DEBT_STATUS_LABELS[evalDebt.status],
          d.note || '',
        ])
      )
    }
    lines.push(csvRow([SECTION_DIVIDER]))
  }

  // VIII. Chi tiết giao dịch trong kỳ
  lines.push(csvRow(['VIII. CHI TIẾT GIAO DỊCH TRONG KỲ']))
  const headers = [
    'Mã giao dịch',
    'Ngày',
    'Loại',
    'Danh mục / Tên giao dịch',
    'Số tiền (VND)',
    'Ví nguồn',
    'Ví đích',
    'Ghi chú',
    'STT',
    'Giờ',
    'Số tiền hiển thị',
    'Dòng tiền hiển thị',
    'Dòng tiền ròng (VND)',
  ]
  lines.push(csvRow(headers))

  if (detailTransactions.length === 0) {
    lines.push(csvRow(['Không có giao dịch nào trong kỳ']))
  } else {
    detailTransactions.forEach((tx, idx) => {
      const displayTimestamp = getTransactionDisplayTimestamp(tx)
      const dateStr = formatDateVi(displayTimestamp)
      const timeStr = formatTimeVi(displayTimestamp)

      let typeStr = 'Chi tiêu'
      let netFlow = -Math.round(tx.amount)
      const debtKind = getDebtCashFlowKind(tx)
      const debtTypeLabel = debtKind ? 'Công nợ' : undefined
      if (debtTypeLabel) {
        typeStr = debtTypeLabel
      }
      if (tx.type === 'income') {
        typeStr = debtTypeLabel || 'Thu nhập'
        netFlow = Math.round(tx.amount)
      } else if (tx.type === 'transfer') {
        typeStr = debtTypeLabel || 'Chuyển ví'
        netFlow = 0
      } else if (!debtKind) {
        typeStr = 'Chi tiêu'
      }

      const debtInterestLabel = getDebtInterestTransactionLabel(tx)
      const categoryName = debtInterestLabel
        ? debtInterestLabel
        : debtKind
          ? DEBT_TRANSACTION_LABELS[debtKind]
        : tx.categoryId
          ? categoryMap.get(tx.categoryId)?.name || 'Khác'
          : tx.type === 'transfer'
            ? 'Chuyển tiền'
            : getSavingsTransactionLabel(tx.kind) || 'Chưa phân loại'
      const fromAccount = accountMap.get(tx.accountId)?.name || 'Ví không xác định'
      const toAccount = tx.toAccountId ? accountMap.get(tx.toAccountId)?.name || 'Ví không xác định' : ''

      lines.push(
        csvRow([
          tx.id,
          dateStr,
          typeStr,
          categoryName,
          Math.round(tx.amount),
          fromAccount,
          toAccount,
          tx.note || '',
          idx + 1,
          timeStr,
          formatCurrency(tx.amount),
          formatSignedCurrency(netFlow),
          netFlow,
        ])
      )
    })

    lines.push(
      csvRow([
        'TỔNG CỘNG',
        '',
        `${detailTransactions.length} GD`,
        '',
        detailNetCashFlow,
        `Thu: ${formatCurrency(detailIncome)}`,
        `Chi: ${formatCurrency(detailExpense)}`,
        '',
        '',
        '',
        formatCurrency(detailNetCashFlow),
        formatSignedCurrency(detailNetCashFlow),
        detailNetCashFlow,
      ])
    )
  }

  // Thêm BOM UTF-8 (\uFEFF) ở đầu file để Excel hiển thị đúng tiếng Việt
  return '\uFEFF' + lines.join('\r\n')
}

/**
 * Kích hoạt tải tệp CSV về máy người dùng
 */
export function downloadCsv(csvContent: string, fileName: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', fileName)
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1000)
}
