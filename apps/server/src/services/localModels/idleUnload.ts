/** Disposes a lazy resource after inactivity; active leases suspend its idle timer. */

export class IdleUnloader {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposing: Promise<void> | null = null;
  private activeUses = 0;

  /**
   * @param idleMs Reads the current idle threshold (ms) — a FUNCTION, not a
   *   fixed value, so an env override takes effect without a process restart
   *   (mirrors the `voiceSession/constants.ts` per-call env-read pattern),
   *   and so fake-timer tests can shrink the threshold per-test.
   * @param onIdle Performs the actual unload (release native handles, null
   *   the cached promises). Runs at most once per idle period — a second
   *   `touch()` before it fires just reschedules, it doesn't stack calls.
   */
  constructor(
    private readonly idleMs: () => number,
    private readonly onIdle: () => Promise<void>
  ) {}

  /** Hold through loading and inference; release in finally to start the idle deadline. */
  acquire(): () => void {
    this.activeUses += 1;
    this.cancel();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeUses -= 1;
      if (this.activeUses === 0) this.touch();
    };
  }

  /** Reschedules the idle deadline when no async use holds a lease. */
  touch(): void {
    this.cancel();
    if (this.activeUses > 0) return;
    const ms = this.idleMs();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.disposing = this.onIdle().finally(() => {
        this.disposing = null;
      });
    }, ms);
    // Idle-unload is a memory optimization, never a reason to keep the
    // process alive — unref so a lone pending timer can't block a clean exit.
    this.timer.unref?.();
  }

  /**
   * Await any in-flight unload before a loader (re)creates its resource.
   * Safe to call even when nothing is disposing (resolves immediately).
   */
  async awaitInFlightDispose(): Promise<void> {
    if (this.disposing) await this.disposing;
  }

  /** Test/shutdown hook: cancel the pending timer without disposing anything. */
  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
