package dev.matthewsawyer.finance_dashboard.transactions;

import dev.matthewsawyer.finance_dashboard.model.Bucket;

/** The kinds of transaction the full list can be narrowed to: one bucket's, or money coming in. */
public enum TransactionType {
    FIXED_COSTS(Bucket.FIXED_COSTS),
    GUILT_FREE(Bucket.GUILT_FREE),
    SAVINGS(Bucket.SAVINGS),
    INVESTMENTS(Bucket.INVESTMENTS),
    MONEY_IN(null);

    private final Bucket bucket;

    TransactionType(Bucket bucket) {
        this.bucket = bucket;
    }

    /** Null for money coming in, which never gets a bucket. */
    public Bucket bucket() {
        return bucket;
    }
}
