#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/e0ead0d989af7b34d55d309d4937ceecd96bcc123262dc45ddf12fd7f5cb6611/contract';
import startContract from '../../snapshots/e0ead0d989af7b34d55d309d4937ceecd96bcc123262dc45ddf12fd7f5cb6611/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/edbedc0b1679e20ec9d7cc39a44186bd22211527c911798cd532ad7e2b43897e/contract';
import endContract from '../../snapshots/edbedc0b1679e20ec9d7cc39a44186bd22211527c911798cd532ad7e2b43897e/contract.json' with { type: 'json' };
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
        table: 'outbox_events',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
          col('event_type', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('last_error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('max_attempts', 'int4', {
            notNull: true,
            default: lit(5),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('next_retry_at', 'timestamptz', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
          col('payload', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('published_at', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-date@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'outbox_events_status_check_781015e8',
            sql`"status" IN ('PENDING', 'PUBLISHED', 'FAILED')`,
          ),
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'outbox_events',
        index: 'outbox_events_status_next_retry_at_created_at_idx_bd221996',
        columns: ['status', 'next_retry_at', 'created_at'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
