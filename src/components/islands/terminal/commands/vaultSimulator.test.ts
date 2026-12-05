import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_VAULT_SIM_STATE,
  simGetVaultEntry,
  simInitVault,
  simInspectVault,
  simListVaultEntries,
  simLockVault,
  simSetVaultEntry,
  simTamperVault,
  simUnlockVault,
  type TamperAction,
  type VaultSimState,
} from './vaultSimulator';

/** テスト用の解錠済み初期状態を作成する。 */
function makeUnlockedState(): VaultSimState {
  const res = simInitVault(INITIAL_VAULT_SIM_STATE, 'test-pass');
  if (!res.ok) {
    throw new Error(`初期化失敗: ${res.error.code}`);
  }
  return res.state;
}

/** エントリを1件追加した後の施錠状態 (epoch=2n) を作成する。 */
function makeLockedEpoch2State(): VaultSimState {
  const s1 = makeUnlockedState();
  const r2 = simSetVaultEntry(s1, 'api-key', 'secret-val');
  if (!r2.ok) {
    throw new Error(`set 失敗: ${r2.error.code}`);
  }
  const r3 = simLockVault(r2.state);
  if (!r3.ok) {
    throw new Error(`lock 失敗: ${r3.error.code}`);
  }
  return r3.state;
}

describe('vaultSimulator 状態遷移表 (状態 × イベント)', () => {
  describe('状態: uninitialized', () => {
    it('init(正常) -> unlocked へ遷移し epoch=1n とハンドルを発行する', () => {
      const res = simInitVault(INITIAL_VAULT_SIM_STATE, 'demo-pass');
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.state.phase, 'unlocked');
        assert.equal(res.state.epoch, 1n);
        assert.equal(res.state.generation, 1);
        assert.ok(res.data.handleHex.startsWith('0x'));
        assert.ok(res.data.recoveryCode.length > 0);
        assert.ok(res.data.byteLength >= 14);
      }
    });

    it('init(空フレーズ) -> invalidArgs エラーで状態不変', () => {
      const res = simInitVault(INITIAL_VAULT_SIM_STATE, '   ');
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'invalidArgs');
        assert.equal(res.state.phase, 'uninitialized');
      }
    });

    it('unlock / lock / set / get / list / tamper / inspect -> すべて notInitialized', () => {
      const ops = [
        simUnlockVault(INITIAL_VAULT_SIM_STATE, 'demo-pass'),
        simLockVault(INITIAL_VAULT_SIM_STATE),
        simSetVaultEntry(INITIAL_VAULT_SIM_STATE, 'k', 'v'),
        simGetVaultEntry(INITIAL_VAULT_SIM_STATE, 'k'),
        simListVaultEntries(INITIAL_VAULT_SIM_STATE),
        simTamperVault(INITIAL_VAULT_SIM_STATE, 'record'),
        simInspectVault(INITIAL_VAULT_SIM_STATE),
      ];
      for (const res of ops) {
        assert.equal(res.ok, false);
        if (!res.ok) {
          assert.equal(res.error.code, 'notInitialized');
          assert.equal(res.state.phase, 'uninitialized');
        }
      }
    });
  });

  describe('状態: unlocked', () => {
    it('init(force=false) -> invalidState エラーで既存 Vault を保護', () => {
      const state = makeUnlockedState();
      const res = simInitVault(state, 'other-pass', false);
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'invalidState');
        assert.equal(res.state, state);
      }
    });

    it('init(force=true) -> 新しい Vault で再作成し世代が増える', () => {
      const state = makeUnlockedState();
      const res = simInitVault(state, 'new-pass', true);
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.state.phase, 'unlocked');
        assert.equal(res.state.epoch, 1n);
        assert.equal(res.state.generation, 2);
        assert.deepEqual(res.state.entries, {});
      }
    });

    it('unlock -> invalidState エラー', () => {
      const state = makeUnlockedState();
      const res = simUnlockVault(state, 'test-pass');
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'invalidState');
      }
    });

    it('set / get / list -> エントリ追加・上書き・取得・一覧ができ epoch が進む', () => {
      const s1 = makeUnlockedState();
      const set1 = simSetVaultEntry(s1, '日本語キー', '秘密値A');
      assert.equal(set1.ok, true);
      if (!set1.ok) {
        return;
      }
      assert.equal(set1.data.epoch, 2n);
      assert.equal(set1.data.updated, false);

      const set2 = simSetVaultEntry(set1.state, '日本語キー', '秘密値B');
      assert.equal(set2.ok, true);
      if (!set2.ok) {
        return;
      }
      assert.equal(set2.data.epoch, 3n);
      assert.equal(set2.data.updated, true);

      const getRes = simGetVaultEntry(set2.state, '日本語キー');
      assert.equal(getRes.ok, true);
      if (getRes.ok) {
        assert.equal(getRes.data.value, '秘密値B');
      }

      const listRes = simListVaultEntries(set2.state);
      assert.equal(listRes.ok, true);
      if (listRes.ok) {
        assert.deepEqual(listRes.data.keys, ['日本語キー']);
        assert.equal(listRes.data.epoch, 3n);
      }
    });

    it('set(空キー) -> invalidArgs、get(存在しないキー) -> notFound', () => {
      const state = makeUnlockedState();
      const badSet = simSetVaultEntry(state, '  ', 'val');
      assert.equal(badSet.ok, false);
      if (!badSet.ok) {
        assert.equal(badSet.error.code, 'invalidArgs');
      }

      const missingGet = simGetVaultEntry(state, 'missing');
      assert.equal(missingGet.ok, false);
      if (!missingGet.ok) {
        assert.equal(missingGet.error.code, 'notFound');
      }
    });

    it('lock -> locked へ遷移しメモリ上の entries と handleHex を消去する', () => {
      const s1 = makeUnlockedState();
      const s2 = simSetVaultEntry(s1, 'k', 'v');
      assert.equal(s2.ok, true);
      if (!s2.ok) {
        return;
      }

      const locked = simLockVault(s2.state);
      assert.equal(locked.ok, true);
      if (locked.ok) {
        assert.equal(locked.state.phase, 'locked');
        assert.equal(locked.state.handleHex, undefined);
        assert.deepEqual(locked.state.entries, {});
        assert.ok(locked.data.closedHandleHex.startsWith('0x'));
      }
    });

    it('tamper -> 解錠中は invalidState エラーで拒否する', () => {
      const state = makeUnlockedState();
      const res = simTamperVault(state, 'record');
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'invalidState');
      }
    });

    it('inspect -> 正常な v1 レイアウトとしてエラー無しで解析できる', () => {
      const state = makeUnlockedState();
      const res = simInspectVault(state);
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.data.layout.error, undefined);
        assert.ok(res.data.layout.segments.length >= 4);
        assert.ok(res.data.hexPreview.includes('46 56 41 55'));
      }
    });
  });

  describe('状態: locked', () => {
    it('init(force=false) -> invalidState、init(force=true) -> unlocked', () => {
      const state = makeLockedEpoch2State();
      const blocked = simInitVault(state, 'x', false);
      assert.equal(blocked.ok, false);
      if (!blocked.ok) {
        assert.equal(blocked.error.code, 'invalidState');
      }

      const forced = simInitVault(state, 'x', true);
      assert.equal(forced.ok, true);
      if (forced.ok) {
        assert.equal(forced.state.phase, 'unlocked');
        assert.equal(forced.state.epoch, 1n);
      }
    });

    it('lock / set / get / list -> すべて closed エラー (SDK 層)', () => {
      const state = makeLockedEpoch2State();
      const ops = [
        simLockVault(state),
        simSetVaultEntry(state, 'a', 'b'),
        simGetVaultEntry(state, 'api-key'),
        simListVaultEntries(state),
      ];
      for (const res of ops) {
        assert.equal(res.ok, false);
        if (!res.ok) {
          assert.equal(res.error.code, 'closed');
          assert.equal(res.error.layer, 'SDK (JS)');
          assert.equal(res.state.phase, 'locked');
        }
      }
    });

    it('unlock(空フレーズ) -> invalidArgs', () => {
      const state = makeLockedEpoch2State();
      const res = simUnlockVault(state, '');
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'invalidArgs');
      }
    });

    it('unlock(誤フレーズ) -> authenticationFailed で locked のまま', () => {
      const state = makeLockedEpoch2State();
      const res = simUnlockVault(state, 'wrong-pass');
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'authenticationFailed');
        assert.equal(res.state.phase, 'locked');
      }
    });

    it('unlock(正フレーズ) -> 新世代ハンドルで unlocked になりエントリが復元する', () => {
      const state = makeLockedEpoch2State();
      const res = simUnlockVault(state, 'test-pass');
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.state.phase, 'unlocked');
        assert.equal(res.state.generation, 2);
        assert.equal(res.data.entryCount, 1);
        assert.equal(res.data.rollbackOccurred, false);
        assert.equal(res.state.entries['api-key'], 'secret-val');
      }
    });
  });

  describe('L1 改ざん・巻き戻し・修復シミュレーション', () => {
    const tamperErrorCases: readonly {
      kind: Exclude<TamperAction, 'rollback' | 'restore'>;
      expectedCode:
        'authenticationFailed' | 'unsupportedVersion' | 'executionFailed';
      expectLayoutError: boolean;
    }[] = [
      {
        kind: 'record',
        expectedCode: 'authenticationFailed',
        expectLayoutError: false,
      },
      {
        kind: 'version',
        expectedCode: 'unsupportedVersion',
        expectLayoutError: true,
      },
      {
        kind: 'magic',
        expectedCode: 'executionFailed',
        expectLayoutError: true,
      },
    ];

    for (const tc of tamperErrorCases) {
      it(`tamper(${tc.kind}) -> inspect のレイアウトと unlock のエラー ${tc.expectedCode} が一致する`, () => {
        const state = makeLockedEpoch2State();
        const tampered = simTamperVault(state, tc.kind);
        assert.equal(tampered.ok, true);
        if (!tampered.ok) {
          return;
        }

        const inspected = simInspectVault(tampered.state);
        assert.equal(inspected.ok, true);
        if (inspected.ok) {
          assert.equal(
            Boolean(inspected.data.layout.error),
            tc.expectLayoutError,
          );
        }

        const unlocked = simUnlockVault(tampered.state, 'test-pass');
        assert.equal(unlocked.ok, false);
        if (!unlocked.ok) {
          assert.equal(unlocked.error.code, tc.expectedCode);
          assert.equal(unlocked.state.phase, 'locked');
        }
      });
    }

    it('tamper(rollback) -> 過去世代が存在すれば epoch=1n へ戻し、unlock は成功してしまう', () => {
      const state = makeLockedEpoch2State();
      const rolled = simTamperVault(state, 'rollback');
      assert.equal(rolled.ok, true);
      if (!rolled.ok) {
        return;
      }
      assert.equal(rolled.state.epoch, 1n);

      const unlocked = simUnlockVault(rolled.state, 'test-pass');
      assert.equal(unlocked.ok, true);
      if (unlocked.ok) {
        assert.equal(unlocked.state.phase, 'unlocked');
        assert.equal(unlocked.data.epoch, 1n);
        assert.equal(unlocked.data.entryCount, 0);
        assert.equal(unlocked.data.rollbackOccurred, true);
      }
    });

    it('tamper(rollback) -> epoch=1n のみのときは cannotRollback', () => {
      const s1 = makeUnlockedState();
      const locked = simLockVault(s1);
      assert.equal(locked.ok, true);
      if (!locked.ok) {
        return;
      }
      const res = simTamperVault(locked.state, 'rollback');
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, 'cannotRollback');
      }
    });

    it('tamper(restore) -> 改ざんや巻き戻しを最新スナップショットへ修復できる', () => {
      const state = makeLockedEpoch2State();
      const tampered = simTamperVault(state, 'magic');
      assert.equal(tampered.ok, true);
      if (!tampered.ok) {
        return;
      }

      const restored = simTamperVault(tampered.state, 'restore');
      assert.equal(restored.ok, true);
      if (!restored.ok) {
        return;
      }
      assert.equal(restored.state.tamperKind, undefined);

      const unlocked = simUnlockVault(restored.state, 'test-pass');
      assert.equal(unlocked.ok, true);
      if (unlocked.ok) {
        assert.equal(unlocked.data.epoch, 2n);
        assert.equal(unlocked.data.entryCount, 1);
      }
    });
  });
});
