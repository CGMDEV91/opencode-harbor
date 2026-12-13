// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Picker } from '../components/picker'

const groups = [{ label: 'Models', items: Array.from({ length: 12 }, (_, i) => ({ value: `m${i}`, label: `Model ${i}` })) }]

describe('Picker on a phone', () => {
  afterEach(() => { cleanup(); Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 }) })

  it('stays open when the keyboard resizes the page, and does not raise the keyboard by itself', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    let picked = ''
    render(<Picker label="Model" icon="models" value="m0" groups={groups} onChange={(v) => { picked = v }} search />)
    fireEvent.click(screen.getByRole('button', { name: 'Model' }))
    expect(document.activeElement).not.toBe(screen.getByLabelText('Search models'))
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 400 })
    fireEvent(window, new Event('resize'))
    expect(screen.getByRole('listbox', { name: 'Model' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search models'), { target: { value: 'Model 11' } })
    fireEvent.click(screen.getByText('Model 11'))
    expect(picked).toBe('m11')
  })
})

describe('model groups', () => {
  it('each provider has its own header: the provider, where it comes from, and how many models', () => {
    render(<Picker label="Model" icon="models" value="a" onChange={() => {}} groups={[
      { label: 'OCH - Gemini', items: [{ value: 'a', label: 'Gemini 3.1 Flash Lite' }, { value: 'b', label: 'Gemini 4 Hydrogen' }] },
      { label: 'Your Claude account', items: [{ value: 'c', label: 'Opus 5.5' }] },
    ]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Model' }))
    const gemini = screen.getByRole('group', { name: 'OCH - Gemini' })
    expect(gemini.querySelector('.pick-group b')?.textContent).toBe('Gemini')
    expect(gemini.querySelector('.pick-tag')?.textContent).toBe('OCH')
    expect(gemini.querySelector('.pick-count')?.textContent).toBe('2')
    expect(screen.getByRole('group', { name: 'Your Claude account' }).querySelector('.pick-tag')).toBeNull()
  })
})

describe('empty list and actions', () => {
  afterEach(cleanup)
  it('says why the list is empty, and every action is under the list, the last one last', () => {
    cleanup()   // the test above leaves its picker
    const done: string[] = []
    render(<Picker label="Model" icon="models" value="" onChange={() => {}} groups={[]} empty="OpenCode does not start: bad config"
      footer={[false, { label: 'Choose providers…', onClick: () => done.push('providers') }, { label: 'Sync models', onClick: () => done.push('sync') }]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Model' }))
    expect(screen.getByRole('status').textContent).toBe('OpenCode does not start: bad config')
    const actions = [...document.querySelectorAll('.pick-footer')].map((b) => b.textContent)
    expect(actions).toEqual(['Choose providers…', 'Sync models'])
    fireEvent.click(screen.getByText('Sync models'))
    expect(done).toEqual(['sync'])
  })
})
