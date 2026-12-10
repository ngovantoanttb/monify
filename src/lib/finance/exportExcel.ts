import type { Transaction, Category, Account } from '@shared/types'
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
  evaluateGoalProgress,
  filterRegularTransactions,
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
  formatDateVi,
  formatTimeVi,
} from './reportFormatters'
import type { ExportReportOptions } from './exportCsv'

// ============================================================================
// Minimal RFC-compliant ZIP (STORE) writer in pure TypeScript for .xlsx
// ============================================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function createZip(entries: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name)
    const dataBytes = encoder.encode(entry.content)
    const crc = crc32(dataBytes)

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const lView = new DataView(localHeader.buffer)
    lView.setUint32(0, 0x04034b50, true) // signature
    lView.setUint16(4, 20, true) // version needed (2.0)
    lView.setUint16(6, 0x0800, true) // UTF-8 filename flag
    lView.setUint16(8, 0, true) // compression: STORE
    lView.setUint16(10, 0, true) // mod time
    lView.setUint16(12, 0x5421, true) // mod date
    lView.setUint32(14, crc, true)
    lView.setUint32(18, dataBytes.length, true)
    lView.setUint32(22, dataBytes.length, true)
    lView.setUint16(26, nameBytes.length, true)
    lView.setUint16(28, 0, true) // extra len
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, dataBytes)

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const cView = new DataView(centralHeader.buffer)
    cView.setUint32(0, 0x02014b50, true) // signature
    cView.setUint16(4, 20, true) // version made by
    cView.setUint16(6, 20, true) // version needed
    cView.setUint16(8, 0x0800, true) // UTF-8 flag
    cView.setUint16(10, 0, true) // STORE
    cView.setUint16(12, 0, true) // mod time
    cView.setUint16(14, 0x5421, true) // mod date
    cView.setUint32(16, crc, true)
    cView.setUint32(20, dataBytes.length, true)
    cView.setUint32(24, dataBytes.length, true)
    cView.setUint16(28, nameBytes.length, true)
    cView.setUint16(30, 0, true) // extra len
    cView.setUint16(32, 0, true) // comment len
    cView.setUint16(34, 0, true) // disk start
    cView.setUint16(36, 0, true) // internal attrs
    cView.setUint32(38, 0, true) // external attrs
    cView.setUint32(42, offset, true) // local header offset
    centralHeader.set(nameBytes, 46)

    centralParts.push(centralHeader)
    offset += localHeader.length + dataBytes.length
  }

  const centralDirSize = centralParts.reduce((sum, p) => sum + p.length, 0)
  const eocd = new Uint8Array(22)
  const eView = new DataView(eocd.buffer)
  eView.setUint32(0, 0x06054b50, true)
  eView.setUint16(4, 0, true)
  eView.setUint16(6, 0, true)
  eView.setUint16(8, entries.length, true)
  eView.setUint16(10, entries.length, true)
  eView.setUint32(12, centralDirSize, true)
  eView.setUint32(16, offset, true)
  eView.setUint16(20, 0, true)

  const totalSize = offset + centralDirSize + eocd.length
  const out = new Uint8Array(totalSize)
  let pos = 0
  for (const part of localParts) {
    out.set(part, pos)
    pos += part.length
  }
  for (const part of centralParts) {
    out.set(part, pos)
    pos += part.length
  }
  out.set(eocd, pos)
  return out
}

// ============================================================================
// OOXML SpreadsheetML helpers
// ============================================================================

const STYLE = {
  DEFAULT: 0,
  BANNER: 1,
  SECTION: 2,
  TH: 3,
  TEXT: 4,
  TEXT_ZEBRA: 5,
  CENTER: 6,
  CENTER_ZEBRA: 7,
  CURRENCY: 8,
  CURRENCY_ZEBRA: 9,
  CURRENCY_INCOME: 10,
  CURRENCY_EXPENSE: 11,
  CURRENCY_TRANSFER: 12,
  NET_POS: 13,
  NET_NEG: 14,
  NET_ZERO: 15,
  PERCENT: 16,
  PERCENT_ZEBRA: 17,
  TOTAL_LABEL: 18,
  TOTAL_CURRENCY: 19,
  META_LABEL: 20,
  META_VALUE: 21,
  INT: 22,
  INT_ZEBRA: 23,
  STATUS_OK: 24,
  STATUS_ERR: 25,
  STATUS_INFO: 26,
  TH_RIGHT: 27,
  TOTAL_TEXT: 28,
} as const

type StyleId = (typeof STYLE)[keyof typeof STYLE]

interface CellSpec {
  value: string | number
  style: StyleId
  type?: 's' | 'n'
}

interface RowSpec {
  cells: CellSpec[]
  height?: number
}

function escapeXml(value: string): string {
  // Strip XML 1.0 invalid control characters
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function colLetter(index0: number): string {
  let n = index0 + 1
  let s = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    s = String.fromCharCode(65 + rem) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function textCell(value: string | number | undefined | null, style: StyleId = STYLE.TEXT): CellSpec {
  return { value: String(value ?? ''), style, type: 's' }
}

function numCell(value: number, style: StyleId = STYLE.CURRENCY): CellSpec {
  return { value: Number.isFinite(value) ? value : 0, style, type: 'n' }
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="4">
    <numFmt numFmtId="164" formatCode="#,##0&quot; ₫&quot;"/>
    <numFmt numFmtId="165" formatCode="+#,##0&quot; ₫&quot;;-#,##0&quot; ₫&quot;;0&quot; ₫&quot;"/>
    <numFmt numFmtId="166" formatCode="0.0%"/>
    <numFmt numFmtId="167" formatCode="#,##0"/>
  </numFmts>
  <fonts count="8">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F766E"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF15803D"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FFDC2626"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF2563EB"/><name val="Arial"/></font>
  </fonts>
  <fills count="9">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0D9488"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFCCFBF1"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF2F2"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="medium"><color rgb="FF0F766E"/></top>
      <bottom style="medium"><color rgb="FF0F766E"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="29">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="167" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`
}

function buildWorksheetXml(
  rows: RowSpec[],
  colWidths: number[],
  merges: string[] = [],
  freezeTopRow = false
): string {
  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('')

  const rowsXml = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1
      const htAttr = row.height ? ` ht="${row.height}" customHeight="1"` : ''
      const cellsXml = row.cells
        .map((cell, cIdx) => {
          const ref = `${colLetter(cIdx)}${rNum}`
          if (cell.type === 'n') {
            return `<c r="${ref}" s="${cell.style}" t="n"><v>${cell.value}</v></c>`
          }
          const strVal = String(cell.value)
          if (strVal === '' && cell.style === STYLE.DEFAULT) {
            return ''
          }
          return `<c r="${ref}" s="${cell.style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(strVal)}</t></is></c>`
        })
        .join('')
      return `<row r="${rNum}"${htAttr}>${cellsXml}</row>`
    })
    .join('')

  const sheetViewsXml = freezeTopRow
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'

  const mergesXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : ''

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${sheetViewsXml}
  <sheetFormatPr defaultRowHeight="21"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  ${mergesXml}
</worksheet>`
}

// ============================================================================
// Domain data mapping for Monify Financial Report (.xlsx)
// ============================================================================

function padRow(cells: CellSpec[], totalCols: number, style: StyleId): CellSpec[] {
  const out = [...cells]
  while (out.length < totalCols) {
    out.push(textCell('', style))
  }
  return out
}

/**
 * Tạo file Excel (.xlsx) hoàn chỉnh với 2 sheet:
 * - Sheet 1 ("Tổng quan báo cáo"): Thông tin kỳ, KPI, Cơ cấu danh mục, Ví, Ngân sách, Mục tiêu, Công nợ
 * - Sheet 2 ("Chi tiết giao dịch"): Bảng giao dịch có định dạng tiền phân cách hàng nghìn, tô màu theo loại & đóng băng tiêu đề
 */
export function exportFinancialReportToXlsx(
  transactions: Transaction[],
  categories: Category[],
  accounts: Account[],
  options: ExportReportOptions = {}
): Uint8Array {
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
  const savingsRate = calculateSavingsRate(totalIncome, netSavings)

  const incomeCount =
    regularTransactions.filter((t) => t.type === 'income').length + detailInterestTransactions.length
  const expenseCount = regularTransactions.filter((t) => t.type === 'expense').length
  const transferCount = transactions.filter((t) => t.type === 'transfer').length
  const debtCashFlows = summarizeDebtCashFlows(transactions)
  const debtInterest = summarizeDebtInterest(transactions)

  // ==========================================================================
  // Sheet 1: Tổng quan báo cáo (9 columns A..I)
  // ==========================================================================
  const S1_COLS = 9
  const s1Rows: RowSpec[] = []
  const s1Merges: string[] = []

  const addBanner = (title: string) => {
    const rNum = s1Rows.length + 1
    s1Rows.push({
      height: 32,
      cells: padRow([textCell(title, STYLE.BANNER)], S1_COLS, STYLE.BANNER),
    })
    s1Merges.push(`A${rNum}:${colLetter(S1_COLS - 1)}${rNum}`)
  }

  const addSectionTitle = (title: string) => {
    const rNum = s1Rows.length + 1
    s1Rows.push({
      height: 24,
      cells: padRow([textCell(title, STYLE.SECTION)], S1_COLS, STYLE.SECTION),
    })
    s1Merges.push(`A${rNum}:${colLetter(S1_COLS - 1)}${rNum}`)
  }

  const addBlankRow = () => {
    s1Rows.push({ cells: [textCell(undefined, STYLE.DEFAULT)] })
  }

  addBanner('BÁO CÁO TÀI CHÍNH MONIFY')

  if (options.periodLabel) {
    const r = s1Rows.length + 1
    s1Rows.push({
      height: 22,
      cells: [
        textCell('Kỳ báo cáo', STYLE.META_LABEL),
        ...padRow([textCell(options.periodLabel, STYLE.META_VALUE)], S1_COLS - 1, STYLE.META_VALUE),
      ],
    })
    s1Merges.push(`B${r}:${colLetter(S1_COLS - 1)}${r}`)
  }

  if (options.userName || options.userEmail) {
    const r = s1Rows.length + 1
    const userDisplay = [options.userName, options.userEmail].filter(Boolean).join(' - ')
    s1Rows.push({
      height: 22,
      cells: [
        textCell('Người dùng', STYLE.META_LABEL),
        ...padRow([textCell(userDisplay, STYLE.META_VALUE)], S1_COLS - 1, STYLE.META_VALUE),
      ],
    })
    s1Merges.push(`B${r}:${colLetter(S1_COLS - 1)}${r}`)
  }

  {
    const r = s1Rows.length + 1
    s1Rows.push({
      height: 22,
      cells: [
        textCell('Thời gian xuất', STYLE.META_LABEL),
        ...padRow(
          [textCell(`${formatDateVi(exportedAt)} ${formatTimeVi(exportedAt)}`, STYLE.META_VALUE)],
          S1_COLS - 1,
          STYLE.META_VALUE
        ),
      ],
    })
    s1Merges.push(`B${r}:${colLetter(S1_COLS - 1)}${r}`)
  }

  addBlankRow()

  // I. Tổng hợp tài chính trong kỳ
  addSectionTitle('I. TỔNG HỢP TÀI CHÍNH TRONG KỲ')
  s1Rows.push({
    height: 24,
    cells: [
      textCell('Chỉ tiêu', STYLE.TH),
      textCell('Giá trị', STYLE.TH_RIGHT),
      textCell('Ghi chú / Chi tiết', STYLE.TH),
    ],
  })
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Tổng thu nhập', STYLE.TEXT),
      numCell(totalIncome, STYLE.CURRENCY_INCOME),
      textCell(`${incomeCount} giao dịch thu`, STYLE.TEXT),
    ],
  })
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Tổng chi tiêu', STYLE.TEXT_ZEBRA),
      numCell(totalExpense, STYLE.CURRENCY_EXPENSE),
      textCell(`${expenseCount} giao dịch chi`, STYLE.TEXT_ZEBRA),
    ],
  })
  if (options.receivedInterest) {
    addSectionTitle('LÃI NHẬN TRONG KỲ')
    s1Rows.push({
      height: 22,
      cells: [
        textCell('Túi Thần Tài', STYLE.TEXT),
        numCell(options.receivedInterest.dailyWallet, STYLE.CURRENCY_INCOME),
        textCell('Lãi đã nhận', STYLE.TEXT),
      ],
    })
    s1Rows.push({
      height: 22,
      cells: [
        textCell('Gửi tiết kiệm', STYLE.TEXT_ZEBRA),
        numCell(options.receivedInterest.savingsPlan, STYLE.CURRENCY_INCOME),
        textCell('Lãi đã nhận', STYLE.TEXT_ZEBRA),
      ],
    })
  }
  addSectionTitle('DÒNG TIỀN CÔNG NỢ (không tính vào thu nhập/chi tiêu)')
  for (const kind of ['borrowed', 'repaid', 'lent', 'collected'] as const) {
    const total = debtCashFlows[kind]
    s1Rows.push({
      height: 22,
      cells: [
        textCell(DEBT_CASH_FLOW_LABELS[kind], STYLE.TEXT),
        numCell(total.amount, STYLE.CURRENCY_TRANSFER),
        textCell(`${total.count} giao dịch công nợ`, STYLE.TEXT),
      ],
    })
  }
  addSectionTitle('LÃI CÔNG NỢ TRONG KỲ')
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Lãi cho vay đã nhận', STYLE.TEXT),
      numCell(debtInterest.received, STYLE.CURRENCY_INCOME),
      textCell('Lãi đã nhận', STYLE.TEXT),
    ],
  })
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Lãi đi vay đã trả', STYLE.TEXT_ZEBRA),
      numCell(debtInterest.paid, STYLE.CURRENCY_EXPENSE),
      textCell('Lãi đã trả', STYLE.TEXT_ZEBRA),
    ],
  })
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Tiết kiệm ròng (Thu - Chi)', STYLE.TOTAL_LABEL),
      numCell(netSavings, netSavings > 0 ? STYLE.NET_POS : netSavings < 0 ? STYLE.NET_NEG : STYLE.NET_ZERO),
      textCell(formatCurrency(netSavings), STYLE.TOTAL_LABEL),
    ],
  })
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Tỷ lệ tiết kiệm', STYLE.TEXT_ZEBRA),
      numCell(savingsRate, STYLE.PERCENT_ZEBRA),
      textCell('Tỷ lệ trên tổng thu nhập', STYLE.TEXT_ZEBRA),
    ],
  })
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Tổng số dư hiện tại', STYLE.TEXT),
      numCell(totalCurrentBalance, STYLE.CURRENCY_INCOME),
      textCell(`${accounts.length} ví`, STYLE.TEXT),
    ],
  })
  s1Rows.push({
    height: 22,
    cells: [
      textCell('Tổng số giao dịch', STYLE.TEXT),
      numCell(detailTransactions.length, STYLE.INT),
      textCell(`Thu thường: ${incomeCount} | Chi thường: ${expenseCount} | Chuyển ví: ${transferCount} | Lãi nhận: ${detailInterestTransactions.length}`, STYLE.TEXT),
    ],
  })

  addBlankRow()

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

  addSectionTitle('II. CƠ CẤU CHI TIÊU THEO DANH MỤC')
  s1Rows.push({
    height: 24,
    cells: [
      textCell('Danh mục', STYLE.TH),
      textCell('Số tiền (VND)', STYLE.TH_RIGHT),
      textCell('Tỷ trọng', STYLE.TH_RIGHT),
      textCell('Số giao dịch', STYLE.TH_RIGHT),
    ],
  })
  if (expenseByCat.size === 0) {
    s1Rows.push({
      height: 21,
      cells: [
        textCell('Không có khoản chi theo danh mục nào trong kỳ', STYLE.TEXT),
        numCell(0, STYLE.CURRENCY),
        numCell(0, STYLE.PERCENT),
        numCell(0, STYLE.INT),
      ],
    })
  } else {
    const sortedExpenses = Array.from(expenseByCat.entries()).sort((a, b) => b[1].amount - a[1].amount)
    sortedExpenses.forEach(([catId, stat], idx) => {
      const zebra = idx % 2 === 1
      const catName = catId === 'uncategorized' ? 'Chưa phân loại' : categoryMap.get(catId)?.name || 'Khác'
      const pct = categoryExpenseTotal > 0 ? stat.amount / categoryExpenseTotal : 0
      s1Rows.push({
        height: 21,
        cells: [
          textCell(catName, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          numCell(stat.amount, zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(pct, zebra ? STYLE.PERCENT_ZEBRA : STYLE.PERCENT),
          numCell(stat.count, zebra ? STYLE.INT_ZEBRA : STYLE.INT),
        ],
      })
    })
    s1Rows.push({
      height: 22,
      cells: [
        textCell('Tổng chi tiêu theo danh mục', STYLE.TOTAL_LABEL),
        numCell(categoryExpenseTotal, STYLE.TOTAL_CURRENCY),
        textCell('100.0%', STYLE.TOTAL_TEXT),
        numCell(categoryExpenseCount, STYLE.TOTAL_TEXT),
      ],
    })
  }

  addBlankRow()

  // III. Cơ cấu thu nhập theo danh mục (nếu có)
  if (incomeByCat.size > 0) {
    addSectionTitle('III. CƠ CẤU THU NHẬP THEO DANH MỤC')
    s1Rows.push({
      height: 24,
      cells: [
        textCell('Danh mục', STYLE.TH),
        textCell('Số tiền (VND)', STYLE.TH_RIGHT),
        textCell('Tỷ trọng', STYLE.TH_RIGHT),
        textCell('Số giao dịch', STYLE.TH_RIGHT),
      ],
    })
    const sortedIncomes = Array.from(incomeByCat.entries()).sort((a, b) => b[1].amount - a[1].amount)
    sortedIncomes.forEach(([catId, stat], idx) => {
      const zebra = idx % 2 === 1
      const catName = catId === 'uncategorized' ? 'Chưa phân loại' : categoryMap.get(catId)?.name || 'Khác'
      const pct = categoryIncomeTotal > 0 ? stat.amount / categoryIncomeTotal : 0
      s1Rows.push({
        height: 21,
        cells: [
          textCell(catName, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          numCell(stat.amount, zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(pct, zebra ? STYLE.PERCENT_ZEBRA : STYLE.PERCENT),
          numCell(stat.count, zebra ? STYLE.INT_ZEBRA : STYLE.INT),
        ],
      })
    })
    s1Rows.push({
      height: 22,
      cells: [
        textCell('Tổng thu nhập theo danh mục', STYLE.TOTAL_LABEL),
        numCell(categoryIncomeTotal, STYLE.TOTAL_CURRENCY),
        textCell('100.0%', STYLE.TOTAL_TEXT),
        numCell(categoryIncomeCount, STYLE.TOTAL_TEXT),
      ],
    })
    addBlankRow()
  }

  // IV. Tổng hợp tài khoản / ví
  if (accounts.length > 0) {
    addSectionTitle('IV. TỔNG HỢP TÀI KHOẢN / VÍ')
    s1Rows.push({
      height: 24,
      cells: [
        textCell('Tên ví', STYLE.TH),
        textCell('Loại ví', STYLE.TH),
        textCell('Số dư ban đầu', STYLE.TH_RIGHT),
        textCell('Thu trong kỳ', STYLE.TH_RIGHT),
        textCell('Chi trong kỳ', STYLE.TH_RIGHT),
        textCell('Chuyển đến', STYLE.TH_RIGHT),
        textCell('Chuyển đi', STYLE.TH_RIGHT),
        textCell('Số dư hiện tại', STYLE.TH_RIGHT),
        textCell('Ghi chú', STYLE.TH),
      ],
    })

    accounts.forEach((acc, idx) => {
      const zebra = idx % 2 === 1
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

      s1Rows.push({
        height: 21,
        cells: [
          textCell(acc.name, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          textCell(ACCOUNT_TYPE_LABELS[acc.type] || acc.type, zebra ? STYLE.CENTER_ZEBRA : STYLE.CENTER),
          numCell(Math.round(acc.openingBalance), zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(periodIncome, STYLE.CURRENCY_INCOME),
          numCell(periodExpense, STYLE.CURRENCY_EXPENSE),
          numCell(periodTransferIn, STYLE.CURRENCY_TRANSFER),
          numCell(periodTransferOut, zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(currentBalance, currentBalance >= 0 ? STYLE.CURRENCY_INCOME : STYLE.CURRENCY_EXPENSE),
          textCell(acc.note || '', zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
        ],
      })
    })

    s1Rows.push({
      height: 22,
      cells: [
        textCell('Tổng số dư các ví', STYLE.TOTAL_LABEL),
        textCell('', STYLE.TOTAL_LABEL),
        textCell('', STYLE.TOTAL_LABEL),
        textCell('', STYLE.TOTAL_LABEL),
        textCell('', STYLE.TOTAL_LABEL),
        textCell('', STYLE.TOTAL_LABEL),
        textCell('', STYLE.TOTAL_LABEL),
        numCell(totalCurrentBalance, STYLE.TOTAL_CURRENCY),
        textCell('', STYLE.TOTAL_LABEL),
      ],
    })
    addBlankRow()
  }

  // V. Hạn mức ngân sách
  if (options.budgets && options.budgets.length > 0) {
    const allTxsForBudget = options.allTransactions ?? transactions
    addSectionTitle('V. HẠN MỨC NGÂN SÁCH')
    s1Rows.push({
      height: 24,
      cells: [
        textCell('Tháng', STYLE.TH),
        textCell('Danh mục', STYLE.TH),
        textCell('Hạn mức', STYLE.TH_RIGHT),
        textCell('Đã chi', STYLE.TH_RIGHT),
        textCell('Còn lại', STYLE.TH_RIGHT),
        textCell('Sử dụng', STYLE.TH_RIGHT),
        textCell('Trạng thái', STYLE.TH),
      ],
    })

    const sortedBudgets = [...options.budgets].sort((a, b) => b.month.localeCompare(a.month))
    sortedBudgets.forEach((b, idx) => {
      const zebra = idx % 2 === 1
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
      const statusStyle =
        evalRes.status === 'exceeded'
          ? STYLE.STATUS_ERR
          : evalRes.status === 'normal'
            ? STYLE.STATUS_OK
            : STYLE.STATUS_INFO

      s1Rows.push({
        height: 21,
        cells: [
          textCell(b.month, zebra ? STYLE.CENTER_ZEBRA : STYLE.CENTER),
          textCell(catName, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          numCell(Math.round(b.amount), zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(evalRes.spent, STYLE.CURRENCY_EXPENSE),
          numCell(evalRes.remaining, evalRes.remaining >= 0 ? STYLE.CURRENCY_INCOME : STYLE.CURRENCY_EXPENSE),
          numCell(evalRes.percentage, zebra ? STYLE.PERCENT_ZEBRA : STYLE.PERCENT),
          textCell(BUDGET_STATUS_LABELS[evalRes.status], statusStyle),
        ],
      })
    })
    addBlankRow()
  }

  // VI. Mục tiêu tiết kiệm
  if (options.goals && options.goals.length > 0) {
    addSectionTitle('VI. MỤC TIÊU TIẾT KIỆM')
    s1Rows.push({
      height: 24,
      cells: [
        textCell('Tên mục tiêu', STYLE.TH),
        textCell('Mục tiêu', STYLE.TH_RIGHT),
        textCell('Đã tích lũy', STYLE.TH_RIGHT),
        textCell('Còn thiếu', STYLE.TH_RIGHT),
        textCell('Tiến độ', STYLE.TH_RIGHT),
        textCell('Hạn hoàn thành', STYLE.TH),
        textCell('Trạng thái', STYLE.TH),
        textCell('Ghi chú', STYLE.TH),
      ],
    })

    options.goals.forEach((g, idx) => {
      const zebra = idx % 2 === 1
      const progress = evaluateGoalProgress(g)
      s1Rows.push({
        height: 21,
        cells: [
          textCell(g.name, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          numCell(Math.round(g.targetAmount), zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(Math.round(g.savedAmount), STYLE.CURRENCY_INCOME),
          numCell(progress.remainingAmount, zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(progress.progressRate, zebra ? STYLE.PERCENT_ZEBRA : STYLE.PERCENT),
          textCell(formatDateVi(g.deadline), zebra ? STYLE.CENTER_ZEBRA : STYLE.CENTER),
          textCell(progress.isCompleted ? 'Đã hoàn thành' : 'Đang tích lũy', progress.isCompleted ? STYLE.STATUS_OK : STYLE.STATUS_INFO),
          textCell(g.note || '', zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
        ],
      })
    })
    addBlankRow()
  }

  // VII. Công nợ
  if (options.debts && options.debts.length > 0) {
    addSectionTitle('VII. SỔ CÔNG NỢ')
    s1Rows.push({
      height: 24,
      cells: [
        textCell('Loại', STYLE.TH),
        textCell('Đối tác', STYLE.TH),
        textCell('Nội dung', STYLE.TH),
        textCell('Số tiền gốc', STYLE.TH_RIGHT),
        textCell('Đã thanh toán', STYLE.TH_RIGHT),
        textCell('Còn lại', STYLE.TH_RIGHT),
        textCell('Ngày đến hạn', STYLE.TH),
        textCell('Trạng thái', STYLE.TH),
        textCell('Ghi chú', STYLE.TH),
      ],
    })

    options.debts.forEach((d, idx) => {
      const zebra = idx % 2 === 1
      const evalDebt = evaluateDebtStatus(d, exportedAt)
      const statusStyle =
        evalDebt.status === 'settled'
          ? STYLE.STATUS_OK
          : evalDebt.status === 'overdue'
            ? STYLE.STATUS_ERR
            : STYLE.STATUS_INFO

      s1Rows.push({
        height: 21,
        cells: [
          textCell(d.kind === 'borrowed' ? 'Tôi vay (Phải trả)' : 'Tôi cho vay (Phải thu)', zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          textCell(d.personName, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          textCell(d.content, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
          numCell(Math.round(d.principal), zebra ? STYLE.CURRENCY_ZEBRA : STYLE.CURRENCY),
          numCell(Math.round(d.paidAmount), STYLE.CURRENCY_INCOME),
          numCell(evalDebt.remainingAmount, evalDebt.remainingAmount > 0 ? STYLE.CURRENCY_EXPENSE : STYLE.CURRENCY_INCOME),
          textCell(formatDateVi(d.dueDate), zebra ? STYLE.CENTER_ZEBRA : STYLE.CENTER),
          textCell(DEBT_STATUS_LABELS[evalDebt.status], statusStyle),
          textCell(d.note || '', zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
        ],
      })
    })
  }

  const buildTransactionRows = (includeCodeAndIndex: boolean): RowSpec[] => {
    const out: RowSpec[] = []
    out.push({
      height: includeCodeAndIndex ? 26 : 24,
      cells: includeCodeAndIndex
        ? [
            textCell('STT', STYLE.TH),
            textCell('Ngày', STYLE.TH),
            textCell('Giờ', STYLE.TH),
            textCell('Loại giao dịch', STYLE.TH),
            textCell('Danh mục / Tên giao dịch', STYLE.TH),
            textCell('Số tiền (VND)', STYLE.TH_RIGHT),
            textCell('Dòng tiền ròng (VND)', STYLE.TH_RIGHT),
            textCell('Ví nguồn', STYLE.TH),
            textCell('Ví đích', STYLE.TH),
            textCell('Ghi chú', STYLE.TH),
            textCell('Mã giao dịch', STYLE.TH),
          ]
        : [
            textCell('Ngày', STYLE.TH),
            textCell('Giờ', STYLE.TH),
            textCell('Loại giao dịch', STYLE.TH),
            textCell('Danh mục / Tên giao dịch', STYLE.TH),
            textCell('Số tiền (VND)', STYLE.TH_RIGHT),
            textCell('Dòng tiền ròng (VND)', STYLE.TH_RIGHT),
            textCell('Ví nguồn', STYLE.TH),
            textCell('Ví đích', STYLE.TH),
            textCell('Ghi chú', STYLE.TH),
          ],
    })

    if (detailTransactions.length === 0) {
      out.push({
        height: 21,
        cells: padRow(
          [textCell('Không có giao dịch nào trong kỳ', STYLE.TEXT)],
          includeCodeAndIndex ? 11 : 9,
          STYLE.TEXT
        ),
      })
      return out
    }

    detailTransactions.forEach((tx, idx) => {
      const zebra = idx % 2 === 1
      const displayTimestamp = getTransactionDisplayTimestamp(tx)
      let typeStr = 'Chi tiêu'
      let amountStyle: StyleId = STYLE.CURRENCY_EXPENSE
      let netFlow = -Math.round(tx.amount)
      let netStyle: StyleId = STYLE.NET_NEG
      let typeBadgeStyle: StyleId = STYLE.STATUS_ERR
      const debtKind = getDebtCashFlowKind(tx)
      const debtTypeLabel = debtKind ? 'Công nợ' : undefined
      if (debtTypeLabel) {
        typeStr = debtTypeLabel
      }

      if (tx.type === 'income') {
        typeStr = debtTypeLabel || 'Thu nhập'
        amountStyle = STYLE.CURRENCY_INCOME
        netFlow = Math.round(tx.amount)
        netStyle = STYLE.NET_POS
        typeBadgeStyle = STYLE.STATUS_OK
      } else if (tx.type === 'transfer') {
        typeStr = debtTypeLabel || 'Chuyển ví'
        amountStyle = STYLE.CURRENCY_TRANSFER
        netFlow = 0
        netStyle = STYLE.NET_ZERO
        typeBadgeStyle = STYLE.STATUS_INFO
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

      const baseCells: CellSpec[] = [
        textCell(formatDateVi(displayTimestamp), zebra ? STYLE.CENTER_ZEBRA : STYLE.CENTER),
        textCell(formatTimeVi(displayTimestamp), zebra ? STYLE.CENTER_ZEBRA : STYLE.CENTER),
        textCell(typeStr, typeBadgeStyle),
        textCell(categoryName, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
        numCell(Math.round(tx.amount), amountStyle),
        numCell(netFlow, netStyle),
        textCell(fromAccount, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
        textCell(toAccount, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
        textCell(tx.note || '', zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
      ]

      out.push({
        height: 21,
        cells: includeCodeAndIndex
          ? [
              numCell(idx + 1, zebra ? STYLE.INT_ZEBRA : STYLE.INT),
              ...baseCells,
              textCell(tx.id, zebra ? STYLE.TEXT_ZEBRA : STYLE.TEXT),
            ]
          : baseCells,
      })
    })

    out.push({
      height: 24,
      cells: includeCodeAndIndex
        ? [
            textCell('', STYLE.TOTAL_LABEL),
            textCell('TỔNG CỘNG', STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
            textCell(`${detailTransactions.length} GD`, STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
            textCell(`Thu: ${formatCurrency(detailIncome)}`, STYLE.TOTAL_TEXT),
            numCell(detailNetCashFlow, STYLE.TOTAL_CURRENCY),
            textCell(`Chi: ${formatCurrency(detailExpense)}`, STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
          ]
        : [
            textCell('TỔNG CỘNG', STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
            textCell(`${detailTransactions.length} GD`, STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
            textCell(`Thu: ${formatCurrency(detailIncome)}`, STYLE.TOTAL_TEXT),
            numCell(detailNetCashFlow, STYLE.TOTAL_CURRENCY),
            textCell(`Chi: ${formatCurrency(detailExpense)}`, STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
            textCell('', STYLE.TOTAL_LABEL),
          ],
    })

    return out
  }

  // VIII. Chi tiết giao dịch (hiển thị ngay trên Sheet 1 để các trình xem nhanh/iOS QuickLook thấy đầy đủ)
  addBlankRow()
  addSectionTitle('VIII. CHI TIẾT GIAO DỊCH TRONG KỲ')
  s1Rows.push(...buildTransactionRows(false))

  const s1ColWidths = [28, 22, 22, 22, 22, 22, 22, 22, 30]

  // ==========================================================================
  // Sheet 2: Chi tiết giao dịch (11 columns A..K, đóng băng tiêu đề)
  // ==========================================================================
  const s2Rows = buildTransactionRows(true)

  const s2ColWidths = [8, 14, 10, 16, 22, 22, 24, 22, 22, 34, 22]

  const sheet1Xml = buildWorksheetXml(s1Rows, s1ColWidths, s1Merges, false)
  const sheet2Xml = buildWorksheetXml(s2Rows, s2ColWidths, [], true)

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Tổng quan báo cáo" sheetId="1" r:id="rId1"/>
    <sheet name="Chi tiết giao dịch" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`

  return createZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/styles.xml', content: buildStylesXml() },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
  ])
}

/**
 * Kích hoạt tải tệp Excel (.xlsx) về máy người dùng
 */
export function downloadXlsx(xlsxBytes: Uint8Array, fileName: string): void {
  const safeBytes = new Uint8Array(xlsxBytes)
  const blob = new Blob([safeBytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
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
