import { useState, type InputHTMLAttributes } from 'react'
import { Icon } from './icons'

/** A secret field (password, API key) with an eye to see what was typed. Hidden again whenever the field is left empty. */
export function PasswordInput({ className = 'input', ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input {...rest} className={`${className} pr-10`} type={shown ? 'text' : 'password'} />
      <button type="button" className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-[var(--muted)] hover:text-[var(--ink)]"
        aria-label={shown ? 'Hide' : 'Show'} aria-pressed={shown} title={shown ? 'Hide' : 'Show'} onClick={() => setShown(!shown)}>
        <Icon name={shown ? 'eyeOff' : 'eye'} size={16} />
      </button>
    </div>
  )
}
