export const MAX_CLAIM_DEVICES = 1_000;

type DeviceMap = Record<string, Record<string, unknown>>;
type ClaimAnswer = { one_time_keys?: DeviceMap; failures?: Record<string, unknown> };

export const claimedDevices = (body: string) => Object.values((JSON.parse(body) as { one_time_keys?: DeviceMap }).one_time_keys ?? {})
  .reduce((sum, devices) => sum + Object.keys(devices).length, 0);

export const splitClaim = (body: string, max = MAX_CLAIM_DEVICES) => {
  const { one_time_keys: wanted = {}, ...rest } = JSON.parse(body) as { one_time_keys?: DeviceMap };
  const parts: DeviceMap[] = [];
  let part: DeviceMap = {};
  let size = 0;
  for (const [user, devices] of Object.entries(wanted)) {
    for (const [device, algorithm] of Object.entries(devices)) {
      if (size === max) {
        parts.push(part);
        part = {};
        size = 0;
      }
      (part[user] ??= {})[device] = algorithm;
      size += 1;
    }
  }
  if (size) parts.push(part);
  return parts.map((one) => JSON.stringify({ ...rest, one_time_keys: one }));
};

export const mergeClaims = (answers: string[]) => {
  const merged: Required<ClaimAnswer> = { one_time_keys: {}, failures: {} };
  for (const answer of answers) {
    const { one_time_keys: keys = {}, failures = {} } = JSON.parse(answer || '{}') as ClaimAnswer;
    for (const [user, devices] of Object.entries(keys)) merged.one_time_keys[user] = { ...merged.one_time_keys[user], ...devices };
    Object.assign(merged.failures, failures);
  }
  return JSON.stringify(merged);
};
