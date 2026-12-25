# Nexoron 3D Studio: simple one-off pricing plan

## Product structure

Nexoron should launch with a useful **Basic** edition sold for a one-off payment. Customers should be able to keep using the core editor without a subscription or ongoing AI charge.

Advanced tools can be held back for a separate **Pro upgrade** or optional paid add-ons. The first release should keep the offer easy to understand and avoid a complicated tier maze.

## Proposed editions

### Basic — one-off purchase

Include the core value:
- Open, inspect and edit existing projects.
- Select, move, rotate and resize components.
- Basic assembly navigation and camera controls.
- Save and reopen projects locally.
- Standard export options that are already reliable.
- A small starter set of example components.

The Basic edition must remain genuinely useful on its own. Do not make essential editing, saving or access to a customer's own projects dependent on an upgrade.

### Pro tools — optional one-off upgrade

Potential paid features to reserve:
- Full searchable parts library and expanded component catalogue.
- Advanced component creation and reusable custom-part collections.
- Multi-photo component import and AI-assisted part generation.
- Advanced assembly relationships, constraints and motion tools.
- More advanced export and manufacturing-preparation tools.
- Project templates and batch operations.

These are candidate boundaries, not a final promise. Only advertise features once implemented and tested.

### Optional cloud / AI services

Keep ongoing-cost features separate from the one-off purchase:
- AI generation through a provider API may be usage-based.
- Cloud storage, team sharing and hosted collaboration may need a subscription or usage allowance if introduced.
- The local editor and locally saved projects should continue to work if these services are unavailable.

Do not silently absorb unlimited AI usage into a lifetime one-off price.

## Commercial principles

1. No mandatory subscription for the Basic editor.
2. No per-user royalty or per-export charge from Nexoron's own code.
3. Keep the core editor usable offline where practical.
4. Customers retain access to their saved project files.
5. Make upgrade boundaries visible before purchase.
6. Never advertise unfinished or unverified features.
7. Keep API keys and paid provider credentials on the server.
8. Keep a record of third-party licences and notices for each release.

## Implementation approach

For the prototype, do not add payment processing or complex licence enforcement yet.

First:
- Define feature flags for Basic and Pro capabilities.
- Keep feature checks in one central entitlement module rather than scattering payment checks through the UI.
- Default development builds to all features enabled.
- Keep project file formats compatible so Pro features do not corrupt or block Basic users' projects.
- Add checkout, receipts and licence activation only after the product boundary and pricing have been validated.

## Pricing decision

No prices are set in this document. Test willingness to pay with potential users before choosing a Basic price or Pro upgrade price. A simple launch offer is preferable to several confusing tiers.
