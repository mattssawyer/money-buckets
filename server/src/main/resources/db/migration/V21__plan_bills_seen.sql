-- What a recurring payment came to in a month when the user last settled it against their spending
-- plan: put it there, kept it off or ignored a change to it. A change is only suggested once the
-- amount moves from here. Empty when the user ignored that it stopped. Take-home pay has a row of
-- its own, under 'take-home'.
CREATE TABLE plan_bills_seen (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    stream_id VARCHAR(255) NOT NULL,
    monthly_amount NUMERIC(19, 4),
    CONSTRAINT plan_bills_seen_unique UNIQUE (user_id, stream_id)
);
