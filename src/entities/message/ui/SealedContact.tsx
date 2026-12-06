import { useEffect, useState } from 'react';
import { apiClient } from '@/shared/api/client';
import type { ContactUser } from '../model/richTypes';
import { ContactMessage } from './ContactMessage';

type Loaded = { userId: string; user: ContactUser | null };

const loadContact = async (userId: string): Promise<ContactUser | null> => {
  const { data, response } = await apiClient.GET('/users/{user_id}', { params: { path: { user_id: userId } } });
  if (response.status === 404 || !data) return null;
  return {
    id: data.id, username: data.username, display_name: data.display_name, avatar_url: data.avatar_url ?? undefined, is_deleted: data.is_deleted ?? false,
  };
};

export const SealedContact = ({ userId, isMine }: { userId: string; isMine: boolean }) => {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let live = true;
    void loadContact(userId).catch(() => null).then((user) => { if (live) setLoaded({ userId, user }); });
    return () => { live = false; };
  }, [userId]);
  const user = loaded?.userId === userId ? loaded.user : null;
  if (!loaded || loaded.userId !== userId) return <div data-testid="contact-loading" className="h-14 w-60 max-w-full animate-pulse rounded-lg bg-foreground/5" />;
  return <ContactMessage contact={{ user_id: userId, user }} isMine={isMine} />;
};
