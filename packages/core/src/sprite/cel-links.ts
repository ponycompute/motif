import type { PixelData } from "./color-mode";
import type { Cel, CelKey } from "./sprite";

/**
 * Linked cels are one `Cel` object stored under several keys, so drawing on any of them
 * draws on all. Links never cross layers, as in Aseprite. These helpers keep that sharing
 * intact when cels are snapshotted, sent over the wire and saved.
 */

/** The first key, in map order, that holds the same cel; the cel's own key when it is unlinked. */
export function linkRoot(cels: ReadonlyMap<CelKey, Cel>, key: CelKey): CelKey {
  const cel = cels.get(key);
  if (!cel) {
    return key;
  }
  for (const [candidate, value] of cels) {
    if (value === cel) {
      return candidate;
    }
  }
  return key;
}

/** Every other key that shares this cel's pixels. */
export function linkedKeys(
  cels: ReadonlyMap<CelKey, Cel>,
  key: CelKey,
): CelKey[] {
  const cel = cels.get(key);
  if (!cel) {
    return [];
  }
  const keys: CelKey[] = [];
  for (const [candidate, value] of cels) {
    if (value === cel && candidate !== key) {
      keys.push(candidate);
    }
  }
  return keys;
}

/**
 * The key a snapshot of this cel records it as linked to; undefined for an unlinked cel.
 * A partner that `stays` is preferred, so a cel restored later can find it; otherwise the
 * link points at the first cel of the group, unless that is this one.
 */
export function linkTarget(
  cels: ReadonlyMap<CelKey, Cel>,
  key: CelKey,
  stays?: (partner: CelKey) => boolean,
): CelKey | undefined {
  if (stays) {
    const lasting = linkedKeys(cels, key).find(stays);
    if (lasting) {
      return lasting;
    }
  }
  const root = linkRoot(cels, key);
  return root === key ? undefined : root;
}

function sameBytes(a: PixelData, b: PixelData): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

export interface RestorableCel {
  key: CelKey;
  pixels: PixelData;
  linkedTo?: CelKey;
}

/**
 * Puts cels back: each gets its own copy of its pixels, except that a cel linked to another
 * cel (restored here or already present) shares that cel again, provided it still holds the
 * same pixels. Otherwise the link is dropped rather than changing the other cel.
 */
export function restoreCels(
  cels: Map<CelKey, Cel>,
  snapshots: readonly RestorableCel[],
): void {
  let waiting = snapshots.filter((snapshot) => snapshot.linkedTo !== undefined);
  for (const snapshot of snapshots) {
    if (snapshot.linkedTo === undefined) {
      cels.set(snapshot.key, { pixels: snapshot.pixels.slice() });
    }
  }
  // A link can point at a cel that is itself restored by a link, so settle them in rounds.
  while (waiting.length > 0) {
    const pending: RestorableCel[] = [];
    for (const snapshot of waiting) {
      const partner = cels.get(snapshot.linkedTo as CelKey);
      const partnerWaiting = waiting.some(
        (other) => other !== snapshot && other.key === snapshot.linkedTo,
      );
      if (partnerWaiting) {
        pending.push(snapshot);
      } else if (partner && sameBytes(partner.pixels, snapshot.pixels)) {
        cels.set(snapshot.key, partner);
      } else {
        cels.set(snapshot.key, { pixels: snapshot.pixels.slice() });
      }
    }
    if (pending.length === waiting.length) {
      for (const snapshot of pending) {
        cels.set(snapshot.key, { pixels: snapshot.pixels.slice() });
      }
      return;
    }
    waiting = pending;
  }
}
