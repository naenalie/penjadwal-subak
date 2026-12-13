# Penjadwal Subak

**A periodic-job scheduler that spreads its own load by holding "temple meetings".**

Live demo (the whole server runs inside your browser tab): https://naenalie.github.io/penjadwal-subak/
API reference: https://naenalie.github.io/penjadwal-subak/api.html

Penjadwal Subak is a multi-tenant cron-like service for jobs that run every 10, 15, 20, 30 or 60 minutes and fetch from shared upstream sources. Nobody assigns the start minutes. Every 6 world-hours the service holds a *rapat* (meeting): each job looks at a public board of the hour and decides for itself whether to move to another start minute. The rule is borrowed from the water temples of Balinese *subak* irrigation, where farmer groups coordinate planting dates by watching their neighbours instead of following a central plan.

Built for the Back End Web Development course. Node 22, zero dependencies: `node:http`, `node:sqlite`, `node:test`, WebCrypto, Server-Sent Events.

---

## 1. Background

Most scheduled jobs are written as `0 * * * *` or `*/15 * * * *`. When many tenants share one scheduler, those habits pile every job onto minute 0, 15, 30 and 45. At those minutes the worker pool is overloaded and jobs queue; at every other minute it sits idle. This is the *thundering herd* of cron.

The usual fixes each give something up:

- **Random jitter** (pick a random start minute) flattens load, but jobs that read the same source no longer run together, so every run makes its own cold fetch instead of sharing a warm cache entry.
- **A central planner** that knows every job can place them well, but it must see all tenants' jobs and recompute when anything changes.

In Bali, subak farmer groups face the same pair of forces: if everyone plants at once, there is not enough **water**; if neighbours plant at different times, **pests** move from field to field. Lansing and Kremer (1993) showed that if each subak simply copies the schedule of a better-off neighbour at the water-temple meeting, the whole island self-organises into a near-optimal pattern without a central planner.

Penjadwal Subak maps those two forces onto a scheduler:

| Subak | Scheduler |
|---|---|
| water (too many fields at once) | worker capacity per minute (overload means queueing) |
| pests (neighbours out of sync) | cache misses (jobs on the same source at different minutes cannot share a fetch) |
| water-temple meeting | *rapat* every 360 world-minutes |
| neighbour subak | jobs that read at least one of the same sources |

## 2. Related work and how this differs

I searched for anything that applies the subak / water-temple coordination rule to computer scheduling, or that lets cron jobs move their own start minutes by imitating neighbours. Searches (13 December 2026), checked in four languages:

- **Web, English:** "subak water temple inspired scheduling algorithm", "Lansing Kremer model applied to computing", "Lansing water temple model self-organizing cron job scheduler", "cron jobs self-organizing start minute imitate neighbours cache sharing scheduler", "water temple Lansing model load balancing / task scheduling distributed systems".
- **Indonesian:** "algoritma penjadwalan terinspirasi subak Bali komputasi". Hits were genetic-algorithm timetabling for schools and nurse rosters, and subak irrigation information systems. None schedule computing jobs.
- **Japanese:** "スバック 水利 寺院 アルゴリズム" (subak, irrigation, temple, algorithm). Only anthropology and tourism pages.
- **Chinese:** "苏巴克 灌溉 启发 调度 算法" (subak irrigation inspired scheduling algorithm). Nothing on computing.
- **Papers:** the Lansing–Kremer line of work (*American Anthropologist* 1993; *Perfect Order*, 2006) stays in ecology and anthropology. Searches pairing it with load balancing or task scheduling returned only general load-balancing surveys and unrelated orchestration papers.
- **GitHub, Itch.io, Reddit, YouTube, CodePen:** searches for subak / water-temple schedulers found games and posts about temples and water, and no scheduler.

Closest existing ideas and how they differ:

- **Cron jitter / `RandomizedDelaySec` (systemd), Kubernetes CronJob spreading:** random offsets. No cache sharing, no learning, no coordination between jobs.
- **Hashed schedules (Jenkins `H`, cronstable):** each job gets a fixed minute from a hash of its name. Spreads load, ignores which sources jobs share, never adapts.
- **Prime-number intervals** (Platform.sh/Upsun, "Of cicadas and cron jobs"): pick prime periods so jobs rarely collide. Static, chosen by hand, no cache sharing.
- **Google SRE "Distributed Periodic Scheduling with Cron":** a central, consistent cron service. It solves reliability, not load placement by the jobs themselves.
- **Request coalescing / singleflight:** merges identical requests at the same instant. It does not move jobs in time so that they *can* coalesce.
- **Congestion and potential games, load-balancing games:** theory of selfish agents choosing resources. They study equilibria; they do not add the subak "pest" force (a reward for being *in sync* with neighbours) or the periodic public-board meeting.
- **TD-Orch** (arXiv 2511.11843): moves tasks and data between machines so each task runs next to its data. That co-locates in *space* with a central orchestrator; Penjadwal Subak co-locates in *time* with no orchestrator.
- **Go's GC "mutator assists"** inspired how scheduler chores are paid for in time, but not the placement rule.

**Ideas I checked and dropped first** because something close already existed (the rule for this portfolio is: if anything close exists, drop it):

- *Kapsul Gotong Royong* (time capsule unlocked by a threshold of friends' key shares): KEEPY (pmh-only/KEEPY) already does Shamir-split time capsules; also mrdomino/lockbox, ShardShare, rememory, Meteoria, Keepsule.
- Ecological "granary" rate limiting: an "Ecological API Rate Limiting" article on gravitee.io.
- Relay letters between strangers: Social Relay Mail, OceanMail, Dear Stranger.
- An API that refuses rude callers: the "emotionally unstable coffee API".
- Letters that unlock only when it rains: Rainworks, Boston's "Raining Poetry", IFTTT rain triggers.
- Queue apps for ojek bases and angkot waiting: existing Indonesian journal papers and city angkot apps.
- Clients paying for API quota by doing server chores: Karame et al., "Microcomputations as Micropayments in Web-based Services" (ACM TOIT 2014), and Microsoft patent US9367706.

## 3. Contribution

1. **A scheduling rule taken from subak water-temple coordination:** jobs balance two opposite forces (spread out for capacity, cluster with same-source neighbours for cache sharing) by imitating neighbours at periodic public meetings, with no central planner.
2. **A working back-end service built around it:** multi-tenant REST API, SQLite storage with migrations, a world clock with catch-up, scheduled housekeeping jobs, rate limiting, validation, live event stream, OpenAPI 3.1 spec and tests.
3. **An evaluation** against plain cron, random jitter, a central greedy planner and an ablation without imitation.

## 4. Method

### Cost model (one world minute)

For every job due at minute *m*:

- **Water (queueing):** if total weight due this minute `beban` exceeds capacity `C = 8`, each job pays `berat × (beban − C) / C × 3`.
- **Pests (fetching):** for each source the job reads, a fetch is *cold* (cost 6) unless another job fetched the same source in this same minute, in which case it is *warm* (cost 1).

### The meeting (*rapat*), every 360 world-minutes

1. The service publishes the **papan pura** (temple board): for each minute of the hour, the total weight due and which sources are read there.
2. Each unlocked job, with probability 0.3, takes part. It considers its current start minute, the start minutes of its *neighbours* (jobs sharing a source, folded into its own period) and 2 random minutes.
3. For each candidate it predicts its own cost from the board (excluding itself).
4. It moves only if the best prediction is below 0.95 × its current predicted cost.
5. All decisions are taken from the old board and applied together, so no job reacts to another job's move inside the same meeting.

Tenants can **lock** a job (`kunci: true`) to keep its minute fixed. The meeting uses a seeded random generator stored with the world state, so runs are reproducible.

### Service

| Part | File |
|---|---|
| Pure engine (cost model, board, meeting, simulation) | `core/dunia.js` |
| Service: tenants, jobs, world clock, meetings, events | `core/subak.js` |
| Storage, same interface twice | `server/store-sqlite.js`, `core/store-memori.js` |
| HTTP API, SSE, static files | `server/app.js` |
| Housekeeping jobs (run world, prune runs, prune log, clean rate buckets) | `core/penjadwal.js` |
| Token-bucket rate limiter | `core/ratelimit.js` |
| Validation with Indonesian messages | `core/validasi.js` |
| OpenAPI 3.1 | `core/openapi.js` |

The world clock runs 60 world-minutes per real minute on the server (10 per second in the browser demo). If the server sleeps, it catches up at most one world day per tick and skips ahead past longer gaps.

## 5. Evaluation

`npm run evaluasi` simulates 10 days on a sample workload (jobs with mixed periods, 1 to 3 skewed sources each, weight 1 to 3), 5 random seeds, and writes `docs/evaluasi.md`. Day-10 averages:

| Method | 30 jobs: cost/day | vs central | meetings to settle | 60 jobs: cost/day | vs central | meetings to settle |
|---|---:|---:|---:|---:|---:|---:|
| cron (all at minute 0) | 46 171 | +187.5% | | 171 059 | +461.4% | |
| random jitter | 21 827 | +35.9% | | 40 752 | +33.7% | |
| **subak, starting from cron** | **15 175** (−67.1% vs cron) | −5.5% | 10 | **29 620** (−82.7% vs cron) | −2.8% | 15 |
| subak, starting from random | 16 334 | +1.7% | 8.2 | 31 107 | +2.1% | 8.8 |
| no imitation (ablation) | 16 183 | +0.8% | 14 | 30 264 | −0.7% | 20 |
| central greedy planner | 16 058 | 0 | | 30 469 | 0 | |

"Meetings to settle" = meetings until cost is within 5% of its final value.

What the numbers say:

- Subak scheduling cuts cost by 67% (30 jobs) and 83% (60 jobs) compared with plain cron, and beats random jitter by about 25 to 30%, because jitter destroys cache sharing.
- It ends within a few percent of a central planner that sees every job, without any job seeing more than the public board.
- **Honest limits found:** imitation mainly makes the system settle faster (10 vs 14 meetings, 15 vs 20); the ablation with only random candidates reaches a similar final cost. Fairness (Jain index of cost per unit weight) is about 0.74, lower than random jitter's 0.84 to 0.87: some jobs carry more of the queueing. The "central" baseline is a greedy local search, not a proven optimum.
- **Speed:** the real service on SQLite with 200 jobs processes 1 440 world-minutes (10 944 job runs, 4 meetings) in about 1.5 s, roughly 976 world-minutes per second, far above the 1 per second it needs.

The costs come from a simulated workload and cost model, not from measuring real upstream APIs.

## 6. API

Full reference: `api.html` (generated from the OpenAPI spec at `/api/openapi.json`).

```bash
# register a tenant (subak) and keep the token
curl -s -X POST localhost:8787/api/subak -H 'content-type: application/json' -d '{"nama":"Subak Kampus"}'

# add a job: every 15 minutes, reads two sources
curl -s -X POST localhost:8787/api/tugas -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"nama":"Ambil kurs","sumber":["kurs-rupiah","harga-emas"],"periode":15,"slot":0,"berat":2,"kunci":false}'

curl -s localhost:8787/api/dunia          # clock, board of the hour
curl -s localhost:8787/api/rapat?batas=5  # last meetings and who moved
curl -N localhost:8787/api/peristiwa/aliran   # live events (SSE)
```

| Method | Path | |
|---|---|---|
| GET | `/api/status` | health, counts, housekeeping job history |
| GET | `/api/dunia` | world clock and the board |
| GET, POST | `/api/subak` | list / register tenants (6 per hour per IP) |
| GET, POST | `/api/tugas` | list / create jobs (token, 30 writes per hour) |
| GET, PATCH, DELETE | `/api/tugas/:id` | detail with recent runs and moves; owner can edit or delete |
| GET | `/api/rapat` | meeting history |
| GET | `/api/peristiwa`, `/api/peristiwa/aliran` | event log, live stream with `Last-Event-ID` |

Errors are always `{ "galat": { "kode", "pesan", ... } }`. Unknown fields are rejected (422), bodies are JSON only and at most 16 KB, and limits are 12 jobs per tenant and 200 in total.

## 7. Running it

```bash
npm start            # http://localhost:8787, SQLite file subak.db, sample workload on first start
npm test             # 29 tests: engine, service on both stores, HTTP
npm run evaluasi     # re-run the evaluation
```

Environment: `PORT`, `DB_PATH`, `SKALA` (world minutes per real minute), `IP_SALT`, `TRUST_PROXY=1` behind a proxy, `CONTOH=0` to start empty.

The page detects where it runs: `?api=https://your-server` uses that server; served by the server itself it uses it directly; anywhere else (GitHub Pages) it runs the same `core/` modules in the tab with an in-memory store saved to `localStorage`, plus controls to pause and skip ahead.

`render.yaml` describes a free Render web service if you want the real server online. The free plan has no persistent disk, so the database resets on restart.

## References

- J. S. Lansing and J. N. Kremer, "Emergent Properties of Balinese Water Temple Networks: Coadaptation on a Rugged Fitness Landscape," *American Anthropologist* 95(1), 1993.
- J. S. Lansing, *Perfect Order: Recognizing Complexity in Bali*, Princeton University Press, 2006.
- B. Beyer et al. (eds.), *Site Reliability Engineering*, chapter "Distributed Periodic Scheduling with Cron," O'Reilly, 2016.
- R. Jain, D. Chiu, W. Hawe, "A Quantitative Measure of Fairness and Discrimination for Resource Allocation in Shared Computer Systems," DEC-TR-301, 1984.

## License

MIT © naenalie
