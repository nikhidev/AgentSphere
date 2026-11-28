# AgentSphere architecture

```mermaid
flowchart LR
  Browser -->|Same-origin session| Next
  Next -->|Versioned REST| Express
  Express --> PostgreSQL
  PostgreSQL -->|Durable run state| Worker
  Worker -->|Bounded payload| FastAPI
  Worker -->|Compose dispatcher| Redis
  FastAPI --> Mock
  FastAPI -->|Optional loopback only| Ollama
```

PostgreSQL owns tenant identity, prompt versions, allowed tool state, knowledge chunks, execution checkpoints, approval decisions and usage. Express owns authorization and submission. FastAPI performs text chunking, sparse-vector retrieval and provider output validation. BullMQ can dispatch due steps in Compose. The Windows launcher uses the same durable run state with a local poller.

```mermaid
erDiagram
  TENANT ||--o{ MEMBER : has
  MEMBER ||--o{ SESSION : authenticates
  MEMBER ||--o{ API_KEY : issues
  TENANT ||--o{ AGENT : owns
  AGENT ||--o{ VERSION : publishes
  TENANT ||--o{ DOCUMENT : owns
  DOCUMENT ||--o{ CHUNK : contains
  TENANT ||--o{ ALLOWED_TOOL : enables
  VERSION ||--o{ RUN : executes
  RUN ||--o{ RUN_EVENT : records
  RUN ||--o{ DECISION : pauses
  RUN ||--o{ NOTE : creates
  TENANT ||--o{ AUDIT : retains
```

## Execution controls

- Users select a published version. Only four server-defined steps exist. A version permits six total steps and two model calls. There is no loop, code execution, arbitrary HTTP connector, or tool dispatch from model output.
- Retrieval selects chunks by tenant before calling the processing service. Drafts and run identifiers cannot select data from another tenant. Sparse hashed vectors are stored with chunks in PostgreSQL.
- Tool execution checks the current tenant allowlist. Mutation writes directly to an internal notes table and uses the original input. A different owner must approve it. A run and step key makes each note write idempotent.
- Submission locks the tenant before comparing consumed and reserved units to the monthly quota. Every model call reserves up to 2,048 units. The worker commits the charge and a running checkpoint before calling a provider, then reconciles to observed usage after a valid response. Failed, canceled, or stale in-flight calls retain the conservative charge.
- The mock adapter reports word-based simulated units. A configured Ollama model uses measured input and output counts, bounded local context, and an output limit. Missing configuration or refused connection falls back to the mock. Invalid output or ambiguous timeouts fail instead of rerunning a paid or in-flight request. Provider output is rendered as text.
- API keys are shown once, hash-stored, revocable and limited to run submissions. Platform signing and service credentials come from the environment. Tenant-managed encrypted provider credentials are outside this implementation.

## Deployment

Compose runs Next.js, Express, FastAPI, PostgreSQL, Redis and a worker. The mock adapter requires no provider. An operator can configure a model already available in a trusted local Ollama process when running outside Compose. The gateway uses the fixed loopback chat endpoint. No browser or tenant can supply a URL or provider key. Hosted model inference and live provider benchmarking are pending.

For an authorized VM, provision DNS, set unique environment secrets and secure cookies, and apply the Caddy HTTPS overlay. Keep the database and processing services private. Integrate health and structured logs with deployment monitoring. Back up to approved encrypted storage and validate restore in a separate database.
