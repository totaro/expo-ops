## ExpoOps9: Real-Time Exhibition Build & AI Floor Plan Tracker

Live Production Demo: https://expo-ops-nine.vercel.app
(Public visitors can explore all halls in Demo Supervisor (Read-Only) mode or test live booth workflows under any Trade Worker role without a PIN.)

📋 Executive Summary

ExpoOps9 is a full-stack, mobile-first production tracking platform designed specifically for large-scale exhibition and trade show construction.
Built from firsthand experience working on the exhibition floor (combining 25+ years of web development background with 4 years of hands-on exhibition carpet installation and booth construction), the application solves a critical operational bottleneck: coordinating dozens of interdependent work crews across multiple exhibition halls in real time.
Instead of relying on static paper floor plans, fragmented WhatsApp messages, or rigid waterfall task trackers that fail on real construction sites, ExpoOps9 converts raw exhibition floor plan drawings into an interactive, real-time digital twin using multimodal AI—and tracks progress across 9 distinct operational roles (7 construction trades + Full Admin Supervisor + Read-Only Demo Supervisor).

📸 Visual Tour

Note: Screenshots below illustrate the live cloud-synced workspace running real multi-hall floor plans (Halls A, C, and E).

Supervisor Command View	Multi-Hall Exhibition Overview
	7-stage hall metrics, active crews, danger zones & blockers
	Cross-hall progress rollup across Halls A, C, and E

📸 Visual TourExport to Sheets

Field Crew & Color-Coded Map	Multimodal AI Booth Detection
	Role-specific status colors: Locked, Ready, Claimed, Done, Blocked
	Few-shot Gemini Vision extraction + interactive bounding-box editor

Table 2Export to Sheets

Mobile-First Field Experience
Zero-overflow responsive UI built for smartphones on the hall floor

Table 3Export to Sheets

🏗 System Architecture & Tech Stack

Show Code
Download diagram SVG

Core Technologies

• Frontend: React 19, TypeScript, Vite, Tailwind CSS, custom interactive SVG pan/zoom canvas with rubber-band multi-select.
• AI Vision Pipeline: Google Gemini Multimodal API (@google/genai) with client-side canvas downscaling and few-shot visual reference prompting.
• Backend & Security: Vercel Serverless Functions (api/verify-pin.ts, api/analyze-floor-plan.ts), constant-time PIN comparison, IP rate limiting, and signed 12-hour HMAC Bearer session tokens.
• Database & Realtime: Supabase PostgreSQL, Supabase Realtime (postgres_changes), and Supabase Storage.

⚙️ Real-World Construction Logic ("The 9 Roles")

Exhibition construction does not follow a textbook waterfall schedule. ExpoOps9 models the actual logistics of the hall floor:
1. Global Gatekeeper — 1. Hall Layout & Measurement: A hall-wide master switch. Until floor layout measurements are marked complete, all downstream trades remain locked.
2. Zone Logistics & Real-World Override — 2. Overhead Trusses:
	• Truss crews use rubber-band drag-selection on the map to clear overhead zones or mark Active Lift / Danger Zones (hard red safety lock).
	• Supervisor "Work Alongside Trusses" Toggle: Because floor crews frequently enter the hall while perimeter trusses are still being rigged, Supervisors can enable Open Hall / Work Alongside Trusses—unlocking safe zones for floor crews with an active-work warning badge while keeping active lift zones strictly locked in red.
3. Sequential Booth Trades (3. Electrical → 4. Carpeting → 5. Construction → 6. Lighting → 7. Furniture):
	• Partial Completion Exception: Stage 5 (Booth Construction) supports a Built – Graphics Pending state (rendered with a distinct dashed border), immediately unlocking Stage 6 (Booth Lighting) so electricians can mount lights while waiting for delayed wall graphics.
	• Multi-Crew Coordination (20+ Crews): Work pairs (e.g., Crew 1–20 or custom pair names) can Claim / Start Work on a booth (turning it Blue on the map so other crews avoid duplicate trips) or receive direct assignments from the Supervisor.
	• Blocker Reporting: Any worker can flag a booth with a red Blocker and site note (e.g., "Missing power drop under carpet"), alerting Supervisors immediately.
4. Role-Based Access Control (8. Demo Supervisor & 9. Full Admin Supervisor):
	• Demo Supervisor (Read-Only): Publicly accessible without a PIN so recruiters and stakeholders can inspect full hall analytics, crew filters, and multi-hall summaries safely.
	• Full Admin Supervisor (PIN-Protected): Unlocks AI floor plan scanning, bounding-box editing, event/hall creation, and global override switches.

🛠 Repository Structure

Show Code
Download diagram SVG

⚠️ Engineering Lessons: Auditing AI Vision & Generative Drift

Developing ExpoOps9 reinforced several critical lessons about building reliable AI-powered software:
1. Solving the "OCR Label Trap" with Few-Shot Visual Grounding:
Out of the box, vision models tend to return tight bounding boxes around booth ID text labels (e.g., "A440") rather than the physical booth perimeter, or confuse interior carpet codes (e.g., "713m", "415m") with booth numbers—especially in halls where booth numbers are printed outside the booth border (such as Halls C and E). Combining a cropped visual reference image (few-shot) with explicit negative constraints in the system prompt solved both issues across 390+ real booths.
2. Preventing Prompt Regression During Iterative UI Sprints:
During rapid feature iterations, AI coding assistants can inadvertently overwrite or weaken backend system instructions. Locking high-priority detection rules in the backend schema and persisting hall-specific legend instructions alongside the data prevented regression.
3. Production Security Audit Before Deployment:
Before deploying to Vercel, the codebase underwent a full security audit: removing development PIN fallbacks, replacing raw PIN storage with signed 12-hour Bearer session tokens, adding client-side image downscaling to stay within API rate/token limits, and isolating serverless functions under api/ with zero cross-directory runtime import issues.

🚀 Local Setup & Deployment

1. Clone the repository:bash
git clone https://github.com/totaro/expo-ops.git
cd expo-ops
npm install
Use code with caution.
2. Configure environment variables:
Copy .env.example to .env and populate:
	• GEMINI_API_KEY — Google Gemini API key
