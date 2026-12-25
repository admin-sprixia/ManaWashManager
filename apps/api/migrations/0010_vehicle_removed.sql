-- Deleting a vehicle from a customer's profile. One that was never washed is really deleted; one
-- with washes keeps its row, so old bills still show its number, and is only marked as removed:
-- it leaves the profile, New Wash's suggestions and reminders. Washing the same number again
-- brings it back.
ALTER TABLE vehicles ADD COLUMN removed_at TEXT;
