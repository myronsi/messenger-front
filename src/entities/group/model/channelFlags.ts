export interface ChannelFlags {
  sensitive?: boolean | null;
}

export const isAdultChannel = (group: ChannelFlags | null | undefined) => !!group?.sensitive;
