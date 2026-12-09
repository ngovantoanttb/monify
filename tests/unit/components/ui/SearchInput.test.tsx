import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchInput } from '@/components/ui/search-input'

describe('SearchInput', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('debounces searches for 500ms and preserves spaces while typing', () => {
    vi.useFakeTimers()
    const onValueChange = vi.fn()

    render(
      <SearchInput
        aria-label="Tìm kiếm"
        value=""
        onValueChange={onValueChange}
      />
    )

    const input = screen.getByRole('searchbox', { name: 'Tìm kiếm' })
    fireEvent.change(input, { target: { value: 'di ' } })
    fireEvent.change(input, { target: { value: 'di chuyển' } })

    expect(input).toHaveValue('di chuyển')
    expect(onValueChange).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(499)
    })
    expect(onValueChange).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onValueChange).toHaveBeenCalledOnce()
    expect(onValueChange).toHaveBeenCalledWith('di chuyển')
  })
})
