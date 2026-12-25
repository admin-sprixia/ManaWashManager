-- Membership cards for cars: numbered plastic cards with a QR code, each sold as a prepaid pack
-- of washes (a shop plan) for up to four cars. A smaller car's wash saves credit for the
-- customer's next card; a bigger car can be added by paying the difference. Card numbers and
-- codes are loaded privately (scripts/load-member-cards.mjs), never from a file in this repo.

-- The plan each card colour sells; null for every other plan.
ALTER TABLE wash_plans ADD COLUMN card_tier TEXT CHECK (card_tier IS NULL OR card_tier IN ('blue', 'gold', 'black', 'platinum'));
CREATE UNIQUE INDEX idx_wash_plans_card_tier ON wash_plans(business_id, card_tier) WHERE card_tier IS NOT NULL AND active = 1;

-- A plan sold on a card: its colour, the car size it's priced for (and the vehicle type whose
-- counter prices that is), the rules it was sold with, and the credit taken off its price.
ALTER TABLE shop_plan_orders ADD COLUMN card_tier TEXT CHECK (card_tier IS NULL OR card_tier IN ('blue', 'gold', 'black', 'platinum'));
ALTER TABLE shop_plan_orders ADD COLUMN card_size TEXT CHECK (card_size IS NULL OR card_size IN ('S', 'M', 'L'));
ALTER TABLE shop_plan_orders ADD COLUMN card_type_id TEXT;
ALTER TABLE shop_plan_orders ADD COLUMN card_terms TEXT;
ALTER TABLE shop_plan_orders ADD COLUMN credit_used INTEGER NOT NULL DEFAULT 0 CHECK (credit_used >= 0);
ALTER TABLE shop_plan_orders ADD COLUMN transferred_at TEXT;
CREATE INDEX idx_shop_plan_orders_customer ON shop_plan_orders(shop_id, customer_id) WHERE card_tier IS NOT NULL;

-- One wash a day is per car now, so a family card can wash two cars on one day. SQLite can't
-- change a UNIQUE in place, so the table is rebuilt; nothing references it.
CREATE TABLE shop_plan_uses_new (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  order_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  kind TEXT NOT NULL DEFAULT 'base' CHECK (kind IN ('base', 'upgrade')), -- legacy: see catalog_service_id
  catalog_service_id TEXT, -- which wash of the pack it took
  UNIQUE (shop_id, order_id, vehicle_id, day),
  UNIQUE (shop_id, job_id),
  FOREIGN KEY (shop_id, order_id) REFERENCES shop_plan_orders(shop_id, id)
);
INSERT INTO shop_plan_uses_new (id, shop_id, order_id, job_id, vehicle_id, day, created_at, kind, catalog_service_id)
  SELECT u.id, u.shop_id, u.order_id, u.job_id, o.vehicle_id, u.day, u.created_at, u.kind, u.catalog_service_id
  FROM shop_plan_uses u JOIN shop_plan_orders o ON o.shop_id = u.shop_id AND o.id = u.order_id;
DROP TABLE shop_plan_uses;
ALTER TABLE shop_plan_uses_new RENAME TO shop_plan_uses;

-- The plastic cards. order_id is the plan on the card now (a finished card can be sold again).
CREATE TABLE member_cards (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  number INTEGER NOT NULL CHECK (number BETWEEN 1 AND 999999), -- "MW 2001"
  code TEXT NOT NULL UNIQUE, -- the secret part of its QR code's address
  tier TEXT NOT NULL CHECK (tier IN ('blue', 'gold', 'black', 'platinum')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'active', 'blocked')),
  order_id TEXT,
  blocked_at TEXT,
  blocked_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  CHECK (status != 'active' OR order_id IS NOT NULL),
  CHECK (status != 'new' OR order_id IS NULL),
  UNIQUE (shop_id, id),
  UNIQUE (shop_id, number),
  FOREIGN KEY (shop_id, order_id) REFERENCES shop_plan_orders(shop_id, id)
);
CREATE UNIQUE INDEX idx_member_cards_order ON member_cards(shop_id, order_id) WHERE status = 'active';

-- The cars registered on a card. A car taken off keeps its row, so changes can be counted.
CREATE TABLE card_vehicles (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  order_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  added_by_user_id TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  removed_at TEXT,
  removed_by_user_id TEXT,
  -- changed: it had used the card (counts as a change); mistake: it never had; new_owner: sold on.
  removed_reason TEXT CHECK (removed_reason IS NULL OR removed_reason IN ('changed', 'mistake', 'new_owner', 'sale_void')),
  FOREIGN KEY (shop_id, order_id) REFERENCES shop_plan_orders(shop_id, id),
  FOREIGN KEY (shop_id, vehicle_id) REFERENCES vehicles(shop_id, id)
);
CREATE UNIQUE INDEX idx_card_vehicles_on ON card_vehicles(shop_id, order_id, vehicle_id) WHERE removed_at IS NULL;
CREATE INDEX idx_card_vehicles_vehicle ON card_vehicles(shop_id, vehicle_id) WHERE removed_at IS NULL;

-- Credit a smaller car's wash saved. It belongs to whoever holds the card (the order's customer)
-- and runs out some months after the card's last day, so neither is copied here.
CREATE TABLE card_credits (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  order_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  spent INTEGER NOT NULL DEFAULT 0 CHECK (spent >= 0 AND spent <= amount),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  UNIQUE (shop_id, id),
  UNIQUE (shop_id, job_id),
  FOREIGN KEY (shop_id, order_id) REFERENCES shop_plan_orders(shop_id, id)
);
CREATE INDEX idx_card_credits_order ON card_credits(shop_id, order_id);

-- Which credits a new card's price took, so cancelling its sale gives them back.
CREATE TABLE card_credit_spends (
  shop_id TEXT NOT NULL REFERENCES shops(id),
  order_id TEXT NOT NULL, -- the card bought with it
  credit_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  PRIMARY KEY (shop_id, order_id, credit_id),
  FOREIGN KEY (shop_id, order_id) REFERENCES shop_plan_orders(shop_id, id),
  FOREIGN KEY (shop_id, credit_id) REFERENCES card_credits(shop_id, id)
);

-- Money taken on a card after it was sold, each on its own bill: a bigger car, a lost card.
CREATE TABLE card_fees (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  order_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('upgrade', 'replacement')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  from_size TEXT, -- upgrade: what the card goes back to if the bill is cancelled
  from_type_id TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  voided_at TEXT,
  UNIQUE (shop_id, job_id),
  FOREIGN KEY (shop_id, order_id) REFERENCES shop_plan_orders(shop_id, id)
);
CREATE INDEX idx_card_fees_order ON card_fees(shop_id, order_id);

-- Everything done to a card, by whom.
CREATE TABLE card_events (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  card_id TEXT NOT NULL,
  order_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('sold', 'sale_void', 'car_added', 'car_removed', 'upgraded', 'upgrade_void', 'blocked', 'unblocked', 'replaced', 'transferred', 'extended')),
  note TEXT,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  FOREIGN KEY (shop_id, card_id) REFERENCES member_cards(shop_id, id)
);
CREATE INDEX idx_card_events_card ON card_events(shop_id, card_id, created_at);
