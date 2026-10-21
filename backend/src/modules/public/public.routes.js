import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { handler, notFoundError } from '../../utils/http.js';

export function publicRouter() {
  const router = Router();

  router.get(
    '/restaurants/:slug/menu',
    handler(async (req, res) => {
      const found = await pool.query(
        `select id, slug, name from restaurants where slug = $1 and status = 'active'`,
        [req.params.slug]
      );
      const restaurant = found.rows[0];
      if (!restaurant) throw notFoundError();

      const rid = restaurant.id;
      const [cats, prods, groups, opts] = await Promise.all([
        pool.query(
          `select id, slug, name from categories
          where restaurant_id = $1 and archived_at is null order by position, name`,
          [rid]
        ),
        pool.query(
          `select id, category_id as "categoryId", slug, name, description, price, available
           from products where restaurant_id = $1 and archived_at is null order by position, name`,
          [rid]
        ),
        pool.query(
          `select id, product_id as "productId", name, min_select as "minSelect", max_select as "maxSelect"
           from product_option_groups where restaurant_id = $1 order by position, name`,
          [rid]
        ),
        pool.query(
          `select id, group_id as "groupId", name, price_delta as "priceDelta", available
           from product_options where restaurant_id = $1 order by position, name`,
          [rid]
        ),
      ]);

      const groupsOf = (productId) =>
        groups.rows
          .filter((g) => g.productId === productId)
          .map((g) => ({
            id: g.id,
            name: g.name,
            minSelect: g.minSelect,
            maxSelect: g.maxSelect,
            options: opts.rows
              .filter((o) => o.groupId === g.id)
              .map(({ id, name, priceDelta, available }) => ({ id, name, priceDelta, available })),
          }));

      const categories = cats.rows
        .map((c) => ({
          ...c,
          products: prods.rows
            .filter((p) => p.categoryId === c.id)
            .map((p) => ({ ...p, optionGroups: groupsOf(p.id) })),
        }))
        .filter((c) => c.products.length > 0);

      res.json({ restaurant: { slug: restaurant.slug, name: restaurant.name }, categories });
    })
  );

  router.get(
    '/restaurants/:slug/tables/:tableToken',
    handler(async (req, res) => {
      const token = req.params.tableToken;
      if (typeof token !== 'string' || token.length < 32 || token.length > 100)
        throw notFoundError();
      const r = await pool.query(
        `select t.label
         from tables t
         join restaurants r on r.id = t.restaurant_id
        where r.slug = $1 and r.status = 'active' and t.token = $2 and t.archived_at is null`,
        [req.params.slug, token]
      );
      if (!r.rows[0]) throw notFoundError();
      res.set('Cache-Control', 'no-store');
      res.json({ table: { label: r.rows[0].label } });
    })
  );

  return router;
}
