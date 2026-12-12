/**
 * `GuardStore` のメモリ実装。書き込みの回数を数える。テストと、ローカルでの確認に使う。
 */
import type {
  DailyCounts,
  GuardStore,
  InstanceRecord,
  SessionRecord,
} from './guard';

/** メモリ上のストア。`writes` は、書き込み (更新と削除) の回数。 */
export class MemoryStore implements GuardStore {
  writes = 0;
  instance: InstanceRecord = {
    phase: 'cold',
    phaseSince: 0,
    lastActivityAt: 0,
    lastProbeAt: 0,
  };
  readonly daily = new Map<string, DailyCounts>();
  readonly sessions = new Map<string, SessionRecord>();

  getInstance(): InstanceRecord {
    return { ...this.instance };
  }

  setInstance(record: InstanceRecord): void {
    this.writes += 1;
    this.instance = { ...record };
  }

  getDaily(day: string): DailyCounts {
    return {
      ...(this.daily.get(day) ?? { warmups: 0, judges: 0, sessions: 0 }),
    };
  }

  setDaily(day: string, counts: DailyCounts): void {
    this.writes += 1;
    this.daily.set(day, { ...counts });
  }

  getSession(id: string): SessionRecord | undefined {
    const session = this.sessions.get(id);
    return session === undefined ? undefined : { ...session };
  }

  setSession(id: string, record: SessionRecord): void {
    this.writes += 1;
    this.sessions.set(id, { ...record });
  }

  deleteExpiredSessions(now: number): void {
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= now) {
        this.writes += 1;
        this.sessions.delete(id);
      }
    }
  }
}
