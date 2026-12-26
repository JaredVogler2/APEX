import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cx } from './cx'
import { Icon, type IconName } from './Icon'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet'
type Size = 'sm' | 'md' | 'lg' | 'xl'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: IconName
  iconRight?: IconName
  loading?: boolean
  block?: boolean
  children?: ReactNode
}

const VARIANT: Record<Variant, string> = {
  primary:
    'btn-primary hover:brightness-110 active:brightness-95 font-semibold shadow-[0_8px_20px_-10px_rgb(37_99_235/0.7)]',
  secondary: 'bg-surface-2 text-text hover:bg-surface-3 border border-line font-semibold',
  ghost: 'bg-transparent text-text hover:bg-surface-2 font-medium',
  quiet: 'bg-transparent text-accent-ink hover:bg-accent-soft font-semibold',
  danger: 'bg-bad text-white hover:brightness-110 font-semibold dark:text-[#111112]',
}
const SIZE: Record<Size, string> = {
  sm: 'reach min-h-9 px-3 text-sm rounded-xl gap-1.5',
  md: 'min-h-12 px-4 text-[15px] rounded-2xl gap-2',
  lg: 'min-h-14 px-5 text-base rounded-2xl gap-2',
  xl: 'min-h-16 px-6 text-lg rounded-3xl gap-2.5',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    icon,
    iconRight,
    loading,
    block,
    className,
    children,
    disabled,
    type,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex select-none items-center justify-center transition-[filter,background-color,transform] duration-150 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45',
        VARIANT[variant],
        SIZE[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? (
        <span
          className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden
        />
      ) : icon ? (
        <Icon name={icon} size={size === 'sm' ? 16 : size === 'xl' ? 24 : 20} />
      ) : null}
      {children}
      {iconRight && !loading ? <Icon name={iconRight} size={size === 'sm' ? 16 : 20} /> : null}
    </button>
  )
})

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName
  label: string
  size?: 'sm' | 'md' | 'lg'
  variant?: 'ghost' | 'secondary' | 'primary'
}

export function IconButton({
  icon,
  label,
  size = 'md',
  variant = 'ghost',
  className,
  type,
  ...rest
}: IconButtonProps) {
  const dim = size === 'sm' ? 'reach size-9' : size === 'lg' ? 'size-14' : 'size-11'
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40',
        variant === 'ghost' && 'text-text hover:bg-surface-2',
        variant === 'secondary' && 'border border-line bg-surface-2 text-text hover:bg-surface-3',
        variant === 'primary' && 'btn-primary',
        dim,
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={size === 'lg' ? 26 : size === 'sm' ? 18 : 22} />
    </button>
  )
}
