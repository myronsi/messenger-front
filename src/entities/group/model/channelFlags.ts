export interface ChannelFlags {
  sensitive?: boolean | null;
  sensitive_by_staff?: boolean | null;
  suspended?: boolean | null;
}

export const isAdultChannel = (group: ChannelFlags | null | undefined) => !!group?.sensitive || !!group?.sensitive_by_staff;

export const isSuspendedChannel = (group: ChannelFlags | null | undefined) => !!group?.suspended;
