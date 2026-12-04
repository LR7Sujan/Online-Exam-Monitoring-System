import { useEffect } from 'react';

export function useDocumentTitle(title: string) {
  useEffect(() => {
    const prevTitle = document.title;
    const cleaned = title.replace(/\s*[|·—-]\s*ProctorIQ\s*$/i, '').trim();
    document.title = cleaned && cleaned !== 'ProctorIQ' ? `${cleaned} · ProctorIQ` : 'ProctorIQ';
    return () => {
      document.title = prevTitle;
    };
  }, [title]);
}
