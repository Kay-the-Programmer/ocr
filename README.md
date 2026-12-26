# SalePilot Stock Importer

Turns photos of stock books, and Excel or CSV files, into tables to check, export, or import into SalePilot.

## Run locally

Needs Node.js and [Bun](https://bun.sh) (`npm install` stops on a version clash between two build tools).

1. `bun install`
2. `npm run dev`, then open http://localhost:3000

Checks: `npm run lint`, `npm test`, `npm run build`.

## Hosting

`vercel.json` holds the build steps and the page's protection rules. The rules name every address the app may talk to,
so a new outside service must be added to `connect-src` there. No secrets or settings are needed for the live service.

## Importing products into SalePilot

Photograph a stock book (or add an Excel/CSV file), check what was read, compare it with the shop, and import.
Photos are read in the browser and never uploaded. Only approved products are sent, through SalePilot's `/api/v1`.

**What has to be in place**

1. The SalePilot backend and web app must include the connected-apps change (`/api/v1`, `/connect`).
2. On the backend, set `STOCK_IMPORTER_ORIGINS` to the address this app is served from, for example
   `https://import.salepilot.space`. Connecting is refused from any other address.
3. Serve this app over HTTPS from the same site as the API (a `salepilot.space` subdomain). The cookie that
   keeps people connected is not sent across sites; elsewhere they would have to connect again on each visit.

**Trying it locally**: run the backend on port 5000, the web app on 5173, and `npm run dev` here (port 3000).
To use other addresses set `VITE_SALEPILOT_API_URL` and `VITE_SALEPILOT_WEB_URL`.

**Where things are**

- `src/services/import/`: reading tables, matching columns, making products, saved imports, the report
- `src/services/salepilot/`: connecting, account, shops, products, checks, duplicates, sending
- `src/services/RuledPageReader.ts`: photographed ruled pages. Turns the page upright, follows bent lines
  (`RuledGrid.ts`), sorts writing into cells (`RuledCells.ts`), reads handwritten figures (`DigitReader.ts`)
- `scripts/train-digits.mjs`: makes the two digit readers. `node scripts/train-digits.mjs 5` trains `digitModelDrawn.ts` on
  figures it draws itself; `node scripts/train-digits.mjs 8 <folder>` trains `digitModel.ts` with real digits too, from a folder
  holding the four MNIST `.gz` files (Y. LeCun, C. Cortes, C. Burges; check the licence terms before redistributing the set)
- `src/types/import.ts`: `PosConnector`, the one interface another shop system would implement

Tests: `npm test`.
