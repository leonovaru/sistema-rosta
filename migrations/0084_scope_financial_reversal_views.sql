-- Keep reversal aggregation tenant-scoped even if malformed cross-owner references exist.
DROP VIEW IF EXISTS obligation_payment_bucket_net;
CREATE VIEW obligation_payment_bucket_net AS
SELECT p.user_id,p.bucket_id,
 SUM(p.amount)-COALESCE((
  SELECT SUM(r.amount)
  FROM obligation_payment_reversals r
  JOIN obligation_payments rp ON rp.id=r.obligation_payment_id AND rp.user_id=r.user_id
  WHERE rp.user_id=p.user_id AND rp.bucket_id=p.bucket_id
 ),0) AS amount
FROM obligation_payments p
WHERE p.bucket_id IS NOT NULL
GROUP BY p.user_id,p.bucket_id;

DROP VIEW IF EXISTS bucket_funding_transfer_net;
CREATE VIEW bucket_funding_transfer_net AS
SELECT t.user_id,t.source_bucket_id,
 SUM(t.amount-COALESCE(r.amount,0)) AS amount
FROM bucket_funding_transfers t
LEFT JOIN bucket_funding_transfer_reversals r
 ON r.transfer_id=t.id AND r.user_id=t.user_id
GROUP BY t.user_id,t.source_bucket_id;
