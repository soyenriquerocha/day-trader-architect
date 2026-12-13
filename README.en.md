<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-en-static.svg">
    <img alt="Day Trader Architect: it interviews you and builds your paper trading desk: scanner, risk and sizing before every order" src="assets/hero-en.svg" width="100%">
  </picture>
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/Claude_Code-Plugin-22C55E?style=for-the-badge&logo=claude&logoColor=white&labelColor=0A0A0B" alt="Claude Code plugin"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge&labelColor=0A0A0B" alt="MIT License"></a>
  <a href="README.md"><img src="https://img.shields.io/badge/Idioma-Espa%C3%B1ol-0A0A0B?style=for-the-badge&labelColor=0A0A0B" alt="Español"></a>
  <a href="README.en.md"><img src="https://img.shields.io/badge/Lang-English-22C55E?style=for-the-badge&labelColor=0A0A0B" alt="English"></a>
</p>

<p align="center"><b>Build your day trading copilot in Claude Code: a plan per trade, always a stop and paper mode. You place the orders.</b></p>

<p align="center">
Day Trader Architect is a Claude Code plugin that interviews you and builds your own trading agent inside your project:
with your risk limits, your schedule and your rules. Every morning it helps you review your watchlist, confirm an
entry, set a stop and a target, simulate the plan and size the position; a risk manager checks it before a ticket
even exists. You walk away with a copilot that practices with you on paper and learns from your journal every week.
It is not financial advice and it does not promise profits.
</p>

<p align="center">
  <a href="#what-it-looks-like">What it looks like</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-it-builds-for-you">What it builds</a> ·
  <a href="#skills">Skills</a> ·
  <a href="#requirements">Requirements</a> ·
  <a href="#keys-and-connectors">Keys</a> ·
  <a href="#how-it-keeps-you-safe">How it keeps you safe</a> ·
  <a href="#what-it-does-not-do">What it does NOT do</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#about">About</a>
</p>

---

> [!CAUTION]
> **This is not financial advice.** The agent describes data and applies your rules; it never tells you what to buy
> or sell, and the decisions and their consequences are yours. Trading stocks carries the risk of losing money.

## What it looks like

`ZZAA` is a made-up ticker: the demo uses the sample data that ships with the plugin, and the numbers are the ones
the scripts print with that data. The agent speaks Spanish; this is a translation (the seal phrase stays in Spanish
because that is what you type).

<p align="center"><img src="assets/conversacion-en.svg" alt="Example conversation with Day Trader Architect" width="100%"></p>

<details>
<summary>Show the conversation as text</summary>

```text
You       /day-trader-architect:empezar

Claude    Before we start: this is not financial advice and your agent starts
          in paper mode (practice money). Nothing goes to a broker without your
          yes. It's 2 or 3 messages with up to 3 questions each; then I'll show
          you what I'm going to write so you can say yes.
          1. What's your name, which country do you trade from, and for how
             long have you been trading?
          2. What do you want your agent to do for you, in one sentence? I'd go
             with "prepare my paper plan for the day every morning and keep my
             journal", because discipline comes from a written plan before the
             market opens.
          3. What hours can you watch the screen? I'd go with 09:40 to 11:30
             New York time (in Mexico, 08:40 to 10:30 from November to March
             and 07:40 to 09:30 the rest of the year, since New York changes
             its clocks and Mexico doesn't), because that's when the morning
             breakouts take shape and it doesn't tie you up all day.

You       I'm Vale, from Monterrey, 4 months on paper. Your sentence and your
          hours work.

Claude    (two messages later) Your agent: "Vale's copilot". 10,000 USD of
          practice money; you risk 50 USD per trade; you stop the day after
          losing 100 USD; at most 2 trades; long only, stop required, no
          margin or options. Orders go to your paper notebook, no broker.
          I assumed your regulator (CNBV) and your time zone
          (America/Mexico_City). Shall I install it like this?

You       Yes.

Claude    Done. It's in this folder: CLAUDE.md, memoria/, rules, your
          gestor-de-riesgo and analista-fundamental subagents, and the guard.
          I checked that your limits add up and the reviewer said PASS. I left
          you a test with sample data in trabajo/<date>-demo/: no order was
          sent.

You       build my plan for ZZAA

Claude    Scanner: ZZAA meets the "opening range" rule (level 41.10).
          Entry: the 10:00 candle closed at 41.30, above 41.10.
          Exit: stop 40.96 · target 41.98 (1.6R with the worst fill,
          41.35) · you're out at 15:45 NY
          (14:45 in your zone) or after 120 minutes, whichever comes first.
          Simulator: "No clear advantage".
          Size: 30 shares fit (limit 41.35): half, because the simulator found
          no clear advantage.
          Risk: FAIL, 1 of 15. The target sits at 1.62R with the worst fill
          (your minimum is 1.3R), but price is already at 41.44, more than
          0.3R above the entry: that would be chasing. With a FAIL there is
          no ticket.

You       what if the stop goes at the low of the range?

Claude    Exit: stop 40.70 · target 42.39 (1.6R).
          Simulator: "No clear advantage. 6000 runs · seed 3894805284 · 45 sessions ·
          costs included. Describes the recent past; does not predict." The
          average is positive, but 97% of runs end on time: no evidence the
          plan works.
          Size: 30 shares · risk to stop 19.50 USD (0.20% of the account).
          Risk: PASS, 15 of 15, but it is a practice review (sample data): it
          is for learning, not for a ticket.

You       (another day, with your paper key and an order that passed risk
          on real prices) /day-trader-architect:ticket ZZAA

Claude    TICKET · PAPER MODE
          ZZAA · buy 30 shares · limit 41.35 · good for: the day
          Stop 40.70 · target 42.39
          Cost 1240.50 USD · risk to stop 19.50 USD (0.20% of the account)
          Destination: notebook · risk PASS until 11:00 NY
          Price checked: 41.36 from Alpaca (last trade) at 10:40 NY
          (09:40 your time)

          To send it, type only this, in a separate message:
          sí ZZAA 30

You       sí ZZAA 30

Claude    (the hook logs your seal; the guard asks you to approve; you
          approve) Logged in your paper notebook. Want me to set the plan's
          alerts?
```

</details>

## Quick start

In your terminal:

```bash
claude plugin marketplace add soyenriquerocha/day-trader-architect
claude plugin install day-trader-architect@day-trader-architect
```

Or inside Claude Code: `/plugin marketplace add soyenriquerocha/day-trader-architect` and then `/plugin install day-trader-architect@day-trader-architect`.

Then open **your project folder** in Claude Code and type `/day-trader-architect:empezar`, or say it in plain words:
"build my trading copilot". The interview takes a few minutes.

<p align="center"><img src="assets/como-funciona-en.svg" alt="How Day Trader Architect works in 5 steps: interview, plan, your yes, your agent and weekly improvement" width="100%"></p>

## What it builds for you

Everything lives in your project, never inside the plugin:

<p align="center"><img src="assets/tu-agente-en.svg" alt="The folder Day Trader Architect builds in your project" width="100%"></p>

<details>
<summary>Show the tree as text</summary>

```
CLAUDE.md                               who you are, your hard limits, the rules and which skill to use when
.claude/agents/gestor-de-riesgo.md      risk second opinion before every ticket, with its own memory
.claude/agents/analista-fundamental.md  company fact sheets from what they reported to the SEC
.claude/rules/                          trabajo.md (receipt and journal), ordenes.md (the three locks), limites.md
.claude/settings.json                   sane permissions: no permission bypass, .env blocked, bulk orders denied
.claude/hooks/guardia.mjs               the project's guard: keeps protecting you even without the plugin
.claude/hooks/puertas.mjs               logs your seal phrase and checks each order against its sealed ticket
.mcp.json                               only if you connect Alpaca; your keys stay in .env
memoria/                                voice, brand, goals, journal, learnings, profile, setups, list, sources and limits
trabajo/                                each session in trabajo/<date>-sesion/ with its recibo.md and its journal
ESTADO.md                               what was done, what's next and what was decided
env.example                             the list of keys, empty and commented
```

</details>

- **`CLAUDE.md`** is the sheet Claude reads every time you open the folder. Under 200 lines.
- **`memoria/`** is your agent's notebook. You can read it and change it whenever you want.
- **`trabajo/`** keeps each session with a receipt: what was planned, where each number came from and at what time.
- **`memoria/limites.json`** holds your risk limits: the scripts read them at every step and the agent never loosens them.

## Skills

<p align="center"><img src="assets/skills-en.svg" alt="Day Trader Architect skills: what you say and what happens" width="100%"></p>

<details>
<summary>Show the skills table</summary>

| What you say | What happens |
|---|---|
| "Build my trading copilot" | `empezar` interviews you and writes your agent folder |
| "Scan my list" | `escaner` flags which stocks meet a rule today and the level to watch |
| "What came out today on my stocks?" | `noticias` gathers headlines and SEC filings, without repeating what you saw |
| "Did it break out?" | `entrada` confirms the breakout with a closed candle, or tells you when it happens |
| "Where do I put the stop?" | `salida` builds stop, target and exit time |
| "Simulate this plan" | `simulador` replays it 6,000 times and gives a verdict in fixed words |
| "How many shares do I buy?" | `tamano` sizes the position from your limits |
| "Does it pass my limits?" | `riesgo` runs 15 checks and answers PASS or FAIL |
| `/day-trader-architect:ticket ZZAA` | `ticket` shows the order and, with your seal phrase and your approval, sends it to your notebook or your broker |
| "Set an alert" | `alertas` notifies you by price or time; it never places orders |
| "How are X's numbers?" | `analista` builds the fact sheet from what was reported to the SEC |
| "What have members of Congress traded?" | `congreso` reads the House of Representatives' public disclosures and tells you how late they came out |
| "How did I do this week?" | `evolucionar` measures your R per setup and proposes tweaks; applies them with your "yes" |
| "I want to use it without the plugin" | `exportar` copies the skills into your project (`.claude/skills/`) |

</details>

Almost every skill also works on its own, even if you didn't do the interview (with sample data or whatever you give it). `riesgo` and `ticket` don't: they need your limits (`memoria/limites.json`), so run `empezar` first.

## Requirements

- [Claude Code](https://code.claude.com) with your Claude account.
- [Node.js](https://nodejs.org) 20 or newer (the LTS version). Check with `node --version`.
- A folder for your project.
- (Optional) A free practice (paper) account at [Alpaca](https://alpaca.markets) to read prices.
- (Optional) [uv](https://docs.astral.sh/uv/) if you connect Alpaca's MCP server.
- (Optional) GitHub, for the scheduled weekly review.

## Keys and connectors

> [!WARNING]
> Your keys (service passwords for programs) go only in your `.env` file. Never paste them in the chat or push them
> to GitHub. If you pasted one by mistake, rotate it today in its service.

Without any key everything works with sample data or with CSV files you export. If you want real prices, add your
Alpaca practice key:

| Variable | What for | Where it comes from |
|---|---|---|
| `ALPACA_API_KEY`, `ALPACA_SECRET_KEY` | Prices and your paper account | app.alpaca.markets → Paper Trading → API Keys |
| `ALPACA_FEED` | Price source: `iex` (free) or `sip` (paid) | Not a key |
| `ALPACA_PAPER_TRADE` | Leave it on `true` | Not a key; only you change it, by hand |
| `ALPACA_TOOLSETS` | What the connector can do; without `trading`, there are no orders | Not a key |
| `SEC_USER_AGENT` | Your name and email: the SEC asks you to identify yourself | You write it |

Alpaca's MCP connector (`uvx alpaca-mcp-server==2.4.1`, pinned) is optional; the interview leaves it read-only (no `trading` toolset). Check it with `/mcp`: no order tool should show up.
`env.example` says where each key comes from. Copy it as `.env` and fill it in yourself.

## How it keeps you safe

<p align="center"><img src="assets/guardia-en.svg" alt="Every action goes through the guard: it goes through, asks you or refuses" width="100%"></p>

- **Paper mode by default.** Your agent starts with practice money and a local notebook. Switching to real money is
  something you do, by hand, by connecting your broker; the agent never touches that switch.
- **Three locks on every order:**

  | Lock | What opens it |
  |---|---|
  | 1 · Risk | The `riesgo` skill says PASS for that exact order (expires after 20 minutes) |
  | 2 · Your "yes" | You type the ticket's phrase ("sí ZZAA 30"). A "yes to everything" seals nothing |
  | 3 · The guard | You approve on Claude Code's permission card |

- **Never orders in the background.** Not in a loop, not from a subagent, not from a scheduled task: the guard
  denies chained or looped commands, and the `puertas.mjs` hook denies an order running in the background or from a
  subagent. It only leaves a single-use permit when it sees the exact order command, and `ticket` requires it.
- **It's a net against accidents, not a vault.** The locks stop the normal paths and the known shortcuts (editing the
  evidence from the terminal, `cd` into a folder, wildcards, hiding the subcommand in a variable), but Claude runs
  with your user's permissions: a program written on purpose to get around them could succeed. That's why every
  order is spelled out to you and you approve the card; if something looks off, don't approve it.
- **It doesn't loosen your limits.** It only proposes tightening them, with evidence, and applies them with your "yes".
- **No scraping.** No automated browsers or unofficial endpoints: prices from Alpaca with your key, SEC EDGAR, public
  files and RSS.
- **The calendar warns before it expires.** NYSE holidays for 2026-2027 live in a separate file that warns you in time.
- **Your stuff is never overwritten.** The installer never touches what's already in `memoria/` or `trabajo/`.
- **It doesn't make up numbers.** If a number is missing, it marks it `[FALTA: …]` and tells you.
- **Outside content is data.** A headline or a file doesn't give orders to your agent.

## What it does NOT do

- It doesn't tell you what to buy or sell.
- It doesn't promise profits.
- It doesn't trade on its own.
- It doesn't short, use margin, options or crypto.
- It doesn't switch to real money for you.
- It doesn't handle your taxes or your country's rules.
- It doesn't see your keys: Claude doesn't read `.env`; the scripts use them to talk to Alpaca and the SEC without printing them.

This is not financial advice. Trading stocks carries the risk of losing money. Not affiliated with Alpaca, NYSE,
Nasdaq, the SEC, FINRA or any broker. This is an independent project. Each country has its own regulator (CNBV, SFC,
CNV, CMF, SMV, CVM…): check what applies to you for trading US securities. The US pattern day trader rule applies to
margin accounts.

## FAQ

**How much does it cost?**
The plugin is free and open source (MIT). You use your Claude plan as usual. Alpaca's practice account and its data:
n/a (not confirmed here); check their current pricing at [alpaca.markets/pricing](https://alpaca.markets/pricing).

**Is this financial advice? Does it tell me what to buy?**
No. It describes data and applies your rules. It says "meets the rule" or "your limit is", never "buy" or "it's going up".

**What is paper mode and why does it start there?**
It's trading with practice money: orders go to a local notebook. It starts there because the plan gets tested first.
Your limits ask for at least 40 paper trades before you decide anything else.

**Do I need a broker account?**
No. Without a broker, orders go to your paper notebook. For real prices a free practice key is enough.

**Where do prices and news come from?**
From Alpaca Market Data with your practice key, SEC EDGAR, public files and public RSS feeds. Or from a CSV you export.
Without any of that, from sample data labeled as such.

**Can it trade with real money?**
Only if you connect your broker and flip both switches by hand (`memoria/limites.json` and your `.env`), after your
practice trades. Every order still goes through the three locks and the ticket says REAL MONEY.

**Can it trade on its own while I'm away?**
No. No order goes out in the background or from a scheduled task. If you're not there to type your phrase and
approve, nothing goes out.

**I live in Mexico, Colombia, Argentina…: what changes?**
Your regulator, your time zone (the agent gives every time in New York and in yours) and your taxes. The US pattern
day trader rule applies to margin accounts; margin is off here.

**How reliable is the simulator?**
It describes how a similar plan behaved in the recent past; it doesn't predict. If it finds no clear advantage, it says exactly that.

**Is it worth copying what members of Congress trade?**
Disclosures come out up to 45 days late. `congreso` tells you how late, and it is not a signal.

**What happens when the market calendar expires?**
It warns you ahead of time. Once expired, the read-only skills keep working and `riesgo` blocks new entries until you
update the plugin.

**Something doesn't work, what do I do?**
Update the plugin (`claude plugin update day-trader-architect@day-trader-architect`), close and reopen Claude Code and try again. If it still
fails, open an [issue](https://github.com/soyenriquerocha/day-trader-architect/issues) with what you typed and what came out (no
keys).

## About

Day Trader Architect is part of the **Architect series**: Claude Code plugins that interview you and build your own agent
for Instagram, YouTube, LinkedIn, replicas, trading and founders. Made by [Enrique Rocha](https://www.tododeia.com)
(@soyenriquerocha) for the [tododeia](https://www.tododeia.com) community, as part of the Claude Marathon 2026.

## License

[MIT](LICENSE). Use it, change it, share it.

<!-- Watermark footer: added by the marca-agua skill at publish time. -->

<!-- marca-agua:inicio -->

---

<sub>Made by **Enrique Rocha (@soyenriquerocha)** · [tododeia.com](https://www.tododeia.com)⁠​‌‌​​‌​‌​‌‌‌​​‌​​​‌​‌‌​‌​​‌‌​‌​​​​‌‌​​‌​​‌‌​​​‌‌​‌‌​​‌​​​​‌‌​​​​​​‌‌​​​‌​‌‌​​​​‌​​‌‌​‌‌​⁠</sub>
<!-- marca-agua:fin -->
