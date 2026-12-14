// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PasswordInput } from '../components/passwordInput'
import Login from '../pages/Login'

afterEach(cleanup)

describe('secret fields', () => {
  it('hide what is typed and show it with the eye', () => {
    render(<PasswordInput aria-label="Key" defaultValue="s3cret" />)
    const input = screen.getByLabelText('Key') as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(input.type).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(input.type).toBe('password')
  })

  it('the login starts with an empty user name and a password that can be seen', () => {
    render(<Login setupRequired={false} onLogin={() => {}} />)
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Password') as HTMLInputElement).type).toBe('password')
    expect(screen.getByRole('button', { name: 'Show' })).toBeTruthy()
  })
})
