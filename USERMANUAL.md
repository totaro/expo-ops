# ExpoOps9 User Manual

**Exhibition Build & Floor Plan Tracker**

ExpoOps9 (displayed in the app header as **ExpoOps**) helps exhibition organizers, site supervisors, and trade crews coordinate multi-hall build-outs on a live, interactive floor plan. Upload a hall drawing, detect individual booths with multimodal AI, refine booth boundaries if needed, and track every stage from initial floor marking through final furniture placement across desktop, tablet, and smartphone screens.

---

## 1. Overview & Main Features

- **3-Tier Hierarchy (Events → Halls → Booths):** Organize work cleanly across multiple exhibition events, each containing its own halls and booth layouts. Switching events automatically filters the Hall Switcher and **All Halls Overview** to that event.
- **Multimodal AI Floor Plan Detection + Interactive Box Editor:** In **Setup & AI** (Full Admin mode), upload a floor plan image (PNG, JPG, or WEBP), optionally attach a **Reference Example** crop and **Custom Legend / Instructions**, and detect every booth perimeter automatically. Switch to **Edit Floor Plan** to move, resize, draw, rename, delete, or auto-expand boxes manually.
- **9 Operational Roles (3 Access Tiers):**
  - *Supervisor (Demo – Read-Only)* — Safe visitor and stakeholder view with no PIN required.
  - *Supervisor (Full Admin)* — PIN-protected management view for editing events, halls, floor plans, overrides, and crew assignments.
  - *7 Trade Worker Roles* — `1. Hall Measurement`, `2. Overhead Trusses`, `3. Electrical`, `4. Carpeting`, `5. Construction`, `6. Lighting`, and `7. Furniture`.
- **Real-Time Cloud Sync (Supabase):** When Supabase environment variables are configured, the top bar displays **Live Cloud Sync** and synchronizes hall layouts, booth statuses, crew claims, blockers, and floor plan images across devices in real time. When unconfigured, the app runs seamlessly in **Local Mode** using browser storage.
- **Mobile-First Field UI:** On narrow screens (`< 1024px`), vertical page scrolling stays enabled, the Hall Inspector opens as a slide-over / bottom-sheet overlay (collapsed by default so the floor plan gets maximum space), and the top **Controls** panel collapses neatly on phones (`< 768px`).

---

## 2. Quick Start Guide by Role

### A. Exploring as a Visitor / Demo Supervisor (No PIN Required)

Use **Supervisor (Demo – Read-Only)**—the safe default overview mode—to inspect live exhibition progress without risk of accidentally modifying data.

1. **Switch Events:** Open the **Event Switcher** dropdown in the top-left header (for example, *Kädentaidot 2026* or *Energia 2026*) to switch the active exhibition.
2. **Switch Halls:** Open the **Hall Switcher** dropdown right next to it (for example, *A Hall*, *C Hall*, or *E Hall*) to jump between halls inside the selected event.
3. **Open All Halls Overview:** Click **All Halls** in the header (or inside the **Hall Switcher** menu) to compare booth counts, overall completion percentages, danger zones, and open blockers across every hall in the active event.
4. **Filter by Crew:** Use the **Filter Crew** dropdown in the workflow control bar to spotlight booths where a specific team is currently working across the active hall.
5. **Inspect Progress Metrics:** Review the hall progress bars (completion % per stage), **Danger** and **Blockers** counters, and the booth **Inspector** panel safely in read-only mode. Clicking **Danger** or **Blockers** jumps straight to the Issues tab in the Inspector. You can also export a backup snapshot via **Export Hall JSON**.

---

### B. Working on the Floor as a Trade Crew (`1. Hall Measurement` – `7. Furniture`)

Trade workers can update their own stage in real time without a PIN.

1. **Choose Your Role:** Open the **Active Role** dropdown (inside the workflow control bar; tap **Controls** first on mobile) and pick your trade:
   - `1. Hall Measurement` *(hall-level master switch)*
   - `2. Overhead Trusses` *(zone safety & rigging)*
   - `3. Electrical`
   - `4. Carpeting`
   - `5. Construction`
   - `6. Lighting`
   - `7. Furniture`
2. **Set My Crew / Pair:** Select a preset from **Crew 1** through **Crew 20**, or choose **Custom Crew Name...** to enter your pair or contractor name (for example, `Matti & Teppo`). Your crew name is automatically recorded when you claim or complete work and added to the Supervisor's dynamic active crews list.
3. **Focus on Your Team's Booths:** Toggle **Show Only My Crew's Booths** to dim unrelated booths and highlight only booths claimed by or assigned to your crew (displays a live count badge).
4. **Locate Any Booth Quickly:** Type a booth number into **Find Booth...** in the map toolbar (press **Enter** to jump to the first match, or tap a result in the dropdown) to pan, zoom, and open that booth's details.
5. **Update Booth Status:** Tap or click a booth to open its Inspector panel:
   - **Claim / Start Work (Blue):** Marks your crew as actively working on that stage so other teams and supervisors see live ownership.
   - **Mark Complete (Green):** Completes the stage and unlocks the next dependent trade in the build sequence.
   - **Mark Built (Graphics Pending) (Green Dashed Border):** Available for `5. Construction` when physical walls and structure are finished and only final graphics remain. This still allows `6. Lighting` and `7. Furniture` to check readiness according to workflow rules while reminding the team graphics are pending.
   - **Report Blocker (Red):** Toggle a blocker and add a short note describing the issue (missing power drop, damaged panel, obstructed aisle, etc.). Blockers immediately flag the booth on the map and appear in the Supervisor **Blockers** counter.

---

### C. Managing Safety & Logistics (`2. Overhead Trusses` & Supervisor Overrides)

Overhead rigging affects the safety of ground crews underneath. ExpoOps9 models this explicitly with two controls:

1. **Rubber-Band Zone Selection (`Zone Select`):**
   - Switch to **Zone Select** in the map toolbar (or hold **Shift** and drag on desktop) when using `2. Overhead Trusses` or `Supervisor (Full Admin)`.
   - Click and drag a rectangle across multiple booths to batch-select a zone.
   - From the floating zone action bar, apply a status across the entire selection at once:
     - **Active Lift / Danger Zone (Red):** Marks booths beneath active scissor lifts or rigging work as unsafe for ground trades.
     - **Truss Completed (Green):** Clears overhead truss work so dependent trades beneath those booths can proceed.
     - **Pending (Amber):** Resets the selected zone's truss status.
   - In **Supervisor (Full Admin)** mode, the zone bar also lets you batch-assign a specific crew to any stage across the selected booths.
2. **Supervisor Truss Access Override:**
   - In the workflow control bar, Full Admin supervisors control the hall-wide **Truss Access** toggle:
     - **Strict Zone Lock:** Ground trades remain locked on booths until `2. Overhead Trusses` is marked completed for that booth.
     - **Open Hall / Work Alongside Trusses** *(shown as **Open Hall (Alongside)** on mobile)*: Allows ground trades to work in booths even while overhead trusses are pending, displaying a clear overhead-clearance warning banner inside the Inspector. Active **Danger Zone** booths always remain red and flagged.

---

### D. Full Admin Mode (PIN-Protected)

Full Admin mode unlocks event management, AI booth detection, manual floor plan editing, and cloud/JSON backups.

1. **Unlock Admin Mode:** Click **Unlock Admin** in the header (or select **Supervisor (Full Admin) · PIN** in the **Active Role** dropdown) and enter the server-configured Admin PIN. Sessions stay unlocked for the current browser tab via a signed session token (click **Lock Admin** at any time to return to Read-Only Demo mode).
2. **Create, Edit & Delete Events and Halls:**
   - Use the **Event Switcher** menu to create a new exhibition event (Name, Venue/Subtitle, and Dates), edit the active event's metadata, or delete an event. Creating a new event initializes its first empty hall automatically.
   - Use the **Hall Switcher** or **All Halls Overview** modal to create, duplicate, rename, or delete halls inside the active event.
3. **Run AI Floor Plan Detection (`Setup & AI`):**
   - Click **Setup & AI** to open the left sidebar.
   - Upload the **Main Floor Plan** image (PNG, JPG, or WEBP). In Live Cloud Sync mode, uploaded images are stored in Supabase Storage and referenced by URL.
   - *(Optional)* Upload a **Reference Example** image showing one full booth perimeter relative to its booth number label to guide scale and accuracy.
   - *(Optional)* Add **Custom Legend / Instructions** explaining booth ID formats, colors, or areas to ignore (such as legends, pillars, or aisle labels).
   - Select the AI **Model** and **Reasoning Depth**, then run detection. Detected booths appear immediately as interactive overlays on the map.
4. **Edit Booth Boundaries Manually (`Edit Floor Plan`):**
   - Toggle **Edit Floor Plan** in the top bar.
   - **Select / Move:** Drag a booth to reposition it, drag its corner/edge handles to resize, edit its booth number label, or delete it (with the **Delete** / **Backspace** key or Inspector button).
   - **Draw Booth:** Click and drag on the canvas to add a missing booth manually.
   - **Auto-Expand Small Boxes:** Expand tiny label-sized boxes outward around their center by a percentage (with **Undo** support).
   - Switch back to **View Mode** when finished.
5. **Import & Export Hall JSON Backups:**
   - **Export Hall JSON:** Downloads a portable `.json` backup containing booth coordinates, statuses, crew assignments, workflow settings, and floor plan data.
   - **Import Hall JSON:** Restores a hall or project backup. When connected to **Live Cloud Sync**, any embedded floor plan image is uploaded to cloud storage automatically before syncing so images stay intact across devices.
   - **Push Local Halls to Cloud:** Uploads halls previously saved in browser `localStorage` into Supabase when transitioning from Local Mode to Live Cloud Sync.

---

## 3. Map Color Legend & Controls Reference

The compact **Map Color Legend** strip stays visible directly inside the map toolbar right above the floor plan canvas and wraps cleanly on mobile screens.

### Booth Color Legend — Trade Worker Roles

| Color | Swatch Style | Label | Meaning |
| :--- | :--- | :--- | :--- |
| **Grey** | Solid dot | **Locked** | Prerequisite stage is not complete yet (for example, `1. Hall Measurement` is still pending, or the previous trade has not finished). |
| **Amber / Yellow** | Solid dot | **Ready** | Prerequisites are satisfied; booth is open and waiting for a crew to claim and begin work. |
| **Blue** | Solid dot | **Claimed / Active** | A crew has claimed this booth for your selected trade stage and work is currently in progress. |
| **Green** | Solid dot | **Completed** | Your selected trade stage is finished on this booth. |
| **Green** | Dashed border | **Graphics Pending** *(shown beside Completed)* | Booth construction is physically built, awaiting final graphics installation. |
| **Red** | Solid dot | **Blocked / Danger** | Either a **Blocker** has been reported with a note, or the booth is flagged as an **Active Lift / Danger Zone**. |

### Booth Color Legend — Supervisor Roles (Demo & Full Admin)

| Color | Swatch Style | Label | Meaning |
| :--- | :--- | :--- | :--- |
| **Amber / Yellow** | Solid dot | **Not Started** | Hall is measured and the booth is ready, with no stages started or claimed yet. |
| **Blue** | Solid dot | **In Progress** | One or more stages are claimed by an active crew or partially completed. |
| **Green** | Dashed border | **Graphics Pending** | `5. Construction` is marked built with graphics still pending. |
| **Green** | Solid dot | **Completed** | All build stages (`1. Hall Measurement` through `7. Furniture`) are completed. |
| **Red** | Solid dot | **Blocked / Danger** | Booth has an active **Blocker** report or an **Active Lift / Danger Zone** lock. |

*(Note: When `1. Hall Measurement` is still pending for the entire hall, booths display in muted **Grey** until the hall measurement master switch is marked **Completed**.)*

### Standard Build Stage Sequence

1. **1. Hall Measurement** — Master hall-level switch. Must be **Completed** to unlock booth work across the hall.
2. **2. Overhead Trusses** — Zone rigging and lift safety clearance.
3. **3. Electrical** — Power drops and cabling.
4. **4. Carpeting** — Floor covering installation.
5. **5. Construction** — Booth walls, structure, and graphics (`Built – Graphics Pending` or `Completed`).
6. **6. Lighting** — Booth illumination and fixtures.
7. **7. Furniture** — Tables, chairs, displays, and final handover.

### Pan, Zoom & Mobile Controls

| Control / Gesture | How to Use It |
| :--- | :--- |
| **Pan Map** | Click and drag (desktop) or drag with one finger (touch) anywhere on the floor plan while in **Inspect** mode. |
| **Zoom In / Out** | Use the **mouse wheel / trackpad pinch** on desktop, or the **- / +** zoom buttons in the map toolbar. |
| **Reset View (`Fit`)** | Click **Fit** in the map toolbar to center and fit the entire floor plan inside the viewport. |
| **Actual Size (`100%`)** | Click the percentage readout (e.g., `100%`) in the map toolbar to inspect the floor plan at native 1:1 pixel scale. |
| **Overlay Toggle** | Click **Overlay Visible / Hidden** to temporarily hide booth boxes and inspect the raw underlying CAD/floor plan image. |
| **Find Booth...** | Search by booth number in the map toolbar to jump directly to and select a booth. |
| **Zone Select Shortcut** | Click **Zone Select** (or hold **Shift + drag** on desktop) to batch-select booths in `2. Overhead Trusses` or `Supervisor (Full Admin)` mode. |
| **Mobile Controls Drawer (`< 768px`)** | Tap **Controls** in the header to expand Role, Crew, Hall Measurement, Truss Access, and Admin actions in a scrollable panel; tap again to collapse for maximum map space. |
| **Inspector Slide-Over / Bottom Sheet (`< 1024px`)** | Hidden by default on phones, tablets, and narrow split-screen windows. Tap any booth or press **Show Inspector** to open it over the map; tap **Hide Inspector** or the close button to return to the full-width map. |
| **Delete Booth (`Edit Floor Plan`)** | Select a booth in **Edit Floor Plan** mode and press **Delete** / **Backspace** (or use the Inspector delete button). |
