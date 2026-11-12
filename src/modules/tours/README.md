# Tour templates and Tour → Quotation

Existing schema only. No migration/shared permission change. Read the workspace Tour plan before extending.

## Endpoints

- GET/POST /api/v1/tours: own templates, search/duration/pagination; create name/duration/day titles (maximum 60 days).
- GET/PATCH /api/v1/tours/:id: own template; shrinking refuses nonempty days.
- PUT /api/v1/tours/:id/days/:dayNumber: full day replacement with title/description/items and retained-ID validation.
- GET /api/v1/tours/resources?supplierId=...: real rooms/menus/tickets/routes/visa and vehicle types.
- GET/POST /api/v1/tours/:id/quotations: own quotes from source; atomically clone a group and create quotation/items.

Items accept {id?, description, serviceCategory, quantity, unit, resource?: {category, id, vehicleTypeId?}}. Omit resource to preserve retained links; send one to replace links and clear irrelevant references/price hints. Supplier catalog rows are never edited here.

Reads use quotation.view/manage; writes use quotation.manage. Template endpoints enforce actor ownership; quotation-linked tours are excluded. Writes lock the parent and use runInTx with audit actor.

## Snapshots and prices

Creation validates exact current tour-item IDs and explicit quantity/unit/occurrence/FOC. Clone before creating quotation, all in one transaction. USD with explicit VND exchange rate is supported.

Provenance uses existing tour.code QG-<templateId>-<nonce>, without a new column. Quote versions preserve the prefix and clone their program. Detail returns sourceTourId, unpricedItemIds and invalidPriceItemIds. New QG programs enforce creator-only writes; legacy permissions are not rewritten globally.

Price matching uses resource IDs, category, date, segment and vehicle type. Exactly one eligible candidate is needed for automatic selection. Otherwise line is REQUESTED, source price null, isApplied=false and excluded from totals. Resolve through repository selection or confirmed manual ESTIMATE. Confirmed zero differs from unresolved. Sending refuses unresolved/expired-price lines, then calls existing DB lifecycle functions.

Flight text uses an existing GENERAL term. Overview/day/service edits and print reuse quotation data without a second program dataset.

## Limits and verification

No independent header route/region, nights, description, structured B/L/D, meal inclusion automation, Request/AI or complete supplier-itinerary library. Do not invent missing fields/prices.

Real DB tests: tours.e2e.test.ts (7), tour-quotation-flow.e2e.test.ts (5); quotation fixtures roll back. quotation-program.test.ts checks provenance/date validity. Browser checks cover resource selection/replacement, snapshot isolation, pricing and print redaction.
