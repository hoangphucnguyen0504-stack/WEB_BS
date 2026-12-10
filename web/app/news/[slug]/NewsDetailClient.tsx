'use client';

import { useEffect, useState } from 'react';
import { Check, Share2 } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export function PostViewed({ slug }: { slug: string }) {
  useEffect(() => {
    fetch(`${API}/posts/${encodeURIComponent(slug)}/view`, { method: 'POST' }).catch(() => {});
  }, [slug]);
  return null;
}

export function PostShareBar({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  const [shareUrl, setShareUrl] = useState('');

  useEffect(() => {
    setShareUrl(window.location.href);
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  }

  return (
    <div className="newsShareBar" role="region" aria-label="Chia sẻ bài viết">
      <span>Chia sẻ bài viết:</span>
      <button type="button" className="button outline" onClick={() => void copyLink()} style={{ minHeight: '44px' }}>
        {copied ? <Check size={15} aria-hidden="true" /> : <Share2 size={15} aria-hidden="true" />}
        <span>{copied ? 'Đã sao chép liên kết' : 'Sao chép liên kết'}</span>
      </button>
      {shareUrl && (
        <a
          className="button outline"
          style={{ minHeight: '44px' }}
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(title)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>Facebook</span>
        </a>
      )}
    </div>
  );
}
