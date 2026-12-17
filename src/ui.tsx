import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, X } from 'lucide-react'
import type { Priority } from './engine/model.ts'
export { priorities } from './engine/model.ts'
export const tone = (p: Priority) => p.toLowerCase()
export const initials = (n: string) =>
  n
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase()
export const sum = (values: number[]) => values.reduce((x, y) => x + y, 0)
export function Dialog({
  label,
  children,
  close,
  className = '',
}: {
  label: string
  children: ReactNode
  close: () => void
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      aria-label={label}
      className={className}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const b = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            close()
        }
      }}
    >
      {children}
    </dialog>
  )
}
export function Title({ title, close }: { title: string; close: () => void }) {
  return (
    <div className="dialogTitle">
      <h2>{title}</h2>
      <button className="square" type="button" aria-label="Close" onClick={close}>
        <X />
      </button>
    </div>
  )
}
export function Choose({
  value,
  set,
  items,
  label,
  icon,
}: {
  value: string
  set: (v: string) => void
  items: string[]
  label: string
  icon?: ReactNode
}) {
  return (
    <label className={'choose' + (icon ? ' decorated' : '')}>
      {icon}
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
        {items.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <ChevronDown />
    </label>
  )
}
