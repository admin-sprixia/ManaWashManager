-- Founder cards: 50 numbered cards on their own design, each holding a bigger pack (16 washes for
-- the price of the Gold, Black or Platinum card) at every sale and renewal, for life.

-- "No. 07 of 50"; null for every other card. The plan on a founder card is picked when it's sold,
-- so its colour is its order's card_tier; member_cards.tier only fills the column.
ALTER TABLE member_cards ADD COLUMN founder_no INTEGER CHECK (founder_no IS NULL OR founder_no BETWEEN 1 AND 50);
CREATE UNIQUE INDEX idx_member_cards_founder ON member_cards(shop_id, founder_no) WHERE founder_no IS NOT NULL;

-- Sold with the founder pack. A founder card renewed too late holds the usual pack: 0.
ALTER TABLE shop_plan_orders ADD COLUMN founder INTEGER NOT NULL DEFAULT 0 CHECK (founder IN (0, 1));
