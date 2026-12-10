'use client';
import { useEffect } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export default function Viewed({ slug }: { slug: string }) {
  useEffect(() => {
    void fetch(`${API}/plates/${encodeURIComponent(slug)}/view`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => {});
  }, [slug]);
  return null;
}
