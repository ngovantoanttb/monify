import { describe, it, expect } from 'vitest'
import { exportFinancialReportToXlsx } from '@/lib/finance/exportExcel'
import type { Transaction, Category, Account } from '@shared/types'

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
})

