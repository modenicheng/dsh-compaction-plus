# Security

## Reporting

Open a private security advisory on GitHub (Security → Advisories → Report a
vulnerability). Please do not open a public issue for a vulnerability.

Include: the affected package and version, the DSH release you run, what an
attacker can do, and the smallest reproduction you have.

## What this project touches

- **No install scripts.** The packages publish prebuilt `lib/`; installing them
  runs no code beyond loading the plugin inside DSH.
- **No network endpoints of its own.** The bundle uses the harness's compaction,
  pruner and token-meter services; it opens no port and stores nothing outside
  the profile.
- **It rewrites session surfaces — by design.** Early prune replaces oversized
  tool results in the current surface (the original events stay in the session
  log; the shipped pruner shadows and cites them). Batch compaction runs the
  harness's own compaction engine on idle sessions. Neither path sends content
  anywhere the harness would not, and neither touches the filesystem.
- **No shell or arbitrary filesystem writes.** The packages only call harness
  services; nothing here executes commands or edits files on disk.
- **Trust boundary.** Installing a bundle is permission to run its code inside
  the Harness process. Only install bundles whose source you trust, and install
  from the registry (provenance-attested) rather than a git URL you have not
  read.

## Supported versions

The latest release of each package. The `engines.dsh` range in each manifest
states which DSH releases a version claims to support.
