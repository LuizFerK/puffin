# EXPLAIN fixtures

Captured from PostgreSQL 18.7 with `psql -AtX -c "<query>" > <name>.json`, after this setup:

```sql
create table users (id int primary key, name text, active bool);
create table orders (id int primary key, user_id int references users, total numeric, created_at date);
insert into users select g, 'user ' || g, g % 3 <> 0 from generate_series(1, 20000) g;
insert into orders select g, 1 + (g::bigint * 7919) % 20000, (g % 500) / 3.0, date '2026-01-01' + (g % 300) from generate_series(1, 400000) g;
create index orders_user_id_idx on orders (user_id);
analyze;
```

The server ran with `max_parallel_workers_per_gather=2`; `modify` ran inside `BEGIN … ROLLBACK`.

| Fixture | Query |
|---|---|
| `join` | `explain (analyze, buffers, verbose, format json) select u.name, count(*) from users u join orders o on o.user_id = u.id where u.active and o.total > 100 group by u.name order by count(*) desc limit 10` |
| `parallel` | `explain (analyze, buffers, format json) select count(*) from orders where total > 50` |
| `cte` | `explain (analyze, buffers, format json) with recent as materialized (select * from orders where created_at > date '2026-10-01') select (select count(*) from recent), (select max(total) from recent)` |
| `cte_join` | `explain (analyze, format json) with recent as materialized (select * from orders where created_at > date '2026-10-20') select count(*) from recent a join recent b on a.id = b.id` |
| `subplan` | `explain (analyze, format json) select u.id, (select max(o.total) from orders o where o.user_id = u.id) from users u where u.id < 50` |
| `initplan` | `explain (analyze, format json) select * from orders where total = (select max(total) from orders where user_id = 5) and user_id = 5` |
| `never` | `explain (analyze, format json) select * from users u where u.id < 0 and exists (select 1 from orders o where o.user_id = u.id)` |
| `plain` | `explain (format json) select * from users u left join orders o on o.user_id = u.id where u.id < 10` |
| `timing_off` | `explain (analyze, timing off, format json) select count(*) from users where active` |
| `settings` | `explain (settings, buffers, format json) select * from users where id = 1` |
| `modify` | `explain (analyze, format json) update users set name = name where id < 5` |
