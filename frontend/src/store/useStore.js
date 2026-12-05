import { create } from 'zustand'
import { api } from '../lib/api.js'
import { localTZ } from '../lib/format.js'
import { registerCustom } from '../lib/exercises.js'
import { workoutVolume } from '../lib/history.js'
import * as AC from '../lib/api-client.js'
import { pushChanges, customExFromServer, customExToServer, equipFromServer, equipToServer } from '../lib/server-sync.js'
import { WC_DEFAULT } from '../lib/workout-controls.js'

// Default state shape — used as fallback for missing fields.
export const DEF = {
  unit: 'kg', sound: true, soundOnSilent: false, keepAwake: true, lang: 'en',
  theme: 'dark', accent: 'lime', body: 'male', targetW: null,
  bodyweight: [], routines: [], week: {}, dayPlan: {},
  exWeights: {}, workouts: [], active: null, customEx: [], gifSize: 'full',
  workoutView: 'cards',
  wc: { ...WC_DEFAULT },
  reminder: { on: false, time: '08:00', tz: null }, effort: null,
  equipProfiles: [], activeEquipId: null, equipFilterOn: false,
  exNotes: {}, favEx: [], weekStart: 1, wdec: 1, barWeights: {},
}
const clone = o => JSON.parse(JSON.stringify(o))
const hasData = st => !!((st.workouts || []).length || (st.routines || []).length || (st.bodyweight || []).length)

// ── Active-workout crash guard ──────────────────────────────────────────────
// Mobile browsers kill backgrounded tabs aggressively. Persist the in-progress
// workout to localStorage so it survives tab kills / page reloads.
const ACTIVE_KEY = 'gym_active_session'
const MAX_SESSION_AGE = 24 * 60 * 60 * 1000 // 24 h — stale guard

function persistActive(active) {
  try {
    if (active) localStorage.setItem(ACTIVE_KEY, JSON.stringify(active))
    else localStorage.removeItem(ACTIVE_KEY)
  } catch { /* storage full or private mode */ }
}

function restoreActive() {
  try {
    const raw = localStorage.getItem(ACTIVE_KEY)
    if (!raw) return null
    const session = JSON.parse(raw)
    if (session.start && Date.now() - session.start > MAX_SESSION_AGE) {
      localStorage.removeItem(ACTIVE_KEY)
      return null
    }
    return session
  } catch { return null }
}

// The backend stores on/off settings as SQLite integers (0/1). Turn them back into booleans:
// a raw 0 rendered through `{flag && <…>}` shows up on screen as a literal "0".
const flag = (v, def) => (v === null || v === undefined ? def : !!v)

// The backend does not store a workout's volume, so workouts loaded from the API arrive
// without `vol` and every "· x kg" summary would render NaN. Derive it from the sets.
function withVolume(w) {
  if (!w || Number.isFinite(w.vol)) return w
  let vol = 0
  try {
    vol = workoutVolume({ entries: (w.entries || []).filter(e => Array.isArray(e?.sets)) })
  } catch { vol = 0 }
  return { ...w, vol: Number.isFinite(vol) ? vol : 0 }
}

export const useStore = create((set, get) => {
  return {
    S: clone(DEF),
    user: null,
    ready: false,
    sync: { offline: false, pending: false, lastSynced: 0 },
    config: null,

    // ── Core state mutation ───────────────────────────────────────────────
    // Update S in memory via a producer function. Detects what changed and
    // persists to the backend API automatically.
    update(mut, push = true) {
      const before = get().S
      const S = clone(before)
      mut(S)
      registerCustom(S.customEx)
      set({ S })

      // Persist active workout so it survives mobile tab kills
      if (JSON.stringify(S.active) !== JSON.stringify(before.active)) persistActive(S.active)

      // Auto-persist changes to backend
      if (push && get().user) {
        // Settings
        const settingsFields = ['unit', 'sound', 'soundOnSilent', 'keepAwake', 'lang', 'theme', 'accent', 'body', 'targetW', 'gifSize', 'workoutView', 'effort', 'weekStart', 'wdec', 'equipFilterOn', 'activeEquipId', 'wc', 'reminder']
        const patch = {}
        for (const f of settingsFields) {
          if (JSON.stringify(S[f]) !== JSON.stringify(before[f])) patch[f] = S[f]
        }
        if (Object.keys(patch).length) {
          const mapped = {}
          for (const [k, v] of Object.entries(patch)) {
            if (k === 'targetW') mapped.targetWeight = v
            else if (k === 'wdec') mapped.weightDecimals = v
            else if (k === 'wc') {
              mapped.wcSteppers = v.steppers; mapped.wcSetShortcuts = v.setShortcuts
              mapped.wcPairButtons = v.pairButtons; mapped.wcExerciseButtons = v.exerciseButtons
            } else if (k === 'reminder') {
              mapped.reminderOn = v.on; mapped.reminderTime = v.time; mapped.reminderTz = v.tz
            } else mapped[k] = v
          }
          AC.updateSettings(mapped).catch(e => console.warn('settings sync failed:', e))
        }

        // Routines — detect added/updated/removed
        if (JSON.stringify(S.routines) !== JSON.stringify(before.routines)) {
          // New routines
          for (const r of S.routines) {
            if (!before.routines.find(br => br.id === r.id)) {
              AC.createRoutine(r).catch(e => console.warn('routine create failed:', e))
            } else if (JSON.stringify(r) !== JSON.stringify(before.routines.find(br => br.id === r.id))) {
              AC.updateRoutine(r.id, r).catch(e => console.warn('routine update failed:', e))
            }
          }
          // Deleted routines
          for (const r of before.routines) {
            if (!S.routines.find(sr => sr.id === r.id)) {
              AC.deleteRoutine(r.id).catch(e => console.warn('routine delete failed:', e))
            }
          }
        }

        // Week schedule
        if (JSON.stringify(S.week) !== JSON.stringify(before.week)) {
          AC.updateWeekSchedule(S.week).catch(e => console.warn('week sync failed:', e))
        }

        // Bodyweight — detect added, updated, or deleted entries
        if (JSON.stringify(S.bodyweight) !== JSON.stringify(before.bodyweight)) {
          const match = (a, b) => a.id ? a.id === b.id : (a.d === b.d && a.w === b.w)
          // Deleted entries (in before but not in S)
          for (const b of before.bodyweight) {
            if (!S.bodyweight.find(x => match(b, x))) {
              if (b.id) AC.deleteBodyweight(b.id).catch(e => console.warn('bodyweight delete failed:', e))
            }
          }
          // New entries (in S but not in before)
          for (const b of S.bodyweight) {
            if (!before.bodyweight.find(x => match(b, x))) {
              AC.addBodyweight(b).then(saved => {
                // Patch the local entry with the server-assigned id so future deletes work
                if (saved?.id) {
                  const S2 = clone(get().S)
                  const target = S2.bodyweight.find(x => x.d === b.d && x.w === b.w && !x.id)
                  if (target) { target.id = saved.id; set({ S: S2 }) }
                }
              }).catch(e => console.warn('bodyweight add failed:', e))
            }
          }
        }

        // Exercise weights
        if (JSON.stringify(S.exWeights) !== JSON.stringify(before.exWeights)) {
          for (const [id, v] of Object.entries(S.exWeights)) {
            if (JSON.stringify(v) !== JSON.stringify(before.exWeights[id])) {
              AC.setExerciseWeight(id, v.w || v).catch(() => {})
            }
          }
        }

        // Workouts, custom exercises, favourites, notes, bar weights, equipment, day plans
        pushChanges(before, S, AC)
      }
    },

    replaceState(S) {
      registerCustom(S.customEx)
      set({ S: clone(S) })
    },

    // ── Auth ──────────────────────────────────────────────────────────────
    setUser(u) { set({ user: u }) },

    async signOut() {
      try { await api('/api/logout', { method: 'POST', body: '{}' }) } catch {}
      const { clearToken } = await import('../lib/api.js')
      clearToken()
      set({ user: null, S: clone(DEF), ready: false })
    },

    // ── Settings (persisted to DB) ────────────────────────────────────────
    async updateSetting(patch) {
      const S = clone(get().S)
      Object.assign(S, patch)
      set({ S })
      try { await AC.updateSettings(patch) } catch (e) { console.warn('settings save failed:', e) }
    },

    // ── Routines (persisted to DB) ────────────────────────────────────────
    async addRoutine(routine) {
      const S = clone(get().S)
      S.routines.push(routine)
      set({ S })
      try { await AC.createRoutine(routine) } catch (e) { console.warn('routine create failed:', e) }
    },
    async updateRoutine(id, data) {
      const S = clone(get().S)
      const idx = S.routines.findIndex(r => r.id === id)
      if (idx >= 0) { Object.assign(S.routines[idx], data); set({ S }) }
      try { await AC.updateRoutine(id, data) } catch (e) { console.warn('routine update failed:', e) }
    },
    async removeRoutine(id) {
      const S = clone(get().S)
      S.routines = S.routines.filter(r => r.id !== id)
      // Also remove from week schedule
      for (const day of Object.keys(S.week)) {
        S.week[day] = (S.week[day] || []).filter(rid => rid !== id)
        if (!S.week[day].length) delete S.week[day]
      }
      set({ S })
      try { await AC.deleteRoutine(id) } catch (e) { console.warn('routine delete failed:', e) }
    },

    // ── Workouts (persisted to DB) ────────────────────────────────────────
    async saveWorkout(workout) {
      const S = clone(get().S)
      S.workouts.push(workout)
      S.active = null
      persistActive(null)
      set({ S })
      try { await AC.saveWorkout(workout) } catch (e) { console.warn('workout save failed:', e) }
    },
    async removeWorkout(id) {
      const S = clone(get().S)
      S.workouts = S.workouts.filter(w => w.id !== id)
      set({ S })
      try { await AC.deleteWorkout(id) } catch (e) { console.warn('workout delete failed:', e) }
    },

    // ── Body Weight (persisted to DB) ─────────────────────────────────────
    async addBodyweight(entry) {
      const S = clone(get().S)
      S.bodyweight.push(entry)
      set({ S })
      try { await AC.addBodyweight(entry) } catch (e) { console.warn('bodyweight save failed:', e) }
    },
    async removeBodyweight(idx) {
      const S = clone(get().S)
      const entry = S.bodyweight[idx]
      S.bodyweight.splice(idx, 1)
      set({ S })
      if (entry?.id) {
        try { await AC.deleteBodyweight(entry.id) } catch (e) { console.warn('bodyweight delete failed:', e) }
      }
    },

    // ── Schedule (persisted to DB) ────────────────────────────────────────
    async updateWeek(week) {
      const S = clone(get().S)
      S.week = week
      set({ S })
      try { await AC.updateWeekSchedule(week) } catch (e) { console.warn('schedule save failed:', e) }
    },
    async updateDayPlan(dateIso, routineId) {
      const S = clone(get().S)
      if (routineId) S.dayPlan[dateIso] = routineId
      else delete S.dayPlan[dateIso]
      set({ S })
      try { await AC.updateDayOverride(dateIso, { routineId }) } catch (e) { console.warn('day plan save failed:', e) }
    },

    // ── Exercise Data (persisted to DB) ───────────────────────────────────
    async setExWeight(exerciseId, weight) {
      const S = clone(get().S)
      S.exWeights[exerciseId] = { w: weight }
      set({ S })
      try { await AC.setExerciseWeight(exerciseId, weight) } catch (e) { console.warn('ex weight save failed:', e) }
    },
    async setExNote(exerciseId, note) {
      const S = clone(get().S)
      if (note) S.exNotes[exerciseId] = note
      else delete S.exNotes[exerciseId]
      set({ S })
      try { await AC.setExerciseNote(exerciseId, note || '') } catch (e) { console.warn('ex note save failed:', e) }
    },
    async toggleFavourite(exerciseId) {
      const S = clone(get().S)
      const idx = S.favEx.indexOf(exerciseId)
      if (idx >= 0) {
        S.favEx.splice(idx, 1)
        set({ S })
        try { await AC.removeFavourite(exerciseId) } catch {}
      } else {
        S.favEx.push(exerciseId)
        set({ S })
        try { await AC.addFavourite(exerciseId) } catch {}
      }
    },
    async setBarWeight(exerciseId, weight) {
      const S = clone(get().S)
      S.barWeights[exerciseId] = weight
      set({ S })
      try { await AC.setBarWeight(exerciseId, weight) } catch (e) { console.warn('bar weight save failed:', e) }
    },

    // ── Equipment Profiles (persisted to DB) ──────────────────────────────
    async addEquipProfile(profile) {
      const S = clone(get().S)
      S.equipProfiles.push(profile)
      set({ S })
      try { await AC.createEquipmentProfile(equipToServer(profile)) } catch (e) { console.warn('equip create failed:', e) }
    },
    async updateEquipProfile(id, data) {
      const S = clone(get().S)
      const idx = S.equipProfiles.findIndex(p => p.id === id)
      if (idx >= 0) { Object.assign(S.equipProfiles[idx], data); set({ S }) }
      try { const p = S.equipProfiles.find(x => x.id === id); await AC.updateEquipmentProfile(id, equipToServer(p || { id, ...data })) } catch (e) { console.warn('equip update failed:', e) }
    },
    async removeEquipProfile(id) {
      const S = clone(get().S)
      S.equipProfiles = S.equipProfiles.filter(p => p.id !== id)
      if (S.activeEquipId === id) S.activeEquipId = S.equipProfiles[0]?.id || null
      set({ S })
      try { await AC.deleteEquipmentProfile(id) } catch (e) { console.warn('equip delete failed:', e) }
    },

    // ── Custom Exercises (persisted to DB) ────────────────────────────────
    async addCustomExercise(ex) {
      const S = clone(get().S)
      S.customEx.push(ex)
      registerCustom(S.customEx)
      set({ S })
      try { await AC.createCustomExercise(customExToServer(ex)) } catch (e) { console.warn('custom ex create failed:', e) }
    },
    async updateCustomExercise(id, data) {
      const S = clone(get().S)
      const idx = S.customEx.findIndex(e => e.id === id)
      if (idx >= 0) { Object.assign(S.customEx[idx], data); registerCustom(S.customEx); set({ S }) }
      try { await AC.updateCustomExercise(id, customExToServer(S.customEx[idx] || { id, ...data })) } catch (e) { console.warn('custom ex update failed:', e) }
    },
    async removeCustomExercise(id) {
      const S = clone(get().S)
      S.customEx = S.customEx.filter(e => e.id !== id)
      registerCustom(S.customEx)
      set({ S })
      try { await AC.deleteCustomExercise(id) } catch (e) { console.warn('custom ex delete failed:', e) }
    },

    // ── Config ────────────────────────────────────────────────────────────
    async loadConfig() {
      if (get().config) return get().config
      try { const c = await api('/api/config'); set({ config: c }); return c }
      catch { return null }
    },

    // ── Boot: load everything from the API ────────────────────────────────
    async boot() {
      const { getStoredToken, clearToken } = await import('../lib/api.js')
      if (!getStoredToken()) {
        // No token — show Login screen
        set({ ready: true })
        return
      }

      try {
        const me = await api('/api/me')
        set({ user: me.user })

        // Fetch all data from the API in parallel
        const [settings, routines, workouts, bodyweight, schedule, exWeights, exNotes, favs, barWeights, equipProfiles, customEx] = await Promise.all([
          AC.getSettings().catch(() => ({})),
          AC.getRoutines().catch(() => []),
          AC.getWorkouts(9999, 0).catch(() => []),
          AC.getBodyweight().catch(() => []),
          AC.getSchedule().catch(() => ({ week: {}, dayOverrides: {} })),
          AC.getExerciseWeights().catch(() => ({})),
          AC.getExerciseNotes().catch(() => ({})),
          AC.getFavourites().catch(() => []),
          AC.getBarWeights().catch(() => ({})),
          AC.getEquipmentProfiles().catch(() => []),
          AC.getCustomExercises().catch(() => []),
        ])

        // Assemble into the S shape the frontend expects
        const S = {
          ...clone(DEF),
          // Settings
          unit: settings.unit || DEF.unit,
          sound: flag(settings.sound, DEF.sound),
          soundOnSilent: flag(settings.soundOnSilent, DEF.soundOnSilent),
          keepAwake: flag(settings.keepAwake, DEF.keepAwake),
          lang: settings.lang || DEF.lang,
          theme: settings.theme || DEF.theme,
          accent: settings.accent || DEF.accent,
          body: settings.body || DEF.body,
          targetW: settings.targetWeight ?? DEF.targetW,
          gifSize: settings.gifSize || DEF.gifSize,
          workoutView: settings.workoutView || DEF.workoutView,
          effort: settings.effort ?? DEF.effort,
          weekStart: settings.weekStart ?? DEF.weekStart,
          wdec: settings.weightDecimals ?? DEF.wdec,
          equipFilterOn: !!settings.equipFilterOn,
          activeEquipId: settings.activeEquipId || null,
          wc: {
            steppers: flag(settings.wcSteppers, WC_DEFAULT.steppers),
            setShortcuts: flag(settings.wcSetShortcuts, WC_DEFAULT.setShortcuts),
            pairButtons: flag(settings.wcPairButtons, WC_DEFAULT.pairButtons),
            exerciseButtons: flag(settings.wcExerciseButtons, WC_DEFAULT.exerciseButtons),
          },
          reminder: {
            on: !!settings.reminderOn,
            time: settings.reminderTime || DEF.reminder.time,
            tz: settings.reminderTz || null,
          },
          // Data
          routines: Array.isArray(routines) ? routines : [],
          workouts: Array.isArray(workouts) ? workouts.map(withVolume) : [],
          bodyweight: Array.isArray(bodyweight) ? bodyweight.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)) : [],
          week: schedule.week || {},
          dayPlan: schedule.dayOverrides || {},
          exWeights: exWeights || {},
          exNotes: exNotes || {},
          favEx: Array.isArray(favs) ? favs : [],
          barWeights: barWeights || {},
          equipProfiles: Array.isArray(equipProfiles) ? equipProfiles.map(equipFromServer) : [],
          customEx: Array.isArray(customEx) ? customEx.map(customExFromServer) : [],
          active: restoreActive(),
        }

        registerCustom(S.customEx)
        set({ S, ready: true })
      } catch (e) {
        if (e.status === 401) { clearToken(); set({ user: null }) }
        set({ ready: true })
      }
    }
  }
})

export { hasData }
