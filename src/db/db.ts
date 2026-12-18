import Dexie, { type Table } from 'dexie';
import { SYNC_TABLES, createSyncMiddleware, tombstoneId, type CommittedChange, type OutboxEntry, type SyncMetaRow, type Tombstone } from './syncLayer';
import type {
  Profile, Exercise, Template, WeekSchedule, WorkoutSession, SessionExercise, WorkoutSet,
  Food, FoodLog, MealCombo, Water, BodyWeight, Measurement, Photo, CoachMessage, Setting, WearableDay,
} from './types';

export class ForgeDB extends Dexie {
  profile!: Table<Profile, string>;
  exercises!: Table<Exercise, string>;
  templates!: Table<Template, string>;
  weekSchedule!: Table<WeekSchedule, number>;
  workoutSessions!: Table<WorkoutSession, string>;
  sessionExercises!: Table<SessionExercise, string>;
  sets!: Table<WorkoutSet, string>;
  foods!: Table<Food, string>;
  foodLogs!: Table<FoodLog, string>;
  mealCombos!: Table<MealCombo, string>;
  water!: Table<Water, string>;
  bodyWeights!: Table<BodyWeight, string>;
  measurements!: Table<Measurement, string>;
  photos!: Table<Photo, string>;
  coachMessages!: Table<CoachMessage, string>;
  settings!: Table<Setting, string>;
  wearableDays!: Table<WearableDay, string>;
  syncOutbox!: Table<OutboxEntry, number>;
  syncTombstones!: Table<Tombstone, string>;
  syncMeta!: Table<SyncMetaRow, string>;

  constructor() {
    super('forge');
    // Schema history. Never edit a released version; add a new version() with an upgrade() instead.
    this.version(1).stores({
      profile: 'id',
      exercises: 'id, name, primaryMuscle, archived',
      templates: 'id, name',
      weekSchedule: 'weekday',
      workoutSessions: 'id, date, templateId, status',
      sessionExercises: 'id, sessionId, exerciseId',
      sets: 'id, sessionId, exerciseId, sessionExerciseId, date',
      foods: 'id, name, lastUsedAt, isFavorite',
      foodLogs: 'id, date, meal, foodId',
      mealCombos: 'id, name',
      water: 'date',
      bodyWeights: 'id, &date',
      measurements: 'id, date',
      photos: 'id',
      coachMessages: 'id, createdAt',
      settings: 'key',
    });
    // v2: wearable (Fitbit / Google Health) daily summaries
    this.version(2).stores({ wearableDays: 'date' });
    // v3: cloud sync. updatedAt on every synced row (not indexed), plus local sync bookkeeping tables.
    this.version(3)
      .stores({ syncOutbox: '++id, [tableName+recordId]', syncTombstones: 'id, tableName, pushedAt', syncMeta: 'key' })
      .upgrade(async (tx) => {
        const now = new Date().toISOString();
        for (const t of SYNC_TABLES) {
          await tx.table(t).toCollection().modify((row: Record<string, unknown>) => {
            if (!row.updatedAt) row.updatedAt = (row.createdAt ?? row.completedAt ?? row.endedAt ?? row.startedAt ?? row.syncedAt ?? now) as string;
          });
        }
      });

    // Every write to a synced table goes through here (see syncLayer.ts).
    this.use(createSyncMiddleware((changes) => this.recordChanges(changes)));
  }

  /** After a write commits: queue upserts, log deletions, clear tombstones of re-created rows. */
  private async recordChanges(changes: CommittedChange[]) {
    const outbox: OutboxEntry[] = [];
    const tombs: Tombstone[] = [];
    const revived: string[] = [];
    for (const c of changes) {
      outbox.push({ tableName: c.tableName, recordId: c.recordId, queuedAt: c.at });
      if (c.kind === 'delete') tombs.push({ id: tombstoneId(c.tableName, c.recordId), tableName: c.tableName, recordId: c.recordId, deletedAt: c.at, pushedAt: null });
      else revived.push(tombstoneId(c.tableName, c.recordId));
    }
    await this.transaction('rw', this.syncOutbox, this.syncTombstones, async () => {
      if (revived.length) await this.syncTombstones.bulkDelete(revived);
      if (tombs.length) await this.syncTombstones.bulkPut(tombs);
      await this.syncOutbox.bulkAdd(outbox);
    });
    for (const fn of changeListeners) fn();
  }
}

const changeListeners = new Set<() => void>();
/** Called after local changes reach the outbox (the sync engine uses it to schedule a push). */
export function onLocalChange(fn: () => void) {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export const db = new ForgeDB();

export const ALL_TABLES = [
  'profile', 'exercises', 'templates', 'weekSchedule', 'workoutSessions', 'sessionExercises', 'sets',
  'foods', 'foodLogs', 'mealCombos', 'water', 'bodyWeights', 'measurements', 'photos', 'coachMessages', 'settings', 'wearableDays',
] as const;
export type TableName = (typeof ALL_TABLES)[number];
