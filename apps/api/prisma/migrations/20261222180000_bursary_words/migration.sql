-- On their own, because PostgreSQL only lets a new value be used after it is saved.
ALTER TYPE "Decision" ADD VALUE 'DEFER';
ALTER TYPE "LedgerKind" ADD VALUE 'BURSARY';
