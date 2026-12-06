import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askSetupToJoin, askSetupWhenNotReady, dismissSetupToJoin, getE2eeSetupState, resetE2eeSetupState, setE2eeSetupState, startSetupToJoin,
} from './e2eeSetupState';

beforeEach(() => resetE2eeSetupState());

describe('e2ee setup state', () => {
  it('retries the join once when setup finishes after the user chose to set up', () => {
    const retry = vi.fn();
    setE2eeSetupState('needed');
    askSetupToJoin(retry);
    startSetupToJoin();
    expect(retry).not.toHaveBeenCalled();
    setE2eeSetupState('done');
    setE2eeSetupState('needed');
    setE2eeSetupState('done');
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('forgets the join when the user cancels', () => {
    const retry = vi.fn();
    askSetupToJoin(retry);
    dismissSetupToJoin();
    startSetupToJoin();
    setE2eeSetupState('done');
    expect(retry).not.toHaveBeenCalled();
  });

  it('trusts the server over a local state that says ready', () => {
    setE2eeSetupState('done');
    askSetupToJoin(vi.fn());
    expect(getE2eeSetupState()).toBe('needed');
  });

  it('asks for setup only for an e2ee_not_ready refusal', () => {
    const retry = vi.fn();
    expect(askSetupWhenNotReady({ status: 409, data: { code: 'limit_reached' } }, retry)).toBe(false);
    expect(askSetupWhenNotReady({ status: 409, data: { code: 'e2ee_not_ready' } }, retry)).toBe(true);
    startSetupToJoin();
    setE2eeSetupState('done');
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
