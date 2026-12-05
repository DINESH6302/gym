import { describe, expect, it } from 'vitest'
import { customExFromServer, customExToServer, equipFromServer } from './server-sync.js'

describe('server-sync shape mapping', () => {
  it('round-trips a custom exercise through the server shape', () => {
    const ex = { id: 'c1', n: 'My Row', bp: 'back', eq: 'cable', tg: 'lats', sm: ['traps'], custom: true }
    const row = { ...customExToServer(ex), dataJson: customExToServer(ex).data }
    expect(customExFromServer(row)).toEqual(ex)
  })

  it('reads an old row that has only the basic columns', () => {
    expect(customExFromServer({ id: 'c2', name: 'Cmwj Row', bodyPart: 'back', equipment: null }))
      .toEqual({ id: 'c2', n: 'Cmwj Row', bp: 'back', custom: true })
  })

  it('maps equipment items to the frontend list', () => {
    expect(equipFromServer({ id: 'p', name: 'Home', items: ['barbell'] }).equipment).toEqual(['barbell'])
  })
})
