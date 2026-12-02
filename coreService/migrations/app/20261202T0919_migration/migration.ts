#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/3a4d4aabd898b82939373c042637c7675dc87ec9c967d7eebe3a0166dd94f30c/contract';
import endContract from '../../snapshots/3a4d4aabd898b82939373c042637c7675dc87ec9c967d7eebe3a0166dd94f30c/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'subscriptions',
        columns: [
          col('created_at', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
          col('current_credits', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('expire_at', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-date@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('last_refresh_date', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
          col('plan_type', 'text', {
            notNull: true,
            default: lit('FREE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'subscriptions_plan_type_check_868f1ab2',
            sql`"plan_type" IN ('FREE', 'PLUS')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'subscriptions',
        constraint: 'subscriptions_user_id_key',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_last_refresh_date_idx_47fa8eb8',
        columns: ['last_refresh_date'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
