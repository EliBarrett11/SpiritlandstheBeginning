/**
 * Step 160: a mark of the rules this page was built with (vite.config.ts hashes them). Two games stay in step only with
 * the same rules, so the relay keeps different ones out of a lobby; an update that changes only how things look does not
 * change it.
 */
declare const __RULES_ID__: string;
export const RULES_ID: string = typeof __RULES_ID__ === 'string' ? __RULES_ID__ : 'dev';
