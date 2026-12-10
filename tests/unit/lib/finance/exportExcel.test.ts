import { describe, it, expect, vi } from 'vitest'
import { exportFinancialReportToXlsx, downloadXlsx } from '@/lib/finance/exportExcel'
import type { Transaction, Category, Account, Budget, Goal, Debt } from '@shared/types'

/**
 * Đọc các entry từ buffer ZIP (STORE) để kiểm tra XML sinh ra trong file .xlsx
 */
function readZipEntries(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder()
  const result: Record<string, string> = {}
  let pos = 0

  while (pos + 4 <= bytes.length) {
    const sig = view.getUint32(pos, true)
    if (sig !== 0x04034b50) break

    const nameLen = view.getUint16(pos + 26, true)
    const extraLen = view.getUint16(pos + 28, true)
    const compSize = view.getUint32(pos + 18, true)

    const nameStart = pos + 30
    const dataStart = nameStart + nameLen + extraLen
    const fileName = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen))
    const content = decoder.decode(bytes.subarray(dataStart, dataStart + compSize))
    result[fileName] = content

    pos = dataStart + compSize
  }

  return result
}

describe('Excel (.xlsx) Styled Report Export Test', () => {
  const categories: Category[] = [
    {
      id: 'cat_food',
      name: 'Ăn uống & Cà phê',
      type: 'expense',
      icon: 'Utensils',
      color: '#EF4444',
      isDefault: true,
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'cat_salary',
      name: 'Tiền lương',
      type: 'income',
      icon: 'Banknote',
      color: '#10B981',
      isDefault: true,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ]

  const accounts: Account[] = [
    {
      id: 'acc_wallet',
      name: 'Ví tiền mặt',
      type: 'cash',
      openingBalance: 1000000,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ]

  const transactions: Transaction[] = [
    {
      id: 'tx_1',
      type: 'expense',
      amount: 1111233344,
      date: new Date('2026-12-01T10:00:00Z').getTime(),
      accountId: 'acc_wallet',
      categoryId: 'cat_food',
      note: 'Chi tiêu lớn <test> & "note"',
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'tx_2',
      type: 'income',
      amount: 25000000,
      date: new Date('2026-12-01T08:00:00Z').getTime(),
      accountId: 'acc_wallet',
      categoryId: 'cat_salary',
      note: 'Lương',
      createdAt: 2000,
      updatedAt: 2000,
    },
  ]

  it('tạo file ZIP/.xlsx hợp lệ gồm đầy đủ thành phần OOXML và 2 sheet', () => {
    const bytes = exportFinancialReportToXlsx(transactions, categories, accounts, {
      periodLabel: 'Tháng 12/2026',
      userName: 'Test User',
    })

    // Chữ ký PK ZIP (0x50 0x4B 0x03 0x04)
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    expect(bytes[2]).toBe(0x03)
    expect(bytes[3]).toBe(0x04)

    const files = readZipEntries(bytes)
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'xl/_rels/workbook.xml.rels',
        'xl/workbook.xml',
        'xl/styles.xml',
        'xl/worksheets/sheet1.xml',
        'xl/worksheets/sheet2.xml',
      ])
    )

    expect(files['xl/workbook.xml']).toContain('Tổng quan báo cáo')
    expect(files['xl/workbook.xml']).toContain('Chi tiết giao dịch')
  })

  it('định dạng số tiền có phân cách hàng nghìn (#,##0) và màu sắc UI trong styles.xml', () => {
    const bytes = exportFinancialReportToXlsx(transactions, categories, accounts)
    const files = readZipEntries(bytes)
    const styles = files['xl/styles.xml']!

    expect(styles).toContain('numFmtId="164" formatCode="#,##0&quot; ₫&quot;"')
    expect(styles).toContain('numFmtId="165" formatCode="+#,##0&quot; ₫&quot;;-#,##0&quot; ₫&quot;;0&quot; ₫&quot;"')
    expect(styles).toContain('fgColor rgb="FF0D9488"')
    expect(styles).toContain('fgColor rgb="FF0F766E"')
  })

  it('chứa đầy đủ số liệu tổng hợp, danh mục, ví và chi tiết giao dịch đã escape XML an toàn', () => {
    const bytes = exportFinancialReportToXlsx(transactions, categories, accounts, {
      periodLabel: 'Tháng 12/2026',
    })
    const files = readZipEntries(bytes)
    const sheet1 = files['xl/worksheets/sheet1.xml']!
    const sheet2 = files['xl/worksheets/sheet2.xml']!

    expect(sheet1).toContain('BÁO CÁO TÀI CHÍNH MONIFY')
    expect(sheet1).toContain('I. TỔNG HỢP TÀI CHÍNH TRONG KỲ')
    expect(sheet1).toContain('II. CƠ CẤU CHI TIÊU THEO DANH MỤC')
    expect(sheet1).toContain('IV. TỔNG HỢP TÀI KHOẢN / VÍ')
    expect(sheet1).toContain('VIII. CHI TIẾT GIAO DỊCH TRONG KỲ')
    expect(sheet1).toContain('Chi tiêu lớn &lt;test&gt; &amp; &quot;note&quot;')
    expect(sheet1).toContain('1111233344')

    expect(sheet2).toContain('Chi tiêu lớn &lt;test&gt; &amp; &quot;note&quot;')
    expect(sheet2).toContain('pane ySplit="1"')
    expect(sheet2).toContain('TỔNG CỘNG')
  })

  it('hiển thị tên giao dịch tiết kiệm nhưng không gộp vào cơ cấu danh mục', () => {
    const date = new Date('2026-12-01T10:00:00Z').getTime()
    const savingsTransactions: Transaction[] = [
      { id: 'savings-tax', type: 'expense', amount: 5000, date, accountId: 'acc_wallet', kind: 'savings_tax', createdAt: 1, updatedAt: 1 },
      { id: 'savings-fee', type: 'expense', amount: 2000, date, accountId: 'acc_wallet', kind: 'savings_fee', createdAt: 1, updatedAt: 1 },
    ]
    const interestTransactions: Transaction[] = [
      { id: 'daily-interest', type: 'income', amount: 1000, date, accountId: 'acc_wallet', kind: 'daily_wallet_interest', createdAt: 1, updatedAt: 1 },
      { id: 'savings-interest', type: 'income', amount: 50000, date, accountId: 'acc_wallet', kind: 'savings_interest', createdAt: 1, updatedAt: 1 },
    ]
    const files = readZipEntries(exportFinancialReportToXlsx(savingsTransactions, [], accounts, {
      receivedInterest: { dailyWallet: 1000, savingsPlan: 50000 },
      interestTransactions,
    }))
    const sheet1 = files['xl/worksheets/sheet1.xml']!

    expect(sheet1).toContain('Danh mục / Tên giao dịch')
    expect(sheet1).toContain('Lãi Túi Thần Tài')
    expect(sheet1).toContain('Lãi tiết kiệm')
    expect(sheet1).toContain('Thuế lãi tiết kiệm')
    expect(sheet1).toContain('Phí tất toán tiết kiệm')
    expect(sheet1).toContain('LÃI NHẬN TRONG KỲ')
    expect(sheet1).toContain('Túi Thần Tài')
    expect(sheet1).toContain('Gửi tiết kiệm')
    expect(sheet1).not.toContain('Chưa phân loại')
    const incomeSummaryRow = sheet1.split('<row').find((row) => row.includes('Tổng thu nhập'))
    expect(incomeSummaryRow).toContain('<v>51000</v>')
    expect(incomeSummaryRow).toContain('2 giao dịch thu')
  })

  it('xuất lãi gửi tiết kiệm bằng 0 khi kỳ báo cáo chưa nhận lãi', () => {
    const files = readZipEntries(exportFinancialReportToXlsx([], [], accounts, {
      receivedInterest: { dailyWallet: 0, savingsPlan: 0 },
    }))
    const summaryRows = files['xl/worksheets/sheet1.xml']!.split('<row')
    const savingsInterestRow = summaryRows.find((row) => row.includes('Gửi tiết kiệm'))

    expect(savingsInterestRow).toContain('<v>0</v>')
  })

  it('hiển thị và sắp xếp giờ công nợ theo thời điểm thực hiện trong Excel', () => {
    const debtLater = new Date(2026, 11, 9, 16, 59).getTime()
    const ordinary = new Date(2026, 11, 9, 16, 57).getTime()
    const debtEarlier = new Date(2026, 11, 9, 16, 55).getTime()
    const files = readZipEntries(exportFinancialReportToXlsx([
      {
        id: 'debt-later',
        type: 'income',
        amount: 100,
        date: new Date(2026, 11, 9, 12).getTime(),
        accountId: 'acc_wallet',
        note: '[Thu hồi nợ] A',
        createdAt: debtLater,
        updatedAt: debtLater,
      },
      {
        id: 'ordinary',
        type: 'expense',
        amount: 100,
        date: ordinary,
        accountId: 'acc_wallet',
        createdAt: ordinary,
        updatedAt: ordinary,
      },
      {
        id: 'debt-earlier',
        type: 'expense',
        amount: 100,
        date: new Date(2026, 11, 9, 12).getTime(),
        accountId: 'acc_wallet',
        note: '[Vay tiền] A',
        createdAt: debtEarlier,
        updatedAt: debtEarlier,
      },
    ], [], accounts))
    const detailRows = files['xl/worksheets/sheet2.xml']!.split('<row')
    const laterRowIndex = detailRows.findIndex((row) => row.includes('debt-later'))
    const ordinaryRowIndex = detailRows.findIndex((row) => row.includes('ordinary'))
    const earlierRowIndex = detailRows.findIndex((row) => row.includes('debt-earlier'))

    expect(laterRowIndex).toBeLessThan(ordinaryRowIndex)
    expect(ordinaryRowIndex).toBeLessThan(earlierRowIndex)
    expect(detailRows[laterRowIndex]).toContain('16:59')
  })

  it('tách số liệu công nợ khỏi tổng thu chi và phân loại giao dịch trong Excel', () => {
    const date = new Date('2026-12-01T10:00:00Z').getTime()
    const debtTransactions: Transaction[] = [
      { id: 'expense', type: 'expense', amount: 100, date, accountId: 'acc_wallet', categoryId: 'cat_food', createdAt: 1, updatedAt: 1 },
      { id: 'income', type: 'income', amount: 300, date, accountId: 'acc_wallet', categoryId: 'cat_salary', createdAt: 1, updatedAt: 1 },
      { id: 'lent', type: 'expense', amount: 500, date, accountId: 'acc_wallet', categoryId: 'cat_food', note: '[Cho vay] B', createdAt: 1, updatedAt: 1 },
      { id: 'repaid', type: 'expense', amount: 200, date, accountId: 'acc_wallet', categoryId: 'cat_food', debtId: 'd1', kind: 'interest', note: '[Trả nợ] A', createdAt: 1, updatedAt: 1 },
      { id: 'collected', type: 'income', amount: 250, date, accountId: 'acc_wallet', categoryId: 'cat_salary', kind: 'interest', note: '[Thu hồi nợ] B', createdAt: 1, updatedAt: 1 },
      { id: 'borrowed', type: 'income', amount: 400, date, accountId: 'acc_wallet', categoryId: 'cat_salary', note: '[Vay tiền] A', createdAt: 1, updatedAt: 1 },
    ]
    const files = readZipEntries(exportFinancialReportToXlsx(debtTransactions, categories, accounts))
    const sheet1 = files['xl/worksheets/sheet1.xml']!
    const sheet2 = files['xl/worksheets/sheet2.xml']!
    const getSummaryRow = (label: string) =>
      sheet1.match(new RegExp(`<row r="\\d+"[^>]*>.*?<t xml:space="preserve">${label}</t>.*?</row>`))?.[0]
    const sheet1Rows = Array.from(sheet1.matchAll(/<row\b[^>]*>.*?<\/row>/g), ([row]) => row)

    expect(getSummaryRow('Tổng thu nhập')).toContain('<v>300</v>')
    expect(getSummaryRow('Tổng chi tiêu')).toContain('<v>100</v>')
    expect(getSummaryRow('Tổng số dư hiện tại')).toContain('<v>1000150</v>')
    expect(sheet1).not.toContain('Tổng chuyển ví')
    expect(getSummaryRow('Vay')).toContain('<v>400</v>')
    expect(getSummaryRow('Trả nợ')).toContain('<v>200</v>')
    expect(getSummaryRow('Cho vay')).toContain('<v>500</v>')
    expect(getSummaryRow('Thu hồi')).toContain('<v>250</v>')
    expect(getSummaryRow('Lãi cho vay đã nhận')).toContain('<v>250</v>')
    expect(getSummaryRow('Lãi đi vay đã trả')).toContain('<v>200</v>')
    expect(
      sheet1Rows.some(
        (row) =>
          row.includes('<t xml:space="preserve">Công nợ</t>') &&
          row.includes('0 giao dịch công nợ')
      )
    ).toBe(false)
    expect(sheet1).not.toContain('Vay nhận')
    expect(sheet1).not.toContain('Đã trả nợ')
    expect(sheet1).not.toContain('Thu hồi cho vay')
    expect(sheet2.match(/<t xml:space="preserve">Công nợ<\/t>/g)).toHaveLength(4)
    expect(sheet2).toContain('Cho vay')
    expect(sheet2).toContain('Lãi đi vay')
    expect(sheet2).toContain('Lãi cho vay')
    expect(sheet2).toContain('Vay')
  })

  it('bao phủ nhánh trống, không phân loại, fallback, chuyển ví, ngân sách, mục tiêu, công nợ và escape XML', () => {
    const mixedCategories: Category[] = [
      ...categories,
      { id: 'cat_food2', name: 'Ăn uống 2', type: 'expense', icon: 'Utensils', color: '#000', isDefault: false, createdAt: 1, updatedAt: 1 },
    ]
    const mixedAccounts: Account[] = [
      { id: 'acc_wallet', name: 'Ví tiền mặt', type: 'cash', openingBalance: 1000000, createdAt: 1, updatedAt: 1 },
      { id: 'acc_bank', name: 'Ngân hàng', type: 'bank', openingBalance: -5000, createdAt: 1, updatedAt: 1, note: 'Ghi chú ví' },
      { id: 'acc_x', name: 'Lạ', type: 'crypto' as Account['type'], openingBalance: 0, createdAt: 1, updatedAt: 1 },
    ]
    const date = new Date('2026-12-01T10:00:00Z').getTime()
    const mixedTransactions: Transaction[] = [
      { id: 'e1', type: 'expense', amount: 10000, date, accountId: 'acc_wallet', categoryId: 'cat_food', note: `\u0000Chi\u000B`, createdAt: 1, updatedAt: 1 },
      { id: 'e2', type: 'expense', amount: 5000, date, accountId: 'acc_bank', categoryId: 'missing', createdAt: 1, updatedAt: 1 },
      { id: 'e3', type: 'expense', amount: 3000, date, accountId: 'acc_wallet', categoryId: 'cat_food2', createdAt: 1, updatedAt: 1 },
      { id: 'e4', type: 'expense', amount: 0, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 },
      { id: 'i1', type: 'income', amount: 20000, date, accountId: 'acc_wallet', categoryId: 'cat_salary', createdAt: 1, updatedAt: 1 },
      { id: 'i2', type: 'income', amount: 7000, date, accountId: 'acc_bank', categoryId: 'missing_income', createdAt: 1, updatedAt: 1 },
      { id: 'i3', type: 'income', amount: 0, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 },
      { id: 't1', type: 'transfer', amount: 1000, date, accountId: 'acc_bank', toAccountId: 'acc_wallet', createdAt: 1, updatedAt: 1 },
      { id: 't2', type: 'transfer', amount: 1000, date, accountId: 'acc_wallet', toAccountId: 'unknown', createdAt: 1, updatedAt: 1 },
      { id: 't3', type: 'transfer', amount: 1000, date, accountId: 'unknown', createdAt: 1, updatedAt: 1 },
    ]
    const budgets: Budget[] = [
      { id: 'b1', month: '2026-12', categoryId: 'cat_food', amount: 1000, createdAt: 1, updatedAt: 1 },
      { id: 'b2', month: '2026-12', categoryId: 'cat_food', amount: 100, createdAt: 1, updatedAt: 1 },
      { id: 'b3', month: '2026-12', categoryId: 'missing', amount: 1000, createdAt: 1, updatedAt: 1 },
      { id: 'b4', month: '2026-11', categoryId: 'cat_food', amount: 1000, createdAt: 1, updatedAt: 1 },
      { id: 'b5', month: '2026-12', categoryId: 'cat_food', amount: 10000, createdAt: 1, updatedAt: 1 },
    ]
    const goals: Goal[] = [
      { id: 'g1', name: 'Đã xong', targetAmount: 1000, savedAmount: 1000, createdAt: 1, updatedAt: 1, note: '' },
      { id: 'g2', name: 'Đang làm', targetAmount: 1000, savedAmount: 0, createdAt: 1, updatedAt: 1, note: 'ghi chú', deadline: date },
    ]
    const debts: Debt[] = [
      { id: 'd1', kind: 'borrowed', personName: 'A', content: 'x', principal: 1000, paidAmount: 1000, createdAt: 1, updatedAt: 1, note: '' },
      { id: 'd2', kind: 'lent', personName: 'B', content: 'y', principal: 1000, paidAmount: 0, dueDate: date, createdAt: 1, updatedAt: 1, note: 'n' },
      { id: 'd3', kind: 'borrowed', personName: 'C', content: 'z', principal: 1000, paidAmount: 0, createdAt: 1, updatedAt: 1 },
      { id: 'd4', kind: 'borrowed', personName: 'D', content: 'w', principal: 1000, paidAmount: 0, dueDate: 1, createdAt: 1, updatedAt: 1 },
    ]

    const bytes = exportFinancialReportToXlsx(mixedTransactions, mixedCategories, mixedAccounts, {
      exportedAt: 1_000_000_000,
      periodLabel: 'Tháng 12/2026',
      userEmail: 'u@x.vn',
      allTransactions: mixedTransactions,
      budgets,
      goals,
      debts,
    })
    const sheet1 = readZipEntries(bytes)['xl/worksheets/sheet1.xml']!
    expect(sheet1).toContain('Chưa phân loại')
    expect(sheet1).toContain('Khác')
    expect(sheet1).toContain('Chuyển tiền')
    expect(sheet1).toContain('Ví không xác định')
    expect(sheet1).toContain('crypto')
    expect(sheet1).toContain('V. HẠN MỨC NGÂN SÁCH')
    expect(sheet1).toContain('VI. MỤC TIÊU TIẾT KIỆM')
    expect(sheet1).toContain('VII. SỔ CÔNG NỢ')
    expect(sheet1).toContain('u@x.vn')
    expect(sheet1).not.toContain('\u0000')
    expect(sheet1).not.toContain('\u000B')
  })

  it('bao phủ không có chi/thu, tổng 0, netSavings dương/âm/bằng 0 và số không hữu hạn', () => {
    const empty = exportFinancialReportToXlsx([], categories, accounts)
    expect(readZipEntries(empty)['xl/worksheets/sheet1.xml']!).toContain('Không có khoản chi theo danh mục nào trong kỳ')
    expect(readZipEntries(empty)['xl/worksheets/sheet1.xml']!).toContain('Không có giao dịch nào trong kỳ')

    const date = new Date('2026-12-01T10:00:00Z').getTime()
    const zeroExpense: Transaction[] = [{ id: 'z', type: 'expense', amount: 0, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 }]
    const zeroSheet = readZipEntries(exportFinancialReportToXlsx(zeroExpense, categories, accounts))['xl/worksheets/sheet1.xml']!
    expect(zeroSheet).not.toContain('Không có khoản chi theo danh mục nào trong kỳ')

    const netZero: Transaction[] = [
      { id: 'i', type: 'income', amount: 1000, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 },
      { id: 'e', type: 'expense', amount: 1000, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 },
    ]
    expect(() => exportFinancialReportToXlsx(netZero, categories, accounts)).not.toThrow()

    const netNeg: Transaction[] = [{ id: 'e', type: 'expense', amount: 1000, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 }]
    expect(() => exportFinancialReportToXlsx(netNeg, categories, accounts)).not.toThrow()

    const nanTx: Transaction[] = [{ id: 'n', type: 'expense', amount: Number.NaN, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 }]
    expect(() => exportFinancialReportToXlsx(nanTx, categories, accounts)).not.toThrow()
  })

  it('bao phủ tổng thu = 0 trong khi có thu và hạn mức không dùng allTransactions', () => {
    const date = new Date('2026-12-01T10:00:00Z').getTime()
    const zeroIncome: Transaction[] = [{ id: 'i', type: 'income', amount: 0, date, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 }]
    expect(() => exportFinancialReportToXlsx(zeroIncome, categories, accounts)).not.toThrow()

    const expense: Transaction[] = [{ id: 'e', type: 'expense', amount: 100, date, accountId: 'acc_wallet', categoryId: 'cat_food', createdAt: 1, updatedAt: 1 }]
    const budgets: Budget[] = [{ id: 'b', month: '2026-12', categoryId: 'cat_food', amount: 100, createdAt: 1, updatedAt: 1 }]
    expect(() => exportFinancialReportToXlsx(expense, categories, accounts, { budgets })).not.toThrow()
  })

  it('downloadXlsx tải .xlsx về máy', () => {
    vi.useFakeTimers()
    const createObjectURL = vi.fn(() => 'blob:xlsx')
    const revokeObjectURL = vi.fn()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })

    downloadXlsx(new Uint8Array([1, 2, 3]), 'report.xlsx')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(clickSpy).toHaveBeenCalledOnce()
    expect(document.querySelector('a[download="report.xlsx"]')).toBeNull()
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:xlsx')

    clickSpy.mockRestore()
    Object.defineProperty(URL, 'createObjectURL', { value: originalCreate, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: originalRevoke, configurable: true })
    vi.useRealTimers()
  })
})

