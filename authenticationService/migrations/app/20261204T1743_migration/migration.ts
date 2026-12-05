#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/7ea3c330197990e77b2455c894ccc44830a44d0cd2651c855f0fdc17890dbfa1/contract';
import endContract from '../../snapshots/7ea3c330197990e77b2455c894ccc44830a44d0cd2651c855f0fdc17890dbfa1/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/edbedc0b1679e20ec9d7cc39a44186bd22211527c911798cd532ad7e2b43897e/contract';
import startContract from '../../snapshots/edbedc0b1679e20ec9d7cc39a44186bd22211527c911798cd532ad7e2b43897e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'sessions',
        column: col('previous_token_hash', 'character varying(64)', {
          codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'sessions',
        column: col('revoked_at', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-date@1' },
        }),
      }),
      this.addColumnWithTemporaryDefault({
        schema: 'public',
        table: 'sessions',
        column: 'family_id',
        type: 'uuid',
        temporaryDefault: sql`'00000000-0000-0000-0000-000000000000'`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'sessions',
        index: 'sessions_family_id_idx_027b534e',
        columns: ['family_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sessions',
        index: 'sessions_previous_token_hash_idx_a9852ff3',
        columns: ['previous_token_hash'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
