-- Recreate funding-transfer guards with tenant-scoped irregular-expense reversal joins.
DROP TRIGGER IF EXISTS trg_funding_transfer_validate;
DROP TRIGGER IF EXISTS trg_funding_transfer_spend_guard_expense;
DROP TRIGGER IF EXISTS trg_funding_transfer_spend_guard_debt;
DROP TRIGGER IF EXISTS trg_funding_transfer_spend_guard_obligation;
DROP TRIGGER IF EXISTS trg_funding_transfer_expense_update;
DROP TRIGGER IF EXISTS trg_funding_transfer_allocation_update;
DROP TRIGGER IF EXISTS trg_funding_transfer_allocation_delete;

CREATE TRIGGER IF NOT EXISTS trg_funding_transfer_validate BEFORE INSERT ON bucket_funding_transfers
WHEN NOT EXISTS(SELECT 1 FROM income_buckets b WHERE b.id=NEW.source_bucket_id AND b.user_id=NEW.user_id AND b.active=1)
OR (COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=NEW.user_id AND a.bucket_id=NEW.source_bucket_id),0)
-COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=NEW.user_id AND e.bucket_id=NEW.source_bucket_id),0)
+COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=NEW.user_id AND e.bucket_id=NEW.source_bucket_id),0)
-COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.source_bucket_id),0)
-COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.source_bucket_id),0)
-COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.source_bucket_id),0))+0.0001<NEW.amount
BEGIN SELECT RAISE(ABORT,'Недостаточно средств в корзине для перевода'); END;

CREATE TRIGGER IF NOT EXISTS trg_funding_transfer_spend_guard_expense BEFORE INSERT ON expenses WHEN NEW.bucket_id IS NOT NULL AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>0 AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=NEW.user_id AND a.bucket_id=NEW.bucket_id),0)-COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)+COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)-COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)-COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)-NEW.amount+0.0001
BEGIN SELECT RAISE(ABORT,'Средства уже переведены из корзины'); END;

CREATE TRIGGER IF NOT EXISTS trg_funding_transfer_spend_guard_debt BEFORE INSERT ON debt_payments WHEN NEW.bucket_id IS NOT NULL AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>0 AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=NEW.user_id AND a.bucket_id=NEW.bucket_id),0)-COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)+COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)-COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)-COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)-NEW.amount+0.0001
BEGIN SELECT RAISE(ABORT,'Средства уже переведены из корзины'); END;

CREATE TRIGGER IF NOT EXISTS trg_funding_transfer_spend_guard_obligation BEFORE INSERT ON obligation_payments WHEN NEW.bucket_id IS NOT NULL AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>0 AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=NEW.user_id AND a.bucket_id=NEW.bucket_id),0)-COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)+COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)-COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)-COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)-NEW.amount+0.0001
BEGIN SELECT RAISE(ABORT,'Средства уже переведены из корзины'); END;

CREATE TRIGGER IF NOT EXISTS trg_funding_transfer_expense_update
BEFORE UPDATE OF amount,bucket_id,user_id ON expenses
WHEN NEW.bucket_id IS NOT NULL
AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>0
AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>
 COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=NEW.user_id AND a.bucket_id=NEW.bucket_id),0)
 -COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id AND e.id<>OLD.id),0)
 +COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id AND e.id<>OLD.id),0)
 -COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)
 -COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)
 -NEW.amount+0.0001
BEGIN SELECT RAISE(ABORT,'Средства уже переведены из корзины: нельзя увеличить расход'); END;

CREATE TRIGGER IF NOT EXISTS trg_funding_transfer_allocation_update
BEFORE UPDATE OF user_id,income_id,bucket_id,amount ON income_bucket_allocations
WHEN
 (COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=OLD.user_id AND source_bucket_id=OLD.bucket_id),0)>0
 AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=OLD.user_id AND source_bucket_id=OLD.bucket_id),0)>
  COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=OLD.user_id AND a.bucket_id=OLD.bucket_id AND a.id<>OLD.id),0)
  -COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=OLD.user_id AND e.bucket_id=OLD.bucket_id),0)
  +COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=OLD.user_id AND e.bucket_id=OLD.bucket_id),0)
  -COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=OLD.user_id AND bucket_id=OLD.bucket_id),0)
  -COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=OLD.user_id AND bucket_id=OLD.bucket_id),0)+0.0001)
 OR
 (COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>0
 AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=NEW.user_id AND source_bucket_id=NEW.bucket_id),0)>
  COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=NEW.user_id AND a.bucket_id=NEW.bucket_id AND a.id<>OLD.id),0)+NEW.amount
  -COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)
  +COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=NEW.user_id AND e.bucket_id=NEW.bucket_id),0)
  -COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)
  -COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=NEW.user_id AND bucket_id=NEW.bucket_id),0)+0.0001)
BEGIN SELECT RAISE(ABORT,'Средства уже переведены из корзины: нельзя уменьшить распределение'); END;

CREATE TRIGGER IF NOT EXISTS trg_funding_transfer_allocation_delete
BEFORE DELETE ON income_bucket_allocations
WHEN COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=OLD.user_id AND source_bucket_id=OLD.bucket_id),0)>0
AND COALESCE((SELECT amount FROM bucket_funding_transfer_net WHERE user_id=OLD.user_id AND source_bucket_id=OLD.bucket_id),0)>
 COALESCE((SELECT SUM(a.amount) FROM income_bucket_allocations a WHERE a.user_id=OLD.user_id AND a.bucket_id=OLD.bucket_id AND a.id<>OLD.id),0)
 -COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id=OLD.user_id AND e.bucket_id=OLD.bucket_id),0)
 +COALESCE((SELECT SUM(r.amount) FROM irregular_expense_payment_reversals r JOIN expenses e ON e.id=r.expense_id AND e.user_id=r.user_id WHERE r.user_id=OLD.user_id AND e.bucket_id=OLD.bucket_id),0)
 -COALESCE((SELECT amount FROM debt_payment_bucket_net WHERE user_id=OLD.user_id AND bucket_id=OLD.bucket_id),0)
 -COALESCE((SELECT amount FROM obligation_payment_bucket_net WHERE user_id=OLD.user_id AND bucket_id=OLD.bucket_id),0)+0.0001
BEGIN SELECT RAISE(ABORT,'Средства уже переведены из корзины: нельзя удалить распределение'); END;
