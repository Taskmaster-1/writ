export type Cell = string | number | null;

export interface Table {
  name: string;
  columns: string[];
  rows: Cell[][];
}

export interface Fixture {
  tables: Table[];
  expected: Cell[][];
}

export interface Problem {
  prompt: string;
  fixtures: Fixture[];
  reference: string;
}

export interface Task {
  id: string;
  title: string;
  source: Problem;
  target: Problem;
}

// Small hand-worked cases. Each case lists one relation per input, then the expected
// relation. Semicolons separate rows, spaces separate cells, and ~ represents NULL.
// The expected results never come from running the reference queries.
function rows(text: string): Cell[][] {
  if (!text) return [];
  return text.split(";").map((row) =>
    row
      .trim()
      .split(/\s+/)
      .map((value) => {
        if (value === "~") return null;
        return /^-?\d+$/.test(value) ? Number(value) : value;
      }),
  );
}

function problem(
  schema: string,
  instructions: string,
  reference: string,
  ...cases: string[][]
): Problem {
  const relations = schema.split("; ").map((definition) => {
    const [, name, fields] = /^(\w+)\((.+)\)$/.exec(definition)!;
    const columns = fields!.split(", ").map((field) => field.split(" ")[0]!);
    return { name: name!, columns };
  });
  const fixtures = cases.map((input) => {
    if (input.length !== relations.length + 1) throw Error(`Invalid case for ${schema}`);
    const tables = relations.map((relation, i) => ({ ...relation, rows: rows(input[i]!) }));
    return { tables, expected: rows(input.at(-1)!) };
  });
  const prompt = [
    `SQLite tables: ${schema}.`,
    "Types describe stored values. Columns have no affinity. Inputs are non-null unless marked NULL. Use ascending order and binary text comparison unless specified.",
    instructions,
  ].join("\n");
  return { prompt, fixtures, reference: reference.trim() };
}

export const tasks: Task[] = [
  {
    id: "sessions",
    title: "Session boundaries",
    source: problem(
      "clicks(visitor TEXT, minute INTEGER)",
      "For each visitor, consecutive clicks belong to the same visit when separated by at most 30 minutes. Count duplicate clicks separately. Return visitor, first minute, last minute, click count for every visit in visitor and first-minute order.",
      `WITH gaps AS (
         SELECT *, minute - lag(minute) OVER (PARTITION BY visitor ORDER BY minute) AS gap FROM clicks
       ), visits AS (
         SELECT *, sum(gap > 30 OR gap IS NULL) OVER (PARTITION BY visitor ORDER BY minute) AS visit FROM gaps
       )
       SELECT visitor, min(minute), max(minute), count(*) FROM visits
       GROUP BY visitor, visit ORDER BY visitor, min(minute)`,
      ["b 12; a 63; a 2; a 32; a 32; b 3", "a 2 32 3; a 63 63 1; b 3 12 2"],
      ["z 0; z 60; y 60; z 30; z 91", "y 60 60 1; z 0 60 3; z 91 91 1"],
      ["c 11; c 11; c 42; c 72; c 103", "c 11 11 2; c 42 72 2; c 103 103 1"],
    ),
    target: problem(
      "pings(robot TEXT, tick INTEGER, units INTEGER)",
      "A robot starts a burst on its first ping or after a gap of at least 10 ticks from its previous ping. Include duplicates. For bursts with at least two pings return robot, start tick, elapsed ticks (last minus first), total units. Sort by robot then start tick.",
      `WITH flags AS (
         SELECT *, tick - lag(tick) OVER (PARTITION BY robot ORDER BY tick) AS delta FROM pings
       ), blocks AS (
         SELECT *, sum(delta >= 10 OR delta IS NULL) OVER (PARTITION BY robot ORDER BY tick) AS block FROM flags
       )
       SELECT robot, min(tick), max(tick)-min(tick), sum(units) FROM blocks
       GROUP BY robot, block HAVING count(*) >= 2 ORDER BY robot, min(tick)`,
      ["q 21 7; q 2 3; q 11 5; p 9 7; p 9 4; q 23 2", "p 9 0 11; q 2 9 8; q 21 2 9"],
      ["r 3 2; s 3 5; r 13 1; r 23 9", ""],
      ["t 25 8; t 0 3; t 8 1; t 16 5; t 36 2", "t 0 25 17"],
    ),
  },
  {
    id: "intervals",
    title: "Consolidating coverage",
    source: problem(
      "outages(service TEXT, lo INTEGER, hi INTEGER)",
      "Each outage covers minutes [lo, hi) with lo < hi. Merge all overlapping or touching outages per service, transitively. Return service, merged start, merged end, duration in minutes, sorted by service then start.",
      `WITH running AS (
         SELECT *, max(hi) OVER (PARTITION BY service ORDER BY lo, hi ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS edge FROM outages
       ), islands AS (
         SELECT *, sum(edge IS NULL OR lo > edge) OVER (PARTITION BY service ORDER BY lo, hi) AS island FROM running
       )
       SELECT service, min(lo), max(hi), max(hi)-min(lo) FROM islands
       GROUP BY service, island ORDER BY service, min(lo)`,
      ["db 2 12; db 3 5; db 10 15; db 18 20; api 1 2", "api 1 2 1; db 2 15 13; db 18 20 2"],
      ["x 8 10; x 5 8; x 5 8; x 2 5; y 2 4", "x 2 10 8; y 2 4 2"],
      ["cdn 15 21; cdn 1 4; cdn 16 17; cdn 9 11", "cdn 1 4 3; cdn 9 11 2; cdn 15 21 6"],
    ),
    target: problem(
      "bookings(room TEXT, arrival INTEGER, departure INTEGER)",
      "Bookings occupy [arrival, departure) with arrival < departure. Group bookings per room by transitive overlap. A shared boundary alone is not an overlap. Return only groups containing multiple bookings as room, earliest arrival, latest departure, booking count. Count duplicates. Order by room and earliest arrival.",
      `WITH previous AS (
         SELECT *, max(departure) OVER (PARTITION BY room ORDER BY arrival, departure ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS edge FROM bookings
       ), clusters AS (
         SELECT *, sum(edge IS NULL OR arrival >= edge) OVER (PARTITION BY room ORDER BY arrival, departure) AS grp FROM previous
       )
       SELECT room, min(arrival), max(departure), count(*) FROM clusters
       GROUP BY room, grp HAVING count(*) > 1 ORDER BY room, min(arrival)`,
      ["A 0 8; A 2 4; A 7 9; A 9 12; B 5 7; B 7 9", "A 0 9 3"],
      ["T 10 14; T 11 17; T 4 8; T 4 8; S 1 3; S 2 4", "S 1 4 2; T 4 8 2; T 10 17 2"],
      ["C 2 4; C 4 5; C 5 6; D 3 4", ""],
    ),
  },
  {
    id: "fanout",
    title: "Reconciling independent ledgers",
    source: problem(
      "orders(id INTEGER, customer TEXT); receipts(order_id INTEGER, cents INTEGER, state TEXT); refunds(order_id INTEGER, amount INTEGER)",
      "Orders have unique IDs. Return every customer in orders, their number of orders and net cents across those orders. Net equals receipts with state 'paid' minus all refunds. Missing amounts count as zero. Repeated rows are separate transactions. Sort by customer.",
      `WITH paid AS (SELECT order_id, sum(cents) AS p FROM receipts WHERE state='paid' GROUP BY order_id),
       back AS (SELECT order_id, sum(amount) AS r FROM refunds GROUP BY order_id)
       SELECT customer, count(*), sum(coalesce(p,0)-coalesce(r,0)) FROM orders o
       LEFT JOIN paid ON paid.order_id=o.id LEFT JOIN back ON back.order_id=o.id
       GROUP BY customer ORDER BY customer`,
      [
        "1 a; 2 a; 3 b",
        "1 40 paid; 1 40 paid; 1 60 pending; 2 15 paid",
        "1 2; 1 8; 2 5",
        "a 2 80; b 1 0",
      ],
      ["9 c; 4 d", "", "9 3; 9 3", "c 1 -6; d 1 0"],
      ["3 z; 1 b; 2 b", "2 50 paid; 3 1 void; 2 4 paid", "", "b 2 54; z 1 0"],
    ),
    target: problem(
      "bins(code TEXT, initial INTEGER); arrivals(bin TEXT, quantity INTEGER); picks(bin TEXT, units INTEGER, cancelled INTEGER)",
      "Each bin code is unique. Compute inventory as initial plus all arrivals minus picks where cancelled=0. Also count those noncancelled picks. Count repeated records separately. For bins with inventory below 5 return code, inventory, pick count. Sort by inventory then code.",
      `WITH stock AS (
         SELECT code, initial + coalesce((SELECT sum(quantity) FROM arrivals WHERE bin=code),0)
          - coalesce((SELECT sum(units) FROM picks WHERE bin=code AND cancelled=0),0) AS balance,
          (SELECT count(*) FROM picks WHERE bin=code AND cancelled=0) AS n FROM bins
       )
       SELECT code, balance, n FROM stock WHERE balance < 5 ORDER BY balance, code`,
      ["A 2; B 5; C 1", "A 4; A 4; B 2", "A 3 0; A 6 0; A 9 1; B 2 0", "A 1 2; C 1 0"],
      ["K 6; D 4; S 1", "", "K 3 0; K 3 0; K 2 0; D 9 1", "K -2 3; S 1 0; D 4 0"],
      ["V 0; U 0", "V 2; U 5; V 1", "", "V 3 0"],
    ),
  },
  {
    id: "streak",
    title: "Longest unbroken streak",
    source: problem(
      "logins(member TEXT, day INTEGER)",
      "A member is active on days with at least one login. Find each member's longest streak of consecutive active days, choosing the earliest start on ties. Return member, start day, end day, distinct day count. Sort by member.",
      `WITH days AS (SELECT DISTINCT member, day FROM logins),
       spans AS (SELECT *, day-row_number() OVER (PARTITION BY member ORDER BY day) AS grp FROM days),
       runs AS (SELECT member, min(day) AS a, max(day) AS b, count(*) AS n FROM spans GROUP BY member, grp),
       ranked AS (SELECT *, row_number() OVER (PARTITION BY member ORDER BY n DESC,a) AS pos FROM runs)
       SELECT member,a,b,n FROM ranked WHERE pos=1 ORDER BY member`,
      ["a 3; a 1; a 2; a 2; b 1; b 5; b 4", "a 1 3 3; b 4 5 2"],
      ["x 8; x 7; x 1; x 2; y 6; y 6", "x 1 2 2; y 6 6 1"],
      ["s 4; s 9; s 10; s 12; s 11; s 5", "s 9 12 4"],
    ),
    target: problem(
      "samples(probe TEXT, hour INTEGER, quality TEXT)",
      "An hour is reliable only if the probe has at least one sample that hour and every one has quality 'ok'. For each probe with at least two consecutive reliable hours choose the longest such run, breaking ties by latest end. Return probe, end hour, run length. Sort longest first then probe.",
      `WITH clean AS (
         SELECT probe,hour FROM samples GROUP BY probe,hour HAVING min(quality='ok')=1
       ), spans AS (SELECT *, hour-row_number() OVER (PARTITION BY probe ORDER BY hour) AS grp FROM clean),
       runs AS (SELECT probe,max(hour) AS finish,count(*) AS n FROM spans GROUP BY probe,grp HAVING count(*)>=2),
       ranked AS (SELECT *, row_number() OVER (PARTITION BY probe ORDER BY n DESC,finish DESC) AS pos FROM runs)
       SELECT probe,finish,n FROM ranked WHERE pos=1 ORDER BY n DESC,probe`,
      ["j 1 ok; j 2 ok; j 3 bad; j 3 ok; j 4 ok; j 5 ok; j 5 ok; k 1 ok", "j 5 2"],
      ["m 3 ok; m 1 ok; m 2 ok; b 2 ok; b 3 ok; a 4 ok; a 3 ok", "m 3 3; a 4 2; b 3 2"],
      ["u 5 bad; u 6 ok; u 7 bad; v 6 ok; v 8 ok", ""],
    ),
  },
  {
    id: "versions",
    title: "Applying ordered revisions",
    source: problem(
      "edits(sku TEXT, revision INTEGER, seq INTEGER, category TEXT, units INTEGER, removed INTEGER)",
      "Each SKU has several versions. Its current row has the largest revision, breaking ties by greatest seq (unique per SKU). Discard a SKU if its current removed flag is 1. For each category with surviving SKUs return category, number of SKUs, total current units. Sort by category.",
      `WITH latest AS (
         SELECT *, row_number() OVER (PARTITION BY sku ORDER BY revision DESC,seq DESC) AS pos FROM edits
       )
       SELECT category,count(*),sum(units) FROM latest WHERE pos=1 AND removed=0
       GROUP BY category ORDER BY category`,
      ["x 2 1 a 5 0; x 1 2 c 4 0; y 2 8 b 2 1; y 2 7 b 3 0; z 1 1 a 6 0", "a 2 11"],
      ["r 1 10 a 7 1; r 3 2 b 3 0; w 1 1 a 3 0; w 1 2 c 5 0", "b 1 3; c 1 5"],
      ["x 1 2 a 2 0; x 2 1 a 7 1; v 3 2 b 1 1", ""],
    ),
    target: problem(
      "quotes(asset TEXT, day INTEGER, priority INTEGER, price INTEGER NULL)",
      "For each asset consider quotes on or before day 20. Keep the latest day, breaking ties by smallest priority number (unique per asset-day). A NULL price on the selected row withdraws that asset. Return asset, selected price, age in days as of day 20 for remaining assets. Sort by age then asset.",
      `WITH chosen AS (
         SELECT *, row_number() OVER (PARTITION BY asset ORDER BY day DESC,priority) AS pos
         FROM quotes WHERE day<=20
       )
       SELECT asset,price,20-day AS age FROM chosen WHERE pos=1 AND price IS NOT NULL ORDER BY age,asset`,
      ["R 20 2 6; R 20 1 9; S 8 1 3; S 22 1 8; V 21 3 1; A 20 2 0", "A 0 0; R 9 0; S 3 12"],
      ["Z 9 3 2; Z 18 2 ~; Y 16 7 8; Y 16 4 ~; T 4 1 ~; T 5 8 6", "T 6 15"],
      ["D 21 8 11; F 20 2 ~; F 20 3 12", ""],
    ),
  },
  {
    id: "retention",
    title: "Cohort retention",
    source: problem(
      "signups(person TEXT, joined INTEGER); usage(person TEXT, active_day INTEGER)",
      "There is one signup per person. For each signup day, return joined, signup count, number of those people active exactly seven days after joining. Include cohorts with zero returns. A person can have many usage rows on a day. Sort by joined.",
      `SELECT joined,count(*),count(u.person) FROM signups s
       LEFT JOIN (SELECT DISTINCT person, active_day FROM usage) u
       ON u.person=s.person AND active_day=joined+7 GROUP BY joined ORDER BY joined`,
      ["a 1; b 1; c 2", "a 8; a 8; a 9; b 7; c 8", "1 2 1; 2 1 0"],
      ["z 9; x 7; y 7", "x 14; y 14; y 15; z 15; z 16", "7 2 2; 9 1 1"],
      ["q 3; r 2; s 3", "", "2 1 0; 3 2 0"],
    ),
    target: problem(
      "installs(device TEXT, channel TEXT, start_day INTEGER); launches(device TEXT, day INTEGER)",
      "Each device has one install. Data ends on day 30. Include only installs for which days 3 through 5 after installation have all elapsed, including day 30. A device is retained if launched on at least two distinct days in that three-day window. For each channel with eligible installs return channel, eligible device count, retained device count. Order by retained count descending then channel.",
      `WITH eligible AS (
         SELECT channel,i.device,count(DISTINCT l.day) AS days FROM installs i
         LEFT JOIN launches l ON i.device=l.device AND l.day BETWEEN i.start_day+3 AND i.start_day+5
         WHERE i.start_day<=25 GROUP BY channel,i.device
       )
       SELECT channel,count(*),sum(days>=2) AS n FROM eligible GROUP BY channel ORDER BY n DESC,channel`,
      [
        "t web 25; s app 5; g web 26; h app 25",
        "t 28; t 30; s 8; s 8; s 11; g 29; g 30; h 27",
        "web 1 1; app 2 0",
      ],
      ["p a 2; q b 3; r a 9; s c 27", "p 5; p 7; r 13; r 14; q 7; q 8; s 30", "a 2 2; b 1 1"],
      ["l zip 25; t free 7; w paid 29", "", "free 1 0; zip 1 0"],
    ),
  },
  {
    id: "asof",
    title: "Temporal lookups",
    source: problem(
      "sales(id INTEGER, item TEXT, at_tick INTEGER, qty INTEGER); prices(item TEXT, effective INTEGER, version INTEGER, cents INTEGER)",
      "Each sale ID is unique. For its item, take the price effective at the greatest time less than or equal to at_tick. On a tie use the largest version (unique per item-time). Return sale ID and total cents (qty times price), or NULL total if no price qualifies. Sort by sale ID.",
      `SELECT id,qty*(SELECT cents FROM prices p WHERE p.item=s.item AND effective<=at_tick
         ORDER BY effective DESC,version DESC LIMIT 1) FROM sales s ORDER BY id`,
      [
        "1 x 3 2; 2 x 8 3; 3 y 1 6; 4 x 1 1",
        "x 3 1 8; x 3 2 9; x 7 1 4; y 2 1 5",
        "1 18; 2 12; 3 ~; 4 ~",
      ],
      ["5 k 4 3; 4 m 10 0; 7 m 8 2", "m 5 9 6; m 8 1 2; k 7 1 4; k 1 2 5", "4 0; 5 15; 7 4"],
      ["8 p 2 4; 9 q 3 4", "", "8 ~; 9 ~"],
    ),
    target: problem(
      "alerts(key_id INTEGER, host TEXT, minute INTEGER); readings(host TEXT, sample_minute INTEGER, value INTEGER NULL)",
      "For every alert with unique key_id, find the host's most recent non-NULL reading strictly before the alert and no more than 5 minutes old. Readings are unique per host-minute. Return key_id, value, age in minutes, using NULL for both reading fields if absent. Sort by key_id.",
      `WITH matches AS (
         SELECT a.key_id,r.value,a.minute-r.sample_minute AS age,
         row_number() OVER (PARTITION BY key_id ORDER BY sample_minute DESC) AS pos
         FROM alerts a LEFT JOIN readings r ON a.host=r.host AND r.value IS NOT NULL
         AND r.sample_minute BETWEEN a.minute-5 AND a.minute-1
       )
       SELECT key_id,value,age FROM matches WHERE pos=1 ORDER BY key_id`,
      [
        "1 n 10; 2 n 11; 3 b 12; 4 n 16",
        "n 5 8; n 10 6; n 9 ~; b 6 44",
        "1 8 5; 2 6 1; 3 ~ ~; 4 ~ ~",
      ],
      ["9 z 18; 7 y 17; 6 z 17", "z 13 1; z 16 2; z 17 0; y 17 8; z 19 4", "6 2 1; 7 ~ ~; 9 0 1"],
      ["5 w 8; 3 y 1", "w 2 4; w 7 ~; y 9 8", "3 ~ ~; 5 ~ ~"],
    ),
  },
  {
    id: "responses",
    title: "Bounded support episodes",
    source: problem(
      "events(ticket INTEGER, minute INTEGER, kind TEXT)",
      "Events are unique per ticket-minute. Each 'open' starts a new response clock, even if still open. Stop at the next 'close' or 'open' on that ticket. For each open return ticket, opening minute, minutes to the first subsequent 'reply' before that stop, or NULL if none. Ignore other events. Order by ticket then opening minute.",
      `WITH boundaries AS (
         SELECT *, lead(minute) OVER (PARTITION BY ticket ORDER BY minute) AS stop
         FROM events WHERE kind IN ('open','close')
       )
       SELECT b.ticket,b.minute,min(r.minute)-b.minute FROM boundaries b LEFT JOIN events r
       ON r.ticket=b.ticket AND r.kind='reply' AND r.minute>b.minute AND (b.stop IS NULL OR r.minute<b.stop)
       WHERE b.kind='open' GROUP BY b.ticket,b.minute ORDER BY b.ticket,b.minute`,
      [
        "1 1 open; 1 6 reply; 1 3 note; 1 5 reply; 1 8 close; 1 10 open; 1 11 close; 1 12 reply; 2 4 open",
        "1 1 4; 1 10 ~; 2 4 ~",
      ],
      ["3 8 reply; 3 1 reply; 3 4 open; 3 6 open; 2 5 open; 2 7 reply", "2 5 2; 3 4 ~; 3 6 2"],
      ["4 4 open; 4 6 close; 4 8 open; 4 20 reply; 5 1 reply", "4 4 ~; 4 8 12"],
    ),
    target: problem(
      "milestones(job TEXT, tick INTEGER, action TEXT)",
      "A 'dispatch' starts a delivery attempt. The next 'dispatch' or 'cancel' on that job ends it. Each job has distinct event ticks. The first 'arrive' during the attempt is on time if at most 6 ticks after dispatch. For each job with dispatches return job, dispatch count, late arrival count, count with no arrival. Ignore other actions. Sort by job.",
      `WITH limits AS (
         SELECT *, lead(tick) OVER (PARTITION BY job ORDER BY tick) AS stop FROM milestones
         WHERE action IN ('dispatch','cancel')
       ), delays AS (
         SELECT d.job,d.tick,min(a.tick)-d.tick AS lag FROM limits d LEFT JOIN milestones a
         ON d.job=a.job AND a.action='arrive' AND a.tick>d.tick AND (d.stop IS NULL OR a.tick<d.stop)
         WHERE d.action='dispatch' GROUP BY d.job,d.tick
       )
       SELECT job,count(*),count(CASE WHEN lag>6 THEN 1 END),sum(lag IS NULL)
       FROM delays GROUP BY job ORDER BY job`,
      [
        "a 1 dispatch; a 7 arrive; a 10 arrive; a 11 dispatch; a 12 cancel; a 13 arrive; b 2 dispatch; b 9 arrive",
        "a 2 0 1; b 1 1 0",
      ],
      [
        "m 2 dispatch; m 3 dispatch; m 6 scan; m 17 arrive; c 5 arrive; p 4 dispatch",
        "m 2 1 1; p 1 0 1",
      ],
      [
        "x 3 dispatch; x 12 arrive; x 20 dispatch; x 22 arrive; x 23 dispatch; x 30 arrive",
        "x 3 2 0",
      ],
    ),
  },
  {
    id: "funnel",
    title: "Ordered conversion windows",
    source: problem(
      "actions(account TEXT, minute INTEGER, stage TEXT)",
      "An account converts if it has 'view', then 'cart', then 'pay' in strictly increasing minutes, with payment at most 15 minutes after that view. Any valid subsequence counts, with unrelated and repeated actions allowed. For each converting account return account, earliest qualifying payment minute, latest qualifying view minute for that payment. Sort by account.",
      `WITH paths AS (
         SELECT v.account,p.minute AS paid,max(v.minute) AS viewed
         FROM actions v JOIN actions c ON c.account=v.account JOIN actions p ON p.account=v.account
         WHERE v.stage='view' AND c.stage='cart' AND p.stage='pay'
         AND c.minute>v.minute AND p.minute>c.minute AND p.minute<=v.minute+15
         GROUP BY v.account,p.minute
       ), firsts AS (SELECT *, row_number() OVER (PARTITION BY account ORDER BY paid) AS pos FROM paths)
       SELECT account,paid,viewed FROM firsts WHERE pos=1 ORDER BY account`,
      [
        "u 1 view; u 3 view; u 7 cart; u 8 view; u 9 pay; u 10 cart; u 11 pay; t 1 view; t 2 cart; t 17 pay",
        "u 9 3",
      ],
      [
        "q 1 view; q 17 view; q 20 cart; q 32 pay; a 5 view; a 5 cart; a 7 pay; p 1 view; p 4 cart; p 4 pay",
        "q 32 17",
      ],
      [
        "z 1 view; z 2 cart; z 4 pay; b 2 view; b 5 cart; b 8 pay; b 8 pay; z 3 help",
        "b 8 2; z 4 1",
      ],
    ),
    target: problem(
      "build_log(repo TEXT, tick INTEGER, step TEXT)",
      "A release path is a 'compile', followed by 'test' 1 to 4 ticks later, followed by 'publish' 1 to 6 ticks after that test. Intervening events are allowed. Count each qualifying publish tick once per repo regardless of multiple paths or duplicate events. For repos with any qualifying publish return repo, qualifying publish tick count, shortest compile-to-publish duration among all valid paths. Sort by repo.",
      `SELECT c.repo,count(DISTINCT p.tick),min(p.tick-c.tick)
       FROM build_log c JOIN build_log t ON t.repo=c.repo JOIN build_log p ON p.repo=c.repo
       WHERE c.step='compile' AND t.step='test' AND p.step='publish'
       AND t.tick-c.tick BETWEEN 1 AND 4 AND p.tick-t.tick BETWEEN 1 AND 6
       GROUP BY c.repo ORDER BY c.repo`,
      [
        "a 2 compile; a 3 compile; a 4 test; a 5 test; a 6 publish; a 6 publish; a 11 publish; a 12 publish",
        "a 2 3",
      ],
      [
        "x 1 compile; x 6 test; x 7 publish; z 1 compile; z 5 test; z 11 publish; m 1 compile; m 2 test; m 9 publish",
        "z 1 10",
      ],
      [
        "d 4 compile; d 4 test; d 5 publish; s 5 compile; s 6 test; s 6 publish; b 1 compile; b 2 test; b 3 publish; a 1 compile; a 2 test; a 5 publish",
        "a 1 4; b 1 2",
      ],
    ),
  },
  {
    id: "rolling",
    title: "Calendar windows on sparse data",
    source: problem(
      "traffic(site TEXT, day INTEGER, visitor TEXT)",
      "For each site and day present in traffic count distinct visitors on that site over days day-2 through day inclusive. A visitor may appear repeatedly. Do not generate empty days. Return site, day, distinct count ordered by site then day.",
      `WITH days AS (SELECT DISTINCT site,day FROM traffic)
       SELECT d.site,d.day,count(DISTINCT t.visitor) FROM days d JOIN traffic t
       ON t.site=d.site AND t.day BETWEEN d.day-2 AND d.day GROUP BY d.site,d.day ORDER BY d.site,d.day`,
      ["a 1 u; a 1 u; a 1 v; a 3 u; a 3 w; a 4 u; b 3 t", "a 1 2; a 3 3; a 4 2; b 3 1"],
      ["x 9 b; x 4 p; x 2 m; x 3 m; y 8 k; x 11 m", "x 2 1; x 3 1; x 4 2; x 9 1; x 11 2; y 8 1"],
      ["n 0 q; n 2 r; n 3 s; n 1 t; n 4 t", "n 0 1; n 1 2; n 2 3; n 3 3; n 4 3"],
    ),
    target: problem(
      "deliveries(depot TEXT, hour INTEGER, driver TEXT, boxes INTEGER)",
      "For each depot-hour present, look back over the previous 4 whole hours (hour-4 through hour-1). Return depot, hour, distinct prior driver count, total prior boxes. Count every shipment in the sum even when driver IDs repeat. Fill both metrics with zero for empty windows. Sort by depot then hour.",
      `WITH seen AS (SELECT DISTINCT depot,hour FROM deliveries)
       SELECT s.depot,s.hour,count(DISTINCT d.driver),coalesce(sum(d.boxes),0)
       FROM seen s LEFT JOIN deliveries d ON s.depot=d.depot AND d.hour BETWEEN s.hour-4 AND s.hour-1
       GROUP BY s.depot,s.hour ORDER BY s.depot,s.hour`,
      [
        "x 1 a 4; x 1 a 4; x 5 b 3; x 5 c 7; x 6 a 1; y 5 a 2",
        "x 1 0 0; x 5 1 8; x 6 2 10; y 5 0 0",
      ],
      [
        "b 8 d 1; b 3 b 2; b 9 d 2; b 10 k 5; b 15 a 8",
        "b 3 0 0; b 8 0 0; b 9 1 1; b 10 1 3; b 15 0 0",
      ],
      [
        "p 4 w 1; q 2 w 7; p 5 x 2; p 7 w 8; p 8 y 2",
        "p 4 0 0; p 5 1 1; p 7 2 3; p 8 2 11; q 2 0 0",
      ],
    ),
  },
  {
    id: "ledger",
    title: "Balance crossings",
    source: problem(
      "postings(wallet TEXT, minute INTEGER, seq INTEGER, delta INTEGER)",
      "Every wallet begins at zero. Apply signed deltas one row at a time in (minute, seq) order, unique within a wallet. Return wallet, minute, seq, resulting balance at its first strictly negative balance. Omit wallets that never go negative. Sort by wallet.",
      `WITH totals AS (
         SELECT *,sum(delta) OVER (PARTITION BY wallet ORDER BY minute,seq) AS balance FROM postings
       ), lows AS (
         SELECT *,row_number() OVER (PARTITION BY wallet ORDER BY minute,seq) AS pos FROM totals WHERE balance<0
       )
       SELECT wallet,minute,seq,balance FROM lows WHERE pos=1 ORDER BY wallet`,
      ["a 2 2 8; a 1 1 5; a 2 1 -6; a 3 1 -20; b 1 2 -4; b 1 1 4", "a 2 1 -1"],
      ["m 8 1 -1; m 9 2 -4; x 2 1 7; x 4 8 -7; x 4 9 -2; a 3 5 -3", "a 3 5 -3; m 8 1 -1; x 4 9 -2"],
      ["w 1 1 4; w 2 3 -2; w 2 4 -2; q 4 1 0", ""],
    ),
    target: problem(
      "usage_log(team TEXT, tick INTEGER, change INTEGER)",
      "Every team starts at zero. Combine all signed changes for the same tick before updating its running total. Count upward crossings from <=100 to >100, even if the team later falls back. Return each team, crossing count, first crossing tick (NULL if none), final total. Order by team.",
      `WITH totals AS (
         SELECT team,tick,sum(sum(change)) OVER (PARTITION BY team ORDER BY tick) AS total
         FROM usage_log GROUP BY team,tick
       ), flags AS (
         SELECT *, total>100 AND lag(total,1,0) OVER (PARTITION BY team ORDER BY tick)<=100 AS crossed
         FROM totals
       )
       SELECT team,sum(crossed),min(CASE WHEN crossed THEN tick END),
         (SELECT sum(change) FROM usage_log u WHERE u.team=f.team) FROM flags f GROUP BY team ORDER BY team`,
      ["z 1 100; z 2 5; z 3 7; z 4 -12; z 5 1; b 2 115; b 2 -15", "b 0 ~ 100; z 2 2 101"],
      ["q 4 103; q 8 -5; q 7 1; w 1 -4; w 2 104; w 3 4", "q 1 4 99; w 1 3 104"],
      ["t 1 180; t 1 -20; t 2 -61; t 3 4; t 4 -9; t 5 8", "t 3 1 102"],
    ),
  },
  {
    id: "quantiles",
    title: "Distribution statistics",
    source: problem(
      "runs(queue TEXT, latency INTEGER NULL)",
      "Ignore NULL latency but keep duplicates. For each queue with measurements return queue, measurement count, twice the median latency (the two middle values summed for even counts, twice the middle for odd counts). Sort by queue.",
      `WITH ranked AS (
         SELECT *,row_number() OVER (PARTITION BY queue ORDER BY latency) AS pos,
         count(*) OVER (PARTITION BY queue) AS n FROM runs WHERE latency IS NOT NULL
       )
       SELECT queue,n,min(latency)+max(latency) FROM ranked
       WHERE pos IN ((n+1)/2,(n+2)/2) GROUP BY queue,n ORDER BY queue`,
      ["q 3; q 11; q 4; q 7; b 2; b 8; b 5; c ~", "b 3 10; q 4 11"],
      ["x 9; x 9; x 9; x 40; x ~; a 1", "a 1 2; x 4 18"],
      ["n 0; n ~; n 7; m ~; m 2; m 12; m 5; m 8; m 99", "m 5 16; n 2 7"],
    ),
    target: problem(
      "requests(route TEXT, duration INTEGER NULL, success INTEGER)",
      "Keep successful requests (success=1) with non-NULL duration, counting repeats. For each route with at least three such rows, the 75th percentile is the value in sorted position ceil(3*n/4), counting from one. Return route, that percentile, and number of retained requests strictly above it. Sort by percentile descending then route.",
      `WITH ranked AS (
         SELECT *,row_number() OVER (PARTITION BY route ORDER BY duration) AS pos,
         count(*) OVER (PARTITION BY route) AS n FROM requests WHERE success=1 AND duration IS NOT NULL
       ), limits AS (SELECT route,duration AS cutoff FROM ranked WHERE n>=3 AND pos=(3*n+3)/4)
       SELECT l.route,cutoff,sum(r.duration>cutoff) FROM limits l JOIN ranked r ON l.route=r.route
       GROUP BY l.route,cutoff ORDER BY cutoff DESC,l.route`,
      ["a 6 1; a 1 1; a 5 1; a 8 1; a 30 0; c 10 1; c 11 1; c 4 1", "c 11 0; a 6 1"],
      ["m 2 1; m 1 1; m 2 1; m 2 1; m 7 1; n 7 1; n ~ 1; n 6 1; n 2 0", "m 2 1"],
      ["x 4 1; x 4 1; x 6 1; x 6 1; y 6 1; y 2 1; y 6 1; z ~ 1", "x 6 0; y 6 0"],
    ),
  },
  {
    id: "concurrency",
    title: "Simultaneous resource demand",
    source: problem(
      "calls(pool TEXT, started INTEGER, ended INTEGER)",
      "Each call occupies one slot on the half-open interval [started, ended), with started < ended. Return each pool, peak simultaneous call count, earliest instant of that peak. Count identical intervals separately. Sort by pool.",
      `WITH edges AS (
         SELECT pool,started AS t,1 AS delta FROM calls UNION ALL SELECT pool,ended,-1 FROM calls
       ), series AS (
         SELECT pool,t,sum(sum(delta)) OVER (PARTITION BY pool ORDER BY t) AS load
         FROM edges GROUP BY pool,t
       ), ranked AS (
         SELECT *,row_number() OVER (PARTITION BY pool ORDER BY load DESC,t) AS pos FROM series
       )
       SELECT pool,load,t FROM ranked WHERE pos=1 ORDER BY pool`,
      ["a 1 4; a 2 6; a 4 7; a 4 7; b 2 4; b 4 7", "a 3 4; b 1 2"],
      ["x 9 11; x 10 12; x 2 4; x 1 6; y 3 4", "x 2 2; y 1 3"],
      ["p 6 7; p 1 9; p 3 8; p 4 5; q 1 4; q 1 4; q 1 4", "p 3 4; q 3 1"],
    ),
    target: problem(
      "leases(node TEXT, begin_tick INTEGER, end_tick INTEGER, cores INTEGER)",
      "Each lease uses its positive number of cores over [begin_tick, end_tick), with begin_tick < end_tick. Leases may repeat. For every node return node, peak total cores in use, total number of ticks with more than 8 cores in use across all intervals. Sort by node.",
      `WITH changes AS (
         SELECT node,begin_tick AS tick,cores AS d FROM leases UNION ALL SELECT node,end_tick,-cores FROM leases
       ), demand AS (
         SELECT node,tick,lead(tick) OVER (PARTITION BY node ORDER BY tick) AS following_tick,
           sum(sum(d)) OVER (PARTITION BY node ORDER BY tick) AS used FROM changes GROUP BY node,tick
       )
       SELECT node,max(used),sum(CASE WHEN used>8 THEN following_tick-tick ELSE 0 END)
       FROM demand GROUP BY node ORDER BY node`,
      ["n 1 7 4; n 2 4 5; n 6 10 9; m 1 5 8; m 5 8 8", "m 8 0; n 13 6"],
      ["p 1 6 5; p 2 3 6; p 3 4 4; p 4 10 3; p 20 23 11", "p 11 5"],
      ["x 10 15 5; x 10 15 5; x 11 13 1; y 5 8 2; y 6 9 4", "x 11 5; y 6 0"],
    ),
  },
  {
    id: "hierarchy",
    title: "Recursive dependency expansion",
    source: problem(
      "parts(parent TEXT, child TEXT, qty INTEGER); demand(item TEXT, units INTEGER)",
      "In an acyclic bill of materials, one parent requires qty copies of each child. A leaf has no parts. Expand every demand row recursively to leaves and combine all required units per leaf, including direct leaf demand and contributions along every path. Inputs have positive quantities. Return leaf item and total units sorted by leaf.",
      `WITH RECURSIVE expansion(item,n) AS (
         SELECT item,units FROM demand UNION ALL
         SELECT child,n*qty FROM expansion e JOIN parts p ON e.item=p.parent
       )
       SELECT item,sum(n) FROM expansion e
       WHERE NOT EXISTS (SELECT 1 FROM parts WHERE parent=e.item) GROUP BY item ORDER BY item`,
      [
        "kit box 2; kit bag 3; box pin 3; box lid 1; bag pin 2",
        "kit 2; pin 1; box 1",
        "lid 5; pin 28",
      ],
      ["a b 2; b c 4; c d 3; x y 2", "a 3; b 1; z 4; z 2", "d 84; z 6"],
      ["", "p 5; q 1; p 2", "p 7; q 1"],
    ),
    target: problem(
      "staff(employee TEXT, boss TEXT NULL, hours INTEGER)",
      "Each employee appears once. Each non-NULL boss names another employee, and the reporting forest is acyclic. For every employee who manages anyone, return that manager, total number of direct and indirect reports, sum of those reports' hours (exclude the manager), maximum reporting distance (direct = 1). Sort by manager.",
      `WITH RECURSIVE org(manager,worker,h,depth) AS (
         SELECT boss,employee,hours,1 FROM staff WHERE boss IS NOT NULL UNION ALL
         SELECT manager,employee,hours,depth+1 FROM org JOIN staff ON worker=boss
       )
       SELECT manager,count(*),sum(h),max(depth) FROM org GROUP BY manager ORDER BY manager`,
      ["a ~ 8; b a 4; c a 2; d b 3; e d 6; x ~ 1", "a 4 15 3; b 2 9 2; d 1 6 1"],
      ["p q 1; q ~ 2; r ~ 6; s r 7; t r 4; u s 0", "q 1 1 1; r 3 11 2; s 1 0 1"],
      ["m ~ 3; n ~ 1", ""],
    ),
  },
  {
    id: "coverage",
    title: "Requirement coverage",
    source: problem(
      "workers(person TEXT, role TEXT); required(role TEXT, course TEXT); completed(person TEXT, course TEXT, passed INTEGER)",
      "Each worker has one role. Workers qualify if every distinct course required for their role has at least one completion with passed=1. Include roles with no requirements. Extra courses, duplicates and unsuccessful attempts never disqualify a pass. Return qualifying person and distinct required course count, sorted by person.",
      `SELECT w.person,count(DISTINCT r.course)
       FROM workers w LEFT JOIN required r ON r.role=w.role
       LEFT JOIN completed c ON c.person=w.person AND c.course=r.course AND c.passed=1
       GROUP BY w.person HAVING count(DISTINCT r.course)=count(DISTINCT c.course) ORDER BY w.person`,
      [
        "ali tech; sam tech; mo guest",
        "tech x; tech x; tech y",
        "ali x 1; ali x 0; ali y 1; sam x 1; sam x 1; sam y 0; sam z 1",
        "ali 2; mo 0",
      ],
      ["a p; b q; c q", "q x; p y", "b x 1; a x 1; c y 1; b x 1", "b 1"],
      ["l a; k b", "", "", "k 0; l 0"],
    ),
    target: problem(
      "releases(build TEXT, platform TEXT); checks(platform TEXT, name TEXT); results(build TEXT, name TEXT, verdict TEXT)",
      "Each build belongs to one platform. For each distinct required check on its platform, the build is missing that check unless any result for it is 'pass'. Return only builds missing exactly one distinct requirement as build and missing check name. Ignore unrelated results, repeated requirements and duplicate results. Sort by build.",
      `WITH missing AS (
         SELECT DISTINCT r.build,c.name FROM releases r JOIN checks c ON r.platform=c.platform
         WHERE NOT EXISTS (SELECT 1 FROM results s WHERE s.build=r.build AND s.name=c.name AND verdict='pass')
       )
       SELECT build,min(name) FROM missing GROUP BY build HAVING count(*)=1 ORDER BY build`,
      [
        "u ios; t ios; s web; r pc",
        "ios unit; ios lint; ios lint; web smoke",
        "u unit pass; u unit pass; t other pass; t unit fail; s smoke fail",
        "s smoke; u lint",
      ],
      [
        "a x; b y; z x",
        "x docs; y docs; x perf",
        "a perf pass; a docs fail; a docs pass; b perf pass; z docs pass",
        "b docs; z perf",
      ],
      ["i arm; g win; p mac", "arm unit; arm unit; win ui; win docs", "", "i unit"],
    ),
  },
  {
    id: "leaders",
    title: "Ranked business metrics",
    source: problem(
      "revenue(region TEXT, product TEXT, amount INTEGER)",
      "Sum signed amounts per region and product. Within each region keep all products in its two largest distinct total values, including ties. Return region, product, total, dense rank starting at 1. Order by region, descending total then product.",
      `WITH totals AS (
         SELECT region,product,sum(amount) AS total FROM revenue GROUP BY region,product
       ), ranked AS (
         SELECT *,dense_rank() OVER (PARTITION BY region ORDER BY total DESC) AS pos FROM totals
       )
       SELECT region,product,total,pos FROM ranked WHERE pos<=2 ORDER BY region,total DESC,product`,
      [
        "E a 5; E a 3; E b 8; E c 7; E d 4; E e 7; W x 1",
        "E a 8 1; E b 8 1; E c 7 2; E e 7 2; W x 1 1",
      ],
      ["S m -3; S n -1; S x -2; S p -4; N x 9; N x -9", "N x 0 1; S n -1 1; S x -2 2"],
      ["a t 1; a t 1; a r 2; a p 1; a p 1; b p 3", "a p 2 1; a r 2 1; a t 2 1; b p 3 1"],
    ),
    target: problem(
      "shipments(zone TEXT, vendor TEXT, parcels INTEGER, on_time INTEGER)",
      "For every zone-vendor sum parcels over on_time=1 shipments only. Omit vendors without any such shipment in the zone. Rank by that sum descending, then number of on-time shipments descending, then vendor ascending. Return at most two vendors per zone as zone, vendor, sum, position starting at 1. Order by zone then position.",
      `WITH stats AS (
         SELECT zone,vendor,sum(parcels) AS n,count(*) AS shipments FROM shipments
         WHERE on_time=1 GROUP BY zone,vendor
       ), leaders AS (
         SELECT *,row_number() OVER (PARTITION BY zone ORDER BY n DESC,shipments DESC,vendor) AS pos FROM stats
       )
       SELECT zone,vendor,n,pos FROM leaders WHERE pos<=2 ORDER BY zone,pos`,
      ["a q 4 1; a q 3 1; a p 7 1; a z 7 1; a z 20 0; b p 2 0", "a q 7 1; a p 7 2"],
      [
        "c v 2 1; c v 2 1; c m 8 1; c x 4 1; a x 2 1; a z 3 1",
        "a z 3 1; a x 2 2; c m 8 1; c v 4 2",
      ],
      ["n b 9 1; n d 9 1; n a 9 1; w d 0 1; w p 11 0", "n a 9 1; n b 9 2; w d 0 1"],
    ),
  },
  {
    id: "apportionment",
    title: "Exact proportional allocation",
    source: problem(
      "budgets(pool TEXT, cents INTEGER); weights(pool TEXT, team TEXT, weight INTEGER)",
      "Each pool has one nonnegative budget and unique teams with positive weights. Divide cents proportionally to weight within each pool. Give each team the integer floor of its share, then distribute leftover cents one per team in descending order of fractional remainder, breaking ties by team ascending. Return pool, team, final cents for every team, ordered by pool and team. All integer products fit in 64 bits.",
      `WITH shares AS (
         SELECT pool,team,cents,cents*weight AS num,sum(weight) OVER (PARTITION BY pool) AS den
         FROM weights JOIN budgets USING(pool)
       ), ranked AS (
         SELECT *,cents-sum(num/den) OVER (PARTITION BY pool) AS leftover,
         row_number() OVER (PARTITION BY pool ORDER BY num%den DESC,team) AS pos FROM shares
       )
       SELECT pool,team,num/den+(pos<=leftover) FROM ranked ORDER BY pool,team`,
      ["A 10; B 5", "A x 1; A y 2; A z 3; B y 1; B x 1", "A x 2; A y 3; A z 5; B x 3; B y 2"],
      ["S 2; T 0", "S d 1; S c 1; S a 1; S b 1; T q 8", "S a 1; S b 1; S c 0; S d 0; T q 0"],
      ["Z 13; P 14", "Z c 2; Z b 2; Z a 3; P l 4; P m 3", "P l 8; P m 6; Z a 5; Z b 4; Z c 4"],
    ),
    target: problem(
      "districts(area TEXT, seats INTEGER); ballots(area TEXT, party TEXT, votes INTEGER)",
      "Each area has one positive seat count and one row per participating party. Exclude parties below 5 votes in that area before computing shares. Among eligible parties assign floor(seats * votes / eligible votes in area) seats each. Assign the remaining seats one per party by fractional remainder descending, then votes descending, then party ascending. Return area, party, assigned seats for every eligible party even if it receives zero. Sort by area, seats assigned descending then party. Products fit in signed 64 bits.",
      `WITH eligible AS (
         SELECT area,party,seats,votes,seats*votes AS n,sum(votes) OVER (PARTITION BY area) AS d
         FROM ballots JOIN districts USING(area) WHERE votes>=5
       ), awards AS (
         SELECT *,seats-sum(n/d) OVER (PARTITION BY area) AS extra,
         row_number() OVER (PARTITION BY area ORDER BY n%d DESC,votes DESC,party) AS pos FROM eligible
       )
       SELECT area,party,n/d+(pos<=extra) AS assigned FROM awards ORDER BY area,assigned DESC,party`,
      ["m 2; r 3", "m a 5; m b 15; m c 4; r x 3; r y 4", "m b 2; m a 0"],
      ["k 5; p 8", "k c 7; k b 7; k a 7; p y 5; p x 3", "k a 2; k b 2; k c 1; p y 8"],
      ["t 7; s 6", "t z 19; t a 11; t b 10; s c 8; s d 16", "s d 4; s c 2; t z 3; t a 2; t b 2"],
    ),
  },
  {
    id: "recovery",
    title: "Recoveries after consecutive failures",
    source: problem(
      "attempts(worker TEXT, seq INTEGER, result TEXT)",
      "A worker's attempts are ordered by unique seq. Remove 'skip' entries, leaving 'pass' and 'fail'. For every pass immediately following a run of at least two consecutive failures, return worker, passing seq, number of consecutive failures ending at that pass. Sequence gaps have no meaning. Sort by worker then passing seq.",
      `WITH batches AS (
         SELECT *,count(*) FILTER (WHERE result='pass') OVER (PARTITION BY worker ORDER BY seq DESC) AS batch
         FROM attempts WHERE result!='skip'
       )
       SELECT worker,max(seq),count(*)-1 FROM batches WHERE batch>0
       GROUP BY worker,batch HAVING count(*)>=3 ORDER BY worker,max(seq)`,
      ["j 1 pass; j 2 fail; j 3 skip; j 5 fail; j 6 pass; j 9 fail; j 10 pass; j 11 pass", "j 6 2"],
      [
        "a 9 pass; a 1 fail; a 2 fail; a 3 pass; a 5 fail; a 6 fail; a 8 fail; b 1 fail; b 2 fail; b 4 pass",
        "a 3 2; a 9 3; b 4 2",
      ],
      ["s 2 fail; s 1 fail; s 4 skip; k 1 pass; k 2 fail; k 3 pass", ""],
    ),
    target: problem(
      "alarms(sensor TEXT, tick INTEGER, signal TEXT)",
      "Sensor ticks are unique within each sensor. Remove 'noise' events. A recovery consists of at least three consecutive 'down' events immediately followed by 'up'. A 'reset' interrupts a run without recovering. No other signals occur. For sensors with recoveries return sensor, number of recoveries, longest elapsed ticks from the first down of a qualifying run to its up. Sort by sensor.",
      `WITH blocks AS (
         SELECT *,sum(signal!='down') OVER (PARTITION BY sensor ORDER BY tick DESC) AS block
         FROM alarms WHERE signal!='noise'
       ), valid AS (
         SELECT sensor,max(tick)-min(tick) AS span FROM blocks GROUP BY sensor,block
         HAVING sum(signal='up')=1 AND sum(signal='down')>=3
       )
       SELECT sensor,count(*),max(span) FROM valid GROUP BY sensor ORDER BY sensor`,
      [
        "x 1 down; x 2 down; x 4 noise; x 5 down; x 9 up; x 10 down; x 11 down; x 12 down; x 13 up",
        "x 2 8",
      ],
      [
        "a 3 down; a 4 down; a 5 down; a 7 reset; a 8 down; a 10 up; b 1 down; b 2 down; b 3 down",
        "",
      ],
      [
        "w 1 up; w 2 down; w 3 down; w 4 down; w 8 down; w 14 up; q 3 down; q 7 down; q 8 down; q 9 up",
        "q 1 6; w 1 12",
      ],
    ),
  },
  {
    id: "fifo",
    title: "Partial fulfillment across ordered rows",
    source: problem(
      "lots(item TEXT, lot INTEGER, units INTEGER, cost INTEGER); sales(item TEXT, sold INTEGER)",
      "For each item consume total sold units from its lots in increasing lot number (unique within the item). Sales may repeat. Units, sold and per-unit cost are nonnegative. Leave excess demand unfilled. Return each item in lots, remaining units, value of remaining inventory at each lot's cost, and unfilled demand. Missing sales count as zero. Order by item.",
      `WITH stock AS (
         SELECT *,sum(units) OVER (PARTITION BY item ORDER BY lot) AS through_lot,
         coalesce((SELECT sum(sold) FROM sales s WHERE s.item=l.item),0) AS demand FROM lots l
       ), remainders AS (
         SELECT *,max(0,min(units,through_lot-demand)) AS remaining FROM stock
       )
       SELECT item,sum(remaining),sum(remaining*cost),max(0,demand-sum(units))
       FROM remainders GROUP BY item,demand ORDER BY item`,
      ["x 2 7 5; x 1 4 2; y 1 3 4", "x 3; x 3", "x 5 25 0; y 3 12 0"],
      ["z 1 2 5; z 3 4 1; a 1 5 3; a 2 8 2", "z 9; a 5", "a 8 16 0; z 0 0 3"],
      ["j 1 8 2; j 4 5 4; j 3 2 6; q 2 0 9", "j 1; q 7", "j 14 46 0; q 0 0 7"],
    ),
    target: problem(
      "inventory(sku TEXT, available INTEGER); requests(sku TEXT, id INTEGER, priority INTEGER, quantity INTEGER)",
      "Allocate each SKU's nonnegative stock (one inventory row or zero if absent) to positive requests in descending priority then ascending id, unique per SKU. Fulfill each as far as stock allows. For requests with an unfilled remainder return sku, id, allocated units, unfilled units. Sort by sku then id regardless of priority.",
      `WITH queue AS (
         SELECT r.*,coalesce(i.available,0)-sum(quantity) OVER (PARTITION BY r.sku ORDER BY priority DESC,id)+quantity AS before_qty
         FROM requests r LEFT JOIN inventory i ON r.sku=i.sku
       )
       SELECT sku,id,max(0,before_qty),quantity-max(0,before_qty) FROM queue
       WHERE before_qty<quantity ORDER BY sku,id`,
      ["a 8; b 2", "a 1 1 5; a 3 2 4; a 2 2 5; b 4 1 2; c 5 3 8", "a 1 0 5; a 3 3 1; c 5 0 8"],
      ["m 7; n 0", "m 6 2 3; m 4 2 4; m 1 1 1; n 2 1 5; n 1 2 1", "m 1 0 1; n 1 0 1; n 2 0 5"],
      ["z 6; x 1", "z 7 1 3; z 1 4 2; z 8 1 4; x 4 1 2", "x 4 1 1; z 8 1 3"],
    ),
  },
  {
    id: "directions",
    title: "Reconciling opposite directions",
    source: problem(
      "trips(origin TEXT, destination TEXT, passengers INTEGER)",
      "Group trips into unordered pairs of distinct cities. Ignore loops. Include one-way pairs and count every repeated trip. For each pair return the alphabetically smaller city, larger city, total passengers from smaller to larger, total from larger to smaller, using zero for missing directions. Sort by smaller then larger city.",
      `SELECT min(origin,destination) AS a,max(origin,destination) AS b,
         sum(CASE WHEN origin<destination THEN passengers ELSE 0 END),
         sum(CASE WHEN origin>destination THEN passengers ELSE 0 END)
       FROM trips WHERE origin<>destination GROUP BY a,b ORDER BY a,b`,
      ["x y 4; y x 6; x y 4; y z 2; x x 9", "x y 8 6; y z 2 0"],
      ["c a 3; b a 7; c b 1; a c 3; b c 0", "a b 0 7; a c 3 3; b c 0 1"],
      ["a a 5; b b 1", ""],
    ),
    target: problem(
      "transfers(brand TEXT, sender TEXT, receiver TEXT, crates INTEGER)",
      "For each brand and unordered pair of different warehouses, offset all crate shipments in opposite directions. Ignore self transfers and omit zero net flows. Return brand, net sending warehouse, net receiving warehouse, positive net crates. Repeated shipments count. Sort by brand, descending net amount, then net sender then net receiver.",
      `WITH flows AS (
         SELECT brand,min(sender,receiver) AS a,max(sender,receiver) AS b,
         sum(CASE WHEN sender<receiver THEN crates ELSE -crates END) AS net
         FROM transfers WHERE sender<>receiver GROUP BY brand,a,b
       )
       SELECT brand,CASE WHEN net>0 THEN a ELSE b END AS src,
         CASE WHEN net>0 THEN b ELSE a END AS dst,abs(net) AS amount
       FROM flows WHERE net<>0 ORDER BY brand,amount DESC,src,dst`,
      [
        "X a b 2; X b a 8; X a b 2; X a c 9; X c a 2; Y a b 3; X a a 4",
        "X a c 7; X b a 4; Y a b 3",
      ],
      ["P x y 4; P y x 4; P a b 3; P a c 3; P z a 3; P t t 8", "P a b 3; P a c 3; P z a 3"],
      ["S p q 1; S q p 2; S p q 1; T z z 4", ""],
    ),
  },
];
