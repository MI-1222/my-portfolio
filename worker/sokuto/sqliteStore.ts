/**
 * `GuardStore` の SQLite 実装。Durable Object の SQLite ストレージ (`ctx.storage.sql`) に保存する。
 *
 * 呼ばれた操作は、そのまま書き込む。上限での拒否と、変化が無いときに書き込まない判断は、呼び出し元の `GuardCore` が行う。
 */
import type {
  DailyCounts,
  GuardStore,
  InstancePhase,
  InstanceRecord,
  SessionRecord,
} from './guard';

/** SQLite のストレージの、使う範囲の型。Workers の `SqlStorage` と、テストの代役が満たす。 */
export interface SqlStorageLike {
  exec(
    query: string,
    ...bindings: (string | number | null)[]
  ): { toArray(): Record<string, string | number | null>[] };
}

/** 初めて使うときの、インスタンスの状態。 */
const INITIAL_INSTANCE: InstanceRecord = {
  phase: 'cold',
  phaseSince: 0,
  lastActivityAt: 0,
  lastProbeAt: 0,
};

/** 状態の値の検査。保存した値が壊れていた場合は、停止中として扱う。 */
function toPhase(value: unknown): InstancePhase {
  return value === 'warming' || value === 'ready' ? value : 'cold';
}

/** 数として読む。数でなければ 0。 */
function toNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

/**
 * テーブルを作る。何度呼んでも安全。
 *
 * @param sql SQLite のストレージ。
 */
export function initSchema(sql: SqlStorageLike): void {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS instance (id INTEGER PRIMARY KEY CHECK (id = 1), phase TEXT NOT NULL, phase_since INTEGER NOT NULL, last_activity_at INTEGER NOT NULL, last_probe_at INTEGER NOT NULL)',
  );
  sql.exec(
    'CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, warmups INTEGER NOT NULL, judges INTEGER NOT NULL, sessions INTEGER NOT NULL)',
  );
  sql.exec(
    'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, judges INTEGER NOT NULL)',
  );
}

/** SQLite に保存する `GuardStore`。 */
export class SqliteGuardStore implements GuardStore {
  private readonly sql: SqlStorageLike;

  /**
   * @param sql SQLite のストレージ。`initSchema` を済ませてあること。
   */
  constructor(sql: SqlStorageLike) {
    this.sql = sql;
  }

  getInstance(): InstanceRecord {
    const [row] = this.sql
      .exec(
        'SELECT phase, phase_since, last_activity_at, last_probe_at FROM instance WHERE id = 1',
      )
      .toArray();
    if (row === undefined) {
      return INITIAL_INSTANCE;
    }
    return {
      phase: toPhase(row.phase),
      phaseSince: toNumber(row.phase_since),
      lastActivityAt: toNumber(row.last_activity_at),
      lastProbeAt: toNumber(row.last_probe_at),
    };
  }

  setInstance(record: InstanceRecord): void {
    this.sql.exec(
      'INSERT INTO instance (id, phase, phase_since, last_activity_at, last_probe_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET phase = excluded.phase, phase_since = excluded.phase_since, last_activity_at = excluded.last_activity_at, last_probe_at = excluded.last_probe_at',
      record.phase,
      record.phaseSince,
      record.lastActivityAt,
      record.lastProbeAt,
    );
  }

  getDaily(day: string): DailyCounts {
    const [row] = this.sql
      .exec('SELECT warmups, judges, sessions FROM daily WHERE day = ?', day)
      .toArray();
    return row === undefined
      ? { warmups: 0, judges: 0, sessions: 0 }
      : {
          warmups: toNumber(row.warmups),
          judges: toNumber(row.judges),
          sessions: toNumber(row.sessions),
        };
  }

  setDaily(day: string, counts: DailyCounts): void {
    // 前の日の行は、使わないため消す。
    this.sql.exec('DELETE FROM daily WHERE day < ?', day);
    this.sql.exec(
      'INSERT INTO daily (day, warmups, judges, sessions) VALUES (?, ?, ?, ?) ON CONFLICT (day) DO UPDATE SET warmups = excluded.warmups, judges = excluded.judges, sessions = excluded.sessions',
      day,
      counts.warmups,
      counts.judges,
      counts.sessions,
    );
  }

  getSession(id: string): SessionRecord | undefined {
    const [row] = this.sql
      .exec('SELECT expires_at, judges FROM sessions WHERE id = ?', id)
      .toArray();
    return row === undefined
      ? undefined
      : { expiresAt: toNumber(row.expires_at), judges: toNumber(row.judges) };
  }

  setSession(id: string, record: SessionRecord): void {
    this.sql.exec(
      'INSERT INTO sessions (id, expires_at, judges) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET expires_at = excluded.expires_at, judges = excluded.judges',
      id,
      record.expiresAt,
      record.judges,
    );
  }

  deleteExpiredSessions(now: number): void {
    this.sql.exec('DELETE FROM sessions WHERE expires_at <= ?', now);
  }
}
