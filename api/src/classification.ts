import { Prisma } from '@prisma/client';

const LABELS: Record<string, string> = {
  'ngu-quy': 'Ngũ quý',
  'tu-quy': 'Tứ quý',
  'tam-hoa': 'Tam hoa',
  'sanh-tien': 'Sảnh tiến',
  'sanh-lui': 'Sảnh lùi',
  'so-ganh': 'Số gánh',
  'so-doi-xung': 'Số đối xứng',
  'so-lap': 'Số lặp',
  'lap-kep': 'Lặp kép',
  'loc-phat': 'Lộc phát',
  'phat-loc': 'Phát lộc',
  'than-tai': 'Thần tài',
  'ong-dia': 'Ông địa',
  'nam-sinh': 'Năm sinh',
  'so-tron': 'Số tròn',
  'nhieu-so-6': 'Nhiều số 6',
  'nhieu-so-8': 'Nhiều số 8',
  'nhieu-so-9': 'Nhiều số 9',
};

export function extractSeries(input: string, normalized?: string): string {
  const rawUpper = input.normalize('NFKC').trim().toUpperCase();
  const dashPrefix = /^(\d{2})([A-Z]{1,3}\d?)[-\s]/.exec(rawUpper);
  if (dashPrefix?.[2]) return dashPrefix[2];

  const norm = normalized ?? rawUpper.replace(/[^\p{L}\p{N}]/gu, '');
  const withoutProvince = norm.replace(/^\d{2}/, '');
  const pureLetters = /^([A-Z]{1,3})(?=\d{4,5}$)/.exec(withoutProvince);
  if (pureLetters?.[1]) return pureLetters[1];

  const withSeriesDigit = /^([A-Z]{1,3}\d)(?=\d{4,5}$)/.exec(withoutProvince) ?? /^([A-Z]+\d?)/.exec(withoutProvince);
  return withSeriesDigit?.[1] ?? '';
}

export function analyzePlate(input: string) {
  const normalized = input.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
  const digits = (normalized.match(/\d/g) || []).join('');
  const last = digits.slice(-5);
  const tags = new Set<string>();

  if (last.length >= 5 && new Set(last).size === 1) tags.add('ngu-quy');
  if (last.length >= 4 && /(\d)\1{3}/.test(last)) tags.add('tu-quy');
  if (last.length >= 3 && /(\d)\1{2}/.test(last)) tags.add('tam-hoa');

  const triads = Array.from({ length: Math.max(0, last.length - 2) }, (_, i) =>
    last.slice(i, i + 3).split('').map(Number),
  );
  if (triads.some((t) => t[1] === t[0] + 1 && t[2] === t[1] + 1)) tags.add('sanh-tien');
  if (triads.some((t) => t[1] === t[0] - 1 && t[2] === t[1] - 1)) tags.add('sanh-lui');

  if (last.length >= 5 && last[0] === last[4] && last[1] === last[3]) {
    tags.add('so-ganh');
    tags.add('so-doi-xung');
  } else if (last.length >= 5 && last[0] === last[4]) {
    tags.add('so-ganh');
  }

  if (last.length >= 4 && last.slice(-4, -2) === last.slice(-2) && last[last.length - 1] !== last[last.length - 2]) {
    tags.add('so-lap');
  }
  if (
    last.length >= 4 &&
    last[last.length - 4] === last[last.length - 3] &&
    last[last.length - 2] === last[last.length - 1] &&
    last[last.length - 3] !== last[last.length - 2]
  ) {
    tags.add('lap-kep');
  }

  if (/68$/.test(last)) tags.add('loc-phat');
  if (/86$/.test(last)) tags.add('phat-loc');
  if (/(39|79)$/.test(last)) tags.add('than-tai');
  if (/(38|78)$/.test(last)) tags.add('ong-dia');
  if (/(19[5-9]\d|20[0-2]\d)$/.test(last)) tags.add('nam-sinh');
  if (/000$/.test(last)) tags.add('so-tron');

  if ((last.match(/6/g) || []).length >= 3) tags.add('nhieu-so-6');
  if ((last.match(/8/g) || []).length >= 3) tags.add('nhieu-so-8');
  if ((last.match(/9/g) || []).length >= 3) tags.add('nhieu-so-9');

  const sum = [...digits].reduce((n, d) => n + Number(d), 0);
  return {
    normalized,
    digits,
    series: extractSeries(input, normalized),
    digitSum: sum,
    digitKnots: sum % 10,
    tags: [...tags].map((slug) => ({ slug, name: LABELS[slug] ?? slug })),
  };
}

export async function ensureCategories(tx: Prisma.TransactionClient, number: string) {
  const { tags } = analyzePlate(number);
  const customRules = await tx.plateClassificationRule.findMany({ where: { active: true } });
  const normalized = number.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
  const digits = (normalized.match(/\d/g) || []).join('');
  const last = digits.slice(-5);

  const combined = new Map<string, string>(tags.map((t) => [t.slug, t.name]));
  for (const rule of customRules) {
    if (combined.has(rule.slug)) continue;
    try {
      if (!['SEQUENCE_ASC_3', 'SEQUENCE_DESC_3', 'PALINDROME_ABXBA', 'PALINDROME_5', 'REPEAT_PAIR', 'AABB'].includes(rule.pattern)) {
        const re = new RegExp(rule.pattern);
        if (re.test(last) || re.test(normalized)) {
          combined.set(rule.slug, rule.name);
        }
      }
    } catch {
      // Ignore invalid regex in custom rule
    }
  }

  const rows = await Promise.all(
    [...combined.entries()].map(([slug, name]) =>
      tx.plateCategory.upsert({ where: { slug }, update: {}, create: { slug, name } }),
    ),
  );
  return rows.map(({ id }) => id);
}
