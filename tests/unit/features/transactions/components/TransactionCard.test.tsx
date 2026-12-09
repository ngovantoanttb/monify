import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TransactionCard } from '@/features/transactions/components/TransactionCard'
import type { Account, Category, Transaction } from '@shared/types'

describe('TransactionCard', () => {
  it.each([
    ['daily_wallet_interest', 'Lãi Túi Thần Tài'],
    ['savings_interest', 'Lãi tiết kiệm'],
    ['savings_tax', 'Thuế lãi tiết kiệm'],
    ['savings_fee', 'Phí tất toán tiết kiệm'],
  ] as const)(
    'hiển thị khoản %s bằng tên riêng thay vì chưa phân loại',
    (kind, name) => {
      const transaction: Transaction = {
        id: 'tx_interest',
        type: 'income',
        amount: 532,
        date: new Date(2026, 11, 9).getTime(),
        accountId: 'acc_wallet',
        kind,
        createdAt: 1,
        updatedAt: 1,
      }

      render(
        <TransactionCard
          transaction={transaction}
          accounts={[
            { id: 'acc_wallet', name: 'MoMo · Túi Thần Tài', type: 'savings', openingBalance: 0, createdAt: 1, updatedAt: 1 },
          ]}
          categories={[]}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
        />
      )

      expect(screen.getByText(name)).toBeInTheDocument()
      expect(screen.queryByText('Chưa phân loại')).not.toBeInTheDocument()
    }
  )

  it.each([
    ['[Vay tiền] Bạn A', 'Vay'],
    ['[Cho vay] Bạn B', 'Cho vay'],
    ['[Trả nợ] Bạn A', 'Trả nợ'],
    ['[Thu hồi nợ] Bạn B', 'Thu hồi'],
  ])('hiển thị tên thao tác công nợ "%s" thay cho danh mục', (note, name) => {
    const transaction: Transaction = {
      id: 'tx_debt',
      type: 'expense',
      amount: 500,
      date: 1,
      accountId: 'acc_wallet',
      categoryId: 'cat_random',
      note,
      createdAt: 1,
      updatedAt: 1,
    }

    render(
      <TransactionCard
        transaction={transaction}
        accounts={[
          { id: 'acc_wallet', name: 'Ngân hàng', type: 'bank', openingBalance: 0, createdAt: 1, updatedAt: 1 },
        ]}
        categories={[
          { id: 'cat_random', name: 'Đầu tư', type: 'expense', icon: 'Chart', color: '#000000', isDefault: true, createdAt: 1, updatedAt: 1 },
        ]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    )

    expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Đầu tư' })).not.toBeInTheDocument()
  })

  it('hiển thị thời điểm thực hiện công nợ thay vì mốc 12 giờ của ngày thanh toán', () => {
    const transaction: Transaction = {
      id: 'tx_debt_settle',
      type: 'expense',
      amount: 1000000,
      date: new Date(2026, 11, 9, 12).getTime(),
      accountId: 'acc_wallet',
      debtId: 'debt_1',
      note: '[Tất toán nợ] Bạn A',
      createdAt: new Date(2026, 11, 9, 16, 55).getTime(),
      updatedAt: new Date(2026, 11, 9, 16, 55).getTime(),
    }

    render(
      <TransactionCard
        transaction={transaction}
        accounts={[
          { id: 'acc_wallet', name: 'Ngân hàng', type: 'bank', openingBalance: 0, createdAt: 1, updatedAt: 1 },
        ]}
        categories={[]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    )

    expect(screen.getByText('16:55 09/12/2026')).toBeInTheDocument()
  })

  it('hiển thị ngày và giờ giao dịch', () => {
    const transaction: Transaction = {
      id: 'tx_1',
      type: 'expense',
      amount: 50000,
      date: new Date(2026, 11, 8, 14, 35).getTime(),
      accountId: 'acc_1',
      categoryId: 'cat_food',
      createdAt: 1,
      updatedAt: 1,
    }
    const accounts: Account[] = [
      { id: 'acc_1', name: 'Tiền mặt', type: 'cash', openingBalance: 0, createdAt: 1, updatedAt: 1 },
    ]
    const categories: Category[] = [
      { id: 'cat_food', name: 'Ăn uống', type: 'expense', icon: 'Utensils', color: '#EF4444', isDefault: true, createdAt: 1, updatedAt: 1 },
    ]

    render(
      <TransactionCard
        transaction={transaction}
        accounts={accounts}
        categories={categories}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    )

    expect(screen.getByText('14:35 08/12/2026')).toBeInTheDocument()
  })
})
