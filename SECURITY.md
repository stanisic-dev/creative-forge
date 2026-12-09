# Security

## Reporting

Please report vulnerabilities privately to **stanisic.dev@gmail.com** with a description and, if you can, a
minimal reproduction. I answer within a few days. Please do not open a public issue for security problems.

## Scope and design notes

- **Keys.** The studio keeps a pasted fal.ai key in memory only and sends it only to `fal.run`. The API reads
  provider keys from the environment and never returns them. See [ADR 0007](docs/adr/0007-keys-and-byok.md).
- **Spend.** Paid calls are reserved against a per-user daily cap before they are made
  ([ADR 0005](docs/adr/0005-cost-caps.md)).
- **Webhooks** are signed with HMAC-SHA256 (`x-creative-forge-signature: t=…,v1=…`); receivers should check the
  signature and reject timestamps older than five minutes. Only `https` webhook URLs are accepted unless
  `ALLOW_HTTP_WEBHOOKS=1`.
- **Uploads.** The studio decodes uploaded images in the page; the API limits request bodies (`MAX_BODY_BYTES`)
  and storage keys are sanitised against path traversal.
- **Templates are data.** They are validated and never evaluated as code.

## Supported versions

The latest minor release receives fixes.
