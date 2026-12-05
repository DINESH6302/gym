// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore, DEF } from '../store/useStore.js'

const clone = o => JSON.parse(JSON.stringify(o))

vi.mock('../lib/api.js', () => ({
  api: vi.fn(() => Promise.resolve({})),
  getStoredToken: () => 'test-token',
  setStoredToken: vi.fn(),
  clearToken: vi.fn(),
}))

const mocks = {
  updateSettings: vi.fn(() => Promise.resolve({})),
  createRoutine: vi.fn(() => Promise.resolve({})),
  updateRoutine: vi.fn(() => Promise.resolve({})),
  deleteRoutine: vi.fn(() => Promise.resolve({})),
  updateWeekSchedule: vi.fn(() => Promise.resolve({})),
  addBodyweight: vi.fn(() => Promise.resolve({})),
  setExerciseWeight: vi.fn(() => Promise.resolve({})),
  saveWorkout: vi.fn(() => Promise.resolve({})),
  deleteWorkout: vi.fn(() => Promise.resolve({})),
  createCustomExercise: vi.fn(() => Promise.resolve({})),
  updateCustomExercise: vi.fn(() => Promise.resolve({})),
  deleteCustomExercise: vi.fn(() => Promise.resolve({})),
  addFavourite: vi.fn(() => Promise.resolve({})),
  removeFavourite: vi.fn(() => Promise.resolve({})),
  setExerciseNote: vi.fn(() => Promise.resolve({})),
  setBarWeight: vi.fn(() => Promise.resolve({})),
  deleteBarWeight: vi.fn(() => Promise.resolve({})),
  createEquipmentProfile: vi.fn(() => Promise.resolve({})),
  updateEquipmentProfile: vi.fn(() => Promise.resolve({})),
  deleteEquipmentProfile: vi.fn(() => Promise.resolve({})),
  updateDayOverride: vi.fn(() => Promise.resolve({})),
}

vi.mock('../lib/api-client.js', () => ({
  updateSettings: (...a) => mocks.updateSettings(...a),
  createRoutine: (...a) => mocks.createRoutine(...a),
  updateRoutine: (...a) => mocks.updateRoutine(...a),
  deleteRoutine: (...a) => mocks.deleteRoutine(...a),
  updateWeekSchedule: (...a) => mocks.updateWeekSchedule(...a),
  addBodyweight: (...a) => mocks.addBodyweight(...a),
  setExerciseWeight: (...a) => mocks.setExerciseWeight(...a),
  saveWorkout: (...a) => mocks.saveWorkout(...a),
  deleteWorkout: (...a) => mocks.deleteWorkout(...a),
  createCustomExercise: (...a) => mocks.createCustomExercise(...a),
  updateCustomExercise: (...a) => mocks.updateCustomExercise(...a),
  deleteCustomExercise: (...a) => mocks.deleteCustomExercise(...a),
  addFavourite: (...a) => mocks.addFavourite(...a),
  removeFavourite: (...a) => mocks.removeFavourite(...a),
  setExerciseNote: (...a) => mocks.setExerciseNote(...a),
  setBarWeight: (...a) => mocks.setBarWeight(...a),
  deleteBarWeight: (...a) => mocks.deleteBarWeight(...a),
  createEquipmentProfile: (...a) => mocks.createEquipmentProfile(...a),
  updateEquipmentProfile: (...a) => mocks.updateEquipmentProfile(...a),
  deleteEquipmentProfile: (...a) => mocks.deleteEquipmentProfile(...a),
  updateDayOverride: (...a) => mocks.updateDayOverride(...a),
}))

beforeEach(() => {
  useStore.setState({ S: clone(DEF), user: { id: 'u1', name: 'Test' }, ready: true })
  Object.values(mocks).forEach(m => m.mockClear())
})
afterEach(() => { vi.clearAllMocks() })

describe('Store Auto-Sync: Settings', () => {
  it('syncs setting changes to backend', async () => {
    useStore.getState().update(s => { s.unit = 'lb' })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ unit: 'lb' }))
  })

  it('does not sync when push=false', () => {
    useStore.getState().update(s => { s.unit = 'lb' }, false)
    expect(mocks.updateSettings).not.toHaveBeenCalled()
  })

  it('does not sync when user is null (not logged in)', () => {
    useStore.setState({ user: null })
    useStore.getState().update(s => { s.unit = 'lb' })
    expect(mocks.updateSettings).not.toHaveBeenCalled()
  })

  it('only syncs changed fields, not all settings', async () => {
    useStore.getState().update(s => { s.theme = 'light' })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.updateSettings).toHaveBeenCalledWith({ theme: 'light' })
  })

  it('maps targetW to targetWeight for backend', async () => {
    useStore.getState().update(s => { s.targetW = 70 })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ targetWeight: 70 }))
  })

  it('maps wdec to weightDecimals for backend', async () => {
    useStore.getState().update(s => { s.wdec = 2 })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ weightDecimals: 2 }))
  })

  it('maps wc (workout controls) to individual fields', async () => {
    useStore.getState().update(s => {
      s.wc = { steppers: 0, setShortcuts: 1, pairButtons: 1, exerciseButtons: 0 }
    })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.updateSettings).toHaveBeenCalledWith(expect.objectContaining({
      wcSteppers: 0, wcSetShortcuts: 1, wcPairButtons: 1, wcExerciseButtons: 0
    }))
  })
})

describe('Store Auto-Sync: Routines', () => {
  it('syncs new routine creation', async () => {
    useStore.getState().update(s => {
      s.routines.push({ id: 'r1', name: 'Push', ex: [] })
    })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.createRoutine).toHaveBeenCalled()
  })

  it('syncs routine updates', async () => {
    useStore.getState().update(s => {
      s.routines = [{ id: 'r1', name: 'Push', ex: [] }]
    }, false)

    useStore.getState().update(s => {
      s.routines[0].name = 'Push Day v2'
    })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.updateRoutine).toHaveBeenCalled()
  })

  it('syncs routine deletion', async () => {
    useStore.getState().update(s => {
      s.routines = [{ id: 'r1', name: 'Push', ex: [] }]
    }, false)

    useStore.getState().update(s => {
      s.routines = []
    })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.deleteRoutine).toHaveBeenCalledWith('r1')
  })

  it('does not sync when routines unchanged', () => {
    useStore.getState().update(s => {
      s.theme = 'light' // only settings changed
    })
    expect(mocks.createRoutine).not.toHaveBeenCalled()
    expect(mocks.updateRoutine).not.toHaveBeenCalled()
    expect(mocks.deleteRoutine).not.toHaveBeenCalled()
  })
})

describe('Store Auto-Sync: Week schedule', () => {
  it('syncs week schedule changes', async () => {
    useStore.getState().update(s => { s.week = { 1: ['r1'] } })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.updateWeekSchedule).toHaveBeenCalledWith({ 1: ['r1'] })
  })

  it('does not sync when week unchanged', () => {
    useStore.getState().update(s => { s.theme = 'light' })
    expect(mocks.updateWeekSchedule).not.toHaveBeenCalled()
  })
})

describe('Store Auto-Sync: Bodyweight', () => {
  it('syncs new bodyweight entry', async () => {
    useStore.getState().update(s => {
      s.bodyweight.push({ d: '2026-11-08', w: 73, t: Date.now() })
    })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.addBodyweight).toHaveBeenCalled()
  })

  it('does not sync when bodyweight array shrinks (deletion handled by explicit method)', () => {
    useStore.getState().update(s => {
      s.bodyweight = [{ d: '2026-11-07', w: 73 }, { d: '2026-11-08', w: 74 }]
    }, false)

    useStore.getState().update(s => {
      s.bodyweight = [{ d: '2026-11-08', w: 74 }]
    })
    // Auto-sync only detects additions (length increase), not removals
    expect(mocks.addBodyweight).not.toHaveBeenCalled()
  })
})

describe('Store Auto-Sync: Exercise weights', () => {
  it('syncs exercise weight changes', async () => {
    useStore.getState().update(s => {
      s.exWeights['bench-press'] = { w: 65 }
    })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.setExerciseWeight).toHaveBeenCalledWith('bench-press', 65)
  })

  it('only syncs changed exercise weights', async () => {
    useStore.getState().update(s => {
      s.exWeights = { 'bench-press': { w: 60 }, 'squat': { w: 100 } }
    }, false)

    useStore.getState().update(s => {
      s.exWeights['squat'] = { w: 105 }
    })
    await new Promise(r => setTimeout(r, 10))
    expect(mocks.setExerciseWeight).toHaveBeenCalledTimes(1)
    expect(mocks.setExerciseWeight).toHaveBeenCalledWith('squat', 105)
  })
})

describe('Store Auto-Sync: API failure resilience', () => {
  it('continues working locally when API fails', async () => {
    mocks.updateSettings.mockRejectedValueOnce(new Error('Network error'))

    useStore.getState().update(s => { s.unit = 'lb' })

    // Local state should still be updated
    expect(useStore.getState().S.unit).toBe('lb')
  })

  it('local state is not rolled back on API failure', async () => {
    mocks.createRoutine.mockRejectedValueOnce(new Error('Server error'))

    useStore.getState().update(s => {
      s.routines.push({ id: 'r1', name: 'Push', ex: [] })
    })

    // Routine still exists locally
    expect(useStore.getState().S.routines).toHaveLength(1)
  })
})

const tick = () => new Promise(r => setTimeout(r, 10))

describe('Store Auto-Sync: Workouts', () => {
  const w = { id: 'w1', d: '2026-12-01', start: 1, end: 2, entries: [{ id: 'bench', sets: [{ w: 50, r: 10, done: true }] }] }

  it('saves a newly finished workout', async () => {
    useStore.getState().update(s => { s.workouts.push(clone(w)) })
    await tick()
    expect(mocks.saveWorkout).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1' }))
  })

  it('saves an edited session note', async () => {
    useStore.setState({ S: { ...clone(DEF), workouts: [clone(w)] } })
    useStore.getState().update(s => { s.workouts[0].note = 'felt strong' })
    await tick()
    expect(mocks.saveWorkout).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1', note: 'felt strong' }))
  })

  it('deletes a removed workout on the server', async () => {
    useStore.setState({ S: { ...clone(DEF), workouts: [clone(w)] } })
    useStore.getState().update(s => { s.workouts = [] })
    await tick()
    expect(mocks.deleteWorkout).toHaveBeenCalledWith('w1')
    expect(mocks.saveWorkout).not.toHaveBeenCalled()
  })
})

describe('Store Auto-Sync: Custom exercises', () => {
  const ex = { id: 'c1', n: 'My Row', bp: 'back', eq: 'cable', tg: 'lats', primaries: ['lats'], custom: true }

  it('creates a custom exercise with its full data', async () => {
    useStore.getState().update(s => { s.customEx.push(clone(ex)) })
    await tick()
    const sent = mocks.createCustomExercise.mock.calls[0][0]
    expect(sent).toMatchObject({ id: 'c1', name: 'My Row', bodyPart: 'back', equipment: 'cable', target: 'lats' })
    expect(JSON.parse(sent.data)).toMatchObject({ primaries: ['lats'] })
  })

  it('updates and deletes custom exercises', async () => {
    useStore.setState({ S: { ...clone(DEF), customEx: [clone(ex)] } })
    useStore.getState().update(s => { s.customEx[0].n = 'Renamed' })
    await tick()
    expect(mocks.updateCustomExercise).toHaveBeenCalledWith('c1', expect.objectContaining({ name: 'Renamed' }))
    useStore.getState().update(s => { s.customEx = [] })
    await tick()
    expect(mocks.deleteCustomExercise).toHaveBeenCalledWith('c1')
  })
})

describe('Store Auto-Sync: Favourites, notes, bar weights, equipment, day plan', () => {
  it('adds and removes favourites', async () => {
    useStore.getState().update(s => { s.favEx = ['a'] })
    await tick()
    expect(mocks.addFavourite).toHaveBeenCalledWith('a')
    useStore.getState().update(s => { s.favEx = [] })
    await tick()
    expect(mocks.removeFavourite).toHaveBeenCalledWith('a')
  })

  it('sets and clears exercise notes', async () => {
    useStore.getState().update(s => { s.exNotes.bench = 'elbows in' })
    await tick()
    expect(mocks.setExerciseNote).toHaveBeenCalledWith('bench', 'elbows in')
    useStore.getState().update(s => { delete s.exNotes.bench })
    await tick()
    expect(mocks.setExerciseNote).toHaveBeenLastCalledWith('bench', '')
  })

  it('sets and removes bar weights, keeping 0 as a value', async () => {
    useStore.getState().update(s => { s.barWeights.curl = 0 })
    await tick()
    expect(mocks.setBarWeight).toHaveBeenCalledWith('curl', 0)
    useStore.getState().update(s => { delete s.barWeights.curl })
    await tick()
    expect(mocks.deleteBarWeight).toHaveBeenCalledWith('curl')
  })

  it('sends equipment profiles with items', async () => {
    useStore.getState().update(s => { s.equipProfiles.push({ id: 'p1', name: 'Home', equipment: ['dumbbell'] }) })
    await tick()
    expect(mocks.createEquipmentProfile).toHaveBeenCalledWith({ id: 'p1', name: 'Home', items: ['dumbbell'] })
  })

  it('sets and clears a day plan override', async () => {
    useStore.getState().update(s => { s.dayPlan['2026-12-07'] = 'rest' })
    await tick()
    expect(mocks.updateDayOverride).toHaveBeenCalledWith('2026-12-07', { routineId: 'rest' })
    useStore.getState().update(s => { delete s.dayPlan['2026-12-07'] })
    await tick()
    expect(mocks.updateDayOverride).toHaveBeenLastCalledWith('2026-12-07', { routineId: null })
  })
})
