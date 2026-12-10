import { describe, it, expect, vi } from 'vitest'
import { exportTransactionsToCsv, downloadCsv } from '@/lib/finance/exportCsv'
import { formatTimeVi } from '@/lib/finance/reportFormatters'
import type { Transaction, Category, Account } from '@shared/types'

describe('CSV Export with UTF-8 BOM Test', () => {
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
      name: 'Tiền lương chính thức',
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
    {
      id: 'acc_bank',
      name: 'Tài khoản Vietcombank',
      type: 'bank',
      openingBalance: 50000000,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ]

  const transactions: Transaction[] = [
    {
      id: 'tx_1',
      type: 'expense',
      amount: 45000,
      date: new Date('2026-11-20T10:00:00Z').getTime(),
      accountId: 'acc_wallet',
      categoryId: 'cat_food',
      note: 'Phở bò "đặc biệt"',
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'tx_2',
      type: 'income',
      amount: 25000000,
      date: new Date('2026-11-05T08:00:00Z').getTime(),
      accountId: 'acc_bank',
      categoryId: 'cat_salary',
      note: 'Lương tháng 10',
      createdAt: 2000,
      updatedAt: 2000,
    },
    {
      id: 'tx_3',
      type: 'transfer',
      amount: 2000000,
      date: new Date('2026-11-10T12:00:00Z').getTime(),
      accountId: 'acc_bank',
      toAccountId: 'acc_wallet',
      note: 'Rút tiền ATM',
      createdAt: 3000,
      updatedAt: 3000,
    },
  ]

  it('bắt đầu bằng ký tự BOM UTF-8 (\\uFEFF) cho Excel', () => {
    const csv = exportTransactionsToCsv(transactions, categories, accounts)
    expect(csv.startsWith('\uFEFF')).toBe(true)
  })

  it('chứa đầy đủ các cột tiêu đề tiếng Việt', () => {
    const csv = exportTransactionsToCsv(transactions, categories, accounts)
    expect(csv).toContain('"Mã giao dịch","Ngày","Loại","Danh mục / Tên giao dịch","Số tiền (VND)","Ví nguồn","Ví đích","Ghi chú"')
  })

  it('ánh xạ đúng tên danh mục và tên ví tiếng Việt', () => {
    const csv = exportTransactionsToCsv(transactions, categories, accounts)
    expect(csv).toContain('"Ăn uống & Cà phê"')
    expect(csv).toContain('"Ví tiền mặt"')
    expect(csv).toContain('"Tiền lương chính thức"')
    expect(csv).toContain('"Tài khoản Vietcombank"')
  })

  it('escape dấu nháy kép trong ghi chú một cách an toàn', () => {
    const csv = exportTransactionsToCsv(transactions, categories, accounts)
    // Phở bò "đặc biệt" -> Phở bò ""đặc biệt""
    expect(csv).toContain('"Phở bò ""đặc biệt"""')
  })

  it('xử lý giao dịch chuyển tiền có ví đích', () => {
    const csv = exportTransactionsToCsv(transactions, categories, accounts)
    expect(csv).toContain('"Chuyển ví","Chuyển tiền",2000000,"Tài khoản Vietcombank","Ví tiền mặt"')
  })

  it('xuất đầy đủ phần tổng hợp thu chi, cơ cấu danh mục, số dư ví, ngân sách, mục tiêu và công nợ', () => {
    const csv = exportTransactionsToCsv(transactions, categories, accounts, {
      periodLabel: 'Tháng 11/2026',
      userName: 'Nguyễn Văn A',
      userEmail: 'a@monify.vn',
      budgets: [
        {
          id: '2026-11_cat_food',
          month: '2026-11',
          categoryId: 'cat_food',
          amount: 3000000,
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
      goals: [
        {
          id: 'goal_1',
          name: 'Quỹ khẩn cấp',
          targetAmount: 50000000,
          savedAmount: 20000000,
          note: 'Dự phòng 6 tháng',
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
      debts: [
        {
          id: 'debt_1',
          kind: 'borrowed',
          personName: 'Anh Nam',
          content: 'Vay mua xe',
          principal: 10000000,
          paidAmount: 4000000,
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    })

    expect(csv).toContain('"Kỳ báo cáo","Tháng 11/2026"')
    expect(csv).toContain('"Người dùng","Nguyễn Văn A - a@monify.vn"')
    expect(csv).toContain('"I. TỔNG HỢP TÀI CHÍNH TRONG KỲ"')
    expect(csv).toContain('"Tổng thu nhập",25000000,"VND"')
    expect(csv).toContain('"Tổng chi tiêu",45000,"VND"')
    expect(csv).toContain('"Tiết kiệm ròng (Thu - Chi)",24955000,"VND"')
    expect(csv).toContain('"II. CƠ CẤU CHI TIÊU THEO DANH MỤC"')
    expect(csv).toContain('"III. CƠ CẤU THU NHẬP THEO DANH MỤC"')
    expect(csv).toContain('"IV. TỔNG HỢP TÀI KHOẢN / VÍ"')
    expect(csv).toContain('"V. HẠN MỨC NGÂN SÁCH"')
    expect(csv).toContain('"VI. MỤC TIÊU TIẾT KIỆM"')
    expect(csv).toContain('"Quỹ khẩn cấp"')
    expect(csv).toContain('"VII. SỔ CÔNG NỢ"')
    expect(csv).toContain('"Anh Nam"')
    expect(csv).toContain('"VIII. CHI TIẾT GIAO DỊCH TRONG KỲ"')
    expect(csv).toContain('25.000.000')
    expect(csv).toContain('+25.000.000')
    expect(csv).toContain('-45.000')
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

    const csv = exportTransactionsToCsv(savingsTransactions, [], accounts, {
      receivedInterest: { dailyWallet: 1000, savingsPlan: 50000 },
      interestTransactions,
    })
    const expenseCategories = csv
      .split('"II. CƠ CẤU CHI TIÊU THEO DANH MỤC"')[1]
      ?.split('"------------------------------------------------------------"')[0] || ''

    expect(csv).toContain('"Danh mục / Tên giao dịch"')
    expect(csv).toContain('"Lãi Túi Thần Tài"')
    expect(csv).toContain('"Lãi tiết kiệm"')
    expect(csv).toContain('"Thuế lãi tiết kiệm"')
    expect(csv).toContain('"Phí tất toán tiết kiệm"')
    expect(csv).toContain('"LÃI NHẬN TRONG KỲ"')
    expect(csv).toContain('"Túi Thần Tài",1000,"VND","1.000\u00a0₫"')
    expect(csv).toContain('"Gửi tiết kiệm",50000,"VND","50.000\u00a0₫"')
    expect(expenseCategories).not.toContain('Thuế lãi tiết kiệm')
    expect(expenseCategories).not.toContain('Phí tất toán tiết kiệm')
    expect(csv).not.toContain('"Chưa phân loại"')
  })

  it('xuất lãi gửi tiết kiệm bằng 0 khi kỳ báo cáo chưa nhận lãi', () => {
    const csv = exportTransactionsToCsv([], [], accounts, {
      receivedInterest: { dailyWallet: 0, savingsPlan: 0 },
    })

    expect(csv).toContain('"Gửi tiết kiệm",0,"VND","0\u00a0₫"')
  })

  it('hiển thị và sắp xếp giờ công nợ theo thời điểm thực hiện trong CSV', () => {
    const debtLater = new Date(2026, 11, 9, 16, 59).getTime()
    const ordinary = new Date(2026, 11, 9, 16, 57).getTime()
    const debtEarlier = new Date(2026, 11, 9, 16, 55).getTime()
    const csv = exportTransactionsToCsv([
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
    ], [], accounts)

    expect(csv.indexOf('"debt-later"')).toBeLessThan(csv.indexOf('"ordinary"'))
    expect(csv.indexOf('"ordinary"')).toBeLessThan(csv.indexOf('"debt-earlier"'))
    expect(csv.split(/\r?\n/).find((row) => row.includes('"debt-later"'))).toContain('"16:59"')
  })

  it('tách giao dịch công nợ khỏi tổng thu chi và ghi rõ từng loại trong CSV', () => {
    const debtTransactions: Transaction[] = [
      { id: 'expense', type: 'expense', amount: 100, date: 1, accountId: 'acc_wallet', categoryId: 'cat_food', createdAt: 1, updatedAt: 1 },
      { id: 'income', type: 'income', amount: 300, date: 2, accountId: 'acc_wallet', categoryId: 'cat_salary', createdAt: 1, updatedAt: 1 },
      { id: 'lent', type: 'expense', amount: 500, date: 3, accountId: 'acc_wallet', categoryId: 'cat_food', note: '[Cho vay] B', createdAt: 1, updatedAt: 1 },
      { id: 'repaid', type: 'expense', amount: 200, date: 4, accountId: 'acc_wallet', categoryId: 'cat_food', debtId: 'd1', kind: 'interest', note: '[Trả nợ] A', createdAt: 1, updatedAt: 1 },
      { id: 'collected', type: 'income', amount: 250, date: 5, accountId: 'acc_wallet', categoryId: 'cat_salary', kind: 'interest', note: '[Thu hồi nợ] B', createdAt: 1, updatedAt: 1 },
      { id: 'borrowed', type: 'income', amount: 400, date: 6, accountId: 'acc_wallet', categoryId: 'cat_salary', note: '[Vay tiền] A', createdAt: 1, updatedAt: 1 },
    ]

    const csv = exportTransactionsToCsv(debtTransactions, categories, accounts)

    expect(csv).toContain('"Tổng thu nhập",300,"VND"')
    expect(csv).toContain('"Tổng chi tiêu",100,"VND"')
    expect(csv).toContain('"Tổng số dư hiện tại",51000150,"2 ví"')
    expect(csv).not.toContain('"Tổng chuyển ví"')
    expect(csv).toContain('"Cho vay",500,"1 giao dịch"')
    expect(csv).toContain('"Trả nợ",200,"1 giao dịch"')
    expect(csv).toContain('"Thu hồi",250,"1 giao dịch"')
    expect(csv).toContain('"Vay",400,"1 giao dịch"')
    expect(csv).toContain('"LÃI CÔNG NỢ TRONG KỲ"')
    expect(csv).toContain('"Lãi cho vay đã nhận",250,"VND"')
    expect(csv).toContain('"Lãi đi vay đã trả",200,"VND"')
    expect(csv).not.toContain('"Công nợ",0,"0 giao dịch"')
    expect(csv).toContain('"Công nợ","Cho vay",500')
    expect(csv).toContain('"Công nợ","Lãi đi vay",200')
    expect(csv).toContain('"Công nợ","Lãi cho vay",250')
    expect(csv).toContain('"Công nợ","Vay",400')
    expect(csv.indexOf('"Vay",400,"1 giao dịch"')).toBeLessThan(
      csv.indexOf('"Trả nợ",200,"1 giao dịch"')
    )
    expect(csv.indexOf('"Trả nợ",200,"1 giao dịch"')).toBeLessThan(
      csv.indexOf('"Cho vay",500,"1 giao dịch"')
    )
    expect(csv.indexOf('"Cho vay",500,"1 giao dịch"')).toBeLessThan(
      csv.indexOf('"Thu hồi",250,"1 giao dịch"')
    )
  })

  it('cộng lãi Túi Thần Tài và tiết kiệm vào tổng thu nhập mà không tính trùng', () => {
    const dailyInterest: Transaction = {
      id: 'daily-interest',
      type: 'income',
      amount: 1000,
      date: 1,
      accountId: 'acc_wallet',
      kind: 'daily_wallet_interest',
      createdAt: 1,
      updatedAt: 1,
    }
    const savingsInterest: Transaction = {
      ...dailyInterest,
      id: 'savings-interest',
      amount: 50000,
      kind: 'savings_interest',
    }

    const csv = exportTransactionsToCsv([dailyInterest], [], accounts, {
      receivedInterest: { dailyWallet: 1000, savingsPlan: 50000 },
      interestTransactions: [dailyInterest, savingsInterest],
    })

    expect(csv).toContain('"Tổng thu nhập",51000,"VND"')
    expect(csv).toContain('"Thu thường: 2 | Chi thường: 0')
  })

  it('bao phủ nhánh trống, chưa phân loại, fallback, chuyển ví, ngân sách, mục tiêu và công nợ', () => {
    // Không có chi tiêu / thu nhập / giao dịch
    const empty = exportTransactionsToCsv([], [], [], { periodLabel: 'Trống', exportedAt: 1000 })
    expect(empty).toContain('Không có khoản chi theo danh mục nào trong kỳ')
    expect(empty).toContain('Không có giao dịch nào trong kỳ')

    const mixedTransactions: Transaction[] = [
      { id: 'e1', type: 'expense', amount: 10000, date: 1000, accountId: 'acc_wallet', categoryId: 'missing', note: '', createdAt: 1, updatedAt: 1 },
      { id: 'e2', type: 'expense', amount: 5000, date: 2000, accountId: 'unknown', createdAt: 1, updatedAt: 1 },
      { id: 'i1', type: 'income', amount: 20000, date: 3000, accountId: 'acc_wallet', note: '', createdAt: 1, updatedAt: 1 },
      { id: 'i3', type: 'income', amount: 7000, date: 4000, accountId: 'acc_wallet', categoryId: 'missing_income', createdAt: 1, updatedAt: 1 },
      { id: 'i4', type: 'income', amount: 0, date: 4000, accountId: 'acc_wallet', createdAt: 1, updatedAt: 1 },
      { id: 't1', type: 'transfer', amount: 1000, date: 5000, accountId: 'acc_wallet', toAccountId: 'acc_bank', createdAt: 1, updatedAt: 1 },
      { id: 't2', type: 'transfer', amount: 1000, date: 6000, accountId: 'acc_wallet', toAccountId: 'unknown', createdAt: 1, updatedAt: 1 },
    ]
    const extraAccount: Account = { id: 'acc_bank', name: 'Ngân hàng', type: 'bank', openingBalance: 0, createdAt: 1, updatedAt: 1, note: 'Ghi chú ví' }
    const unknownTypeAccount = { id: 'acc_x', name: 'Lạ', type: 'crypto', openingBalance: -5, createdAt: 1, updatedAt: 1 } as unknown as Account

    const csv = exportTransactionsToCsv(mixedTransactions, categories, [...accounts, extraAccount, unknownTypeAccount], {
      userName: 'Người dùng',
      userEmail: 'u@x.vn',
      allTransactions: mixedTransactions,
      budgets: [
        { id: 'b1', month: '1970-01', categoryId: 'cat_food', amount: 1000, createdAt: 1, updatedAt: 1 },
        { id: 'b2', month: '1970-01', categoryId: 'missing', amount: 1, createdAt: 1, updatedAt: 1 },
      ],
      goals: [
        { id: 'g1', name: 'Mục tiêu', targetAmount: 1000, savedAmount: 1000, createdAt: 1, updatedAt: 1, note: '' },
        { id: 'g2', name: 'Mục tiêu 2', targetAmount: 1000, savedAmount: 0, createdAt: 1, updatedAt: 1, note: 'x' },
      ],
      debts: [
        { id: 'd1', kind: 'borrowed', personName: 'A', content: 'x', principal: 1000, paidAmount: 1000, createdAt: 1, updatedAt: 1, note: '' },
        { id: 'd2', kind: 'lent', personName: 'B', content: 'y', principal: 1000, paidAmount: 0, dueDate: 1000, createdAt: 1, updatedAt: 1, note: 'n' },
      ],
    })
    expect(csv).toContain('Chưa phân loại')
    expect(csv).toContain('Khác')
    expect(csv).toContain('Chuyển tiền')
    expect(csv).toContain('Ví không xác định')
    expect(csv).toContain('Ghi chú ví')
    expect(csv).toContain('crypto')
    expect(csv).toContain('V. HẠN MỨC NGÂN SÁCH')
    expect(csv).toContain('VI. MỤC TIÊU TIẾT KIỆM')
    expect(csv).toContain('VII. SỔ CÔNG NỢ')
  })

  it('xử lý số tiền không hữu hạn và formatTimeVi thiếu timestamp', () => {
    // Không có chi tiêu / thu nhập / giao dịch trong kỳ
    const zeroIncome = exportTransactionsToCsv(
      [{ id: 'i', type: 'income', amount: 0, date: 1000, accountId: 'a', createdAt: 1, updatedAt: 1 }],
      [],
      []
    )
    expect(zeroIncome).toContain('0.0%')

    const csv = exportTransactionsToCsv(
      [{ id: 'nan', type: 'expense', amount: Number.NaN, date: 1000, accountId: 'a', createdAt: 1, updatedAt: 1 }],
      [],
      []
    )
    expect(csv).not.toContain('NaN,"NaN')
    expect(formatTimeVi(undefined)).toBe('')
    expect(formatTimeVi(0)).toBe('')
  })

  it('downloadCsv tải Blob về máy', () => {
    vi.useFakeTimers()
    const createObjectURL = vi.fn(() => 'blob:csv')
    const revokeObjectURL = vi.fn()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })

    downloadCsv('a,b', 'report.csv')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(clickSpy).toHaveBeenCalledOnce()
    expect(document.querySelector('a[download="report.csv"]')).toBeNull()
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:csv')

    clickSpy.mockRestore()

    Object.defineProperty(URL, 'createObjectURL', { value: originalCreate, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: originalRevoke, configurable: true })
    vi.useRealTimers()
  })
})

