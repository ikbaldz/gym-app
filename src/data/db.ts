export type SqlValue = string | number | null
export interface Statement {
  sql: string
  values?: SqlValue[]
}

/** All the app needs from SQLite: the device, the browser and the tests each provide it. */
export interface Db {
  query<T>(sql: string, values?: SqlValue[]): Promise<T[]>
  /** All of them or none. */
  batch(statements: Statement[]): Promise<void>
}
