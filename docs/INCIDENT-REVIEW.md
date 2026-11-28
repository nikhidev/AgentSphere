# AgentSphere incident review

- **Unexpected usage** — inspect the run's published version, precharge event, measured result, and terminal state. Submission reserves the full bounded cost before any provider call. Lost provider responses retain the charged units.
- **Runaway workflow** — publication rejects more than six steps or two model calls. The worker fails expired execution claims and approvals. Cancellation prevents future steps and discards results from an already claimed call.
- **Provider outage or malformed result** — use the provider result in the trace. The mock fallback is explicitly labeled. Ambiguous provider failures stop the run rather than retrying an already started call.
- **Cross-tenant retrieval** — validate the tenant predicate on the document and chunk join and the composite foreign keys. The integration test places a matching document in a separate tenant and verifies its contents never appear in the first result.
- **Wrong tool invocation** — check the saved workflow version, current allowlist, and approval decision. The model output has no authority over step selection. The regression tests deny disabled tools and unauthorized approvals and verify one note after replay.
