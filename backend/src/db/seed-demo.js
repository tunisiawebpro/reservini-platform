// Demo menu, options and a table for the "demo-cafe-a" venue. Safe to run several times. Development only.
import { pool } from './pool.js';
import { env } from '../config/env.js';

if (env.nodeEnv === 'production') {
  console.error('Refusing to seed demo data in production.');
  process.exit(1);
}

const SLUG = 'demo-cafe-a';
// A fixed token so the demo QR link never changes. Never use a predictable token for a real venue.
const TABLE_TOKEN = 'demo-table-token-0123456789abcdef0123456789';

const MENU = [
  {
    slug: 'boissons',
    name: 'Boissons',
    products: [
      {
        slug: 'cafe-creme',
        name: 'Café crème',
        price: '3.500',
        description: 'Espresso et lait mousseux',
        groups: [
          {
            name: 'Taille',
            min: 1,
            max: 1,
            options: [
              ['Petit', '0'],
              ['Grand', '1.250'],
            ],
          },
          {
            name: 'Suppléments',
            min: 0,
            max: 2,
            options: [
              ['Sucre', '0.200'],
              ['Lait d’amande', '0.500'],
              ['Sirop vanille', '0.600'],
            ],
          },
        ],
      },
      {
        slug: 'the-menthe',
        name: 'Thé à la menthe',
        price: '2.500',
        description: 'Menthe fraîche, pignons en option',
        groups: [{ name: 'Pignons', min: 0, max: 1, options: [['Avec pignons', '1.500']] }],
      },
      {
        slug: 'jus-orange',
        name: 'Jus d’orange pressé',
        price: '4.500',
        description: 'Pressé minute',
        groups: [],
      },
    ],
  },
  {
    slug: 'douceurs',
    name: 'Douceurs',
    products: [
      {
        slug: 'croissant',
        name: 'Croissant',
        price: '2.250',
        description: 'Pur beurre',
        groups: [],
      },
      {
        slug: 'makroud',
        name: 'Makroud',
        price: '1.800',
        description: 'Semoule et dattes',
        groups: [],
      },
    ],
  },
];

const client = await pool.connect();
try {
  await client.query('begin');
  const found = await client.query('select id from restaurants where slug = $1', [SLUG]);
  if (!found.rows[0]) throw new Error(`Venue ${SLUG} not found. Run "npm run seed" first.`);
  const rid = found.rows[0].id;
  await client.query(`update restaurants set business_type = 'cafe' where id = $1`, [rid]);
  await client.query(
    `update restaurant_settings set tagline = 'Le café de démonstration', brand_color = '#0f766e', accepting_orders = true where restaurant_id = $1`,
    [rid]
  );

  for (const [ci, c] of MENU.entries()) {
    const cat = await client.query(
      `insert into categories (restaurant_id, slug, name, position) values ($1, $2, $3, $4)
       on conflict (restaurant_id, slug) do update set name = excluded.name, archived_at = null returning id`,
      [rid, c.slug, c.name, ci]
    );
    for (const [pi, p] of c.products.entries()) {
      const prod = await client.query(
        `insert into products (restaurant_id, category_id, slug, name, description, price, position)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (restaurant_id, slug) do update
           set name = excluded.name, description = excluded.description, price = excluded.price, archived_at = null
         returning id`,
        [rid, cat.rows[0].id, p.slug, p.name, p.description, p.price, pi]
      );
      const has = await client.query(
        'select 1 from product_option_groups where product_id = $1 limit 1',
        [prod.rows[0].id]
      );
      if (has.rowCount) continue;
      for (const [gi, g] of p.groups.entries()) {
        const grp = await client.query(
          `insert into product_option_groups (restaurant_id, product_id, name, min_select, max_select, position)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [rid, prod.rows[0].id, g.name, g.min, g.max, gi]
        );
        for (const [oi, [name, delta]] of g.options.entries()) {
          await client.query(
            `insert into product_options (restaurant_id, group_id, name, price_delta, position) values ($1, $2, $3, $4, $5)`,
            [rid, grp.rows[0].id, name, delta, oi]
          );
        }
      }
    }
  }

  await client.query(
    `insert into tables (restaurant_id, label, token) values ($1, 'T1', $2)
     on conflict (token) do nothing`,
    [rid, TABLE_TOKEN]
  );
  await client.query('commit');
  console.log('Demo menu ready for demo-cafe-a.');
  console.log(`Takeaway link : ${env.appOrigin}/r/${SLUG}`);
  console.log(`Table T1 link : ${env.appOrigin}/r/${SLUG}?table=${TABLE_TOKEN}`);
} catch (err) {
  await client.query('rollback');
  console.error('seed:demo failed:', err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
