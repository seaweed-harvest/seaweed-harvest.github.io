import { authClient, currentProfile, currentSession, setupAccountControls } from "./auth_client.js?v=25";
import { populateAppSidebar, setupAppNavigation } from "./app_navigation.js?v=20261015b";
import { formatWeightPerLine } from "./reef_nursery_site_capture_math.js?v=1";
import { reefSiteDisplayLabel } from "./reef_mkwiro_raft_labels.js?v=3";
import { createSampleStagePhotoController } from "./reef_sample_rope_stage_photos.js?v=1";
import { connectionErrorMessage, isConnectionError, readWithDeadline } from "./connection_status.js";
import { loadGrowthRecords, saveGrowthCsv } from "./reef_nursery_growth_export.js?v=1";

const PHOTO_BUCKET = "reef-seaweed-record-photos";
const MAX_SOURCE_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_STORED_PHOTO_BYTES = 1024 * 1024;
const MAX_PHOTO_DIMENSION = 1600;
const LAST_PEOPLE_KEY = "reef-site-capture-last-people-v1";
const SAMPLE_ROPE_NUMBERS = Object.freeze([1, 2, 5, 6, 9, 10]);

const CONDITION_ROWS = Object.freeze([
  ["healthy_colour", "Healthy colour"],
  ["uniform_growth", "Uniform growth"],
  ["strong_attachment", "Strong attachment to rope"],
  ["good_branching", "Good branching"],
  ["suitable_transplanting", "Suitable for transplanting"]
]);

const HEALTH_OBSERVATIONS = Object.freeze([
  ["bleaching", "Bleaching"],
  ["ice_ice", "Ice-Ice disease"],
  ["grazing", "Grazing damage"],
  ["broken_thalli", "Broken thalli"],
  ["biofouling", "Biofouling"],
  ["sediment", "Sediment build-up"],
  ["pest", "Pest damage"],
  ["other", "Other"]
]);

const els = {};
let startupInFlight = false;
const state = {
  context: null,
  sites: [],
  submissionId: createUuid(),
  selectedPhoto: null,
  photoObjectUrl: null,
  sampleRegisterSiteCode: null,
  sampleRegisterDirty: false,
  sampleRegisterLoading: false,
  sampleSavedRows: new Map(),
  sampleStageEdits: new Set(),
  sampleSavedValues: new Map(),
  stagePhotos: null,
  historyRows: [],
  currentLocation: "",
  saving: false
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  void init();
}

async function init() {
  const form = document.getElementById("reefSeaweedForm");
  if (!form || form.dataset.siteCaptureProduction === "true" || startupInFlight) return;
  startupInFlight = true;
  const accessStatus = document.getElementById("reefAccessStatus");
  const startupStatus = document.getElementById("reefSiteCaptureStatus");
  const retry = document.getElementById("reefRetryConnection");
  if (accessStatus) accessStatus.textContent = "Opening form…";
  if (startupStatus) {
    startupStatus.textContent = "Connecting to the online service…";
    startupStatus.dataset.status = "";
  }
  if (retry) {
    retry.hidden = true;
    retry.disabled = true;
    retry.onclick = () => init();
  }

  try {
    const context = await readWithDeadline((signal) => rpc("ag_reef_site_capture_workspace_context", {}, signal));
    if (!context?.allowed) {
      if (accessStatus) accessStatus.textContent = "Access unavailable";
      const gate = document.getElementById("reefAccessGate");
      if (gate) {
        gate.hidden = false;
        gate.textContent = context?.reason || "Reef Nursery access is not available.";
      }
      form.hidden = true;
      document.body.removeAttribute("data-auth-pending");
      return;
    }
    state.context = context;
    state.sites = Array.isArray(context.sites) ? context.sites : [];
    state.canEditSiteGps = context.can_edit_site_gps === true;
    await configureStandaloneShell();
    renderForm(form);
    cacheElements();
    els.reefStartSiteTrial.hidden = state.context?.access_mode !== "authenticated";
    bindEvents();
    bindGrowthDownload();
    initializeNewCapture({ preservePeople: true, useStoredPeople: true });

    document.body.removeAttribute("data-auth-pending");
  } catch (error) {
    document.body.removeAttribute("data-auth-pending");
    if (accessStatus) accessStatus.textContent = isConnectionError(error) ? "Connection unavailable" : "Form could not open";
    const status = document.getElementById("reefSiteCaptureStatus") || document.getElementById("reefSeaweedStatus");
    if (status) {
      status.textContent = connectionErrorMessage(error, "Seaweed Data Collection could not be opened.");
      status.dataset.status = "error";
    }
    if (retry && form.dataset.siteCaptureProduction !== "true") {
      retry.hidden = false;
      retry.disabled = false;
    }
  } finally {
    startupInFlight = false;
  }
}

function bindGrowthDownload() {
  const button = document.getElementById("reefDownloadGrowthCsv");
  const status = document.getElementById("reefGrowthExportStatus");
  if (!button || !status || state.context?.access_mode !== "authenticated") return;
  button.hidden = false;
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "Preparing all saved growth trials…";
    try {
      const context = await readWithDeadline(signal => rpc("ag_reef_site_capture_workspace_context", {}, signal));
      const records = await loadGrowthRecords(context, (name,args) =>
        readWithDeadline(signal => rpc(name,args,signal)));
      if (!records.length) {
        status.textContent = "No saved growth-trial records found.";
        return;
      }
      saveGrowthCsv(records);
      status.textContent = "Download requested: " + records.length + " rope cycles. Saved records only.";
    } catch (error) {
      status.textContent = connectionErrorMessage(error, "Complete dataset unavailable. No partial CSV was downloaded.");
    } finally {
      button.disabled = false;
    }
  });
}

async function configureStandaloneShell() {
  const header = document.querySelector(".app-header");
  const sidebar = document.getElementById("reefNurserySidebar");
  const status = document.getElementById("reefAccessStatus");
  const signIn = document.getElementById("reefSignInAction");
  const authenticated = state.context?.access_mode === "authenticated";
  const session = authenticated ? await readWithDeadline(() => currentSession()) : null;
  const profile = session?.user ? await readWithDeadline(() => currentProfile(true)) : null;
  populateAppSidebar(sidebar, {
    profile,
    dashboardHref: authenticated ? "./home.html" : "./login.html?return=reef_nursery_seaweed_data.html",
    currentFile: "reef_nursery_seaweed_data.html"
  });
  setupAppNavigation({ header, sidebar, profile, dashboardHref: "./home.html" });
  if (authenticated && profile) {
    setupAccountControls(profile, {
      returnPage: "reef_nursery_seaweed_data.html",
      container: header?.querySelector(".header-actions")
    });
  } else {
    sidebar.hidden = true;
    sidebar.closest(".admin-layout")?.classList.add("admin-sidebar-unpinned");
    const nav = header?.querySelector(".app-nav");
    if (nav) nav.hidden = true;
    document.querySelectorAll(".admin-sidebar-reveal, .mobile-menu-toggle").forEach((control) => { control.hidden = true; });
  }
  if (signIn) signIn.hidden = authenticated;
  if (status) status.textContent = authenticated
    ? `Signed in as ${state.context.profile_name || profile?.full_name || "COSME Reef user"}`
    : "Public entry — no login required";
}

function renderForm(form) {
  form.dataset.siteCaptureProduction = "true";
  form.innerHTML = `
    <fieldset>
      <legend>Seaweed Data Collection</legend>
      <div class="reef-record-meta" aria-label="Record number">
        <span>Record number</span>
        <strong id="reefSiteCaptureRecordNumber">New record</strong>
        <span class="status-pill reef-record-state">Unsaved</span>
      </div>

      <div class="reef-two-column-grid">
        <label>Select Location
          <select id="reefSiteCaptureLocation" required>
            <option value="">Select location</option>
            <option value="mkwiro">Mkwiro</option>
            <option value="tumbe">Tumbe</option>
          </select>
        </label>
        <label>Select Site
          <select id="reefSiteCaptureSite" required disabled>
            <option value="">Select location first</option>
          </select>
        </label>
      </div>

      <section id="reefSiteCaptureWorkspace" class="reef-seaweed-preview-measurements" hidden>
        <div class="reef-panel-heading">
          <div>
            <p class="eyebrow">Selected site</p>
            <h3 id="reefSiteCaptureSiteHeading">Site</h3>
          </div>
        </div>

        <details id="reefSiteGps" class="reef-site-gps" hidden>
          <summary id="reefSiteGpsSummary">GPS · Not recorded</summary>
          <div class="reef-site-gps-content">
            <a id="reefSiteGpsMap" href="#" target="_blank" rel="noopener noreferrer" hidden>Open in Google Maps</a>
            <div id="reefSiteGpsEditor" hidden>
              <div class="reef-two-column-grid">
                <label>Latitude
                  <input id="reefSiteGpsLat" type="number" inputmode="decimal" step="any" min="-90" max="90" placeholder="-4.0000000">
                </label>
                <label>Longitude
                  <input id="reefSiteGpsLon" type="number" inputmode="decimal" step="any" min="-180" max="180" placeholder="39.0000000">
                </label>
              </div>
              <button id="reefSiteGpsSave" type="button" class="secondary-action">Save GPS</button>
              <span id="reefSiteGpsStatus" class="reef-site-gps-status" aria-live="polite"></span>
            </div>
          </div>
        </details>

        <nav id="reefSiteModeTabs" class="reef-site-mode-tabs standard-tabs" role="tablist" aria-label="Selected site data view">
          <button id="reefSampleRopeTab" class="standard-tab" type="button" role="tab" aria-selected="true">Sample Rope Register</button>
          <button id="reefSiteCaptureTab" class="standard-tab" type="button" role="tab" aria-selected="false">Site Capture</button>
        </nav>

        <section id="reefSiteCapturePanel" role="tabpanel" aria-labelledby="reefSiteCaptureTab" hidden>
          <div class="reef-two-column-grid">
            <label>Date
              <input id="reefSiteCaptureDate" type="date" required>
            </label>
            <label>Time
              <input id="reefSiteCaptureTime" type="time" required>
            </label>
          </div>
          <label>Recorder
            <input id="reefSiteCaptureRecorder" type="text" maxlength="160" autocomplete="name" required>
          </label>
          <div class="reef-two-column-grid">
            <label>Monitoring Team
              <select id="reefSiteCaptureTeam" required>
                <option value="">Select monitoring team</option>
                <option value="reefolution">Reefolution</option>
                <option value="pik">PIK</option>
                <option value="community">Community</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label id="reefSiteCaptureOtherTeamField" hidden>Other monitoring team
              <input id="reefSiteCaptureOtherTeam" type="text" maxlength="160" placeholder="Enter team or organisation">
            </label>
          </div>
          <div class="reef-form-grid">
            <label>Species
              <select id="reefSiteCaptureSpecies" required>
                <option value="">Select species</option>
                <option value="spinosum">Spinosum</option>
                <option value="cottonii">Cottonii</option>
              </select>
            </label>
            <label>Number of lines
              <input id="reefSiteCaptureLines" type="number" min="1" max="10000" step="1" inputmode="numeric" required>
            </label>
          </div>

          <div class="reef-seaweed-weight-group">
            <label>Seed total weight
              <input id="reefSiteCaptureSeedWeight" type="number" min="0" max="100000" step="0.001" inputmode="decimal">
            </label>
            <label>Unit
              <select id="reefSiteCaptureSeedUnit">
                <option value="kg">kg</option>
                <option value="g">g</option>
              </select>
            </label>
            <div>
              <span class="standard-field-label">Seed weight per line</span>
              <div id="reefSiteCaptureSeedPerLine" class="reef-per-line">—</div>
            </div>
          </div>

          <div class="reef-seaweed-weight-group">
            <label>Harvest total weight
              <input id="reefSiteCaptureHarvestWeight" type="number" min="0" max="100000" step="0.001" inputmode="decimal">
            </label>
            <label>Unit
              <select id="reefSiteCaptureHarvestUnit">
                <option value="kg">kg</option>
                <option value="g">g</option>
              </select>
            </label>
            <div>
              <span class="standard-field-label">Harvest weight per line</span>
              <div id="reefSiteCaptureHarvestPerLine" class="reef-per-line">—</div>
            </div>
          </div>
        </section>

        <section id="reefSampleRopePanel" class="reef-sample-rope-panel" role="tabpanel" aria-labelledby="reefSampleRopeTab">
          <div class="reef-sample-rope-toolbar">
            <div>
              <h4>Sample Rope Register</h4>
              <p id="reefSampleRopeSiteLabel" class="reef-help"></p>
            </div>
            <div class="reef-sample-rope-save-wrap">
              <button id="reefSampleRopeSave" type="button">Save</button>
              <button id="reefStartSiteTrial" class="secondary-action" type="button" hidden>Start New Trial — Whole Site</button>
              <span id="reefSampleRopeStatus" class="reef-help" aria-live="polite"></span>
            </div>
          </div>
          <div class="reef-sample-rope-table-wrap">
            <table class="reef-sample-rope-table">
              <thead>
                <tr><th colspan="8" class="reef-sample-visit-header">
                  <div class="reef-sample-visit-fields">
                    <label>Recorder <input id="reefSampleVisitRecorder" type="text" maxlength="160" autocomplete="name" required></label>
                    <label>Monitoring Team
                      <select id="reefSampleVisitTeam" required>
                        <option value="">Select team</option><option value="reefolution">Reefolution</option>
                        <option value="pik">PIK</option><option value="community">Community</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label id="reefSampleVisitOtherTeamField" hidden>Other team
                      <input id="reefSampleVisitOtherTeam" type="text" maxlength="160">
                    </label>
                  </div>
                  <small class="reef-help">R+S = Rope + Seaweed weight. Seed count = attached seeded positions on the rope; leave blank if not counted. Each stage has its own date; unchanged weeks keep their previous details.</small>
                </th></tr>
                <tr>
                  <th>Sample Rope</th>
                  <th>Species</th>
                  <th>Rope Weight (kg)</th>
                  ${sampleStageHeaderMarkup("initial", "Initial Weight (kg)")}
                  ${sampleStageHeaderMarkup("week_2", "Wk2 (kg)")}
                  ${sampleStageHeaderMarkup("week_4", "Wk4 (kg)")}
                  ${sampleStageHeaderMarkup("week_6", "Wk6 (kg)")}
                  <th></th>
                </tr>
              </thead>
              <tbody>${SAMPLE_ROPE_NUMBERS.map(sampleRopeRowMarkup).join("")}</tbody>
              <tfoot><tr class="reef-sample-photo-footer">
                <th colspan="3">Stage photos <small>Save to upload</small></th>
                ${["initial","week_2","week_4","week_6"].map(stagePhotoFooterMarkup).join("")}
                <td></td>
              </tr></tfoot>
            </table>
          </div>
          <details id="reefSampleHistoryPanel" class="reef-sample-history" hidden>
            <summary>Previous trials — review or correct saved measurements</summary>
            <p class="reef-help">Previous cycles are retained separately. Editing a past measurement will not change the current trial.</p>
            <label>Previous sample rope cycle
              <select id="reefSampleHistoryCycle" aria-label="Choose a previous sample rope cycle">
                <option value="">Choose a previous trial</option>
              </select>
            </label>
            <div id="reefSampleHistoryFields" class="reef-sample-history-fields" hidden>
              <label>Species
                <select data-history-field="species"><option value="">Select</option><option value="spinosum">Spinosum</option><option value="cottonii">Cottonii</option></select>
              </label>
              <label>Initial date <input data-history-field="date_seeded" type="date"></label>
              <label>Rope weight (kg) <input data-history-field="rope_weight_kg" type="number" min="0" max="100000" step="0.001"></label>
              <label>Initial weight (kg) <input data-history-field="initial_weight_kg" type="number" min="0" max="100000" step="0.001"></label>
              <label>Week 2 date <input data-history-field="week_2_date" type="date"></label>
              <label>Week 2 weight (kg) <input data-history-field="week_2_kg" type="number" min="0" max="100000" step="0.001"></label>
              <label>Week 4 date <input data-history-field="week_4_date" type="date"></label>
              <label>Week 4 weight (kg) <input data-history-field="week_4_kg" type="number" min="0" max="100000" step="0.001"></label>
              <label>Week 6 date <input data-history-field="week_6_date" type="date"></label>
              <label>Week 6 weight (kg) <input data-history-field="week_6_kg" type="number" min="0" max="100000" step="0.001"></label>
              <p id="reefSampleHistorySeedCounts" class="reef-sample-history-seeds reef-help"></p>
              <label class="reef-sample-history-note">Correction note (optional)
                <input id="reefSampleHistoryReason" type="text" maxlength="240" placeholder="Why was this corrected?">
              </label>
              <div class="reef-sample-history-actions">
                <button id="reefSaveHistoryCorrection" class="secondary-action" type="button">Save correction to previous trial</button>
              </div>
            </div>
            <p id="reefSampleHistoryStatus" class="reef-help" role="status" aria-live="polite"></p>
          </details>
        </section>

        <div id="reefSiteCaptureDetails" hidden>
        <details id="reefSiteCaptureHealthEnvironment" class="reef-health-environment">
          <summary>Seaweed Health and Environment Observations</summary>
          <div class="reef-health-environment-body">
            <section class="reef-health-block">
              <h4>Seaweed condition</h4>
              <div class="reef-condition-matrix" role="table" aria-label="Seaweed condition assessment">
                <div class="reef-condition-header" role="row">
                  <div role="columnheader">Indicator</div>
                  <div role="columnheader">Excellent</div>
                  <div role="columnheader">Good</div>
                  <div role="columnheader">Fair</div>
                  <div role="columnheader">Poor</div>
                  <div role="columnheader">Remarks</div>
                </div>
                ${CONDITION_ROWS.map(conditionRowMarkup).join("")}
              </div>
            </section>

            <section class="reef-health-block">
              <h4>Health observations</h4>
              <div class="reef-health-observation-box" role="group" aria-label="Seaweed health observations">
                ${HEALTH_OBSERVATIONS.map(healthObservationMarkup).join("")}
              </div>
            </section>

            <section class="reef-health-block">
              <h4>Environment</h4>
              <div class="reef-observation-rows">
                <label class="reef-observation-row">
                  <span>Water temperature (°C)</span>
                  <input id="reefEnvironmentWaterTemperature" type="number" step="0.1" inputmode="decimal">
                </label>
                <label class="reef-observation-row">
                  <span>Water clarity</span>
                  <select id="reefEnvironmentWaterClarity">
                    <option value="">—</option><option value="clear">Clear</option><option value="moderate">Moderate</option><option value="poor">Poor</option>
                  </select>
                </label>
                <label class="reef-observation-row">
                  <span>Tide</span>
                  <select id="reefEnvironmentTide">
                    <option value="">—</option><option value="low">Low</option><option value="rising">Rising</option><option value="high">High</option><option value="falling">Falling</option>
                  </select>
                </label>
                <label class="reef-observation-row">
                  <span>Weather</span>
                  <select id="reefEnvironmentWeather">
                    <option value="">—</option><option value="clear">Clear</option><option value="cloudy">Cloudy</option><option value="rain">Rain</option><option value="windy">Windy</option>
                  </select>
                </label>
                <label class="reef-observation-row">
                  <span>Current strength</span>
                  <select id="reefEnvironmentCurrentStrength">
                    <option value="">—</option><option value="low">Low</option><option value="moderate">Moderate</option><option value="strong">Strong</option>
                  </select>
                </label>
              </div>
            </section>
          </div>
        </details>

        <label class="reef-seaweed-general-notes">General notes
          <textarea id="reefSiteCaptureGeneralNotes" rows="3" maxlength="3000"></textarea>
        </label>

        <fieldset class="reef-inspection-subgroup reef-seaweed-photo-fieldset">
          <legend>Photo</legend>
          <div class="reef-seaweed-photo-actions">
            <button id="reefSiteCaptureTakePhoto" class="secondary-action" type="button">Take photo</button>
            <button id="reefSiteCaptureChoosePhoto" class="secondary-action" type="button">Choose photo</button>
          </div>
          <input id="reefSiteCaptureCameraInput" class="reef-hidden-file" type="file" accept="image/*" capture="environment">
          <input id="reefSiteCaptureGalleryInput" class="reef-hidden-file" type="file" accept="image/*">
          <p id="reefSiteCapturePhotoStatus" class="reef-photo-status">No photo selected.</p>
          <div id="reefSiteCapturePhotoPreview" class="reef-seaweed-photo-preview" hidden>
            <img id="reefSiteCapturePhotoImage" alt="Seaweed record photo preview">
            <div>
              <strong id="reefSiteCapturePhotoName"></strong>
              <span id="reefSiteCapturePhotoMeta"></span>
            </div>
          </div>
        </fieldset>
        </div>
      </section>
    </fieldset>

    <div id="reefSiteCaptureActions" class="button-row reef-seaweed-actions standard-form-actions" hidden>
      <button id="submitReefSiteCapture" type="submit">Submit Record</button>
      <button id="clearReefSiteCapture" type="button">Clear</button>
      <p id="reefSiteCaptureStatus" class="admin-status reef-status" aria-live="polite"></p>
    </div>
  `;

  if (!document.getElementById("reefSiteCaptureProductionStyle")) {
    const style = document.createElement("style");
    style.id = "reefSiteCaptureProductionStyle";
    style.textContent = productionStyles();
    document.head.appendChild(style);
  }
}

function cacheElements() {
  [
    "reefSeaweedForm", "reefSiteCaptureRecordNumber", "reefSiteCaptureDate", "reefSiteCaptureTime",
    "reefSiteCaptureRecorder", "reefSiteCaptureTeam", "reefSiteCaptureOtherTeamField", "reefSiteCaptureOtherTeam",
    "reefSiteCaptureLocation", "reefSiteCaptureSite", "reefSiteCaptureWorkspace", "reefSiteCaptureSiteHeading",
    "reefSiteGps", "reefSiteGpsSummary", "reefSiteGpsMap", "reefSiteGpsEditor", "reefSiteGpsLat", "reefSiteGpsLon", "reefSiteGpsSave", "reefSiteGpsStatus",
    "reefSiteCaptureTab", "reefSampleRopeTab", "reefSiteCapturePanel", "reefSampleRopePanel",
    "reefSiteCaptureDetails", "reefSiteCaptureActions",
    "reefSampleVisitRecorder", "reefSampleVisitTeam", "reefSampleVisitOtherTeamField", "reefSampleVisitOtherTeam",
    "reefSiteCaptureSpecies", "reefSiteCaptureLines", "reefSiteCaptureSeedWeight", "reefSiteCaptureSeedUnit",
    "reefSiteCaptureSeedPerLine", "reefSiteCaptureHarvestWeight", "reefSiteCaptureHarvestUnit", "reefSiteCaptureHarvestPerLine",
    "reefSampleRopeSave", "reefSampleRopeStatus", "reefSampleRopeSiteLabel", "reefStartSiteTrial",
    "reefSampleHistoryPanel", "reefSampleHistoryCycle", "reefSampleHistoryFields", "reefSampleHistorySeedCounts", "reefSampleHistoryReason",
    "reefSampleHistoryStatus", "reefSaveHistoryCorrection",
    "reefSiteCaptureHealthEnvironment", "reefEnvironmentWaterTemperature", "reefEnvironmentWaterClarity",
    "reefEnvironmentTide", "reefEnvironmentWeather", "reefEnvironmentCurrentStrength", "reefSiteCaptureGeneralNotes",
    "reefSiteCaptureTakePhoto", "reefSiteCaptureChoosePhoto", "reefSiteCaptureCameraInput", "reefSiteCaptureGalleryInput",
    "reefSiteCapturePhotoStatus", "reefSiteCapturePhotoPreview", "reefSiteCapturePhotoImage", "reefSiteCapturePhotoName",
    "reefSiteCapturePhotoMeta", "submitReefSiteCapture", "clearReefSiteCapture", "reefSiteCaptureStatus",
    "reefTrainingWorkspace"
  ].forEach((id) => { els[id] = document.getElementById(id); });
}

function bindEvents() {
  els.reefSiteCaptureTeam.addEventListener("change", syncOtherTeam);
  els.reefSampleVisitTeam.addEventListener("change", syncVisitOtherTeam);
  els.reefSiteCaptureLocation.addEventListener("change", () => void handleLocationChange());
  els.reefSiteCaptureSite.addEventListener("change", () => void handleSiteChange());
  els.reefSiteGpsSave.addEventListener("click", () => void saveSiteGps());
  els.reefSiteCaptureTab.addEventListener("click", () => setSiteMode("capture"));
  els.reefSampleRopeTab.addEventListener("click", () => setSiteMode("sample"));

  [
    els.reefSiteCaptureLines,
    els.reefSiteCaptureSeedWeight,
    els.reefSiteCaptureSeedUnit,
    els.reefSiteCaptureHarvestWeight,
    els.reefSiteCaptureHarvestUnit
  ].forEach((control) => {
    control.addEventListener("input", syncWeights);
    control.addEventListener("change", syncWeights);
  });

  els.reefSampleRopePanel.addEventListener("input", markSampleRegisterDirty);
  els.reefSampleRopePanel.addEventListener("change", markSampleRegisterDirty);
  els.reefSampleRopePanel.addEventListener("click", handleSampleRopeClick);
  els.reefSampleRopeSave.addEventListener("click", () => void saveSampleRopeRegister());
  els.reefStartSiteTrial.addEventListener("click", () => void startNewSiteTrial());
  els.reefSampleHistoryCycle.addEventListener("change", showSelectedHistoryCycle);
  els.reefSaveHistoryCorrection.addEventListener("click", () => void saveHistoricalCorrection());
  state.stagePhotos = createSampleStagePhotoController({
    authClient, root:els.reefSampleRopePanel, preparePhoto,
    onChange:(count,error) => setSampleStatus(error || (count ? `${count} photo(s) queued. Save to upload.` : "Saved data loaded."), error ? "error" : "")
  });

  els.reefSiteCaptureTakePhoto.addEventListener("click", () => {
    els.reefSiteCaptureCameraInput.value = "";
    els.reefSiteCaptureCameraInput.click();
  });
  els.reefSiteCaptureChoosePhoto.addEventListener("click", () => {
    els.reefSiteCaptureGalleryInput.value = "";
    els.reefSiteCaptureGalleryInput.click();
  });
  els.reefSiteCaptureCameraInput.addEventListener("change", () => selectPhoto(els.reefSiteCaptureCameraInput.files?.[0]));
  els.reefSiteCaptureGalleryInput.addEventListener("change", () => selectPhoto(els.reefSiteCaptureGalleryInput.files?.[0]));

  els.reefSeaweedForm.addEventListener("submit", submitSiteCapture);
  els.clearReefSiteCapture.addEventListener("click", () => void clearCapture());
  window.addEventListener("beforeunload", (event) => {
    if (!state.sampleRegisterDirty && !state.stagePhotos?.count()) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

async function handleLocationChange() {
  const requestedLocation = els.reefSiteCaptureLocation.value;
  if (!await saveDirtyRegisterBeforeLeaving()) {
    els.reefSiteCaptureLocation.value = state.currentLocation;
    return;
  }

  state.currentLocation = requestedLocation;
  populateSites(requestedLocation);
  clearSelectedSiteWorkspace();
}

async function handleSiteChange() {
  const requestedSite = els.reefSiteCaptureSite.value;
  if (!await saveDirtyRegisterBeforeLeaving()) {
    els.reefSiteCaptureSite.value = state.sampleRegisterSiteCode || "";
    return;
  }

  if (!requestedSite) {
    clearSelectedSiteWorkspace();
    return;
  }

  const selected = siteByCode(requestedSite);
  if (!selected) {
    clearSelectedSiteWorkspace();
    return setStatus("Selected site is unavailable.", "error");
  }

  setSiteMode("sample");
  els.reefSiteCaptureWorkspace.hidden = false;
  els.reefSiteCaptureSiteHeading.textContent = siteLabel(selected);
  showSiteGps(selected);
  els.reefSampleRopeSiteLabel.textContent = `Selected site: ${siteLabel(selected)}`;
  clearSiteCaptureMeasurements();
  clearHealthEnvironment();
  clearPhoto();
  try {
    await loadSampleRopeRegister(requestedSite);
  } catch (error) {
    setStatus(error.message || "Sample Rope Register could not be loaded for this site.", "error");
  }
}

function coordinatesForSite(site) {
  if (site?.gps_latitude == null || site?.gps_longitude == null) return null;
  const latitude = Number(site.gps_latitude);
  const longitude = Number(site.gps_longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

function showSiteGps(site) {
  const gps = coordinatesForSite(site);
  els.reefSiteGps.hidden = false;
  els.reefSiteGpsSummary.textContent = gps
    ? `GPS · ${gps.latitude.toFixed(7)}, ${gps.longitude.toFixed(7)}`
    : "GPS · Not recorded";
  els.reefSiteGpsLat.value = gps ? String(gps.latitude) : "";
  els.reefSiteGpsLon.value = gps ? String(gps.longitude) : "";
  els.reefSiteGpsEditor.hidden = !state.canEditSiteGps;
  els.reefSiteGpsMap.hidden = !gps;
  if (gps) {
    els.reefSiteGpsMap.href = `https://www.google.com/maps?q=${encodeURIComponent(`${gps.latitude},${gps.longitude}`)}`;
  } else {
    els.reefSiteGpsMap.removeAttribute("href");
  }
  els.reefSiteGps.open = !gps && state.canEditSiteGps;
  els.reefSiteGpsStatus.textContent = "";
}

async function saveSiteGps() {
  if (!state.canEditSiteGps) return;
  const siteCode = els.reefSiteCaptureSite.value;
  const site = siteByCode(siteCode);
  if (!site) return;
  const latText = els.reefSiteGpsLat.value.trim();
  const lonText = els.reefSiteGpsLon.value.trim();
  const latitude = Number(latText);
  const longitude = Number(lonText);
  if (!latText || !lonText || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    els.reefSiteGpsStatus.textContent = "Enter valid latitude and longitude.";
    return;
  }
  els.reefSiteGpsSave.disabled = true;
  els.reefSiteGpsStatus.textContent = "Saving…";
  try {
    const saved = await rpc("ag_reef_site_gps_save", {
      p_site_code: siteCode, p_latitude: latitude, p_longitude: longitude
    });
    Object.assign(site, saved);
    if (els.reefSiteCaptureSite.value === siteCode) {
      showSiteGps(site);
      els.reefSiteGpsStatus.textContent = "GPS saved.";
    }
  } catch (error) {
    els.reefSiteGpsStatus.textContent = error.message || "GPS could not be saved.";
  } finally {
    els.reefSiteGpsSave.disabled = false;
  }
}

async function saveDirtyRegisterBeforeLeaving() {
  if ((!state.sampleRegisterDirty && !state.stagePhotos?.count()) || !state.sampleRegisterSiteCode) return true;
  try {
    await saveSampleRopeRegister({ siteCode: state.sampleRegisterSiteCode, silent: true });
    return true;
  } catch (error) {
    setSampleStatus(error.message || "Sample Rope changes could not be saved.", "error");
    setStatus("Sample Rope changes were not saved. The site was not changed.", "error");
    return false;
  }
}

function populateSites(location) {
  const sites = state.sites.filter((item) => item.location === location);
  els.reefSiteCaptureSite.innerHTML = sites.length
    ? `<option value="">Select site</option>${sites.map((item) => `<option value="${escapeHtml(item.site_code)}">${escapeHtml(siteLabel(item))}</option>`).join("")}`
    : '<option value="">Select location first</option>';
  els.reefSiteCaptureSite.disabled = !sites.length;
}

function clearSelectedSiteWorkspace() {
  els.reefSiteCaptureWorkspace.hidden = true;
  els.reefSiteCaptureSiteHeading.textContent = "Site";
  els.reefSiteGps.hidden = true;
  els.reefSampleRopeSiteLabel.textContent = "";
  applySampleRegister({ rows: [] });
  state.sampleRegisterSiteCode = null;
  state.sampleRegisterDirty = false;
  setSampleStatus("");
  setSiteMode("sample");
}

function setSiteMode(mode) {
  const sample = mode === "sample";
  els.reefSiteCaptureTab.setAttribute("aria-selected", String(!sample));
  els.reefSampleRopeTab.setAttribute("aria-selected", String(sample));
  els.reefSiteCapturePanel.hidden = sample;
  els.reefSampleRopePanel.hidden = !sample;
  els.reefSiteCaptureDetails.hidden = sample;
  els.reefSiteCaptureActions.hidden = sample;
}

async function loadSampleRopeRegister(siteCode) {
  state.sampleRegisterLoading = true;
  setSampleControlsDisabled(true);
  setSampleStatus("Loading…");
  try {
    const [register, counts] = await Promise.all([
      rpc("ag_reef_sample_rope_register", { p_site_code: siteCode }),
      rpc("ag_reef_sample_rope_seed_counts", { p_site_code: siteCode })
    ]);
    if (els.reefSiteCaptureSite.value !== siteCode) return;
    applySampleRegister(mergeSampleSeedCounts(register, counts));
    state.sampleRegisterSiteCode = siteCode;
    state.sampleRegisterDirty = false;
    setSampleStatus("Saved data loaded.");
    await loadCycleHistory(siteCode);
  } catch (error) {
    state.sampleRegisterSiteCode = null;
    state.sampleRegisterDirty = false;
    applySampleRegister({ rows: [] });
    clearCycleHistory();
    setSampleStatus(error.message || "Sample Rope Register could not be loaded.", "error");
    throw error;
  } finally {
    state.sampleRegisterLoading = false;
    setSampleControlsDisabled(false);
  }
}

async function saveSampleRopeRegister({ siteCode = null, silent = false } = {}) {
  const targetSite = siteCode || els.reefSiteCaptureSite.value;
  if (!targetSite) throw new Error("Select a site before saving the Sample Rope Register.");
  if (state.sampleRegisterLoading) throw new Error("Wait for the Sample Rope Register to finish loading.");

  const rows = collectSampleRopeRows();
  let seedChanges;
  try {
    seedChanges = collectSampleSeedChanges();
  } catch (error) {
    setSampleStatus(error.message || "Enter valid seed counts.", "error");
    throw error;
  }
  const visit = validatedSampleVisit(rows);
  if (!visit) throw new Error("Complete the Sample Rope recording date, recorder and monitoring team.");
  const uploadDates = Object.fromEntries(SAMPLE_STAGES.map(stage => [stage, visit.stage_dates[stage]?.date]));
  if (!silent) setSampleStatus("Saving…");
  els.reefSampleRopeSave.disabled = true;
  try {
    const register = await rpc("ag_reef_sample_rope_register_save_visit", {
      p_site_code: targetSite,
      p_rows: rows,
      p_visit: visit
    });
    if (seedChanges.length) {
      const cycles = new Map((register.rows || []).map(row => [Number(row.rope_number), row.cycle_id]));
      const seedRows = seedChanges.map(({ rope_number, changes }) => {
        const cycle_id = cycles.get(rope_number);
        if (!cycle_id) throw new Error(`Enter and save the initial rope details for Rope ${rope_number} before its seed count.`);
        return { cycle_id, ...changes };
      });
      await rpc("ag_reef_sample_rope_seed_counts_save", { p_site_code: targetSite, p_rows: seedRows });
    }
    const counts = await rpc("ag_reef_sample_rope_seed_counts", { p_site_code: targetSite });
    if (els.reefSiteCaptureSite.value === targetSite) {
      applySampleRegister(mergeSampleSeedCounts(register, counts));
      state.sampleRegisterSiteCode = targetSite;
      state.sampleRegisterDirty = false;
      if (state.stagePhotos?.count()) {
        setSampleStatus("Weights saved. Uploading stage photos…");
        const uploaded = await state.stagePhotos.upload({siteCode:targetSite,dates:uploadDates});
        setSampleStatus(`Saved weights and ${uploaded} photo(s).`, "success");
      } else setSampleStatus("Saved to Supabase.", "success");
    }
    return register;
  } catch (error) {
    setSampleStatus(`Save incomplete: ${error.message || "Please retry."} Weights may already be saved; seed counts and queued photos should be checked before retrying.`, "error");
    throw error;
  } finally {
    els.reefSampleRopeSave.disabled = false;
  }
}

async function handleSampleRopeClick(event) {
  const button = event.target.closest("[data-start-new-rope]");
  if (!button) return;
  const ropeNumber = Number(button.dataset.startNewRope);
  const siteCode = els.reefSiteCaptureSite.value;
  if (!siteCode || !SAMPLE_ROPE_NUMBERS.includes(ropeNumber)) return;

  const confirmed = window.confirm(
    `Start a new record for Rope ${ropeNumber}? The current cycle will be retained in history and a new blank cycle will be created.`
  );
  if (!confirmed) return;

  setSampleControlsDisabled(true);
  setSampleStatus(`Starting a new cycle for Rope ${ropeNumber}…`);
  try {
    if (state.sampleRegisterDirty) {
      await saveSampleRopeRegister({ siteCode, silent: true });
    } else if (state.stagePhotos?.count()) {
      await saveSampleRopeRegister({ siteCode, silent: true });
    }
    const result = await rpc("ag_reef_sample_rope_start_new", {
      p_site_code: siteCode,
      p_rope_number: ropeNumber
    });
    const counts = await rpc("ag_reef_sample_rope_seed_counts", { p_site_code: siteCode });
    applySampleRegister(mergeSampleSeedCounts(result.register || { rows: [] }, counts));
    state.sampleRegisterSiteCode = siteCode;
    state.sampleRegisterDirty = false;
    setSampleStatus(`Rope ${ropeNumber} started as Cycle ${result.new_cycle_number}. Previous cycle retained.`, "success");
    await loadCycleHistory(siteCode);
  } catch (error) {
    setSampleStatus(error.message || `Rope ${ropeNumber} could not be started.`, "error");
  } finally {
    setSampleControlsDisabled(false);
  }
}


function clearCycleHistory(message = "") {
  state.historyRows = [];
  if (!els.reefSampleHistoryPanel) return;
  els.reefSampleHistoryPanel.hidden = true;
  els.reefSampleHistoryCycle.replaceChildren(new Option("Choose a previous trial", ""));
  els.reefSampleHistoryFields.hidden = true;
  els.reefSampleHistoryStatus.textContent = message;
}

async function loadCycleHistory(siteCode, keepCycleId = "") {
  if (state.context?.access_mode !== "authenticated" || !siteCode) {
    clearCycleHistory();
    return;
  }
  try {
    const [response, counts] = await Promise.all([
      rpc("ag_reef_sample_rope_cycle_history", { p_site_code: siteCode }),
      rpc("ag_reef_sample_rope_seed_counts", { p_site_code: siteCode })
    ]);
    if (els.reefSiteCaptureSite.value !== siteCode) return;
    state.historyRows = mergeSampleSeedCounts(response, counts).rows
      .filter(row => row.status === "closed");
    const select = els.reefSampleHistoryCycle;
    select.replaceChildren(new Option("Choose a previous trial", ""));
    for (const row of state.historyRows) {
      const seeded = row.date_seeded ? " — seeded " + row.date_seeded : "";
      select.add(new Option("Rope " + row.rope_number + " · Cycle " + row.cycle_number + seeded, row.cycle_id));
    }
    els.reefSampleHistoryPanel.hidden = false;
    els.reefSampleHistoryStatus.textContent = state.historyRows.length
      ? state.historyRows.length + " previous rope cycle(s) available for review."
      : "No previous cycles yet. Use Start New after the current trial.";
    select.value = state.historyRows.some(row => row.cycle_id === keepCycleId) ? keepCycleId : "";
    showSelectedHistoryCycle();
  } catch (error) {
    clearCycleHistory("Previous trials could not load: " + (error.message || "Please retry."));
    // Current trial remains usable even if the optional history lookup is unavailable.
  }
}

function showSelectedHistoryCycle() {
  const row = state.historyRows.find(item => item.cycle_id === els.reefSampleHistoryCycle.value);
  els.reefSampleHistoryFields.hidden = !row;
  if (!row) return;
  els.reefSampleHistoryFields.querySelectorAll("[data-history-field]").forEach(input => {
    input.value = row[input.dataset.historyField] ?? "";
  });
  const namedStages = { initial_count:"Initial", week_2_count:"Wk2", week_4_count:"Wk4", week_6_count:"Wk6" };
  const counts = SAMPLE_SEED_FIELDS.filter(field => row[field] != null)
    .map(field => `${namedStages[field]}: ${row[field]}`);
  els.reefSampleHistorySeedCounts.textContent = counts.length
    ? `Saved seed counts — ${counts.join(" · ")}` : "Seed counts were not recorded for this cycle.";
  els.reefSampleHistoryReason.value = "";
  els.reefSampleHistoryStatus.textContent = "Review Rope " + row.rope_number
    + ", Cycle " + row.cycle_number + ". Edits here affect only this previous cycle.";
}

async function saveHistoricalCorrection() {
  const row = state.historyRows.find(item => item.cycle_id === els.reefSampleHistoryCycle.value);
  if (!row || !els.reefSiteCaptureSite.value) return;
  const changes = {};
  for (const input of els.reefSampleHistoryFields.querySelectorAll("[data-history-field]")) {
    const field = input.dataset.historyField;
    if (String(input.value ?? "") !== String(row[field] ?? "")) {
      changes[field] = input.value || null;
    }
  }
  if (!Object.keys(changes).length) {
    els.reefSampleHistoryStatus.textContent = "No corrections to save.";
    return;
  }
  if (!window.confirm("Save " + Object.keys(changes).length
      + " corrected field(s) to Rope " + row.rope_number
      + ", Cycle " + row.cycle_number + "? The current trial will not change.")) return;
  const button = els.reefSaveHistoryCorrection;
  button.disabled = true;
  els.reefSampleHistoryStatus.textContent = "Saving previous trial correction…";
  try {
    await rpc("ag_reef_sample_rope_correct_closed_cycle", {
      p_cycle_id: row.cycle_id,
      p_expected_updated_at: row.updated_at,
      p_changes: changes,
      p_reason: els.reefSampleHistoryReason.value || null
    });
    await loadCycleHistory(els.reefSiteCaptureSite.value, row.cycle_id);
    els.reefSampleHistoryStatus.textContent = "Previous trial corrected. Changes recorded in audit history.";
  } catch (error) {
    els.reefSampleHistoryStatus.textContent = "Correction not saved: " + (error.message || "Please retry.");
  } finally {
    button.disabled = false;
  }
}

async function startNewSiteTrial() {
  const siteCode = els.reefSiteCaptureSite.value;
  if (!siteCode || state.context?.access_mode !== "authenticated") return;
  const active = [...state.sampleSavedRows.values()].filter(row => row.initial_weight_kg != null);
  const missing = active.filter(row => row.week_6_kg == null).length;
  const warning = missing ? "\n\nImportant: " + missing
    + " rope(s) still have no Week 6 weight. Save those values first if they are available." : "";
  if (!window.confirm("Start a new trial for ALL sample ropes at " + siteCode
      + "? Existing measurements will be preserved as previous cycles and fresh rows created."
      + warning)) return;
  els.reefStartSiteTrial.disabled = true;
  try {
    if (state.sampleRegisterDirty) {
      await saveSampleRopeRegister({ siteCode, silent: true });
    } else if (state.stagePhotos?.count()) {
      await saveSampleRopeRegister({ siteCode, silent: true });
    }
    const result = await rpc("ag_reef_sample_rope_start_new_site", { p_site_code: siteCode });
    const counts = await rpc("ag_reef_sample_rope_seed_counts", { p_site_code: siteCode });
    applySampleRegister(mergeSampleSeedCounts(result.register || { rows: [] }, counts));
    state.sampleRegisterSiteCode = siteCode;
    state.sampleRegisterDirty = false;
    await loadCycleHistory(siteCode);
    setSampleStatus("New trial ready: " + result.new_rope_cycles
      + " rope cycle(s) started. All previous measurements are retained.", "success");
  } catch (error) {
    setSampleStatus("New trial not started: " + (error.message || "Please retry."), "error");
  } finally {
    els.reefStartSiteTrial.disabled = false;
  }
}

const SAMPLE_STAGES = Object.freeze(["initial", "week_2", "week_4", "week_6"]);
function sampleStageField(stage) {
  return stage === "initial" ? "initial_weight_kg" : `${stage}_kg`;
}
function sampleStageDateField(stage) {
  return stage === "initial" ? "date_seeded" : `${stage}_date`;
}
function stageControl(stage, kind) {
  return els.reefSampleRopePanel.querySelector(`[data-stage-${kind}="${stage}"]`);
}
function collectSampleRopeRows() {
  return [...els.reefSampleRopePanel.querySelectorAll("[data-sample-rope-row]")].map((row) => {
    const value = (field) => row.querySelector(`[data-rope-field="${field}"]`)?.value || "";
    const old = state.sampleSavedRows.get(Number(row.dataset.ropeNumber)) || {};
    const newRow = {
      rope_number: Number(row.dataset.ropeNumber),
      species: value("species") || null,
      date_seeded: old.date_seeded || null,
      rope_weight_kg: value("rope_weight_kg") || null,
      initial_weight_kg: value("initial_weight_kg") || null,
      week_2_kg: value("week_2_kg") || null,
      week_4_kg: value("week_4_kg") || null,
      week_6_kg: value("week_6_kg") || null
    };
    for (const stage of SAMPLE_STAGES) {
      if (!state.sampleStageEdits.has(stage)) continue;
      // Assign a header date only to ropes that have a measurement at that
      // stage. Unmeasured ropes and non-edited historical dates are preserved.
      if (!newRow[sampleStageField(stage)]) continue;
      newRow[sampleStageDateField(stage)] = stageControl(stage, "date")?.value || null;
    }
    return newRow;
  });
}

const SAMPLE_SEED_FIELDS = Object.freeze(["initial_count", "week_2_count", "week_4_count", "week_6_count"]);

function collectSampleSeedChanges() {
  return [...els.reefSampleRopePanel.querySelectorAll("[data-sample-rope-row]")].flatMap(row => {
    const rope_number = Number(row.dataset.ropeNumber);
    const previous = state.sampleSavedRows.get(rope_number) || {};
    const changes = {};
    for (const field of SAMPLE_SEED_FIELDS) {
      const raw = row.querySelector(`[data-rope-field="${field}"]`)?.value ?? "";
      if (raw !== "" && (!/^\d+$/.test(raw) || Number(raw) > 10000)) {
        throw new Error(`Rope ${rope_number}: seed counts must be whole numbers between 0 and 10000.`);
      }
      if (raw !== String(previous[field] ?? "")) changes[field] = raw === "" ? null : Number(raw);
    }
    return Object.keys(changes).length ? [{ rope_number, changes }] : [];
  });
}

function mergeSampleSeedCounts(register, response) {
  const byCycle = new Map((response?.rows || []).map(row => [row.cycle_id, row]));
  return {
    ...register,
    rows: (register?.rows || []).map(row => ({ ...row, ...(byCycle.get(row.cycle_id) || {}) }))
  };
}

function applySampleRegister(register) {
  state.sampleSavedRows = new Map((Array.isArray(register?.rows) ? register.rows : []).map((row) => [Number(row.rope_number), row]));
  state.sampleStageEdits.clear();
  els.reefSampleRopePanel.querySelectorAll("[data-sample-rope-row]").forEach((row) => {
    const ropeNumber = Number(row.dataset.ropeNumber);
    const data = state.sampleSavedRows.get(ropeNumber) || {};
    for (const field of ["species", "rope_weight_kg", "initial_weight_kg", "week_2_kg", "week_4_kg", "week_6_kg", ...SAMPLE_SEED_FIELDS]) {
      const control = row.querySelector(`[data-rope-field="${field}"]`);
      if (control) control.value = data[field] ?? "";
    }
    row.dataset.cycleNumber = data.cycle_number ?? "";
    row.dataset.historyCount = data.history_count ?? 0;
    const label = row.querySelector("[data-rope-cycle-label]");
    if (label) label.textContent = data.cycle_number ? "Cycle " + data.cycle_number : "New rope";
  });
  for (const stage of SAMPLE_STAGES) {
    const measured = [...state.sampleSavedRows.values()].filter(row => row[sampleStageField(stage)] != null);
    const dates = [...new Set(measured.map(row => row[sampleStageDateField(stage)] || row.measurement_provenance?.[stage]?.date).filter(Boolean))];
    const times = [...new Set(measured.map(row => row.measurement_provenance?.[stage]?.time || "").filter(Boolean))];
    const date = stageControl(stage, "date");
    const time = stageControl(stage, "time");
    const warning = els.reefSampleRopePanel.querySelector(`[data-stage-mixed="${stage}"]`);
    if (date) date.value = dates.length === 1 ? dates[0] : "";
    if (time) time.value = times.length === 1 ? String(times[0]).slice(0,5) : "";
    if (warning) {
      warning.textContent = dates.length > 1 ? "Different saved dates; enter a date only to replace them." : "";
      warning.hidden = dates.length <= 1;
    }
  }
  // Every loaded/successfully saved value is the clean baseline. Highlight
  // only changes made locally since that point, including column dates/times.
  state.sampleSavedValues = new Map(
    [...els.reefSampleRopePanel.querySelectorAll("input, select")]
      .map(control => [control, String(control.value ?? "")])
  );
  els.reefSampleRopePanel.querySelectorAll(".reef-rope-unsaved").forEach(control => {
    control.classList.remove("reef-rope-unsaved");
  });
}

function markSampleRegisterDirty(event) {
  const control = event.target;
  if (!control?.matches?.("input, select")) return;
  const field = control.closest("[data-stage-date], [data-stage-time]");
  const inRow = control.closest("[data-sample-rope-row]");
  const inVisit = control.closest(".reef-sample-visit-fields");
  if (!field && !inRow && !inVisit) return;
  const saved = state.sampleSavedValues.get(control);
  const changed = String(control.value ?? "") !== String(saved ?? "");
  control.classList.toggle("reef-rope-unsaved", changed);
  if (field) {
    const stage = field.dataset.stageDate || field.dataset.stageTime;
    const dateChanged = stageControl(stage, "date")?.classList.contains("reef-rope-unsaved");
    const timeChanged = stageControl(stage, "time")?.classList.contains("reef-rope-unsaved");
    if (dateChanged || timeChanged) state.sampleStageEdits.add(stage);
    else state.sampleStageEdits.delete(stage);
  }
  state.sampleRegisterDirty = Boolean(els.reefSampleRopePanel.querySelector(".reef-rope-unsaved"));
  setSampleStatus(state.sampleRegisterDirty ? "Unsaved changes" : "Saved data loaded.");
}

function setSampleControlsDisabled(disabled) {
  els.reefSampleRopeSave.disabled = disabled;
  els.reefStartSiteTrial.disabled = disabled;
  els.reefSampleRopePanel.querySelectorAll("input, select, button").forEach((control) => {
    if (control === els.reefSampleRopeSave) return;
    control.disabled = disabled;
  });
}

async function submitSiteCapture(event) {
  event.preventDefault();
  if (state.saving) return;

  const capture = validatedCapture();
  if (!capture) return;

  setSaving(true);
  setStatus("Submitting Site Capture…");
  let saved = null;
  try {
    if (state.sampleRegisterSiteCode !== capture.site_code) {
      await loadSampleRopeRegister(capture.site_code);
    }

    if (state.sampleRegisterDirty) await saveSampleRopeRegister();
    saved = await rpc("ag_reef_site_capture_workspace_submit", {
      p_submission_id: state.submissionId,
      p_capture: capture,
      p_sample_rope_rows: null
    });

    state.sampleRegisterDirty = false;
    if (state.selectedPhoto) await saveSelectedPhoto(saved.capture_id);

    rememberPeople();
    const recordNumber = saved.record_number || "Site Capture";
    initializeNewCapture({ preservePeople: true, useStoredPeople: false });
    setStatus(`${recordNumber} submitted. Sample Rope entries for ${saved.site_code} are saved.`, "success");
  } catch (error) {
    if (saved?.capture_id && state.selectedPhoto) {
      setStatus(
        `${saved.record_number || "Site Capture"} is saved, but the photo could not be uploaded. Click Submit Record again to retry the photo. ${error.message || ""}`.trim(),
        "error"
      );
    } else {
      setStatus(error.message || "The Site Capture could not be submitted.", "error");
    }
  } finally {
    setSaving(false);
  }
}

function validatedCapture() {
  const required = [
    [els.reefSiteCaptureDate, "Date"],
    [els.reefSiteCaptureTime, "Time"],
    [els.reefSiteCaptureRecorder, "Recorder"],
    [els.reefSiteCaptureTeam, "Monitoring Team"],
    [els.reefSiteCaptureLocation, "Location"],
    [els.reefSiteCaptureSite, "Site"],
    [els.reefSiteCaptureSpecies, "Species"],
    [els.reefSiteCaptureLines, "Number of lines"]
  ];
  for (const [control, label] of required) {
    if (String(control.value || "").trim()) continue;
    return validationError(`${label} is required.`, control);
  }

  if (els.reefSiteCaptureTeam.value === "other" && !els.reefSiteCaptureOtherTeam.value.trim()) {
    return validationError("Enter the Other monitoring team.", els.reefSiteCaptureOtherTeam);
  }

  const lineCount = Number(els.reefSiteCaptureLines.value);
  if (!Number.isInteger(lineCount) || lineCount < 1 || lineCount > 10000) {
    return validationError("Number of lines must be between 1 and 10000.", els.reefSiteCaptureLines);
  }

  const seedWeight = nullablePositiveNumber(els.reefSiteCaptureSeedWeight.value);
  const harvestWeight = nullablePositiveNumber(els.reefSiteCaptureHarvestWeight.value);
  if (els.reefSiteCaptureSeedWeight.value !== "" && seedWeight === null) {
    return validationError("Enter a valid seed total weight.", els.reefSiteCaptureSeedWeight);
  }
  if (els.reefSiteCaptureHarvestWeight.value !== "" && harvestWeight === null) {
    return validationError("Enter a valid harvest total weight.", els.reefSiteCaptureHarvestWeight);
  }
  if (seedWeight === null && harvestWeight === null) {
    return validationError("Enter a seed or harvest total weight.", els.reefSiteCaptureSeedWeight);
  }

  const selected = siteByCode(els.reefSiteCaptureSite.value);
  if (!selected || selected.location !== els.reefSiteCaptureLocation.value) {
    return validationError("Select a site that belongs to the selected location.", els.reefSiteCaptureSite);
  }

  return {
    observed_at: `${els.reefSiteCaptureDate.value}T${els.reefSiteCaptureTime.value}:00+03:00`,
    recorded_by_name: els.reefSiteCaptureRecorder.value.trim(),
    monitoring_team: els.reefSiteCaptureTeam.value,
    monitoring_team_other: els.reefSiteCaptureTeam.value === "other" ? els.reefSiteCaptureOtherTeam.value.trim() : null,
    location: els.reefSiteCaptureLocation.value,
    site_code: els.reefSiteCaptureSite.value,
    species: els.reefSiteCaptureSpecies.value,
    line_count: lineCount,
    seed_weight_value: seedWeight,
    seed_weight_unit: els.reefSiteCaptureSeedUnit.value || "kg",
    harvest_weight_value: harvestWeight,
    harvest_weight_unit: els.reefSiteCaptureHarvestUnit.value || "kg",
    health_environment: collectHealthEnvironment(),
    general_notes: textOrNull(els.reefSiteCaptureGeneralNotes.value)
  };
}

function collectHealthEnvironment() {
  const condition = {};
  for (const [key] of CONDITION_ROWS) {
    const rating = document.querySelector(`input[name="quality_${key}"]:checked`)?.value || null;
    const note = textOrNull(document.querySelector(`[name="quality_${key}_note"]`)?.value);
    if (rating || note) condition[key] = { rating, note };
  }

  const observations = HEALTH_OBSERVATIONS
    .filter(([key]) => document.querySelector(`[name="health_${key}"]`)?.checked)
    .map(([key]) => key);

  const environment = {
    water_temperature_c: nullableNumber(els.reefEnvironmentWaterTemperature.value),
    water_clarity: textOrNull(els.reefEnvironmentWaterClarity.value),
    tide: textOrNull(els.reefEnvironmentTide.value),
    weather: textOrNull(els.reefEnvironmentWeather.value),
    current_strength: textOrNull(els.reefEnvironmentCurrentStrength.value)
  };

  const hasEnvironment = Object.values(environment).some((value) => value !== null);
  const result = {};
  if (Object.keys(condition).length) result.condition = condition;
  if (observations.length) result.health_observations = observations;
  if (hasEnvironment) result.environment = environment;
  return result;
}

async function clearCapture() {
  if (!await saveDirtyRegisterBeforeLeaving()) return;
  initializeNewCapture({ preservePeople: false, useStoredPeople: false });
  setStatus("");
}

function initializeNewCapture({ preservePeople = false, useStoredPeople = false } = {}) {
  const people = preservePeople
    ? {
        recorder: els.reefSiteCaptureRecorder?.value || "",
        team: els.reefSiteCaptureTeam?.value || "",
        otherTeam: els.reefSiteCaptureOtherTeam?.value || ""
      }
    : useStoredPeople
      ? readRememberedPeople()
      : { recorder: "", team: "", otherTeam: "" };

  if (!people.recorder && useStoredPeople && state.context?.profile_name) {
    people.recorder = state.context.profile_name;
  }

  state.submissionId = createUuid();
  state.sampleRegisterSiteCode = null;
  state.sampleRegisterDirty = false;
  state.sampleRegisterLoading = false;
  state.currentLocation = "";
  clearPhoto();

  const now = kenyaNow();
  els.reefSiteCaptureRecordNumber.textContent = "New record";
  els.reefSiteCaptureDate.value = now.date;
  els.reefSampleVisitRecorder.value = people.recorder || "";
  els.reefSampleVisitTeam.value = people.team || "";
  els.reefSampleVisitOtherTeam.value = people.otherTeam || "";
  syncVisitOtherTeam();
  els.reefSiteCaptureTime.value = now.time;
  els.reefSiteCaptureRecorder.value = people.recorder || "";
  els.reefSiteCaptureTeam.value = people.team || "";
  els.reefSiteCaptureOtherTeam.value = people.otherTeam || "";
  syncOtherTeam();
  els.reefSiteCaptureLocation.value = "";
  populateSites("");
  clearSelectedSiteWorkspace();
  clearSiteCaptureMeasurements();
  clearHealthEnvironment();
  syncWeights();
}

function clearSiteCaptureMeasurements() {
  els.reefSiteCaptureSpecies.value = "";
  els.reefSiteCaptureLines.value = "";
  els.reefSiteCaptureSeedWeight.value = "";
  els.reefSiteCaptureSeedUnit.value = "kg";
  els.reefSiteCaptureHarvestWeight.value = "";
  els.reefSiteCaptureHarvestUnit.value = "kg";
  els.reefSiteCaptureGeneralNotes.value = "";
  syncWeights();
}

function clearHealthEnvironment() {
  els.reefSiteCaptureHealthEnvironment.open = false;
  document.querySelectorAll('#reefSiteCaptureHealthEnvironment input[type="radio"], #reefSiteCaptureHealthEnvironment input[type="checkbox"]').forEach((input) => {
    input.checked = false;
  });
  document.querySelectorAll('#reefSiteCaptureHealthEnvironment input[type="text"], #reefSiteCaptureHealthEnvironment input[type="number"], #reefSiteCaptureHealthEnvironment select').forEach((control) => {
    control.value = "";
  });
}

function syncOtherTeam() {
  const show = els.reefSiteCaptureTeam.value === "other";
  els.reefSiteCaptureOtherTeamField.hidden = !show;
  els.reefSiteCaptureOtherTeam.required = show;
  if (!show) els.reefSiteCaptureOtherTeam.value = "";
}

function syncWeights() {
  const lines = Number(els.reefSiteCaptureLines.value);
  els.reefSiteCaptureSeedPerLine.textContent = formatWeightPerLine(
    els.reefSiteCaptureSeedWeight.value,
    els.reefSiteCaptureSeedUnit.value,
    lines
  );
  els.reefSiteCaptureHarvestPerLine.textContent = formatWeightPerLine(
    els.reefSiteCaptureHarvestWeight.value,
    els.reefSiteCaptureHarvestUnit.value,
    lines
  );
}

function selectPhoto(file) {
  if (!file) return;
  if (!String(file.type || "").startsWith("image/")) return setPhotoStatus("Select an image file.", "error");
  if (file.size > MAX_SOURCE_PHOTO_BYTES) return setPhotoStatus("The selected photo is larger than 25 MB.", "error");
  state.selectedPhoto = file;
  renderPhoto();
}

function renderPhoto() {
  releasePhotoObjectUrl();
  if (!state.selectedPhoto) {
    els.reefSiteCapturePhotoImage.removeAttribute("src");
    els.reefSiteCapturePhotoName.textContent = "";
    els.reefSiteCapturePhotoMeta.textContent = "";
    els.reefSiteCapturePhotoPreview.hidden = true;
    return setPhotoStatus("No photo selected.");
  }

  state.photoObjectUrl = URL.createObjectURL(state.selectedPhoto);
  els.reefSiteCapturePhotoImage.src = state.photoObjectUrl;
  els.reefSiteCapturePhotoName.textContent = state.selectedPhoto.name || "Selected photo";
  els.reefSiteCapturePhotoMeta.textContent = `${formatBytes(state.selectedPhoto.size)} — will be compressed to JPEG before upload`;
  els.reefSiteCapturePhotoPreview.hidden = false;
  setPhotoStatus("Photo selected.");
}

function clearPhoto() {
  state.selectedPhoto = null;
  if (els.reefSiteCaptureCameraInput) els.reefSiteCaptureCameraInput.value = "";
  if (els.reefSiteCaptureGalleryInput) els.reefSiteCaptureGalleryInput.value = "";
  if (els.reefSiteCapturePhotoPreview) renderPhoto();
}

function releasePhotoObjectUrl() {
  if (state.photoObjectUrl) URL.revokeObjectURL(state.photoObjectUrl);
  state.photoObjectUrl = null;
}

async function saveSelectedPhoto(captureId) {
  if (!state.selectedPhoto) return null;
  setStatus("Compressing photo…");
  const sourceName = state.selectedPhoto.name || "photo.jpg";
  const blob = await preparePhoto(state.selectedPhoto);
  if (blob.size > MAX_STORED_PHOTO_BYTES) throw new Error("The photo could not be compressed below 1 MB.");

  const path = `site-captures/${captureId}/photo.jpg`;
  const { error: uploadError } = await authClient.storage
    .from(PHOTO_BUCKET)
    .upload(path, blob, { cacheControl: "3600", contentType: "image/jpeg", upsert: true });
  if (uploadError) throw uploadError;

  const attached = await rpc("ag_reef_site_capture_workspace_attach_photo", {
    p_capture_id: captureId,
    p_storage_path: path,
    p_original_name: sourceName,
    p_byte_size: blob.size,
    p_content_type: "image/jpeg"
  });
  state.selectedPhoto = null;
  return attached;
}

async function preparePhoto(file) {
  const source = await decodeImage(file);
  const sourceWidth = source.width || source.naturalWidth;
  const sourceHeight = source.height || source.naturalHeight;
  if (!sourceWidth || !sourceHeight) throw new Error("The selected photo could not be decoded.");

  let scale = Math.min(1, MAX_PHOTO_DIMENSION / Math.max(sourceWidth, sourceHeight));
  for (let resizeAttempt = 0; resizeAttempt < 5; resizeAttempt += 1) {
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    context.drawImage(source, 0, 0, width, height);

    for (const quality of [0.84, 0.74, 0.64, 0.54, 0.44]) {
      const blob = await canvasToJpeg(canvas, quality);
      if (blob.size <= MAX_STORED_PHOTO_BYTES) {
        source.close?.();
        return blob;
      }
    }
    scale *= 0.78;
  }
  source.close?.();
  throw new Error("The selected photo could not be compressed below 1 MB.");
}

async function decodeImage(file) {
  if (typeof createImageBitmap === "function") return createImageBitmap(file);
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Photo compression failed."));
    }, "image/jpeg", quality);
  });
}

function setSaving(disabled) {
  state.saving = disabled;
  els.submitReefSiteCapture.disabled = disabled;
  els.clearReefSiteCapture.disabled = disabled;
  els.reefSiteCaptureTakePhoto.disabled = disabled;
  els.reefSiteCaptureChoosePhoto.disabled = disabled;
  els.reefSampleRopeSave.disabled = disabled || state.sampleRegisterLoading;
}

function setStatus(message, kind = "") {
  els.reefSiteCaptureStatus.textContent = message || "";
  if (kind) els.reefSiteCaptureStatus.dataset.status = kind;
  else delete els.reefSiteCaptureStatus.dataset.status;
}

function setSampleStatus(message, kind = "") {
  els.reefSampleRopeStatus.textContent = message || "";
  if (kind) els.reefSampleRopeStatus.dataset.status = kind;
  else delete els.reefSampleRopeStatus.dataset.status;
}

function setPhotoStatus(message, kind = "") {
  els.reefSiteCapturePhotoStatus.textContent = message || "";
  if (kind) els.reefSiteCapturePhotoStatus.dataset.status = kind;
  else delete els.reefSiteCapturePhotoStatus.dataset.status;
}

function validationError(message, control = null) {
  setStatus(message, "error");
  control?.focus?.();
  return null;
}

function rememberPeople() {
  try {
    localStorage.setItem(LAST_PEOPLE_KEY, JSON.stringify({
      recorder: els.reefSiteCaptureRecorder.value.trim(),
      team: els.reefSiteCaptureTeam.value,
      otherTeam: els.reefSiteCaptureTeam.value === "other" ? els.reefSiteCaptureOtherTeam.value.trim() : ""
    }));
  } catch {
    // Browser storage is optional; the in-page values are still preserved after submit.
  }
}

function readRememberedPeople() {
  try {
    const data = JSON.parse(localStorage.getItem(LAST_PEOPLE_KEY) || "{}");
    return {
      recorder: String(data.recorder || ""),
      team: String(data.team || ""),
      otherTeam: String(data.otherTeam || "")
    };
  } catch {
    return { recorder: "", team: "", otherTeam: "" };
  }
}

function siteByCode(siteCode) {
  return state.sites.find((item) => item.site_code === siteCode) || null;
}

function siteLabel(site) {
  return reefSiteDisplayLabel(site.site_code, site.site_name);
}

function validatedSampleVisit(rows = collectSampleRopeRows()) {
  const recorder = els.reefSampleVisitRecorder.value.trim();
  const team = els.reefSampleVisitTeam.value;
  const otherTeam = els.reefSampleVisitOtherTeam.value.trim();
  if (!recorder || !team || (team === "other" && !otherTeam)) {
    setSampleStatus("Recorder and monitoring team are required to save measurements.", "error");
    return null;
  }
  const stage_dates = {};
  for (const stage of SAMPLE_STAGES) {
    const date = stageControl(stage, "date")?.value || null;
    const time = stageControl(stage, "time")?.value || null;
    const edited = state.sampleStageEdits.has(stage);
    const weightField = sampleStageField(stage);
    const changedWeight = rows.some(row => String(row[weightField] || "") !== String(state.sampleSavedRows.get(row.rope_number)?.[weightField] || ""));
    if ((edited || changedWeight) && !date && rows.some(row => row[weightField])) {
      setSampleStatus(`Enter a date above ${stage === "initial" ? "Initial Weight" : stage.replace("_", " ")} before saving.`, "error");
      return null;
    }
    stage_dates[stage] = { date, time, edited };
  }
  const date = SAMPLE_STAGES.map(stage => stage_dates[stage].date).find(Boolean) || kenyaNow().date;
  return { date, time: null, recorder, team, other_team: team === "other" ? otherTeam : null, stage_dates };
}

function syncVisitOtherTeam() {
  const other = els.reefSampleVisitTeam.value === "other";
  els.reefSampleVisitOtherTeamField.hidden = !other;
  els.reefSampleVisitOtherTeam.required = other;
}

function sampleStageHeaderMarkup(stage, label) {
  return `<th class="reef-stage-date-header" data-stage-header="${stage}">
    ${label}
    <small class="reef-rope-rs-label" title="Rope + Seaweed weight and attached seed count">Weight (kg) &nbsp;·&nbsp; Seed count</small>
    <label>Date <input data-stage-date="${stage}" type="date" aria-label="${label} date"></label>
    
    <small class="reef-stage-mixed" data-stage-mixed="${stage}" hidden></small>
  </th>`;
}

function stagePhotoFooterMarkup(stage) {
  const labels = { initial:"Initial",week_2:"Week 2",week_4:"Week 4",week_6:"Week 6" };
  return `<td class="reef-stage-photo-cell">
    <label class="reef-stage-photo-add">+ Photo
      <input type="file" data-stage-photo-file="${stage}" accept="image/*" multiple
        aria-label="Add ${labels[stage]} photos" />
    </label>
    <div data-stage-photo-list="${stage}" class="reef-stage-photo-list" aria-live="polite"></div>
  </td>`;
}

function sampleRopeRowMarkup(ropeNumber) {
  const label = `Rope ${ropeNumber}`;
  const stageCell = (weightField, countField, stageName) => `<td><div class="reef-sample-stage-entry">
    <input data-rope-field="${weightField}" type="number" min="0" step="0.001" inputmode="decimal" aria-label="${label} ${stageName} weight kg">
    <input data-rope-field="${countField}" type="number" min="0" max="10000" step="1" inputmode="numeric" aria-label="${label} ${stageName} seed count" title="${stageName} seed count (optional)">
  </div></td>`;
  return `
    <tr data-sample-rope-row data-rope-number="${ropeNumber}">
      <th scope="row">${label}<small data-rope-cycle-label class="reef-rope-cycle-label"></small></th>
      <td><select data-rope-field="species" aria-label="${label} species"><option value="">Select</option><option value="spinosum">Spinosum</option><option value="cottonii">Cottonii</option></select></td>
      <td><input data-rope-field="rope_weight_kg" type="number" min="0" step="0.001" inputmode="decimal" aria-label="${label} rope weight kg"></td>
      ${stageCell("initial_weight_kg", "initial_count", "initial")}
      ${stageCell("week_2_kg", "week_2_count", "week 2")}
      ${stageCell("week_4_kg", "week_4_count", "week 4")}
      ${stageCell("week_6_kg", "week_6_count", "week 6")}
      <td><button class="secondary-action sample-rope-start-new" type="button" data-start-new-rope="${ropeNumber}">Start New</button></td>
    </tr>`;
}

function conditionRowMarkup([key, label]) {
  const ratings = ["excellent", "good", "fair", "poor"];
  return `
    <div class="reef-condition-row" role="row">
      <div class="reef-condition-label" role="rowheader">${label}</div>
      ${ratings.map((rating) => `<label class="reef-condition-radio" title="${label}: ${rating}"><input type="radio" name="quality_${key}" value="${rating}" aria-label="${label}: ${rating}"></label>`).join("")}
      <input class="reef-condition-note" type="text" maxlength="240" name="quality_${key}_note" aria-label="${label} remarks" placeholder="Add note">
    </div>`;
}

function healthObservationMarkup([key, label]) {
  return `<label class="reef-health-observation-option"><input type="checkbox" name="health_${key}" value="present"><span>${label}</span></label>`;
}

function productionStyles() {
  return `
    .reef-site-mode-tabs { margin: 0 0 0.85rem; }
    .reef-site-mode-tabs .standard-tab { font-weight: 700; }
    .reef-sample-visit-header { text-align: left !important; }
    .reef-stage-date-header { min-width:155px; vertical-align:top; }
    .reef-rope-rs-label { display:block; font-size:0.72rem; font-weight:700; color:#386862; margin-top:0.2rem; }
    .reef-sample-photo-footer th, .reef-sample-photo-footer td { vertical-align:top; background:#f6fbf9; border-top:1px solid #c8e2da; padding:10px 7px; }
    .reef-sample-photo-footer th small { display:block; color:#65817a; font-weight:400; font-size:.7rem; margin-top:3px; }
    .reef-stage-photo-add { position:relative; display:inline-flex; align-items:center; justify-content:center; padding:6px 9px; border:1px solid #a6cfc6; border-radius:6px; background:#fff; color:#237166; font-size:.78rem; cursor:pointer; white-space:nowrap; }
    .reef-stage-photo-add:focus-within { outline:2px solid #40847e; outline-offset:2px; }
    .reef-stage-photo-add input { position:absolute; width:1px; height:1px; opacity:0; overflow:hidden; }
    .reef-stage-photo-list { margin-top:8px; font-size:.7rem; overflow-wrap:anywhere; min-height:14px; }
    .reef-stage-photo-item { display:flex; gap:4px; justify-content:space-between; align-items:start; padding:3px 0; border-bottom:1px solid #e3ece9; }
    .reef-stage-photo-item span { overflow-wrap:anywhere; min-width:0; }
    .reef-stage-photo-item button { border:0; background:none; padding:0 3px; font-size:.95rem; color:#936443; cursor:pointer; }

    .reef-stage-date-header label { display:block; text-align:left; font-size:0.68rem; font-weight:500; margin-top:0.35rem; }
    .reef-stage-date-header input { display:block; width:100%; min-width:122px; margin-top:0.12rem; }
    .reef-stage-mixed { display:block; font-size:0.65rem; margin-top:0.15rem; color:#956a31; font-weight:500; }
    .reef-sample-visit-fields { display:flex; flex-wrap:wrap; align-items:end; gap:0.65rem; margin-bottom:0.3rem; }
    .reef-sample-visit-fields label { min-width:130px; flex:1 1 150px; text-align:left; font-weight:600; font-size:0.77rem; }
    .reef-sample-visit-fields input, .reef-sample-visit-fields select { display:block; width:100%; box-sizing:border-box; margin-top:0.25rem; }
    /* Yellow means edited locally and not yet saved; normal appearance returns after a successful save. */
    .reef-sample-rope-panel input.reef-rope-unsaved,
    .reef-sample-rope-panel select.reef-rope-unsaved {
      background: #fff3c4 !important;
      border-color: #e6ba47 !important;
      box-shadow: inset 0 0 0 1px #e6ba47;
    }
    .reef-sample-rope-toolbar { display: flex; justify-content: space-between; align-items: end; gap: 1rem; margin: 0 0 0.65rem; }
    .reef-sample-rope-toolbar h4 { margin: 0 0 0.15rem; color: #355f5b; }
    .reef-sample-rope-save-wrap { display: flex; align-items: center; gap: 0.65rem; flex-wrap:wrap; }
    .reef-rope-cycle-label { display:block; font-size:0.7rem; color:#64817b; font-weight:400; margin-top:3px; }
    .reef-sample-history { margin:1rem 0; padding:0.8rem; border:1px solid #cfe1de; border-radius:8px; background:#fbfefd; }
    .reef-sample-history summary { cursor:pointer; color:#245f58; font-weight:700; }
    .reef-sample-history select { margin-top:0.3rem; max-width:100%; }
    .reef-sample-history-fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:0.7rem; margin-top:0.8rem; }
    .reef-sample-history-fields label { font-size:0.78rem; font-weight:600; }
    .reef-sample-history-fields input, .reef-sample-history-fields select { display:block; width:100%; box-sizing:border-box; margin-top:0.25rem; }
    .reef-sample-history-note { grid-column:1/-1; }
    .reef-sample-history-actions { grid-column:1/-1; }
    .reef-sample-history-seeds { grid-column:1/-1; margin:0; }
    .reef-sample-rope-table-wrap { overflow-x: auto; }
    .reef-sample-rope-table { width: 100%; min-width: 980px; border-collapse: collapse; background: #fff; font-size: 0.84rem; }
    .reef-sample-rope-table th, .reef-sample-rope-table td { border: 1px solid #d9e6e4; padding: 0.38rem 0.42rem; vertical-align: middle; }
    .reef-sample-rope-table thead th { background: #f1f7f6; color: #365f5b; text-align: center; font-weight: 700; }
    .reef-sample-rope-table tbody th { white-space: nowrap; text-align: left; font-weight: 600; color: #355f5b; }
    .reef-sample-rope-table input, .reef-sample-rope-table select { width: 100%; min-width: 92px; box-sizing: border-box; padding: 0.4rem 0.45rem !important; min-height: 32px; font-size: 0.82rem; }
    .reef-sample-stage-entry { display:flex; align-items:center; gap:5px; min-width:0; }
    .reef-sample-rope-table .reef-sample-stage-entry input { min-width:0; width:0; }
    .reef-sample-rope-table .reef-sample-stage-entry input:first-child { flex:1 1 0; min-width:68px; }
    .reef-sample-rope-table .reef-sample-stage-entry input:last-child { flex:0 0 59px; text-align:center; padding-left:2px !important; padding-right:2px !important; background-color:#f5faf7; }
    .reef-sample-rope-table input[type="date"] { min-width: 132px; }
    .sample-rope-start-new { white-space: nowrap; }
    .reef-health-environment { margin: 1rem 0; border: 1px solid #cfe1de; border-radius: 9px; background: #fbfefd; overflow: hidden; }
    .reef-health-environment > summary { cursor: pointer; list-style: none; padding: 0.8rem 0.95rem; font-weight: 700; color: #285f5a; background: #f2f8f7; user-select: none; }
    .reef-health-environment > summary::-webkit-details-marker { display: none; }
    .reef-health-environment > summary::after { content: "+"; float: right; font-size: 1.15rem; line-height: 1; color: #527b76; }
    .reef-health-environment[open] > summary::after { content: "−"; }
    .reef-health-environment-body { padding: 0.65rem 0.85rem 0.9rem; }
    .reef-health-block + .reef-health-block { margin-top: 0.9rem; }
    .reef-health-block h4 { margin: 0 0 0.35rem; font-size: 0.92rem; color: #355f5b; }
    .reef-condition-matrix, .reef-health-observation-box { border: 1px solid #dce9e7; border-radius: 7px; overflow: hidden; background: #fff; }
    .reef-condition-header, .reef-condition-row { display: grid; grid-template-columns: minmax(170px, 1.55fr) 72px 64px 58px 58px minmax(150px, 1.2fr); align-items: center; min-height: 34px; }
    .reef-condition-header { background: #f1f7f6; color: #416964; font-size: 0.78rem; font-weight: 700; text-align: center; }
    .reef-condition-header > :first-child, .reef-condition-header > :last-child { text-align: left; }
    .reef-condition-header > div, .reef-condition-row > * { min-width: 0; padding: 0.34rem 0.48rem; }
    .reef-condition-row + .reef-condition-row { border-top: 1px solid #e6efed; }
    .reef-condition-label { font-size: 0.87rem; line-height: 1.2; }
    .reef-condition-radio { display: flex; align-items: center; justify-content: center; align-self: stretch; cursor: pointer; }
    .reef-condition-radio input { width: 15px; height: 15px; margin: 0; accent-color: #3f746e; cursor: pointer; }
    .reef-condition-note { width: calc(100% - 0.96rem); margin: 0.22rem 0.48rem; min-height: 30px; padding: 0.3rem 0.45rem !important; font-size: 0.84rem; }
    .reef-health-observation-box { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; padding: 0.42rem 0.55rem; }
    .reef-health-observation-option { display: flex; align-items: center; gap: 0.6rem; min-height: 36px; margin: 0; padding: 0.32rem 0.42rem; font-size: 0.88rem; font-weight: 400; cursor: pointer; }
    .reef-health-observation-option input { width: 17px; height: 17px; margin: 0; accent-color: #3f746e; flex: 0 0 auto; }
    .reef-observation-rows { border-top: 1px solid #dce9e7; }
    .reef-observation-row { display: grid; grid-template-columns: minmax(180px, 1fr) minmax(150px, 260px); align-items: center; gap: 0.8rem; min-height: 42px; padding: 0.3rem 0.1rem; border-bottom: 1px solid #e2ecea; }
    .reef-observation-row input, .reef-observation-row select { width: 100%; min-height: 34px; }
    .reef-site-gps { margin: 0.45rem 0 1rem; border: 1px solid #dce9e7; border-radius: 9px; background: #fbfefd; }
    .reef-site-gps summary { cursor: pointer; padding: 0.7rem 0.9rem; font-size: 0.9rem; font-weight: 600; color: #285f5a; }
    .reef-site-gps-content { padding: 0 0.9rem 0.85rem; font-size: 0.9rem; }
    .reef-site-gps-content a { display: inline-block; margin-bottom: 0.6rem; color: #237a76; }
    .reef-site-gps-content a[hidden], #reefSiteGpsEditor[hidden] { display: none; }
    .reef-site-gps-content input { width: 100%; box-sizing: border-box; margin-top: 0.25rem; }
    .reef-site-gps-status { margin-left: 0.65rem; font-size: 0.85rem; }
    .reef-seaweed-general-notes { display: block; margin: 0.9rem 0 1rem; }
    .reef-seaweed-general-notes textarea { width: 100%; box-sizing: border-box; margin-top: 0.35rem; }
    @media (max-width: 760px) {
      .reef-sample-rope-toolbar { align-items: flex-start; flex-direction: column; }
      .reef-condition-matrix { overflow-x: auto; }
      .reef-condition-header, .reef-condition-row { min-width: 720px; }
      .reef-health-observation-box { grid-template-columns: 1fr; }
      .reef-observation-row { grid-template-columns: 1fr; gap: 0.35rem; padding: 0.48rem 0.1rem; }
      .reef-observation-row input, .reef-observation-row select { max-width: none; }
    }
  `;
}

async function waitForTrainingWorkspace() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (els.reefTrainingWorkspace && !els.reefTrainingWorkspace.hidden) return;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

function openSeaweedWorkspace() {
  document.getElementById("reefSeaweedTab")?.click();
}

async function rpc(name, args = {}, signal = null) {
  const request = authClient.rpc(name, args);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw error;
  return Array.isArray(data) ? data[0] || {} : data;
}

function kenyaNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type)?.value || "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

function nullablePositiveNumber(value) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 && number <= 100000 ? number : null;
}

function nullableNumber(value) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function textOrNull(value) {
  const text = String(value || "").trim();
  return text || null;
}

function formatBytes(bytes) {
  const number = Number(bytes || 0);
  if (number < 1024 * 1024) return `${Math.max(1, Math.round(number / 1024))} KB`;
  return `${(number / (1024 * 1024)).toFixed(1)} MB`;
}

function createUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
}
