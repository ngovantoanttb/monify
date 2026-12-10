import * as React from 'react'
import { Calendar, X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface DateInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: string
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  onClear: () => void
}

export const DateInput = React.forwardRef<HTMLInputElement, DateInputProps>(
  ({ className, value, onChange, onClear, ...props }, ref) => (
    <div className="relative w-full">
      <input
        ref={ref}
        type="date"
        value={value}
        onChange={onChange}
        placeholder="dd/mm/yyyy"
        className={cn(
          'date-input-native block h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background px-3 py-2 text-base text-foreground appearance-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0',
          value ? 'pr-16 sm:pr-20' : 'pr-10',
          className
        )}
        {...props}
      />
      <Calendar
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground"
      />
      {value && (
        <button
          type="button"
          aria-label="Xóa ngày"
          onClick={onClear}
          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
)

DateInput.displayName = 'DateInput'
