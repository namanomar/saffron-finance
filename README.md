# saffron-finance

Receivables and vendor payments workflow with an AI assistant.
Repository: https://github.com/namanomar/saffron-finance (private)

**Import → Match → Review → Post → Collect → Pay**

> It prepares and records. It does not post into Tally and does not move money.

## Features

- **Import** bank statements, the Tally sales register, masters, open bills and branch invoices (CSV, PDF)
- **Match** receipts to invoices; anything doubtful goes to **Review**
- **Collect**: receivables and which customers to stop or hold
- **Pay**: payment proposal with duplicate, already-paid and changed-bank-account checks
- **Export** a Tally receipt XML
- **AI assistant**: ask questions, search by meaning, propose actions that you confirm
- **Scan reading**: fills the invoice form from a scanned PDF for you to check

## Quick start

Needs Node 20.9 or later.

```bash
git clone https://github.com/namanomar/saffron-finance.git
cd saffron-finance
npm install
cp .env.example .env.local   # then add OPENAI_API_KEY
npm run dev
```

Open http://localhost:3000. Local development has no password: use **Switch to preparer / releaser**.
Production builds require both passwords unless `OPEN_ACCESS=true`. Data is kept in `.data/`.

> **Warning:** with `OPEN_ACCESS=true`, anyone who has the link can read, change and delete the data, act as
> preparer or releaser, and spend your OpenAI credit. Use it only for a demo with made-up data.

## AI assistant

| Setting | Default | Used for |
|---|---|---|
| `OPENAI_API_KEY` | none | required for all AI features |
| `OPENAI_MODEL` | `gpt-4.1` | chat |
| `OPENAI_SCAN_MODEL` | `gpt-5.4` | reading scanned invoices |

Search uses `text-embedding-3-small`.

Nothing the assistant proposes is saved until a person clicks **Confirm all**. It cannot release payments,
approve credit notes, verify bank accounts or override holds.

**Privacy:** questions, the records needed to answer or search them (customer and vendor names, amounts,
bank narrations) and any scan you choose or upload are sent to OpenAI.

## First use

1. As releaser, open **History & settings** and add the MSME vendor codes.
2. **Import** the statements, sales register, masters, bills and branch invoices.
   Name Coastal CSV exports with "coastal" in the file name. The Import page lists the columns needed.
3. For a scanned invoice, check the values the AI filled in, then click **Add invoice**.
4. Open **Review**, then approve any credit note that has real approval.

## Who can do what

| Action | Preparer | Releaser |
|---|---|---|
| Import files, review matches, post | yes | yes |
| Prepare a payment | yes | no |
| Release a payment | no | yes |
| Verify bank details, approve credit notes, override holds, settings | no | yes |

## Deploy to Vercel

1. Import the private repository in Vercel.
2. Add a Postgres database (Storage → Neon) and make sure `DATABASE_URL` is set.
3. Set `AUTH_SECRET`, `PREPARER_PASSWORD`, `RELEASER_PASSWORD`, `CRON_SECRET`, `OPENAI_API_KEY` and, if
   wanted, `INGEST_TOKEN` (see `.env.example`). Use long random values.
4. Deploy. Tables are created on first use.

## Automation

- Daily re-run: `vercel.json` calls `/api/cron` at 08:00 IST (needs `CRON_SECRET`).
- Push files from any scheduler or script:

```bash
curl -H "Authorization: Bearer $INGEST_TOKEN" -F "files=@statement.csv" https://YOUR-APP/api/ingest
```

## Check the numbers

```bash
npm run verify -- ../data   # expects the November 2026 files, which are not in the repository
```

## Known limits

- Two shared passwords, not individual accounts, and no lockout. Add proper sign-in before real use.
- It reads the bank, Tally and invoice layouts of the November 2026 files.
- The Tally XML and ledger names are not tested against a real Tally company.
- The released-payments download is a list for the person paying, not a bank upload format.
- AI reading can be wrong. Compare every value with the document.
