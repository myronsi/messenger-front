import { beforeEach, describe, expect, it } from 'vitest';
import { clearSetupMarker, readSetupMarker, writeSetupMarker, type SetupMarker } from './setupMarker';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 5);
const marker = (userId: string, startedAt = now): SetupMarker => ({ userId, pendingKeyId: `pending-${userId}`, storageCheck: null, startedAt });

describe('setup marker', () => {
  beforeEach(() => { localStorage.clear(); });

  it('belongs to one user and holds no key material', () => {
    writeSetupMarker(marker('1'));
    writeSetupMarker(marker('2'));

    expect(readSetupMarker('1', now)).toEqual(marker('1'));
    expect(readSetupMarker('3', now)).toBeNull();
    expect(Object.keys(JSON.parse(localStorage.getItem('e2ee-setup-pending:1')!) as object).sort())
      .toEqual(['pendingKeyId', 'startedAt', 'storageCheck', 'userId']);
  });

  it('drops markers older than seven days, from the future, of another user or broken', () => {
    writeSetupMarker(marker('old', now - 7 * DAY - 1));
    writeSetupMarker(marker('kept', now - 7 * DAY));
    writeSetupMarker(marker('future', now + 60_000));
    localStorage.setItem('e2ee-setup-pending:moved', JSON.stringify(marker('someone-else')));
    localStorage.setItem('e2ee-setup-pending:broken', '{');
    localStorage.setItem('unrelated', 'stays');

    expect(readSetupMarker('kept', now)).not.toBeNull();
    expect(Object.keys(localStorage).sort()).toEqual(['e2ee-setup-pending:kept', 'unrelated']);
  });

  it('is gone after it is cleared', () => {
    writeSetupMarker(marker('1'));
    clearSetupMarker('1');

    expect(readSetupMarker('1', now)).toBeNull();
  });
});
