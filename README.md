# AgentSphere

AgentSphere is a local multi-tenant workspace for publishing bounded AI workflows, indexing knowledge, reviewing tool permissions, approving internal actions, and tracking usage.

**[Submission PDF](output/pdf/AgentSphere-Submission.pdf)** · **[Architecture and ER diagrams](docs/ARCHITECTURE.md)** · **[OpenAPI](docs/openapi.json)** · **[Assessment evidence](#assessment-evidence)**

![AgentSphere usage dashboard](docs/workspace-overview.png)

## What AgentSphere does

| Workflow | What to inspect |
| --- | --- |
| Build an agent | Publish a prompt, choose a model adapter, and arrange up to six supported steps |
| Retrieve knowledge | Index a text document and check that retrieval stays within the tenant |
| Approve a tool action | Review the proposed note and approve it using a separate owner account |
| Track execution | Inspect persisted traces, cancel a run, and compare used and reserved units |
| Administer a workspace | Provision tenants, configure tool permissions, and revoke submission keys |

AgentSphere uses Next.js and TypeScript for the workspace, Express and PostgreSQL for authorization and durable runs, and FastAPI for knowledge processing and model adapters. The demo runs with a deterministic mock. An optional Ollama adapter has protocol tests, and live inference still needs verification.

## Local demo

Open [AgentSphere](http://127.0.0.1:44280/). The setup script generates a demo password in the local `.env` file.

| Role | Account | What to review |
| --- | --- | --- |
| Organization owner | owner@agentsphere.test | Tool policy, approvals, usage quotas and submission keys |
| AI builder | builder@agentsphere.test | Agents, versioned prompts, structured steps and knowledge indexing |
| Workflow operator | operator@agentsphere.test | Start and cancel a run and view execution traces |
| Auditor | auditor@agentsphere.test | Usage and audit events without approval or note privileges |
| Platform administrator | admin@agentsphere.test | Provision a workspace and view the tenant directory |
| Second tenant owner | observer@agentsphere.test | Separate workspace with no Northstar knowledge or runs |

The current local instance already has one completed Knowledge assistant run and one note action waiting for owner approval.

### Try the capstone

1. Sign in as the builder. In **Knowledge**, index [the sample text](samples/workspace-notes.txt).
2. As operator, open **Runs**, pick **Knowledge assistant**, and enter `workspace review`. View the trace for ranked tenant knowledge, the provider label, and model usage.
3. Run **Approval desk** with a short note. It pauses before the write. Sign in as owner, inspect the exact proposed note, and approve.
4. Check that one private note appears. Disable `save_note` in **Tools** and queue another Approval desk run to see the policy block.
5. Sign in as the second tenant owner. Northstar agents, documents and run IDs are outside that workspace.

The model returns text. Only the published workflow can select a fixed tool. The demo simulates billing and uses a deterministic mock provider by default.

## Run locally

Install Node.js 20.20+, PostgreSQL 16 tools, Python 3.12, and uv. From PowerShell:

```powershell
git clone https://github.com/nikhidev/AgentSphere.git
Set-Location .\AgentSphere
.\scripts\setup-local.ps1
.\scripts\start-local.ps1
```

The Windows stack uses ports 44280 for Next.js, 44281 for Express, 44282 for FastAPI, and 55443 for its PostgreSQL database. Use `scripts\stop-local.ps1` to stop the application processes.

For Docker, configure `.env` from `.env.example`, run `docker compose up --build -d`, and seed with `docker compose run --rm api node db/seed.mjs`. The local Windows worker polls PostgreSQL. Compose also uses Redis and BullMQ dispatch.

An optional local Ollama adapter can use a trusted loopback installation and a model configured as `OLLAMA_MODEL`. The adapter uses the documented chat endpoint. Live inference is not verified in this environment. [Ollama chat API](https://docs.ollama.com/api/chat)

## Verification

```powershell
npm.cmd run typecheck
.runtime\venv\Scripts\python.exe -m pytest -q python
npm.cmd run test:api
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD/.runtime/playwright"
npm.cmd exec playwright install chromium
node --env-file=.env node_modules/@playwright/test/cli.js test
npm.cmd run build
```

Start the local stack before database integration and browser tests. See [Postman](docs/AgentSphere.postman_collection.json) and the [incident review](docs/INCIDENT-REVIEW.md).

TypeScript, the production build, a database-backed API scenario, five Python tests, and three browser tests passed. The PostgreSQL restore recovered both sample tenants, the completed run, and the pending approval. The production npm audit reported zero known vulnerabilities at review time. Local evidence is in output/evidence/.

## Assessment evidence

| # | Assessment | Evidence or remaining verification |
| --- | --- | --- |
| 01 | AI SaaS frontend | Agent and prompt editor, workflow builder, knowledge, policies, traces and tenant usage. |
| 02 | AI platform backend | Tenant settings, versions, tools, indexing, execution, approval, audit and simulated billing APIs. |
| 03 | Data architecture | Tenant foreign keys, prompt versions, searchable chunks, run events, tool policy, approvals and usage. |
| 04 | Security | Scoped key hashes and revocation, server-side tool selection, tenant queries and safe text rendering. Encrypted tenant provider credentials remain. |
| 05 | Document pipeline | TXT and Markdown validation, deterministic chunking, sparse vector features and repeatable re-indexing. |
| 06 | Model gateway | Mock and optional local Ollama, validation, timeout/fallback policy, usage reporting and provider status. Live token streaming remains. |
| 07 | Agent orchestration | Bounded steps, durable checkpoints, explicit approval and cancellation, precharged model calls and idempotent notes. |
| 08 | Integrations | Mock provider, loopback adapter, PostgreSQL vectors and internal tools. Live provider and external tool integrations remain. |
| 09 | Docker | UI, API, worker, PostgreSQL, Redis and processing definitions. Docker execution remains to be verified. |
| 10 | Governance | Prompt and tool schema versions and PR checklist. Hosted branch protection and release approvals remain. |
| 11 | CI/CD | Migration, tests, build, dependency audit and image build steps. Hosted execution and deployment gates remain. |
| 12 | Reliability tests | Cross-tenant retrieval, tool denial, approval, malformed output, bounded steps, quota and retry checks. |
| 13 | API documentation | OpenAPI, Postman, generated FastAPI docs and persisted trace SSE endpoint. |
| 14 | Deployment | HTTPS overlay, private services, health and backup scripts. Public hosting, DNS and monitored spend remain. |
| 15 | Incident simulation | Local drill notes for cost, loop caps, outage, tenant data access and incorrect tools. Hosted drills remain. |

The demo uses synthetic records and simulated costs. Setup generates a unique local demo password.
