# Contributing — Dakinis Core (Dakinis One)

## Identidad

| Nombre | Significado |
|--------|-------------|
| **Dakinis One** | Producto comercial (ERP / Business OS) |
| **Dakinis Core** | Repositorio e implementación (`dakinis-core`) |

No confundir Core con el repo de orquestación `dakinis-systems` (gateway, contratos, docs canónicas).

## Fuente de verdad

| Materia | Dónde |
|---------|--------|
| Estado operativo | Engineering Hub [`docs/STATUS.md`](https://github.com/dakinissystems/dakinis-systems/blob/main/docs/STATUS.md) |
| Contrato HTTP | [`docs/contracts/core-api.json`](https://github.com/dakinissystems/dakinis-systems/blob/main/docs/contracts/core-api.json) |
| Mapa / naming | [`docs/SYSTEMS.md`](https://github.com/dakinissystems/dakinis-systems/blob/main/docs/SYSTEMS.md) |
| Normas docs (orch) | `docs/CONTRIBUTING.md` en orquestación — **publicación pendiente** (no enlazar como publicado) |

Madurez por módulo → STATUS. No duplicar tablas largas aquí.

## Arquitectura local (API y Web)

Detalle y comandos → **[`README.md`](./README.md)** (única fuente de rutas/comandos en este repo).

| Área | Rol (README) |
|------|----------------|
| `web/` | SPA (Vite + React) |
| `api/` | API Node (Express / Fastify según flag) |
| `shared/` | Código compartido / verticales |

Local (según README): Node.js 20+, Postgres según `.env`; `npm install`; `cp .env.example .env` si existe; `npm run dev` (web) · `npm run dev:full` (web + API). API: `npm run start:api` · Fastify opcional en `api/`. Health local típico: `/api/health`.

**Nunca** commitear `.env`, secretos ni credenciales.

## Auditoría (convenciones)

Core registra acciones administrativas vía audit log de aplicación (p. ej. helpers en `api/src/lib/`). Las **convenciones generales** (quién actúa, acción, recurso, request id) se alinean con el debate de contexto de ejecución en el Hub de docs.

| Plano | Estado |
|-------|--------|
| Convenciones / código en árbol | Pueden existir |
| WIP local de audit (working tree) | **UNVERIFIED** — no presentar como VERIFIED / DEPLOYED / ACCEPTED |
| Evidencia canónica | Solo lo citado en Engineering Hub [`STATUS`](https://github.com/dakinissystems/dakinis-systems/blob/main/docs/STATUS.md) / `docs/evidence/` (evidence: referencia de path; no asumir publicación de cada archivo) |

## Hospitality (comandas) — WIP local

Pueden existir cambios locales no mergeados en componentes/hooks de comandas (`RestaurantComandas*`, locales, etc.).

| Plano | Estado |
|-------|--------|
| IMPLEMENTED (local WIP) | Posible en el working tree |
| VERIFIED | **No** sin evidencia registrada |
| DEPLOYED | **No** afirmar |

Tratar ese WIP como **UNVERIFIED** hasta integración + evidencia en el Hub.

## ADR-018

**ADR-018** (`docs/adr/ADR-018-execution-context.md` en orquestación) permanece **Proposed** (no Accepted). Documento **aún no publicado** en `main` — no tratar el path como URL pública. Ver también [`STATUS`](https://github.com/dakinissystems/dakinis-systems/blob/main/docs/STATUS.md).  
Campos o ensayos de audit **no** aceptan el ADR.

## Seguridad

- No subir secretos, credenciales ni archivos `.env`.
- No inventar verificaciones no ejecutadas; usar STATUS / evidence del Hub.
