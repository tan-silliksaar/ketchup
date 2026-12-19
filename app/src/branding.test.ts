import { describe, expect, it } from 'vitest'
import { APP_NAME, brandMessages, brandText } from './branding'

describe('brandText', () => {
  it('rewrites the upstream app name and leaves the file format alone', () => {
    expect(brandText('Welcome to Hew')).toBe(`Welcome to ${APP_NAME}`)
    expect(brandText('Untitled — Hew')).toBe(`Untitled — ${APP_NAME}`)
    expect(brandText('Hew Beta')).toBe('Ketchup Beta')
    expect(brandText("Hew's language")).toBe("Ketchup's language")
    expect(brandText('Save model.hew')).toBe('Save model.hew')
    expect(brandText('hew-cli')).toBe('hew-cli')
  })
})

describe('brandMessages', () => {
  it('walks Lingui catalogs, including ICU arrays', () => {
    expect(
      brandMessages({
        a: 'About Hew',
        b: ['Hew checked the object'],
      }),
    ).toEqual({
      a: 'About Ketchup',
      b: ['Ketchup checked the object'],
    })
  })
})
