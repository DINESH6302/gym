// Pushes local state changes to the backend for the collections the store's `update()` did
// not sync before: workouts, custom exercises, favourites, exercise notes, bar weights,
// equipment profiles and per-day plan overrides. Without this, every edit to those made
// through `update()` lived only in memory and was gone (or came back) after a reload.
//
// Each collection is diffed `before` → `after` and only the changed items are sent.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const warn = what => e => console.warn(what + ' sync failed:', e)

// Workout requests go out one at a time, in order. A big import can add hundreds at once, and
// the backend runs SQLite on a single connection; ordering also keeps a delete and a re-save
// of the same id from racing each other.
let workoutQueue = Promise.resolve()
function queueWorkout(fn) {
  workoutQueue = workoutQueue.then(fn).catch(warn('workout'))
  return workoutQueue
}

// ── Shape mapping ────────────────────────────────────────────────────────────
// The frontend's custom exercise ({ n, bp, eq, tg, desc, sm, primaries, … }) has more than the
// backend's columns; the full object travels in `data` so nothing is lost on a round trip.
export function customExToServer(ex) {
  return {
    id: ex.id,
    name: (ex.n || '').trim() || 'Custom exercise',
    bodyPart: ex.bp ?? null,
    equipment: ex.eq ?? null,
    target: ex.tg ?? null,
    description: ex.desc ?? null,
    data: JSON.stringify(ex),
  }
}

export function customExFromServer(row) {
  if (!row || typeof row !== 'object') return row
  if (row.dataJson) {
    try { return { ...JSON.parse(row.dataJson), id: row.id, custom: true } } catch { /* fall through */ }
  }
  // Rows saved before `data` existed only have the basic columns.
  if (row.n !== undefined) return row
  const ex = { id: row.id, n: row.name, custom: true }
  if (row.bodyPart != null) ex.bp = row.bodyPart
  if (row.equipment != null) ex.eq = row.equipment
  if (row.target != null) ex.tg = row.target
  if (row.description != null) ex.desc = row.description
  return ex
}

// Equipment profiles: the frontend calls the list `equipment`, the backend `items`.
export const equipToServer = p => ({ id: p.id, name: p.name, items: p.equipment || [] })
export const equipFromServer = p => p && typeof p === 'object'
  ? { ...p, equipment: p.equipment || p.items || [] }
  : p

// ── Diff helpers ─────────────────────────────────────────────────────────────
function diffById(before = [], after = []) {
  const prev = new Map(before.filter(Boolean).map(x => [x.id, x]))
  const next = new Map(after.filter(Boolean).map(x => [x.id, x]))
  const added = [], changed = [], removed = []
  for (const [id, x] of next) {
    if (!prev.has(id)) added.push(x)
    else if (!same(prev.get(id), x)) changed.push(x)
  }
  for (const [id, x] of prev) if (!next.has(id)) removed.push(x)
  return { added, changed, removed }
}

function diffMap(before = {}, after = {}) {
  const set = [], removed = []
  for (const k of Object.keys(after)) if (!same(before[k], after[k])) set.push(k)
  for (const k of Object.keys(before)) if (!(k in after)) removed.push(k)
  return { set, removed }
}

// ── Push ─────────────────────────────────────────────────────────────────────
export function pushChanges(before, after, AC) {
  // Workouts — finished, edited (session note), replaced (backfill) and deleted.
  if (!same(before.workouts, after.workouts)) {
    const { added, changed, removed } = diffById(before.workouts, after.workouts)
    removed.forEach(w => queueWorkout(() => AC.deleteWorkout(w.id)))
    ;[...added, ...changed].forEach(w => queueWorkout(() => AC.saveWorkout(w)))
  }

  // Custom exercises
  if (!same(before.customEx, after.customEx)) {
    const { added, changed, removed } = diffById(before.customEx, after.customEx)
    added.forEach(ex => AC.createCustomExercise(customExToServer(ex)).catch(warn('custom exercise')))
    changed.forEach(ex => AC.updateCustomExercise(ex.id, customExToServer(ex)).catch(warn('custom exercise')))
    removed.forEach(ex => AC.deleteCustomExercise(ex.id).catch(warn('custom exercise')))
  }

  // Favourites (a list of exercise ids)
  if (!same(before.favEx, after.favEx)) {
    const prev = new Set(before.favEx || []), next = new Set(after.favEx || [])
    next.forEach(id => { if (!prev.has(id)) AC.addFavourite(id).catch(warn('favourite')) })
    prev.forEach(id => { if (!next.has(id)) AC.removeFavourite(id).catch(warn('favourite')) })
  }

  // Exercise notes ({ exerciseId: text }); an empty note clears it on the server.
  if (!same(before.exNotes, after.exNotes)) {
    const { set, removed } = diffMap(before.exNotes, after.exNotes)
    set.forEach(id => AC.setExerciseNote(id, after.exNotes[id] || '').catch(warn('exercise note')))
    removed.forEach(id => AC.setExerciseNote(id, '').catch(warn('exercise note')))
  }

  // Bar weights ({ exerciseId: kg }); 0 is a real value ("no bar"), removal means "default".
  if (!same(before.barWeights, after.barWeights)) {
    const { set, removed } = diffMap(before.barWeights, after.barWeights)
    set.forEach(id => AC.setBarWeight(id, Number(after.barWeights[id]) || 0).catch(warn('bar weight')))
    removed.forEach(id => AC.deleteBarWeight(id).catch(warn('bar weight')))
  }

  // Equipment profiles
  if (!same(before.equipProfiles, after.equipProfiles)) {
    const { added, changed, removed } = diffById(before.equipProfiles, after.equipProfiles)
    added.forEach(p => AC.createEquipmentProfile(equipToServer(p)).catch(warn('equipment profile')))
    changed.forEach(p => AC.updateEquipmentProfile(p.id, equipToServer(p)).catch(warn('equipment profile')))
    removed.forEach(p => AC.deleteEquipmentProfile(p.id).catch(warn('equipment profile')))
  }

  // Per-date plan overrides ({ iso: routineId | 'rest' }); null clears one on the server.
  if (!same(before.dayPlan, after.dayPlan)) {
    const { set, removed } = diffMap(before.dayPlan, after.dayPlan)
    set.forEach(iso => AC.updateDayOverride(iso, { routineId: after.dayPlan[iso] ?? null }).catch(warn('day plan')))
    removed.forEach(iso => AC.updateDayOverride(iso, { routineId: null }).catch(warn('day plan')))
  }
}
