// SYS-HEALTH, as `@area/db/health`. Not in the main entry: it uses decorators, and
// `@area/db` is also loaded by plain Node (the migrate entrypoints), which cannot strip them.
export { DB_HEALTH_TIMEOUT, DbHealthIndicator } from './db.health.ts';
