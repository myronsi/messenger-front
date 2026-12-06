import { fetchMedia } from '@/shared/api/fetchMedia';
import { decryptedSourceBlob, isDecryptedSource } from '@/shared/e2eeMedia/decryptedSource';
import { drawnFileName, flattenDrawing, type Drawing } from '@/shared/ui/drawing';

const clickLink = (href: string, filename: string, newTab = false) => {
  const link = document.createElement('a');
  link.style.display = 'none';
  link.href = href;
  link.download = filename;
  if (newTab) {
    link.target = '_blank';
    link.rel = 'noreferrer';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

const fetchBlob = async (url: string) => {
  const response = await fetchMedia(url, { credentials: 'include' });
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  return response.blob();
};

export const downloadImage = async (url: string, filename: string, drawing?: Drawing | null) => {
  try {
    const blob = isDecryptedSource(url) ? await decryptedSourceBlob(url) : await fetchBlob(url);
    const objectUrl = URL.createObjectURL(drawing?.items.length ? await flattenDrawing(blob, drawing) : blob);
    clickLink(objectUrl, drawing?.items.length ? drawnFileName(filename) : filename);
    URL.revokeObjectURL(objectUrl);
  } catch {
    if (!isDecryptedSource(url)) clickLink(url, filename, true);
  }
};
