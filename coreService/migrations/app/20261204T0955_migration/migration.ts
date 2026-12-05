#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/3a4d4aabd898b82939373c042637c7675dc87ec9c967d7eebe3a0166dd94f30c/contract';
import startContract from '../../snapshots/3a4d4aabd898b82939373c042637c7675dc87ec9c967d7eebe3a0166dd94f30c/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/6673ac48d1fba65b4bbbb6fafcee42e445ac28397f0db8928f805293664d737e/contract';
import endContract from '../../snapshots/6673ac48d1fba65b4bbbb6fafcee42e445ac28397f0db8928f805293664d737e/contract.json' with { type: 'json' };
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

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'processed_events',
        columns: [
          col('event_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('event_type', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('processed_at', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'subscription_upgrades',
        columns: [
          col('created_at', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('idempotency_key', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('payment_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('INITIATED'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('target_plan', 'text', {
            notNull: true,
            default: lit('PLUS'),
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
            'subscription_upgrades_status_check_f68d5a36',
            sql`"status" IN ('INITIATED', 'PAYMENT_PENDING', 'ACTIVATED', 'FAILED')`,
          ),
          checkExpression(
            'subscription_upgrades_target_plan_check_017e51a1',
            sql`"target_plan" IN ('FREE', 'PLUS')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'processed_events',
        constraint: 'processed_events_event_id_key',
        columns: ['event_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'subscription_upgrades',
        constraint: 'subscription_upgrades_payment_id_key',
        columns: ['payment_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'subscription_upgrades',
        constraint: 'subscription_upgrades_idempotency_key_key',
        columns: ['idempotency_key'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscription_upgrades',
        index: 'subscription_upgrades_user_id_status_idx_ad5e5afd',
        columns: ['user_id', 'status'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
