# ExpoOps9: Exhibition Build & AI Floor Plan Tracker

**Live App:** [expo-ops-nine.vercel.app](https://expo-ops-nine.vercel.app)  
*Open the link to browse all halls in read-only Supervisor mode or test live booth updates as any trade worker without a PIN.*

---

## Overview

**ExpoOps9** is a mobile-first web platform built for managing large trade show builds. Drawing on 20+ years of web development and over 3 years on the show floor installing carpets and building booths, it solves a core site bottleneck: keeping dozens of interdependent crews aligned across multiple halls.

Instead of static paper maps or scattered chat messages, ExpoOps9 turns raw hall drawings into a live digital map using multimodal AI and coordinates progress across **9 operational roles** (7 trade stages, Read-Only Supervisor, and PIN-protected Admin).

---

## Visual Tour

### Supervisor Dashboard & Multi-Hall Rollup
![Supervisor Dashboard](docs/screenshots/supervisor-overview.png)
*Live stage percentages, active crew filters, overhead danger zones, and site blockers.*

![Multi-Hall Overview](docs/screenshots/all-halls.png)
*Combined readiness metrics across Halls A, C, and E.*

### Field Crew Map & AI Booth Detection
![Field Crew Map](docs/screenshots/crew-workflow.png)
*Color-coded booth states for trades: Locked, Ready, Claimed, Completed, and Blocked.*

![AI Booth Detection](docs/screenshots/ai-detection-editor.png)
*Few-shot Gemini Vision booth extraction paired with an interactive boundary editor.*

### Smartphone Field View
![Mobile Field View](docs/screenshots/mobile-field-view.png)
*Responsive layout engineered for one-handed use on the exhibition floor.*

---

## Architecture & Stack

* **Frontend:** React, TypeScript, Vite, Tailwind CSS, and an interactive SVG pan/zoom canvas with drag-selection.
* **AI Vision:** Google Gemini Multimodal API with client-side image resizing and few-shot reference prompts.
* **Serverless API & Auth:** Vercel Functions (`api/verify-pin.ts`, `api/analyze-floor-plan.ts`), constant-time PIN verification, IP rate limiting, and signed 12-hour Bearer tokens.
* **Cloud Database:** Supabase PostgreSQL, Realtime subscriptions, and Storage buckets for floor plan images.

---

## Why Supabase? (Architectural Decision)

Instead of picking a database arbitrarily, **Supabase (PostgreSQL)** was chosen over NoSQL alternatives (such as Firebase Firestore) based on four concrete requirements of this system:

* **Relational Hierarchy & Filtering:** The 3-tier domain model (`Exhibition Events → Halls → Booths`) maps naturally to PostgreSQL tables with indexed `event_id` lookups and structured `JSONB` booth state—making cross-hall rollups and crew-specific filtering clean and predictable.
* **Built-In WebSocket Realtime:** Subscribing directly to `postgres_changes` updates all connected supervisor and field crew screens in under a second without building custom socket servers.
* **Integrated Object Storage:** High-resolution floor plan drawings are stored in a public Supabase Storage bucket (`floor-plans`), keeping database rows lightweight by storing only image URLs rather than multi-megabyte base64 strings.
* **Open-Source Portability & Predictable Free Tier:** Standard PostgreSQL avoids vendor lock-in while providing generous database, realtime, and storage limits without surprise billing risks during public portfolio demos.

---

## Security & API Protection (Security-by-Design)

Because **ExpoOps9** is deployed as a publicly accessible live demo, the architecture enforces strict boundaries between public exploration and protected administrative/AI operations:

* **Zero Client-Side Secret Exposure:** `GEMINI_API_KEY` and `ADMIN_PIN` are stored strictly in server-side environment variables and never bundled into the frontend client. All multimodal AI requests are proxied through a protected Vercel Serverless function (`api/analyze-floor-plan.ts`).
* **Signed 12-Hour Session Tokens (No Raw PIN in Browser):** Admin authentication (`api/verify-pin.ts`) validates credentials using constant-time comparison (`crypto.timingSafeEqual`) and issues a signed HMAC-SHA256 Bearer token (`12h` expiration), keeping the raw Admin PIN out of `localStorage` and `sessionStorage`.
* **Brute-Force & Quota Protection:** Includes per-IP rate limiting on PIN verification attempts, client-side canvas image downscaling to prevent token/payload abuse, and strict server-side payload validation.
* **Safe Public Demo Mode (Read-Only):** Visitors can inspect all halls, live Supabase Realtime updates, and trade workflows without a PIN, while all destructive actions (creating/deleting events or halls, editing boundaries, and triggering Gemini Vision API calls) remain locked behind Admin authentication.

---

## Repository Structure
```text
├── README.md <- Project showcase and technical documentation
├── api/
│ ├── _lib/serverAuth.ts <- Constant-time PIN check, rate limiter & signed Bearer tokens
│ ├── verify-pin.ts <- Serverless endpoint for Admin PIN login
│ └── analyze-floor-plan.ts <- Protected Gemini Vision floor plan detection endpoint
├── docs/screenshots/ <- Live UI and mobile workflow captures
├── src/
│ ├── components/ <- Modular UI panels, map canvas, modals & drawers
│ ├── types/booth.ts <- TypeScript models for events, halls, booths & 7 stages
│ ├── utils/ <- Workflow engine, image resizer, Supabase & local storage
│ └── App.tsx <- Main state management and responsive layout
├── server.ts <- Local Express server for development parity
├── .env.example <- Environment variable template
└── vercel.json <- Production SPA and serverless API routing
```
---

## Site Workflow ("The 9 Roles")

1. **Hall Layout & Measurement:** Master switch that locks downstream trades until floor measurements are cleared.
2. **Overhead Trusses:** Crews drag-select zones to clear rigging or mark red danger zones; Supervisors can toggle an override allowing floor teams to work safely alongside perimeter rigging.
3. **Sequential Trades (Electrical, Carpeting, Construction, Lighting, Furniture):**
   * *Graphics-Pending Exception:* Booth construction supports a dashed-border partial state that unlocks lighting early while delayed wall graphics arrive.
   * *Multi-Crew Claims:* Pairs claim booths (turning them blue) to prevent duplicate trips across large halls.
   * *Blocker Flags:* Any worker can mark a booth red with a site note for immediate Supervisor visibility.
4. **Supervisor Views:** Public read-only demo access for stakeholders, plus PIN-locked Admin access for AI scanning, map editing, and event creation.

---

## AI-Assisted Development Process (48-Hour Agile Build)

Rather than focusing on manual boilerplate syntax, this project demonstrates how **Product Sense, System Architecture, UX/UI Clarity, and Prompt/AI Engineering** accelerate delivery when orchestrating specialized AI tools across an **Agile sprint workflow**:

* **Human-Led Architecture & Product Sense:** Translated over 3 years of firsthand exhibition floor experience and 20+ years of web/UX background into concrete domain rules, data models (`Events → Halls → Booths`), and mobile-first ergonomics.
* **Dual-AI Orchestration:** Partnered with **Google Gemini (AI Assistant)** for architectural planning, structured prompt engineering, and test/audit checklists while driving **Google AI Studio** for rapid iterative code generation.
* **7 Iterative Agile Sprints (Concept to Cloud in 2 Days):**
  1. **Sprints 1–2:** Multimodal Gemini Vision floor plan detection (few-shot grounding) & interactive SVG bounding-box editor.
  2. **Sprints 3–4:** 9-role construction state machine, supervisor overrides, multi-hall scaling, and zero-overflow mobile UI.
  3. **Sprints 5–7:** PIN-protected Full Admin vs. public Read-Only Demo mode, 20+ crew booth claiming, Supabase PostgreSQL/Realtime sync, and multi-event hierarchy.
  4. **Final Audit & Deployment:** Pre-deployment code cleanup, removal of fallback secrets, signed 12-hour Bearer session tokens, and Vercel Serverless deployment.

---

## Key Engineering Takeaways

* **Few-Shot Visual Grounding:** Pairing cropped reference images with negative prompt rules prevented the vision model from boxing only text labels or misreading carpet codes printed inside booths.
* **Prompt Stability:** Storing hall-specific legend instructions alongside hall records prevented regressions during rapid UI updates.
* **Hardened Deployment:** Replaced raw PIN storage with signed session tokens and isolated serverless handlers inside `api/` for clean Vercel builds.

---
## User Manual

For a step-by-step walkthrough of all roles and controls, see the [User Manual](USERMANUAL.md)

---

## Quick Start

1. Clone the repository: `git clone https://github.com/totaro/expo-ops.git` and run `npm install`.
2. Copy `.env.example` to `.env` and add `GEMINI_API_KEY`, `ADMIN_PIN`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
3. Start the dev server with `npm run dev`.
