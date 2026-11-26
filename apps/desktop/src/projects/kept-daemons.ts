export interface KeptDaemon {
  activeAgents(): number;
}

export interface KeptDaemonsOptions<Daemon extends KeptDaemon> {
  stop(daemon: Daemon): void;
  log(message: string): void;
  checkEveryMs: number;
  /** Injected so tests can drive time. */
  setInterval?: (callback: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

export interface KeptDaemons<Daemon extends KeptDaemon> {
  /** Keeps a closed project's daemon running until no agent has used it for a while. */
  keep(projectDirectory: string, daemon: Daemon): void;
  /** Hands back a kept daemon when its project is opened again. */
  take(projectDirectory: string): Daemon | undefined;
  size(): number;
  /** Removes and returns every kept daemon, for quitting. */
  drain(): Daemon[];
}

/**
 * Daemons whose window has closed while an agent was still working on the project. Closing
 * the window must not pull the document out from under the agent.
 */
export function createKeptDaemons<Daemon extends KeptDaemon>(
  options: KeptDaemonsOptions<Daemon>,
): KeptDaemons<Daemon> {
  const schedule = options.setInterval ?? setInterval;
  const cancel =
    options.clearInterval ??
    ((handle: unknown) =>
      clearInterval(handle as ReturnType<typeof setInterval>));
  const kept = new Map<string, Daemon>();
  let timer: unknown = null;

  const stopTimerIfIdle = (): void => {
    if (kept.size === 0 && timer !== null) {
      cancel(timer);
      timer = null;
    }
  };

  const check = (): void => {
    for (const [projectDirectory, daemon] of kept) {
      if (daemon.activeAgents() === 0) {
        kept.delete(projectDirectory);
        options.log(
          `No agent is using ${projectDirectory} any more; stopping its daemon.`,
        );
        options.stop(daemon);
      }
    }
    stopTimerIfIdle();
  };

  return {
    keep(projectDirectory, daemon) {
      kept.set(projectDirectory, daemon);
      options.log(
        `Keeping the daemon for ${projectDirectory} running: an agent is still using it.`,
      );
      timer ??= schedule(check, options.checkEveryMs);
    },
    take(projectDirectory) {
      const daemon = kept.get(projectDirectory);
      kept.delete(projectDirectory);
      stopTimerIfIdle();
      return daemon;
    },
    size: () => kept.size,
    drain() {
      const all = [...kept.values()];
      kept.clear();
      stopTimerIfIdle();
      return all;
    },
  };
}
