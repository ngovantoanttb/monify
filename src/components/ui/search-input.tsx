import * as React from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input, type InputProps } from '@/components/ui/input'

interface SearchInputProps extends Omit<InputProps, 'type' | 'value' | 'onChange'> {
  value: string
  onValueChange: (value: string) => void
  wrapperClassName?: string
}

export function SearchInput({
  value,
  onValueChange,
  className,
  wrapperClassName,
  ...props
}: SearchInputProps) {
  const [inputValue, setInputValue] = React.useState(value)
  const isComposing = React.useRef(false)
  const searchTimer = React.useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const onValueChangeRef = React.useRef(onValueChange)

  React.useEffect(() => {
    onValueChangeRef.current = onValueChange
  }, [onValueChange])

  React.useEffect(() => {
    if (isComposing.current) return
    if (searchTimer.current !== null) {
      window.clearTimeout(searchTimer.current)
      searchTimer.current = null
    }
    setInputValue(value)
  }, [value])

  React.useEffect(
    () => () => {
      if (searchTimer.current !== null) window.clearTimeout(searchTimer.current)
    },
    []
  )

  const queueSearch = (nextValue: string) => {
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current)
    if (!nextValue.trim()) {
      searchTimer.current = null
      onValueChangeRef.current(nextValue)
      return
    }
    searchTimer.current = window.setTimeout(() => {
      searchTimer.current = null
      onValueChangeRef.current(nextValue)
    }, 500)
  }

  return (
    <div className={cn('relative w-full', wrapperClassName)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={inputValue}
        onChange={(event) => {
          setInputValue(event.target.value)
          if (!isComposing.current) queueSearch(event.target.value)
        }}
        onCompositionStart={() => {
          isComposing.current = true
        }}
        onCompositionEnd={(event) => {
          isComposing.current = false
          setInputValue(event.currentTarget.value)
          queueSearch(event.currentTarget.value)
        }}
        className={cn('h-11 bg-card pl-9 text-sm', inputValue && 'pr-10', className)}
        {...props}
      />
      {inputValue && (
        <button
          type="button"
          aria-label="Xóa nội dung tìm kiếm"
          onClick={() => {
            setInputValue('')
            if (searchTimer.current !== null) {
              window.clearTimeout(searchTimer.current)
              searchTimer.current = null
            }
            onValueChangeRef.current('')
          }}
          className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
