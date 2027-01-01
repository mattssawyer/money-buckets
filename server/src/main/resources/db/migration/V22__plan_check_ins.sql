-- The last month each user went through the changes to their spending plan, which the app asks
-- about once a month. before_check_in is the plan as it was, as JSON, so the check-in can be
-- undone. It's emptied once the plan is changed some other way. month is empty after an undo of
-- the first one.
CREATE TABLE plan_check_ins (
    user_id UUID PRIMARY KEY REFERENCES users(id),
    checked_month DATE,
    before_check_in TEXT
);
