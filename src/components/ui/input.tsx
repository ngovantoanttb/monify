import * as React from 'react'
import { cn } from '@/lib/utils'

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>

const DATE_LIKE_TYPES = new Set(['date', 'time', 'datetime-local', 'month'])

const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, type, ...props }, ref) => {
  const isDateLike = type ? DATE_LIKE_TYPES.has(type) : false

  return (
    <input
      type={type}
      className={cn(
        isDateLike ? 'block text-left appearance-none' : 'flex',
        'h-11 w-full min-w-0 max-w-full box-border rounded-lg border border-input bg-background px-3 py-2 text-base file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 touch-target',
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Input.displayName = 'Input'

export { Input }
