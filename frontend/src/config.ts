import { API_BASE, withApiBase } from '@/utils/apiBase';

export const API_BASE_URL: string = API_BASE;

export const buildApiUrl = (path: string): string => withApiBase(path);
