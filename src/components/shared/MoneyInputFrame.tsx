import type { ReactNode } from 'react'

interface MoneyInputFrameProps {
  children: ReactNode
  unit?: string
  className?: string
}

/** Shared layout for amount inputs: the unit always has its own non-overlapping space. */
export function MoneyInputFrame({ children, unit = 'đ', className = '' }: MoneyInputFrameProps) {
  return (
    <div className={`flex min-w-0 w-full items-center gap-3 rounded-xl border border-input bg-background px-3 ${className}`}>
      <div className="min-w-0 flex-1 [&>input]:w-full [&>input]:min-w-0 [&>input]:border-0 [&>input]:bg-transparent [&>input]:px-0 [&>input]:outline-none [&>input]:ring-0">
        {children}
      </div>
      <span aria-hidden="true" className="shrink-0 border-l border-border pl-3 text-sm font-semibold text-muted-foreground">
        {unit}
      </span>
    </div>
  )
}
