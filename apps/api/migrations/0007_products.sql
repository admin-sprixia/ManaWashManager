-- Products for sale: some stock items are also sold at the counter under their own brand names
-- (fuel additives, chain lube, fresheners, microfibre cloths). An item marked for sale has a
-- selling price and, for the owner, what one piece cost. A sale is its own record with its lines,
-- never a wash bill, so product money is reported apart from washes; its cash still goes in the
-- drawer. Selling takes the pieces off stock with a 'sale' move; voiding the sale puts them back
-- with a 'sale_void' move.

ALTER TABLE stock_items ADD COLUMN for_sale INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stock_items ADD COLUMN sale_price INTEGER CHECK (sale_price IS NULL OR sale_price BETWEEN 0 AND 10000000);
ALTER TABLE stock_items ADD COLUMN cost_price INTEGER CHECK (cost_price IS NULL OR cost_price BETWEEN 0 AND 10000000);

-- stock_moves gains the two sale kinds. SQLite can't change a CHECK in place, so the table is
-- rebuilt; nothing references it, and its append-only triggers and indexes are made again.
CREATE TABLE stock_moves_new (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('in', 'use', 'count', 'void', 'gift', 'sale', 'sale_void')),
  quantity REAL NOT NULL,
  balance_after REAL NOT NULL,
  note TEXT,
  expense_id TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  FOREIGN KEY (shop_id, item_id) REFERENCES stock_items(shop_id, id),
  FOREIGN KEY (shop_id, expense_id) REFERENCES expenses(shop_id, id),
  FOREIGN KEY (shop_id, created_by_user_id) REFERENCES users(shop_id, id)
);
INSERT INTO stock_moves_new (id, shop_id, item_id, kind, quantity, balance_after, note, expense_id, created_by_user_id, created_at)
  SELECT id, shop_id, item_id, kind, quantity, balance_after, note, expense_id, created_by_user_id, created_at FROM stock_moves;
DROP TABLE stock_moves;
ALTER TABLE stock_moves_new RENAME TO stock_moves;

CREATE INDEX idx_stock_moves_item_created ON stock_moves(item_id, created_at);
CREATE INDEX idx_stock_moves_shop_kind_created ON stock_moves(shop_id, kind, created_at);
CREATE INDEX idx_stock_moves_expense ON stock_moves(expense_id);

CREATE TRIGGER trg_stock_moves_no_update
BEFORE UPDATE OF id, shop_id, item_id, kind, quantity, balance_after, expense_id, created_by_user_id
ON stock_moves
BEGIN
  SELECT RAISE(ABORT, 'stock_moves_append_only');
END;

CREATE TRIGGER trg_stock_moves_no_delete BEFORE DELETE ON stock_moves
BEGIN
  SELECT RAISE(ABORT, 'stock_moves_append_only');
END;

-- One counter sale of products. Amounts in paise: total = cash_amount + upi_amount (a split sale
-- has both). id is made on the phone, so a sale saved offline and sent twice is one sale.
-- Only voiding changes a sale: the amounts, lines and who sold it never change.
CREATE TABLE product_sales (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  total INTEGER NOT NULL CHECK (total >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'split')),
  cash_amount INTEGER NOT NULL CHECK (cash_amount >= 0),
  upi_amount INTEGER NOT NULL CHECK (upi_amount >= 0),
  note TEXT,
  sold_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
  voided_at TEXT,
  voided_by_user_id TEXT,
  void_reason TEXT,
  UNIQUE (shop_id, id),
  CHECK (cash_amount + upi_amount = total),
  FOREIGN KEY (shop_id, sold_by_user_id) REFERENCES users(shop_id, id),
  FOREIGN KEY (shop_id, voided_by_user_id) REFERENCES users(shop_id, id)
);

-- What was sold: name, price and (owner-only) cost as they were at the sale, so changing a price
-- later never rewrites old sales. Pieces only.
CREATE TABLE product_sale_lines (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  sale_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  unit_cost INTEGER CHECK (unit_cost IS NULL OR unit_cost >= 0),
  line_total INTEGER NOT NULL CHECK (line_total = quantity * unit_price),
  FOREIGN KEY (shop_id, sale_id) REFERENCES product_sales(shop_id, id),
  FOREIGN KEY (shop_id, item_id) REFERENCES stock_items(shop_id, id)
);

CREATE INDEX idx_product_sales_shop_created ON product_sales(shop_id, created_at);
CREATE INDEX idx_product_sale_lines_sale ON product_sale_lines(sale_id);
CREATE INDEX idx_product_sale_lines_item ON product_sale_lines(item_id);

CREATE TRIGGER trg_product_sales_no_update
BEFORE UPDATE OF id, shop_id, total, payment_method, cash_amount, upi_amount, sold_by_user_id, created_at
ON product_sales
BEGIN
  SELECT RAISE(ABORT, 'product_sales_append_only');
END;

CREATE TRIGGER trg_product_sales_no_delete BEFORE DELETE ON product_sales
BEGIN
  SELECT RAISE(ABORT, 'product_sales_append_only');
END;

CREATE TRIGGER trg_product_sale_lines_no_update BEFORE UPDATE ON product_sale_lines
BEGIN
  SELECT RAISE(ABORT, 'product_sale_lines_append_only');
END;

CREATE TRIGGER trg_product_sale_lines_no_delete BEFORE DELETE ON product_sale_lines
BEGIN
  SELECT RAISE(ABORT, 'product_sale_lines_append_only');
END;
