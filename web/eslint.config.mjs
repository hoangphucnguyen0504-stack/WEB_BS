import { FlatCompat } from '@eslint/eslintrc';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const compat = new FlatCompat({ baseDirectory: path.dirname(fileURLToPath(import.meta.url)) });
const config = [...compat.extends('next/core-web-vitals', 'next/typescript'), { ignores: ['.next/**', '.next-dev/**', 'out/**', 'build/**', 'next-env.d.ts'] }, { rules: { '@next/next/no-html-link-for-pages': 'off' } }];
export default config;
