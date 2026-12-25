import { createElement, memo } from 'react'
import { cx } from './cx'
import { ICONS, type IconName } from './iconData'

export type { IconName }

export interface IconProps {
  name: IconName
  size?: number
  strokeWidth?: number
  className?: string
  /** Accessible label; when omitted the icon is decorative (aria-hidden). */
  label?: string
}

export const Icon = memo(function Icon({
  name,
  size = 22,
  strokeWidth = 2,
  className,
  label,
}: IconProps) {
  const nodes = ICONS[name]
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      // Beside a long label the text wraps; the icon never shrinks.
      className={cx('shrink-0', className)}
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
      focusable="false"
    >
      {nodes.map(([tag, attrs], i) => createElement(tag, { ...attrs, key: i }))}
    </svg>
  )
})
