// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { AVATARS, avatarDef } from '../src/client/avatars.ts'

describe('avatar catalog', () => {
  it('resolves a catalog key to its definition', () => {
    expect(avatarDef('super').shape).toBe(0)
    expect(avatarDef('super').color).toBe('#0072F5')
    expect(AVATARS.some(avatar => avatar.key === 'super')).toBe(true)
  })

  it('derives a stable shape and color for an unknown key', () => {
    const first = avatarDef('custom-key')
    expect(first.shape).toBe(avatarDef('custom-key').shape)
    expect(first.color).toBe(avatarDef('custom-key').color)
    expect(first.shape).toBeGreaterThanOrEqual(0)
    expect(first.shape).toBeLessThan(10)
    expect(first.color).toMatch(/^#[0-9A-F]{6}$/u)
  })

  it('gives every catalog entry a distinct key', () => {
    expect(new Set(AVATARS.map(avatar => avatar.key)).size).toBe(AVATARS.length)
  })

  it('spreads the catalog over the shape set and the palette', () => {
    expect(new Set(AVATARS.map(avatar => avatar.shape)).size).toBe(10)
    expect(new Set(AVATARS.map(avatar => avatar.color)).size).toBeGreaterThanOrEqual(8)
  })
})
