const CACHE_VERSION = "seaweed-harvest-collection-v198-growth-csv";
const NETWORK_TIMEOUT_MS = 5000;
const APP_SHELL = [
  "./",
  "./index.html",
  "./login.html",
  "./collection.html",
  "./my_details.html",
  "./process_record.html",
  "./process_record_photos.html",
  "./stabilization_packing.html",
  "./site_water_sample.html",
  "./mawimbi_ro_monitoring.html",
  "./stock_record_photos.html",
  "./site_water_sample_photos.html",
  "./reef_nursery.html",
  "./reef_nursery_seaweed_data.html",
  "./reef_nursery_training.html",
  "./reef_nursery_records.html",
  "./reef_seaweed_records.html",
  "./dryer_table.html",
  "./records.html",
  "./mawimbi_analysis.html",
  "./photos.html",
  "./deleted_records.html",
  "./historical_records.html",
  "./dataset_dashboard.html",
  "./today.html",
  "./admin_suggestions.html",
  "./admin_forms.html",
  "./reset_password.html",
  "./privacy.html",
  "./favicon.ico",
  "./manifest.webmanifest",
  "./assets/css/ag.css",
  "./assets/css/mawimbi_analysis.css",
  "./assets/css/form_foundation.css",
  "./assets/css/site_water_sample.css",
  "./assets/css/stock_photos.css",
  "./assets/css/mawimbi_photo_actions.css",
  "./assets/css/reef_nursery.css",
  "./assets/css/reef_nursery_wp01.css",
  "./assets/css/reef_nursery_wp02.css",
  "./assets/css/reef_nursery_wp03.css",
  "./assets/css/reef_nursery_wp04.css",
  "./assets/css/reef_nursery_wp06.css",
  "./assets/css/dataset_dashboard.css",
  "./assets/css/historical_records.css",
  "./assets/css/dryer_table.css",
  "./assets/css/dryer_payments_mobile.css",
  "./assets/css/form_manager.css",
  "./assets/images/seaweed-harvest-logo.png",
  "./assets/images/seaweed-harvest-icon-1024.png",
  "./assets/images/seaweed-harvest-icon-192.png",
  "./assets/images/seaweed-harvest-icon-512.png",
  "./assets/images/seaweed-harvest-icon-maskable-512.png",
  "./assets/images/seaweed-harvest-apple-touch-icon.png",
  "./assets/images/dryer/bati-table-layout.svg",
  "./assets/images/dryer/dryer-back-reference.svg",
  "./assets/images/dryer/dryer-bay-reference.svg",
  "./assets/images/dryer/dryer-cover-reference.svg",
  "./assets/js/pwa_bootstrap.js",
  "./assets/js/auth_client.js",
  "./assets/js/connection_status.js",
  "./assets/js/vendor/supabase-js.esm.js",
  "./assets/js/login_page.js",
  "./assets/js/collection_form.js",
  "./assets/js/my_details_page.js",
  "./assets/js/dashboard_preferences.js",
  "./assets/js/process_record_form.js",
  "./assets/js/process_record_photos.js",
  "./assets/js/process_timestamps.mjs",
  "./assets/js/suggested_input.js",
  "./assets/js/stabilization_packing_form.js",
  "./assets/js/stabilization_stock_removal.js",
  "./assets/js/stabilization_stock_ledger.js",
  "./assets/js/stabilization_stock_lookup.js",
  "./assets/js/stabilization_stock_runtime_bridge.js",
  "./assets/js/site_water_sample_form.js",
  "./assets/js/mawimbi_ro_monitoring.js",
  "./assets/js/stock_photo_upload.js",
  "./assets/js/stock_record_photos.js",
  "./assets/js/site_water_sample_photos.js",
  "./assets/js/reef_nursery_boot.js",
  "./assets/js/reef_nursery_site_capture.js",
  "./assets/js/reef_nursery_growth_export.js",
  "./assets/js/reef_sample_rope_stage_photos.js",
  "./assets/js/reef_nursery_site_capture_math.js",
  "./assets/js/reef_mkwiro_raft_labels.js",
  "./assets/js/reef_nursery_workspace_tabs.js",
  "./assets/js/reef_nursery_site_capture_records_hotfix.js",
  "./assets/js/reef_records_navigation_hotfix.js",
  "./assets/js/reef_seaweed_records_page.js",
  "./assets/js/reef_sample_rope_data_table.js",
  "./assets/js/reef_nursery_form.js",
  "./assets/js/reef_nursery_records.js",
  "./assets/js/reef_nursery_training_rpc_guard.js",
  "./assets/js/reef_nursery_training_dom_guard.js",
  "./assets/js/reef_nursery_training_optional_participants.js",
  "./assets/js/reef_nursery_training_public.js",
  "./assets/js/reef_nursery_training_entry_bridge.js",
  "./assets/js/reef_nursery_delete_hotfix.js",
  "./assets/js/reef_nursery_cleanup.js",
  "./assets/js/reef_nursery_seaweed.js",
  "./assets/js/reef_nursery_seaweed_math.js",
  "./assets/js/reef_nursery_inspection.js",
  "./assets/js/reef_nursery_records_unified.js",
  "./assets/js/reef_nursery_report_enhancements.js",
  "./assets/js/reef_review_matrix_collaboration.js",
  "./assets/js/dryer_table_bootstrap.js",
  "./assets/js/dryer_table_open_edit.js",
  "./assets/js/dryer_table_ra_name.js",
  "./assets/js/dryer_table_shed_locations.js",
  "./assets/js/dryer_table_config.js",
  "./assets/js/dryer_table_form.js",
  "./assets/js/dryer_table_levels.js",
  "./assets/js/dryer_cycle_integrity.js",
  "./assets/js/dryer_table_language.js",
  "./assets/js/records_page.js",
  "./assets/js/mawimbi_analysis.js",
  "./assets/js/photos_page.js",
  "./assets/js/photos_page_v4.js",
  "./assets/js/deleted_records_page.js",
  "./assets/js/photo_viewer.js",
  "./assets/js/photo_viewer_v3.js",
  "./assets/js/farmer_card.js",
  "./assets/js/dataset_dashboard_page.js",
  "./assets/js/historical_records_page.js",
  "./assets/js/admin_page.js",
  "./assets/js/moon_calendar.js",
  "./assets/js/app_navigation.js",
  "./assets/js/admin_suggestions.js",
  "./assets/js/form_manager_page.js",
  "./assets/js/favorite_forms.js",
  "./assets/js/print_worksheet.js",
  "./assets/js/app_transition.js",
  "./assets/js/collection_language.js",
  "./assets/js/offline_store.js",
  "./assets/js/offline_sync.js",
  "./assets/js/operation_feedback.js",
  "./assets/js/today_page.js",
  "./assets/js/today_record_tabs.js",
  "./assets/js/reset_password_page.js",
  "./assets/js/config.js",
  "./assets/js/site_feedback.js",
  "./assets/js/fixed_table_scrollbar.js",
  "./assets/js/supabase_client.js",
  "./assets/js/vendor/jspdf.umd.min.js",
  "./assets/js/vendor/jsQR.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(APP_SHELL);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith("seaweed-harvest-collection-") && key !== CACHE_VERSION)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Private metrics must never enter the offline cache. HTML is only a shell;
  // the actual released values are fetched via authenticated Supabase RPCs.
  if (url.origin === self.location.origin
      && (url.pathname.endsWith("/cosme_metrics.html")
          || url.pathname.startsWith("/api/cosme_metrics/"))) return;
  if (url.hostname.endsWith("supabase.co")) return;
  if (url.pathname.endsWith(".apk") || url.pathname.endsWith(".aab") || url.pathname.includes("/downloads/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "./collection.html"));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
  }
});

async function networkFirst(request, fallbackUrl = null) {
  const cache = await caches.open(CACHE_VERSION);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response && (response.ok || response.type === "opaque")) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl, { ignoreSearch: true });
      if (fallback) return fallback;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
