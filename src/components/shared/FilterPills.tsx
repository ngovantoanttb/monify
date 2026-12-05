import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type FilterPillOption<T extends string> = {
  value: T
  label: ReactNode
}

type FilterPillsProps<T extends string> = {
  options: readonly FilterPillOption<T>[]
  selected?: T
  onSelect: (value: T) => void
  scrollable?: boolean
  className?: string
}

/** Shared presentation for compact filter/date tabs; each page owns its filter logic. */
export function FilterPills<T extends string>({
  options,
  selected,
  onSelect,
  scrollable = true,
  className,
}: FilterPillsProps<T>) {
  return (
    <div
      role="group"
      className={cn(
        'gap-2',
        scrollable
          ? 'relative z-0 -ml-4 flex w-screen max-w-[100vw] min-w-0 flex-nowrap items-center overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar py-0 pb-0.5 pl-4 pr-4 sm:static sm:ml-0 sm:w-full sm:max-w-full sm:px-0'
          : 'flex flex-wrap',
        className
      )}
    >
      {options.map((option) => {
        const isSelected = option.value === selected
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(option.value)}
            className={cn(
              'px-3.5 py-1 rounded-full text-xs font-medium transition-colors touch-target whitespace-nowrap',
              scrollable && 'shrink-0',
              isSelected
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
