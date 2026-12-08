# Business projects and client-specific funnels

## Domain model

- A **business direction** is a revenue stream (Google Sheets, Mathematics, Coaching).
- A **business project** is an offer/product inside a direction (for example, Financial accounting, Решай360, Individual lessons).
- A **client** is one person or company across the whole business.
- A **client-business-project membership** means the client is in the funnel for a selected offer. Its first stage is always **Новый клиент**. A client can be in several project funnels simultaneously, with an independent stage in each.
- A **deal/order** is a specific purchase opportunity. It may reference a business project.
- An existing operational **project** remains the delivery workspace for a particular engagement: tasks, deadlines, budget, cashflows, income, expenses and time tracking stay attached to it.

## Invariants

1. Selecting an offer on a client adds that client to the offer's funnel at its unique initial stage.
2. A client card shows each selected offer and its current funnel stage.
3. Moving a client in one offer funnel never changes their stage in another offer funnel.
4. Client + offer membership is unique; selecting the same offer twice does not duplicate it.
5. Funnel stage changes are recorded in an append-only event history.
6. All reads and writes are scoped by the authenticated user. Stage IDs must belong to the same business project as the membership.
7. Existing finance links are unchanged: receipts/expenses/cashflow schedules and project economics continue to reference operational `projects`, not the reusable offer catalog.
8. Deals gain an optional `business_project_id`; existing deal rows and financial snapshots remain valid.

## Initial catalogue (created through the UI)

- Google Sheets: Financial accounting for business; Business-process audit and automation; Sales accounting automation; Google Sheets performance optimization; Quick fixes and small automations; Individual Google Sheets training.
- Mathematics: Решай360; Individual lessons; Themed marathons.
- Coaching: Coaching / self-exploration offers.

The catalogue is user-editable; the list above is a suggested starting structure, not hard-coded seed data.
