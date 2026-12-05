-- Recreate the debt payment net view with owner-scoped reversal aggregation.
DROP VIEW IF EXISTS debt_payment_bucket_net;

CREATE VIEW debt_payment_bucket_net AS
SELECT p.user_id,p.bucket_id,
       SUM(p.amount)-COALESCE((
         SELECT SUM(r.amount)
         FROM debt_payment_reversals r
         JOIN debt_payments rp ON rp.id=r.debt_payment_id AND rp.user_id=r.user_id
         WHERE rp.user_id=p.user_id AND rp.bucket_id=p.bucket_id
       ),0) AS amount
FROM debt_payments p
WHERE p.bucket_id IS NOT NULL
GROUP BY p.user_id,p.bucket_id;
