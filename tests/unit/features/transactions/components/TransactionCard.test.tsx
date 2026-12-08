import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TransactionCard } from '@/features/transactions/components/TransactionCard'
import type { Account, Category, Transaction } from '@shared/types'

describe('TransactionCard', () => {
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

    expect(screen.getByText('08/12/2026 14:35')).toBeInTheDocument()
  })
})
