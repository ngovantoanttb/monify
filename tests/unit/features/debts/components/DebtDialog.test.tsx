import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { DebtDialog } from '@/features/debts/components/DebtDialog'
import type { Account, Debt } from '@shared/types'

const mockAccounts: Account[] = [
  { id: 'acc_cash', name: 'Tiền mặt', type: 'cash', openingBalance: 1000000, createdAt: 1, updatedAt: 1 },
  { id: 'acc_bank', name: 'Ngân hàng', type: 'bank', openingBalance: 10000000, createdAt: 1, updatedAt: 1 },
]

const mockBalances: Record<string, number> = {
  acc_cash: 1000000,
  acc_bank: 10000000,
}

describe('DebtDialog Component Test', () => {
  it('hiển thị nguồn tiền cộng vào ví khi Tôi vay và trừ khỏi ví khi Tôi cho vay', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(
      <DebtDialog
        isOpen={true}
        onClose={vi.fn()}
        accounts={mockAccounts}
        accountBalances={mockBalances}
        onSubmit={onSubmit}
      />
    )

    // Mặc định Tôi vay -> Nguồn tiền nhận khoản vay
    expect(screen.getByLabelText(/Nguồn tiền nhận khoản vay/i)).toBeInTheDocument()

    // Chuyển sang Tôi cho vay -> Nguồn tiền cho vay
    fireEvent.click(screen.getByRole('button', { name: /Tôi cho vay/i }))
    expect(screen.getByLabelText(/Nguồn tiền cho vay/i)).toBeInTheDocument()

    // Nhập 3,000,000 trong khi Tiền mặt chỉ có 1,000,000 -> cảnh báo không đủ số dư
    fireEvent.change(screen.getByLabelText(/Số tiền gốc/i), { target: { value: '3000000' } })
    expect(screen.getByRole('alert')).toHaveTextContent(/không đủ để cho vay/i)
    expect(screen.getByRole('button', { name: 'Thêm khoản nợ' })).toBeDisabled()

    // Đổi sang Ngân hàng có 10,000,000 -> hợp lệ và submit kèm accountId
    fireEvent.change(screen.getByLabelText(/Nguồn tiền cho vay/i), {
      target: { value: 'acc_bank' },
    })
    fireEvent.change(screen.getByLabelText(/Người vay tiền của tôi/i), {
      target: { value: 'Bạn Minh' },
    })
    fireEvent.change(screen.getByLabelText(/Nội dung khoản nợ/i), {
      target: { value: 'Mượn đóng tiền nhà' },
    })

    const submitBtn = screen.getByRole('button', { name: 'Thêm khoản nợ' })
    expect(submitBtn).not.toBeDisabled()
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'lent',
        personName: 'Bạn Minh',
        principal: 3000000,
        accountId: 'acc_bank',
        idempotencyKey: expect.any(String),
      })
    )
  })

  it('ở chế độ chỉnh sửa hiển thị lưu ý điều chỉnh thông tin không làm thay đổi số dư ví', () => {
    const existing: Debt = {
      id: 'd1',
      kind: 'borrowed',
      personName: 'Anh Nam',
      content: 'Vay mua xe',
      principal: 5000000,
      paidAmount: 1000000,
      createdAt: 1,
      updatedAt: 1,
    }

    render(
      <DebtDialog
        isOpen={true}
        onClose={vi.fn()}
        initialData={existing}
        accounts={mockAccounts}
        accountBalances={mockBalances}
        onSubmit={vi.fn()}
      />
    )

    expect(screen.getByText(/không làm thay đổi số dư nguồn tiền/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Nguồn tiền nhận khoản vay/i)).not.toBeInTheDocument()
  })

  it('form lãi theo từng loại: none/simple/compound/flat/fixed, ẩn đổi lãi suất với flat/fixed', () => {
    render(
      <DebtDialog isOpen={true} onClose={vi.fn()} accounts={mockAccounts} accountBalances={mockBalances} onSubmit={vi.fn()} />
    )

    const typeSelect = screen.getByLabelText('Loại lãi') as HTMLSelectElement
    expect(typeSelect.value).toBe('none')

    fireEvent.change(typeSelect, { target: { value: 'simple' } })
    expect(screen.getByLabelText(/Ngày bắt đầu tính lãi/i)).toBeInTheDocument()
    expect(screen.getByText('Đổi lãi suất')).toBeInTheDocument()
    expect(screen.getByLabelText(/Đã trả trước đó/i)).toBeDisabled()

    fireEvent.change(typeSelect, { target: { value: 'compound' } })
    expect(screen.getByLabelText('Chu kỳ ghép lãi')).toBeInTheDocument()
    expect(screen.getByText('Đổi lãi suất')).toBeInTheDocument()

    fireEvent.change(typeSelect, { target: { value: 'flat' } })
    expect(screen.queryByText('Đổi lãi suất')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Số tháng lãi phẳng/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Ngày đến hạn/i)).toBeDisabled()

    fireEvent.change(typeSelect, { target: { value: 'fixed' } })
    expect(screen.queryByText('Đổi lãi suất')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Số tiền lãi cố định/i)).toBeInTheDocument()

    fireEvent.change(typeSelect, { target: { value: 'none' } })
    expect(screen.queryByLabelText(/Ngày bắt đầu tính lãi/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Đã trả trước đó/i)).not.toBeDisabled()
  })

  it('thiếu dueDate hiện Lãi dự kiến theo ngày/tháng; >20%/năm cảnh báo; fixed không có hạn không cảnh báo', () => {
    render(
      <DebtDialog isOpen={true} onClose={vi.fn()} accounts={mockAccounts} accountBalances={mockBalances} onSubmit={vi.fn()} />
    )

    const typeSelect = screen.getByLabelText('Loại lãi') as HTMLSelectElement
    fireEvent.change(typeSelect, { target: { value: 'simple' } })
    fireEvent.change(screen.getByLabelText(/Số tiền gốc/i), { target: { value: '10000000' } })
    fireEvent.change(screen.getByLabelText(/Ngày bắt đầu tính lãi/i), { target: { value: '2026-01-01' } })
    expect(screen.getByText('Lãi ước tính đến hạn')).toBeInTheDocument()
    expect(screen.getByText(/Lãi dự kiến theo ngày\/tháng/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Lãi suất \(%\/năm\)/i), { target: { value: '21' } })
    expect(screen.getByRole('alert')).toHaveTextContent(/&gt; 20%|20%/i)

    fireEvent.change(typeSelect, { target: { value: 'fixed' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('k/triệu/ngày hiện đơn vị k và lưu k × 10^4; khóa sửa khi đã có payment', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(
      <DebtDialog isOpen={true} onClose={vi.fn()} accounts={mockAccounts} accountBalances={mockBalances} onSubmit={onSubmit} />
    )

    const typeSelect = screen.getByLabelText('Loại lãi') as HTMLSelectElement
    fireEvent.change(typeSelect, { target: { value: 'simple' } })
    fireEvent.change(screen.getByLabelText(/Ngày bắt đầu tính lãi/i), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('Đơn vị'), { target: { value: 'k_per_million_day' } })
    const rateInput = screen.getByLabelText(/k\/triệu\/ngày/i) as HTMLInputElement
    fireEvent.change(rateInput, { target: { value: '3' } })
    expect(rateInput.value).toBe('3')

    fireEvent.change(screen.getByLabelText(/Người cho tôi vay/i), { target: { value: 'Ngân hàng' } })
    fireEvent.change(screen.getByLabelText(/Nội dung khoản nợ/i), { target: { value: 'Vay' } })
    fireEvent.change(screen.getByLabelText(/Số tiền gốc/i), { target: { value: '5000000' } })
    fireEvent.change(screen.getByLabelText(/Nguồn tiền nhận khoản vay/i), { target: { value: 'acc_cash' } })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm khoản nợ' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        interest: expect.objectContaining({
          type: 'simple',
          rateUnit: 'k_per_million_day',
          rate: 30_000,
          startDate: '2026-01-01',
        }),
      })
    )
  })

  it('cho nhập lãi suất thập phân và giữ nguyên chuỗi khi đang nhập', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(
      <DebtDialog isOpen={true} onClose={vi.fn()} accounts={mockAccounts} accountBalances={mockBalances} onSubmit={onSubmit} />
    )

    const typeSelect = screen.getByLabelText('Loại lãi') as HTMLSelectElement
    fireEvent.change(typeSelect, { target: { value: 'simple' } })
    fireEvent.change(screen.getByLabelText(/Ngày bắt đầu tính lãi/i), { target: { value: '2026-01-01' } })
    const rateInput = screen.getByLabelText(/Lãi suất \(%\/năm\)/i) as HTMLInputElement
    fireEvent.change(rateInput, { target: { value: '12.' } })
    expect(rateInput.value).toBe('12.')
    fireEvent.change(rateInput, { target: { value: '12.5' } })
    expect(rateInput.value).toBe('12.5')

    fireEvent.change(screen.getByLabelText(/Người cho tôi vay/i), { target: { value: 'Ngân hàng' } })
    fireEvent.change(screen.getByLabelText(/Nội dung khoản nợ/i), { target: { value: 'Vay' } })
    fireEvent.change(screen.getByLabelText(/Số tiền gốc/i), { target: { value: '5000000' } })
    fireEvent.change(screen.getByLabelText(/Nguồn tiền nhận khoản vay/i), { target: { value: 'acc_cash' } })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm khoản nợ' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        interest: expect.objectContaining({ rate: 125_000, rateUnit: 'percent_year' }),
      })
    )
  })

  it('khóa loại lãi, gốc, ngày bắt đầu, compoundingPeriod, termMonths và paidAmount khi đã có payment', () => {
    const existing: Debt = {
      id: 'd2',
      kind: 'borrowed',
      personName: 'Anh Nam',
      content: 'Vay mua xe',
      principal: 5_000_000,
      paidAmount: 1_000_000,
      createdAt: 1,
      updatedAt: 1,
      interest: {
        type: 'compound',
        rate: 120_000,
        rateUnit: 'percent_year',
        startDate: '2026-01-01',
        compoundingPeriod: 'month',
      },
    }

    render(
      <DebtDialog
        isOpen={true}
        onClose={vi.fn()}
        initialData={existing}
        hasPayments={true}
        accounts={mockAccounts}
        accountBalances={mockBalances}
        onSubmit={vi.fn()}
      />
    )

    expect(screen.getByLabelText('Loại lãi')).toBeDisabled()
    expect(screen.getByLabelText(/Số tiền gốc/i)).toBeDisabled()
    expect(screen.getByLabelText(/Ngày bắt đầu tính lãi/i)).toBeDisabled()
    expect(screen.getByLabelText('Chu kỳ ghép lãi')).toBeDisabled()
    expect(screen.getByLabelText(/Đã trả trước đó/i)).toBeDisabled()
  })
})

