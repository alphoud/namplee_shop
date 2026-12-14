import { sql } from 'drizzle-orm'
import type { TransactionContext, UnitOfWork, UnitOfWorkOptions } from '@/modules/shared'
import type { CommerceDb } from './client'

export type DrizzleTx = Parameters<Parameters<CommerceDb['transaction']>[0]>[0]

interface WrappedDrizzleTx extends TransactionContext {
  readonly tx: DrizzleTx
}

export function unwrapDrizzleTx(ctx: TransactionContext): DrizzleTx {
  const wrapped = ctx as WrappedDrizzleTx
  if (!wrapped || !wrapped.tx) {
    throw new Error('TransactionContext invalide : DrizzleTx attendu')
  }
  return wrapped.tx
}

export class DrizzleUnitOfWork implements UnitOfWork {
  constructor(private readonly db: CommerceDb) {}

  public async run<T>(
    fn: (tx: TransactionContext) => Promise<T>,
    opts?: UnitOfWorkOptions,
  ): Promise<T> {
    const lockTimeoutMs = opts?.lockTimeoutMs ?? 3000
    const statementTimeoutMs = opts?.statementTimeoutMs ?? 5000

    return this.db.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL lock_timeout = '${lockTimeoutMs}ms'`))
      await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${statementTimeoutMs}ms'`))
      const wrapped: WrappedDrizzleTx = {
        __brand: 'TransactionContext',
        tx,
      }
      return fn(wrapped)
    })
  }
}
