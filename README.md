# @disify/n8n-nodes-disify

An [n8n](https://n8n.io/) community node for [Disify](https://disify.com). It checks email addresses and domains for disposable providers, and reports format, DNS, role and free-provider signals, from your workflows.

The package is installed from npm as a community node. It has not been verified by n8n yet, so it does not appear in the n8n Cloud node panel; verification is pending.

- [Installation](#installation)
- [Operations](#operations)
- [Credentials](#credentials)
- [Example workflow](#example-workflow)
- [Errors](#errors)
- [Compatibility](#compatibility)
- [Resources](#resources)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and enter the package name:

```text
@disify/n8n-nodes-disify
```

## Operations

| Resource | Operation | What it does |
| --- | --- | --- |
| Email | Check | `GET /email/{email}`: checks one address. |
| Domain | Check | `GET /domain/{domain}`: checks one domain. |
| Bulk | Check | `POST /email` with `bulk=true`: checks many addresses and domains, which can be mixed, in one request. |

Each input item makes one request. The output is the JSON the API returns, so a single check gives fields such as `format`, `disposable`, `dns`, `role` and `free`. See the [response fields](https://docs.disify.com/api/response-fields.html).

Options:

- **Features** (Email, Domain): paid checks to run in addition to the core checks (SPF, DKIM, DMARC, domain age, inbox provider, deliverability).
- **Block Privacy Relays** (all): override the privacy relay policy of your key or account. Needs a plan that allows it; leave it out to use the default.
- **Include Results** (Bulk): ask for the result of every entry. Only a response that finishes at once carries them.

A bulk request returns one of three shapes: a summary, a summary with per-entry results, or a queued job with a `session` ID and `status: "pending"`. Handle all three, even for small batches; see the [bulk guide](https://docs.disify.com/api/bulk.html).

## Credentials

The API key is optional. Core checks work without a credential, within the anonymous limits. A key adds account limits and paid features.

1. Create an API key in your [Disify account](https://disify.com).
2. In n8n, add a **Disify API** credential and paste the key (required in the credential; skip the credential to run without a key). It is sent as the `X-Api-Key` header to `https://disify.com/api` and nowhere else.
3. Select the credential in the node. Without one, the node sends no key.

Every request, including the credential test, sends `User-Agent: disify-n8n/<version>`. It only names the node: no version of n8n, user or workflow data.

The credential test runs one domain check, which counts against the key's quota. See [authentication](https://docs.disify.com/guide/authentication.html).

## Example workflow

Block sign-ups from disposable addresses: a Webhook node receives `email`, a Disify node checks it, and an IF node routes on `{{ $json.disposable }}`. Import this into n8n (Workflow menu, Import from URL or paste), then add your own Webhook and IF connections as needed:

```json
{
  "nodes": [
    {
      "name": "Check email",
      "type": "@disify/n8n-nodes-disify.disify",
      "typeVersion": 1,
      "position": [0, 0],
      "parameters": {
        "resource": "email",
        "email": "={{ $json.body.email }}"
      }
    },
    {
      "name": "Disposable?",
      "type": "n8n-nodes-base.if",
      "typeVersion": 2,
      "position": [220, 0],
      "parameters": {
        "conditions": {
          "options": { "version": 2 },
          "combinator": "and",
          "conditions": [
            {
              "leftValue": "={{ $json.disposable }}",
              "rightValue": true,
              "operator": { "type": "boolean", "operation": "equals" }
            }
          ]
        }
      }
    }
  ],
  "connections": {
    "Check email": { "main": [[{ "node": "Disposable?", "type": "main", "index": 0 }]] }
  }
}
```

Check `format` first: a result with `format: false` can omit later fields, and a missing `disposable` is not a verdict that the address is safe.

## Errors

An HTTP error from the API (for example 401 for an invalid key, 422 for invalid input or 429 for a rate limit) stops the node with its message. Turn on **Continue On Fail** to get `{ "error": "..." }` for that item and carry on with the rest. See [error handling](https://docs.disify.com/api/errors.html).

## Compatibility

Built against `n8n-workflow` 3.4.1 and needs Node.js 22 or later. The package has no runtime dependencies, reads no environment variables or files, and calls only `https://disify.com/api`.

## Resources

- [Disify n8n guide](https://docs.disify.com/guide/n8n.html)
- [API documentation](https://docs.disify.com/)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)
