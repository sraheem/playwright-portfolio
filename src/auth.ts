import path from 'node:path';

/** Saved cookies + localStorage for a logged-in standard_user (gitignored). */
export const STANDARD_USER_STATE = path.join(__dirname, '..', '.auth', 'standard.json');

/** Pass to test.use() for tests that must start logged out. */
export const LOGGED_OUT = { cookies: [], origins: [] };
