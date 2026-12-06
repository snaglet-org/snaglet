import { useCallback, useEffect, useMemo, useRef, useState, type FC } from 'react';
import { Button } from '@desktop/components';
import { automaticIndexingMessage } from '@desktop/utils/automaticIndexing';
import { workersApi } from '@desktop/utils/api';
import type { WorkerStatusResponse } from '@desktop/utils/api';
import {
  embeddingWorkState,
  useCancelMaintenance,
  useEmbeddingWork,
} from '@desktop/utils/embeddingWorkState';
import { useWs } from '@desktop/ws/useWs';
import {
  SETTINGS_CHANGED_EVENT,
  SETTINGS_EVENT_CHANNEL,
  type SettingsChangedEvent,
} from '@snaglet/shared/types';
import type { ResolvedWorkerPolicy } from '@snaglet/shared/types';
import { getErrorMessage } from '@snaglet/shared/utils';
import { useStatusBarSlot } from '../StatusBarContext';
import type { StatusBarSlot } from '../types';
import styles from './DisableWorkersSlot.module.scss';

/**
 * Status-bar popover with "Disable scripts" and "Disable background embeddings workers"
 * switches. The policy flags are `hooksEnabled` / `embeddingsEnabled`, so a
 * checked "Disable" box saves the flag as false.
 *
 * When `envEnabled === false`, background work is off at the environment
 * level and the switches show as disabled with a note.
 *
 * Headless: registers a `toggle` slot and renders null.
 */

/** How often the open popover refreshes the live policy readout. */
const POLL_INTERVAL_MS = 5_000;

type PolicyKey = 'hooksEnabled' | 'embeddingsEnabled';

const POLICY_ROWS: Array<{ key: PolicyKey; label: string; help: string }> = [
  {
    key: 'hooksEnabled',
    label: 'Disable scripts',
    help: 'Stop running scripts on workspace events and their schedules.',
  },
  {
    key: 'embeddingsEnabled',
    label: 'Disable background embeddings workers',
    help: 'Pause automatic background embedding sweeps (active backfills keep running until canceled).',
  },
];

function isSamePolicy(
  a: ResolvedWorkerPolicy | null | undefined,
  b: ResolvedWorkerPolicy | null | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a) as Array<keyof ResolvedWorkerPolicy>;
  const keysB = Object.keys(b) as Array<keyof ResolvedWorkerPolicy>;
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.is(a[key], b[key]));
}

function isSameWorkerStatus(
  a: WorkerStatusResponse | null,
  b: WorkerStatusResponse | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Object.is(a.automaticLocalIntelligenceEnabled, b.automaticLocalIntelligenceEnabled) &&
    isSamePolicy(a.policy, b.policy)
  );
}

const DisableWorkersPopover: FC<{
  status: WorkerStatusResponse | null;
  saving: PolicyKey | null;
  error: string | null;
  onRefresh: () => Promise<void>;
  onSetEnabled: (key: PolicyKey, enabled: boolean) => Promise<void>;
}> = ({ status, saving, error, onRefresh, onSetEnabled }) => {
  const { maintenance } = useEmbeddingWork();
  const {
    canceling: cancelingBackfill,
    stopping: stoppingBackfill,
    cancelError,
    cancel: handleCancelBackfill,
  } = useCancelMaintenance(maintenance);

  useEffect(() => {
    void onRefresh();
    void embeddingWorkState.refreshMaintenance();
    const handle = window.setInterval(() => void onRefresh(), POLL_INTERVAL_MS);
    return () => window.clearInterval(handle);
  }, [onRefresh]);

  const policy = status?.policy ?? null;
  const envEnabled = policy?.envEnabled ?? true;

  return (
    <div className={styles.popover}>
      <div className={styles.heading}>Background workers</div>
      <div className={styles.envNote} role="note">
        {automaticIndexingMessage(status)}
      </div>
      {!envEnabled && (
        <div className={styles.envNote} role="note">
          Background work is turned off at the environment level, so these switches are inactive.
        </div>
      )}
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      <div className={styles.rows}>
        {POLICY_ROWS.map(({ key, label, help }) => {
          // Checked "Disable" == the *Enabled* flag is false.
          const disabledChecked = policy ? policy[key] === false : false;
          return (
            <label key={key} className={styles.row}>
              <input
                type="checkbox"
                aria-label={label}
                checked={disabledChecked}
                disabled={!policy || !envEnabled || saving === key}
                onChange={(e) => void onSetEnabled(key, !e.target.checked)}
              />
              <span className={styles.copy}>
                <strong>{label}</strong>
                <small>{help}</small>
              </span>
            </label>
          );
        })}
      </div>
      {maintenance?.running && (
        <div className={styles.backfillNote}>
          <div className={styles.backfillCopy} role="status">
            <strong>
              Backfill running ({maintenance.processed}/{maintenance.total || '—'})
            </strong>
            <small>
              {policy?.embeddingsEnabled === false
                ? 'Background sweeps are disabled; this active backfill keeps running until canceled.'
                : 'Disabling background workers pauses future sweeps, not this active backfill.'}
            </small>
          </div>
          <Button
            variant="neutral"
            size="xs"
            loading={cancelingBackfill}
            loadingText="Canceling…"
            disabled={cancelingBackfill || stoppingBackfill}
            onClick={() => void handleCancelBackfill()}
          >
            {stoppingBackfill ? 'Canceling…' : 'Cancel backfill'}
          </Button>
        </div>
      )}
      {maintenance?.running && cancelError && (
        <div className={styles.error} role="alert">
          {cancelError}
        </div>
      )}
    </div>
  );
};

export const DisableWorkersSlot: FC = () => {
  const { subscribe, unsubscribe, addMessageListener, connectionState } = useWs();
  const [status, setStatus] = useState<WorkerStatusResponse | null>(null);
  const [saving, setSaving] = useState<PolicyKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped when a save starts and when it ends: a status read that began
  // before or during a save is stale when it lands, and would show the
  // pre-save policy until the next refresh.
  const saves = useRef(0);
  const mountedRef = useRef(true);
  const inflightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async (): Promise<void> => {
    if (inflightRef.current) return;
    inflightRef.current = true;
    const savesAtStart = saves.current;
    try {
      const next = await workersApi.status();
      if (mountedRef.current && savesAtStart === saves.current) {
        setStatus((current) => (isSameWorkerStatus(current, next) ? current : next));
        setError(null);
      }
    } catch (err) {
      if (mountedRef.current) setError(getErrorMessage(err, "Couldn't load the worker status"));
    } finally {
      inflightRef.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
    subscribe(SETTINGS_EVENT_CHANNEL);
    const remove = addMessageListener((message) => {
      const change = message.payload as Partial<SettingsChangedEvent> | null;
      if (
        message.channel === SETTINGS_EVENT_CHANNEL &&
        message.type === SETTINGS_CHANGED_EVENT &&
        change?.category === 'workers'
      )
        void load();
    });
    return () => {
      remove();
      unsubscribe(SETTINGS_EVENT_CHANNEL);
    };
  }, [load, subscribe, unsubscribe, addMessageListener]);

  useEffect(() => {
    if (connectionState === 'open') void load();
  }, [connectionState, load]);

  const setEnabled = useCallback(async (key: PolicyKey, enabled: boolean) => {
    saves.current += 1;
    setSaving(key);
    setError(null);
    try {
      const next = await workersApi.savePolicy({ [key]: enabled });
      if (!mountedRef.current) return;
      setStatus((current) => {
        if (!current || isSamePolicy(current.policy, next)) return current;
        return { ...current, policy: next };
      });
    } catch (err) {
      if (mountedRef.current) setError(getErrorMessage(err, "Couldn't save the worker setting"));
    } finally {
      saves.current += 1;
      if (mountedRef.current) setSaving(null);
    }
  }, []);

  const policy = status?.policy ?? null;
  // "Any background process off" drives the resting tone so the bar hints
  // that something is paused without shouting about it.
  const anyDisabled =
    policy != null && (policy.hooksEnabled === false || policy.embeddingsEnabled === false);

  const slot = useMemo<StatusBarSlot>(
    () => ({
      id: 'disable-workers',
      zone: 'right',
      order: 20,
      item: {
        type: 'toggle',
        label: 'Workers',
        tone: anyDisabled ? 'warning' : 'muted',
        active: anyDisabled,
        title: 'Background workers: scripts and embeddings',
        icon: <span aria-hidden="true">⚙</span>,
        render: () => (
          <DisableWorkersPopover
            status={status}
            saving={saving}
            error={error}
            onRefresh={load}
            onSetEnabled={setEnabled}
          />
        ),
      },
    }),
    [anyDisabled, error, load, saving, setEnabled, status]
  );

  useStatusBarSlot(slot);
  return null;
};
