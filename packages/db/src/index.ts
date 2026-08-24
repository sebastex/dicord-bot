export { db, schema, type Database } from "./client";
export * from "./schema/index";
export * from "./types";

/**
 * Re-exported query helpers.
 *
 * Apps depend only on `db` rather than also pinning drizzle-orm themselves —
 * one dependency, and no chance of two copies of the ORM disagreeing.
 */
export {
  and,
  asc,
  avg,
  between,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  not,
  notInArray,
  or,
  sql,
  sum,
} from "drizzle-orm";
