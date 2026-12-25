# Nexoron part libraries

## Two destinations

### My Private Library
- Custom parts saved here are stored in the current browser's local storage.
- They are not uploaded to Nexoron servers and are not visible to other users.
- Users can add saved parts to another open design or delete a saved entry.
- This is a device-local prototype library. It is not yet synced across browsers or devices.
- Browser storage can be cleared; users should keep project exports as backups.

### Nexoron Community Library
- Community publishing must be a separate, explicit action.
- Nothing saved to the private library is automatically shared.
- A future submission must show the contributor exactly what geometry and metadata will be published and require confirmation.
- Public submissions should enter a pending-review state before appearing in search.
- Contributor accounts and ownership controls are required before upload is enabled.

## Community record model
- Stable part ID and version.
- Display name, category, tags and description.
- Dimensions and units, material and manufacturing notes.
- Editable geometry/specification and preview image.
- Creator attribution and timestamps.
- Visibility state: private, pending, public, rejected or withdrawn.
- Licence/permission selected by the contributor.
- Moderation status and duplicate/content hash.

## Safety and integrity requirements
- Never publish private parts by default.
- Never expose a private library through public search or predictable URLs.
- Authenticate community submissions and edits; enforce ownership on the server.
- Validate payload size, geometry schema, dimensions and file types server-side.
- Rate-limit submissions and add duplicate detection.
- Keep a moderation queue, report/takedown process and version history.
- Never allow a public upload to overwrite another contributor's part.
- Keep community sharing unavailable until authentication, authorization and moderation are implemented and tested.

## Prototype status
The current prototype stores private custom parts in browser local storage and lets users add them to another design in that browser. The community action is a clearly labelled, non-uploading placeholder. The existing server has optional Postgres support but no user identity or part-library authorization, so it is not safe to accept public submissions yet.