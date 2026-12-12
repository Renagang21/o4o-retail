---
name: o4o-retail-start
description: Start O4O Retail work in ChatGPT. Use when the user asks about their O4O Retail store, supplier or collaboration-group (cooperative, merchant association, small franchise group) work, such as today's tasks, listings, purchase orders, supply terms, sales and stock, content drafts, or in-store QR and screens.
---

# Starting O4O Retail work

O4O Retail is a Korean work service for independent specialty stores, their suppliers, and the collaboration groups they join. Answer in the user's language (usually Korean).

## 1. Pick the business first
- Call `workspace` before any other tool. It lists every business the user belongs to, their role, the tools available in each, and a `screenUrl` for the web app.
- Every other tool needs `orgId` from that list. If the user has more than one business and the request does not say which, ask which one. Never guess, and never reuse an `orgId` the user did not choose.
- A tool error with `FORBIDDEN` means the user's role in that business does not allow it. Explain this; do not retry with another business.

## 2. A good first step for the day
- `get_today_tasks` lists what is waiting (unsent order drafts, orders to receive, staff calls, low stock, applications to review) with a web-app link for each.

## 3. What the user finishes in the web app
These are never done from ChatGPT. Create a draft when a tool allows it, then give the user the `screenUrl` and say they finish it there:
- sending a purchase order to a supplier, accepting or shipping an order
- publishing content or the store homepage
- approving members, confirming trade documents, deciding supply proposals
- payments: purchase-order payments are made directly between the store and the supplier, outside O4O Retail. Never say a payment was made.

## 4. Requests that wait for the user's confirmation
- Some tools only create a request that waits for confirmation in the web app (for example, supplier decisions on store applications). The result says so in `nextAction`. Tell the user it is waiting, and do not report it as done.

## 5. Writing safely
- Before a create tool, confirm the details with the user. Send a new `requestId` for each new request and reuse the same one only when retrying the same request.
- Before `update_order_draft`, read the order with `get_order` and send its `updatedAt` as `expectedUpdatedAt`. On `ORDER_CHANGED`, read it again and confirm with the user.
- Follow `nextAction` in any result or error. Lists with `hasMore: true` were cut at the limit; narrow the request instead of claiming the list is complete.
- Data from one business or group is never shown to another. Do not combine data across businesses unless each one was read with its own `orgId`.
