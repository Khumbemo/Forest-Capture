// src/main.js

import { t, setLanguage, walkDOMAndTranslate } from './modules/i18n.js';
import { $, $$, toast, switchScreen, dismissSplash, showLogin, hideLogin, updateClock, updateOnlineDot, updateConnectivityBanner, fcConfirm, fcPrompt } from './modules/ui.js';
import { Store, loadSettings, saveSettings, getTheme, setTheme, getBrightness, setBrightness, resetUserRef, migrateFromLocalStorage, migrateInlineMedia, clearUserCache, recordUserProfile } from './modules/storage.js';
import { startGPS, fmtCoords, curPos } from './modules/gps.js';
import { fetchWeather } from './modules/weather.js';
import { refreshDataRecords, createNewSurvey, populateSurveySelector } from './modules/survey.js';
import { SYMBOLS } from './modules/symbols.js';
import { initMap, locateMe, setMapLayer, addWaypoint } from './modules/map.js';
import { refreshWpList } from './modules/waypoints.js';
import { addSpeciesEntry, refreshQuadratTable, init as initQuadrat } from './modules/quadrat.js';
import { addIntercept, refreshTransectTable, init as initTransect } from './modules/transect.js';
import { loadEnvData, init as initEnv } from './modules/environment.js';
import { loadDistData, loadCBIData, init as initDisturb } from './modules/disturbance.js';
import { refreshPhotos, refreshAudio, init as initMedia } from './modules/media.js';
import { refreshNotes, init as initNotes } from './modules/notes.js';
import { refreshAnalytics } from './modules/analytics.js';
import { refreshPreview, exportSurveyCSV, exportSurveyJSON, exportAllSurveysCSV, exportGPX, generateReport, backupAll, restoreData } from './modules/export.js';
import { initCompareScreen, init as initCompare } from './modules/analytics-compare.js';
import { initHerbarium, init as initHerbariumListeners } from './modules/herbarium.js';
import { initInvasive, init as initInvasiveListeners } from './modules/invasive.js';
import { init as initGermplasm, onScreenEnter as germplasmEnter } from './modules/germplasm.js';
import { initLight, init as initLightListeners } from './modules/light.js';
import { addPrismTally, refreshPrismTable, init as initPrism } from './modules/prism.js';
import { initBackgrounds } from './modules/backgrounds.js';
import { init as initClinometer, onScreenEnter as clinometerEnter, onScreenLeave as clinometerLeave } from './modules/clinometer.js';
import { init as initCalculation } from './modules/calculation.js';
import { init as initForestExport } from './modules/forest-capture-export.js';
import { ensureAuth, EmailLogin, EmailSignup, AppSignOut, AppDeleteAccount } from './modules/firebase.js';
import { initAI, onChatScreenEnter } from './modules/ai.js';
import { start as startCompass, stop as stopCompass } from './modules/compass.js';
import { renderEditDataList, init as initEditData } from './modules/edit-data.js';


// ===== GLOBAL CRASH PROTECTION =====
// Prevents the app from ever showing a white screen due to unhandled errors.
window.onerror = function (msg, src, line, col, err) {
  console.error('[FC CrashGuard] Uncaught error:', msg, 'at', src, line, col);
  try {
    const toast = document.querySelector('.toast');
    if (!toast) {
      const t = document.createElement('div');
      t.className = 'toast';
      t.textContent = 'An error occurred. Your data is safe.';
      t.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:rgba(239,68,68,0.9);color:#fff;padding:12px 20px;border-radius:8px;z-index:99999;font-size:0.85rem;';
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 5000);
    }
  } catch (_) { /* last resort — don't let the handler itself crash */ }
  return true; // Prevents the browser default error overlay
};

window.addEventListener('unhandledrejection', function (e) {
  console.error('[FC CrashGuard] Unhandled promise rejection:', e.reason);
  e.preventDefault(); // Suppress the default browser error for async crashes
});

// ===== INIT =====

async function initApp() {
  // Always set up listeners first — MUST work even if auth is slow
  setupEventListeners();
  initBackgrounds();

  try {
    // Request persistent storage to block Safari 7-day wipe
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().then(granted => {
        if (!granted) console.warn('App: Persistent storage denied or unsupported.');
      });
    }

    await migrateFromLocalStorage();
    // Move any inline base64 photos/audio out of survey docs into MediaStore
    await migrateInlineMedia();


    toast('Connecting...', false);
    await ensureAuth();

    // Load settings gracefully — don't let offline Firestore kill the init flow
    try {
      await loadAppData();
    } catch (settingsErr) {
      console.warn('App: Settings load failed (offline?), using defaults', settingsErr.message);
      // Apply safe defaults so the app is still usable
      applyTheme('night');
      applyBrightness(100);
    }

    await Store.getSurveys();

    await populateSurveySelector();

    toast('App Ready', false);
  } catch (e) {
    console.error('App: Init error', e);
    // Show a non-scary message — the app is still usable with cached data
    toast('Working offline — cached data loaded', false);
  }

  // Always dismiss splash after init completes (success or failure)
  dismissSplash();

  startGPS(onGPSUpdate, onGPSError);
  startCompass();
  setInterval(updateClock, 1000);

  updateClock();
  window.addEventListener('online', () => {
    updateOnlineDot();
    _updateWelcomeStatus();
  });
  window.addEventListener('offline', () => {
    updateOnlineDot();
    _updateWelcomeStatus();
  });
  setTimeout(updateOnlineDot, 500);
  setTimeout(updateConnectivityBanner, 600);
  setTimeout(_updateWelcomeStatus, 700);
  // Expose for smoke tests — zero production impact.
  window.__fc = { updateConnectivityBanner };

  // Show login if no valid Firebase session exists.
  // The user can always dismiss login with "Continue Offline" and use the app fully.
  const storedUser = JSON.parse(localStorage.getItem('fc_user') || 'null');
  if (!storedUser || !storedUser.uid) {
    localStorage.removeItem('fc_user'); // clear stale anonymous entry
    // Create a temporary anonymous session so the app is immediately usable
    const anonId = 'anon_' + Date.now();
    localStorage.setItem('fc_user', JSON.stringify({ uid: anonId, email: null, anonymous: true, time: Date.now() }));
    // Show login after splash fades, but it's dismissible via "Continue Offline"
    setTimeout(showLogin, 2900);
  } else if (!storedUser.email || storedUser.anonymous) {
    setTimeout(showLogin, 2900);
  }

  // Seed initial history state so popstate always has valid data
  if (!history.state || !history.state.screen) {
    history.replaceState({ screen: 'screenDashboard' }, '', '#screenDashboard');
  }

  // Initial species/intercept entry
  addSpeciesEntry();
  addIntercept();
  addPrismTally();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

async function loadAppData() {
  applyTheme(await getTheme());
  applyBrightness(await getBrightness());
  const settings = await loadSettings();

  // Load and apply system language immediately
  if (settings.settingLanguage) {
    setLanguage(settings.settingLanguage);
  }
  walkDOMAndTranslate();

  // Load and apply unit system immediately
  if (settings.settingUnitSystem) {
    import('./modules/ui.js').then(ui => ui.applyUnitSystem(settings.settingUnitSystem));
  }

  Object.entries(settings).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = val;
    else el.value = val;
  });
}

function friendlyAuthError(code) {
  const map = {
    'auth/invalid-email': 'Invalid email address.',
    'auth/user-not-found': 'No account with that email. Please Register first.',
    'auth/wrong-password': 'Incorrect password.',
    'auth/invalid-credential': 'Incorrect email or password.',
    'auth/email-already-in-use': 'This email is already registered. Try Sign In.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/network-request-failed': 'No internet connection. Please try again.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment.',
  };
  return map[code] || 'Authentication error. Please try again.';
}

function applyTheme(t) {
  if (t === 'night') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  $$('.theme-card').forEach(c => c.classList.toggle('active-theme', c.dataset.theme === t));
}

function applyBrightness(v) {
  document.documentElement.style.setProperty('--brightness', v / 100);
  if ($('#brightnessValue')) $('#brightnessValue').textContent = v + '%';
  if ($('#brightnessSlider')) $('#brightnessSlider').value = v;
}

function onGPSUpdate(pos) {
  const fmt = fmtCoords(pos.lat, pos.lng, $('#settingCoordFormat')?.value || 'dd');
  if ($('#teleCoords')) $('#teleCoords').textContent = fmt;
  if ($('#teleLocation')) {
    const teleLoc = $('#teleLocation');
    teleLoc.textContent = `${SYMBOLS.precision}${Math.round(pos.acc)}${SYMBOLS.elevation} Precision`;
    if (pos.acc > 15) {
      teleLoc.style.color = 'var(--amber)';
      teleLoc.textContent += ' ⚠️ (Low)';
    } else {
      teleLoc.style.color = '';
    }
  }
  if ($('#teleAlt') && pos.alt !== null) $('#teleAlt').textContent = `${Math.round(pos.alt)} ${SYMBOLS.elevation}`;
  if ($('#gpsOptionCoords')) $('#gpsOptionCoords').textContent = fmt;
  if ($('#gpsOptionAcc')) $('#gpsOptionAcc').textContent = pos.acc ? `${SYMBOLS.precision}${Math.round(pos.acc)} m` : `${SYMBOLS.precision}--- m`;
  if ($('#gpsOptionAlt')) $('#gpsOptionAlt').textContent = pos.alt !== null ? `${Math.round(pos.alt)} m` : `--- m`;
  if ($('#gpsOptionStatus')) $('#gpsOptionStatus').textContent = 'ACTIVE';
  // Update UTM field
  const utmFmt = fmtCoords(pos.lat, pos.lng, 'utm');
  if ($('#gpsOptionUTM')) $('#gpsOptionUTM').textContent = utmFmt;

  // Hide manual input if we truly have a GPS fix (denoted by acc > 0, since manual is 0)
  if ($('#gpsOfflineManualInput') && pos.acc !== 0) {
    $('#gpsOfflineManualInput').style.display = 'none';
  }

  // ─── AUTO-FILL GPS FIELDS WHEN SIGNAL IS AVAILABLE ───
  // Auto-fill coordinate inputs across all forms if they are empty or were auto-filled previously
  autoFillGPSField('#quadratGPS', fmt, pos.acc);
  autoFillGPSField('#transectStartGPS', fmt, pos.acc);
  autoFillGPSField('#herbGPS', pos.alt !== null
    ? fmt + ` (${Math.round(pos.alt)}m)`
    : fmt, pos.acc);
  // Auto-fill waypoint lat/lng fields
  autoFillGPSField('#waypointLat', pos.lat.toFixed(6), pos.acc);
  autoFillGPSField('#waypointLng', pos.lng.toFixed(6), pos.acc);
  // Auto-fill survey location input if it's empty
  if ($('#surveyLocation') && !$('#surveyLocation').value.trim()) {
    $('#surveyLocation').dataset.autoFilled = 'true';
    $('#surveyLocation').value = fmt;
  }

  // Mark GPS-equipped buttons with a green indicator
  _setGPSButtonState(true);

  fetchWeather(pos.lat, pos.lng, w => {
    if (w) {
      if ($('#teleTemp')) $('#teleTemp').textContent = `${w.temp}${SYMBOLS.temperature}`;
      if ($('#teleWeatherDesc')) $('#teleWeatherDesc').textContent = w.desc;
      if ($('#teleHumidity')) $('#teleHumidity').textContent = `${w.humidity}%`;
      if ($('#teleWind')) $('#teleWind').textContent = `Wind: ${w.wind} km/h`;
    } else {
      // Fallback for offline or error
      if ($('#teleTemp')) $('#teleTemp').textContent = 'Offline';
    }
  });
}

/**
 * Auto-fill a GPS text input. Only fills if the field is empty or was previously
 * auto-filled (tracked via data-auto-filled attribute). This allows manual overrides
 * to be preserved.
 */
function autoFillGPSField(selector, value, acc = 0) {
  const el = $(selector);
  if (!el) return;
  // Only auto-fill if field is empty OR was auto-filled before (not manually edited)
  if (!el.value.trim() || el.dataset.autoFilled === 'true') {
    el.value = value;
    el.dataset.autoFilled = 'true';
    if (acc > 15) {
      el.style.borderColor = 'var(--amber)';
      el.title = 'Warning: Low GPS precision (>15m)';
    } else {
      el.style.borderColor = '';
      el.title = '';
    }
  }
}

/**
 * Visual feedback: update GPS fill buttons to show whether GPS signal is active.
 * When GPS is active, buttons show a green pulse; when not, they show a grey state.
 */
function _setGPSButtonState(hasSignal) {
  const gpsBtns = ['#btnQuadratGPS', '#btnTransectStartGPS', '#btnTransectEndGPS', '#btnHerbGPS', '#btnWaypointGPS'];
  gpsBtns.forEach(sel => {
    const btn = $(sel);
    if (!btn) return;
    if (hasSignal) {
      btn.classList.add('gps-active');
      btn.title = 'GPS Active — tap to fill';
    } else {
      btn.classList.remove('gps-active');
      btn.title = 'No GPS signal — enter manually';
    }
  });
}

function onGPSError(msg) {
  if ($('#gpsOptionStatus')) $('#gpsOptionStatus').textContent = msg;
  _setGPSButtonState(false);

  // Show manual GPS override input
  if ($('#gpsOfflineManualInput')) {
    $('#gpsOfflineManualInput').style.display = 'block';
  }
}

/**
 * Updates the dashboard welcome subtitle to reflect the current connectivity status.
 */
function _updateWelcomeStatus() {
  const subtitle = $('.welcome-subtitle');
  if (!subtitle) return;
  if (navigator.onLine) {
    subtitle.textContent = 'Online · GPS auto-fill enabled · Session active';
    subtitle.style.color = '';
  } else {
    subtitle.textContent = 'Offline · Manual entry mode · Data saved locally';
    subtitle.style.color = 'var(--amber)';
  }
}

const screenCallbacks = {
  screenDashboard: () => { updateBars(); startCompass(); },
  screenToolbar: () => { updateBars(); stopCompass(); }, // Added callback for Toolbar to refresh data
  screenData: () => { refreshDataRecords(); stopCompass(); },
  screenEditData: () => { renderEditDataList(); stopCompass(); },
  screenMap: () => { setTimeout(initMap, 100); refreshWpList(); stopCompass(); },
  screenQuadrat: () => { refreshQuadratTable(); stopCompass(); },
  screenTransect: () => { refreshTransectTable(); stopCompass(); },
  screenEnvironment: () => { loadEnvData(); stopCompass(); },
  screenDisturbCBI: () => { loadDistData(); loadCBIData(); stopCompass(); },
  screenPhotos: () => { refreshPhotos(); refreshNotes(); refreshAudio(); stopCompass(); },
  screenAnalytics: () => {
    Store.getActive().then(s => refreshAnalytics(s));
    initCompareScreen();
    stopCompass();
  },
  screenHerbarium: () => { initHerbarium(); stopCompass(); },
  screenInvasive: () => { initInvasive(); stopCompass(); },
  screenLight: () => { initLight(); stopCompass(); },
  screenGermplasm: () => { germplasmEnter(); stopCompass(); },
  screenPrism: () => { refreshPrismTable(); stopCompass(); },
  screenClinometer: () => { clinometerEnter(); stopCompass(); },
  screenExport: () => { refreshPreview(); stopCompass(); },
  screenChat: () => { updateBars(); stopCompass(); onChatScreenEnter(); }
};
// Expose for cross-module navigation (e.g., survey.js data record clicks)
window._fcScreenCallbacks = screenCallbacks;

async function updateBars() {
  try {
    const s = await Store.getActive();
    const n = s ? s.name : 'No survey';
    ['mapSurveyName', 'quadratSurveyName', 'envSurveyName', 'distSurveyName', 'photoSurveyName', 'exportSurveyName', 'analyticsSurveyName', 'transectSurveyName', 'herbSurveyName', 'germSurveyName', 'prismSurveyName', 'clinoSurveyName', 'chatSurveyName', 'invSurveyName', 'lightSurveyName'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = n;
    });
    await populateSurveySelector();
  } catch (e) {
    console.error('updateBars error:', e);
  }
}

function setupEventListeners() {
  // Global Hardware Back Button (Popstate) Hook
  window.addEventListener('popstate', (e) => {
    if (e.state && e.state.screen) {
      switchScreen(e.state.screen, screenCallbacks, false);
    } else {
      // Default to dashboard — never let popstate leave the app
      switchScreen('screenDashboard', screenCallbacks, false);
    }
  });

  // Prevent app exit on hardware back button during tool usage.
  // NEVER relies on window.history.back() which can underflow and exit the app.
  // Instead, directly navigate to the appropriate parent screen.
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener('backButton', ({ canGoBack }) => {
      // Check if settings panel is open — close it first
      const settingsPanel = $('#settingsPanel');
      if (settingsPanel && settingsPanel.classList.contains('show')) {
        $('#settingsOverlay')?.classList.remove('show');
        settingsPanel.classList.remove('show');
        return;
      }

      // Check if any modal is open — close it first
      const openModal = document.querySelector('.modal-overlay.show, .fc-modal-overlay.show');
      if (openModal) {
        openModal.classList.remove('show');
        return;
      }

      // Check if login screen is visible — dismiss it
      const loginScreen = $('#loginScreen');
      if (loginScreen && loginScreen.style.display === 'flex') {
        // Don't dismiss login — just ignore back on login
        return;
      }

      const curScreen = document.querySelector('.screen.active');
    const ROOT_SCREENS = ['screenDashboard', 'screenToolbar', 'screenData', 'screenChat'];

      if (curScreen && !ROOT_SCREENS.includes(curScreen.id)) {
        // Inside a tool screen → go back to Tools menu (NOT history.back())
        switchScreen('screenToolbar', screenCallbacks);
      } else if (curScreen && curScreen.id === 'screenData') {
        // On Data screen → go to Home
        switchScreen('screenDashboard', screenCallbacks);
      } else if (curScreen && curScreen.id === 'screenToolbar') {
        // On Tools screen → go to Home
        switchScreen('screenDashboard', screenCallbacks);
      } else {
        // On Home screen — only then allow app exit
        window.Capacitor.Plugins.App.exitApp();
      }
    });
  }

  // FIX #4: Back button in header — navigates directly instead of history.back()
  // to prevent accidental app exit if history stack is shallow.
  $('#btnHeaderBack')?.addEventListener('click', () => {
    const curScreen = document.querySelector('.screen.active');
    const ROOT_SCREENS = ['screenDashboard', 'screenToolbar', 'screenData', 'screenChat'];
    if (curScreen && !ROOT_SCREENS.includes(curScreen.id)) {
      // Inside a tool → go back to Tools menu
      switchScreen('screenToolbar', screenCallbacks);
    } else {
      // On a root screen → go to Home
      switchScreen('screenDashboard', screenCallbacks);
    }
  });

  // Global Swipe Gestures for Fluid Navigation
  let touchStartX = 0;
  let touchEndX = 0;

  document.addEventListener('touchstart', e => {
    // Only capture 1 touch
    if (e.changedTouches.length === 1) {
      touchStartX = e.changedTouches[0].screenX;
    }
  }, { passive: true });

  document.addEventListener('touchend', e => {
    if (e.changedTouches.length === 1) {
      touchEndX = e.changedTouches[0].screenX;
      handleSwipe();
    }
  }, { passive: true });

  const handleSwipe = () => {
    const swipeDist = touchEndX - touchStartX;
    if (Math.abs(swipeDist) < 60) return; // Threshold of 60px

    const FC_FLOW = ['screenDashboard', 'screenToolbar', 'screenData', 'screenChat'];
    const curScreen = document.querySelector('.screen.active');
    // Only allow swipe if we are in one of the main flow screens
    if (!curScreen || !FC_FLOW.includes(curScreen.id)) return;

    let idx = FC_FLOW.indexOf(curScreen.id);
    if (swipeDist < 0 && idx < FC_FLOW.length - 1) {
      // Swipe left -> Next screen (e.g. Home to Tools)
      switchScreen(FC_FLOW[idx + 1], screenCallbacks);
    } else if (swipeDist > 0 && idx > 0) {
      // Swipe right -> Prev screen (e.g. Tools to Home)
      switchScreen(FC_FLOW[idx - 1], screenCallbacks);
    }
  };

  // Use event delegation for nav buttons in footer to be more resilient
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-btn');
    if (btn && btn.dataset.screen) {
      e.preventDefault();
      switchScreen(btn.dataset.screen, screenCallbacks);
    }
  });

  // FIX #13: All tool cards now use data-screen (unified with nav buttons).
  // Previously used data-tool which was inconsistent and required two separate selectors.
  document.addEventListener('click', (e) => {
    const card = e.target.closest('.stat-card[data-screen]');
    if (card) {
      const screenId = card.getAttribute('data-screen');
      // Only handle tool screens (not root nav screens)
      const ROOT = ['screenDashboard', 'screenToolbar', 'screenData', 'screenChat'];
      if (screenId && !ROOT.includes(screenId)) switchScreen(screenId, screenCallbacks);
    }
  });

  // FIX #10: Telemetry dashboard cards navigate to relevant tools on click.
  document.getElementById('teleCardLocation')?.addEventListener('click', () => switchScreen('screenMap', screenCallbacks));
  document.getElementById('teleCardAlt')?.addEventListener('click', () => switchScreen('screenMap', screenCallbacks));
  document.getElementById('teleCardTemp')?.addEventListener('click', () => switchScreen('screenEnvironment', screenCallbacks));
  document.getElementById('teleCardHumidity')?.addEventListener('click', () => switchScreen('screenEnvironment', screenCallbacks));
  document.getElementById('teleCardAspect')?.addEventListener('click', () => {
    // If it's a non-touch screen (desktop), we let the manual click simulation run in compass.js
    if ('ontouchstart' in window) {
      switchScreen('screenClinometer', screenCallbacks);
    }
  });
  document.getElementById('teleCardSlope')?.addEventListener('click', () => {
    // If it's a non-touch screen (desktop), we let the manual click simulation run in compass.js
    if ('ontouchstart' in window) {
      switchScreen('screenClinometer', screenCallbacks);
    }
  });


  $('#btnToolOfflineMap')?.addEventListener('click', () => {
     switchScreen('screenMap', screenCallbacks);
    // Give it a tiny delay to allow the map screen and panel to initialize if it's the first time
    setTimeout(() => {
      const panelBody = $('#offlinePanelBody');
      if (panelBody && panelBody.style.display === 'none') {
        $('#offlinePanelToggle')?.click();
      }
    }, 100);
  });

  // Survey Selector
  $('#surveySelector')?.addEventListener('change', async (e) => {
    const id = e.target.value;
    if (id) {
      await Store.setActive(id);
      await updateBars();
      toast('Survey switched');
    }
  });

  // Login — Firebase Email Auth with client-side rate limiting
  let _authAttempts = 0;
  let _authLockoutUntil = 0;
  const AUTH_MAX_ATTEMPTS = 5;
  const AUTH_LOCKOUT_MS = 30000; // 30 seconds

  function setLoginError(msg) {
    const el = document.getElementById('loginError');
    if (el) el.textContent = msg;
  }

  function _checkAuthRateLimit() {
    if (Date.now() < _authLockoutUntil) {
      const secs = Math.ceil((_authLockoutUntil - Date.now()) / 1000);
      setLoginError(`Too many attempts. Please wait ${secs}s.`);
      return false;
    }
    if (_authAttempts >= AUTH_MAX_ATTEMPTS) {
      _authLockoutUntil = Date.now() + AUTH_LOCKOUT_MS;
      _authAttempts = 0;
      setLoginError('Too many attempts. Please wait 30 seconds.');
      return false;
    }
    return true;
  }

  $('#btnSignIn')?.addEventListener('click', async () => {
    if (!_checkAuthRateLimit()) return;
    const email = $('#loginEmail')?.value?.trim();
    const pwd = $('#loginPassword')?.value;
    if (!email || !pwd) { setLoginError('Please enter your email and password.'); return; }
    if (!$('#gdprConsent')?.checked) { setLoginError('You must agree to the Privacy Policy to continue.'); return; }
    setLoginError('');
    _authAttempts++;
    $('#btnSignIn').disabled = true;
    $('#btnSignIn').textContent = 'Signing in…';
    try {
      resetUserRef();
      const user = await EmailLogin(email, pwd);
      _authAttempts = 0; // Reset on success
      localStorage.setItem('fc_user', JSON.stringify({ uid: user.uid, email: user.email, time: Date.now() }));
      recordUserProfile(user);
      hideLogin();
      toast(`Welcome back, ${user.email}`);
      setTimeout(() => location.reload(), 1500);
    } catch (err) {
      console.error('Sign-in error:', err);
      setLoginError(friendlyAuthError(err.code));
    } finally {
      $('#btnSignIn').disabled = false;
      $('#btnSignIn').textContent = 'Sign In';
    }
  });

  $('#btnRegister')?.addEventListener('click', async () => {
    if (!_checkAuthRateLimit()) return;
    const email = $('#loginEmail')?.value.trim();
    const pwd = $('#loginPassword')?.value;
    if (!email || !pwd) { setLoginError('Please enter your email and password.'); return; }
    if (pwd.length < 6) { setLoginError('Password must be at least 6 characters.'); return; }
    if (!$('#gdprConsent')?.checked) { setLoginError('You must agree to the Privacy Policy to register.'); return; }
    setLoginError('');
    _authAttempts++;
    $('#btnRegister').disabled = true;
    $('#btnRegister').textContent = 'Creating…';
    try {
      resetUserRef();
      const user = await EmailSignup(email, pwd);
      _authAttempts = 0; // Reset on success
      localStorage.setItem('fc_user', JSON.stringify({ uid: user.uid, email: user.email, time: Date.now() }));
      recordUserProfile(user);
      hideLogin();
      toast(`Account created! Welcome, ${user.email}`);
      setTimeout(() => location.reload(), 1500);
    } catch (err) {
      console.error('Register error:', err);
      setLoginError(friendlyAuthError(err.code));
    } finally {
      $('#btnRegister').disabled = false;
      $('#btnRegister').textContent = 'Register';
    }
  });

  // Skip Login / Continue Offline
  $('#btnSkipLogin')?.addEventListener('click', () => {
    // Ensure anonymous session exists
    const stored = JSON.parse(localStorage.getItem('fc_user') || 'null');
    if (!stored || !stored.uid) {
      const anonId = 'anon_' + Date.now();
      localStorage.setItem('fc_user', JSON.stringify({ uid: anonId, email: null, anonymous: true, time: Date.now() }));
    }
    // storage.js's getCurrentUidValue() memoizes its uid on first call and
    // never re-reads localStorage after that. If anything resolved it
    // before this point (e.g. an early loadSettings()/getSurveys() call
    // during boot), it would have run before fc_user existed and cached
    // the literal fallback string 'anonymous' for the rest of this page's
    // life — every save/read this session would then silently use a
    // different storage key than the anon_<id> one just established here,
    // making the data appear to vanish on the next reload. Clearing the
    // cache forces the next call to pick up the now-valid fc_user.uid.
    resetUserRef();
    hideLogin();
    toast('Working offline — data saved locally');
  });

  // Manual GP Override
  $('#btnSaveManualGPS')?.addEventListener('click', () => {
    const lat = parseFloat($('#gpsManualLat')?.value);
    const lng = parseFloat($('#gpsManualLng')?.value);
    if (isNaN(lat) || isNaN(lng)) return toast('Please enter valid coordinates');
    curPos.lat = lat;
    curPos.lng = lng;
    curPos.acc = 0; // manual override indicator
    curPos.alt = null;
    onGPSUpdate(curPos);
    toast('Global manual GPS override active');
  });

  // Survey
  $('#btnNewSurvey')?.addEventListener('click', () => {
    if ($('#surveyDate')) $('#surveyDate').value = new Date().toISOString().split('T')[0];
    if ($('#modalNewSurvey')) $('#modalNewSurvey').classList.add('show');
    if ($('#surveyName')) $('#surveyName').focus();
  });
  $('#btnCancelSurvey')?.addEventListener('click', () => $('#modalNewSurvey')?.classList.remove('show'));
  $('#btnSaveSurvey')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;

    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Creating...';

    try {
      const success = await createNewSurvey();
      if (success) {
        await updateBars();
        switchScreen('screenToolbar', screenCallbacks);
      }
    } catch (err) {
      console.error('Create survey error:', err);
      toast('Failed to create survey', true);
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  // Data filter
  $('#dataFilterType')?.addEventListener('change', refreshDataRecords);

  // Survey timer
  let surveyTimerInterval = null, surveyTimerStart = null;
  $('#btnSurveyTimer')?.addEventListener('click', () => {
    if (surveyTimerInterval) {
      clearInterval(surveyTimerInterval);
      surveyTimerInterval = null;
      const elapsed = Math.round((Date.now() - surveyTimerStart) / 1000);
      const m = Math.floor(elapsed / 60), s = elapsed % 60;
      toast(`Timer stopped — ${m}m ${s}s elapsed`);
      $('#btnSurveyTimer').textContent = '⏱️ Timer';
      $('#btnSurveyTimer').classList.remove('btn-danger');
    } else {
      surveyTimerStart = Date.now();
      surveyTimerInterval = setInterval(() => {
        const elapsed = Math.round((Date.now() - surveyTimerStart) / 1000);
        const m = Math.floor(elapsed / 60), s = elapsed % 60;
        $('#btnSurveyTimer').textContent = `⏱️ ${m}:${String(s).padStart(2, '0')}`;
      }, 1000);
      $('#btnSurveyTimer').classList.add('btn-danger');
      toast('Survey timer started');
    }
  });

  // Map
  $('#btnLocateMe')?.addEventListener('click', locateMe);
  $('#btnAddWaypoint')?.addEventListener('click', async () => {
    const n = await fcPrompt('Waypoint name:');
    if (n) await addWaypoint(n, 'plot');
  });
  // Save Waypoint button (explicit form submit button)
  $('#btnSaveWaypointManual')?.addEventListener('click', async () => {
    const n = $('#waypointName')?.value?.trim();
    if (!n) { toast('Enter waypoint name', true); return; }
    const manualLat = parseFloat($('#waypointLat')?.value);
    const manualLng = parseFloat($('#waypointLng')?.value);
    const lat = !isNaN(manualLat) ? manualLat : null;
    const lng = !isNaN(manualLng) ? manualLng : null;
    await addWaypoint(n, $('#waypointType')?.value || 'plot', $('#waypointNotes')?.value?.trim() || '', lat, lng);
    if ($('#waypointName')) $('#waypointName').value = '';
    if ($('#waypointNotes')) $('#waypointNotes').value = '';
    if ($('#waypointLat')) $('#waypointLat').value = '';
    if ($('#waypointLng')) $('#waypointLng').value = '';
    await refreshWpList();
    toast('Waypoint saved');
  });

  // GPS auto-fill button for waypoint lat/lng fields
  $('#btnWaypointGPS')?.addEventListener('click', () => {
    import('./modules/gps.js').then(gps => {
      if (gps.curPos.lat != null) {
        if ($('#waypointLat')) $('#waypointLat').value = gps.curPos.lat.toFixed(6);
        if ($('#waypointLng')) $('#waypointLng').value = gps.curPos.lng.toFixed(6);
        toast('GPS coordinates filled');
      } else {
        toast('No GPS signal — enter coordinates manually', true);
      }
    });
  });
  $('#btnMapSatellite')?.addEventListener('click', () => setMapLayer('sat'));
  $('#btnMapTerrain')?.addEventListener('click', () => setMapLayer('ter'));
  $('#btnMapHybrid')?.addEventListener('click', () => setMapLayer('hyb'));

  // Quadrat
  initQuadrat();

  // Transect
  initTransect();

  // Environment
  initEnv();

  // Disturbance
  initDisturb();

  // Media
  initMedia();

  // Herbarium
  initHerbariumListeners();

  // Invasive Species
  initInvasiveListeners();

  // Light Availability
  initLightListeners();

  // Notes
  initNotes();

  // Germplasm
  initGermplasm();

  // Edit Data
  initEditData();

  // Analytics Compare
  initCompare();

  // AI Agent (SylvX)
  initAI();

  // Prism
  initPrism();
  initCalculation();
  initForestExport();
  initClinometer();

  // Export
  $('#btnExportCSV')?.addEventListener('click', exportSurveyCSV);
  $('#btnExportJSON')?.addEventListener('click', exportSurveyJSON);
  $('#btnExportAllCSV')?.addEventListener('click', exportAllSurveysCSV);
  $('#btnExportGPX')?.addEventListener('click', exportGPX);
  $('#btnExportReport')?.addEventListener('click', generateReport);
  $('#btnBackupAll')?.addEventListener('click', backupAll);
  $('#btnBackupAllSettings')?.addEventListener('click', backupAll);
  $('#restoreInput')?.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try { await restoreData(file); } catch (err) { toast(err.message, true); }
    finally { e.target.value = ''; }
  });
  $('#restoreInputSettings')?.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try { await restoreData(file); } catch (err) { toast(err.message, true); }
    finally { e.target.value = ''; }
  });
  $('#btnDeleteCurrentSurvey')?.addEventListener('click', async () => {
    const s = await Store.getActive();
    if (!s) { toast('No active survey to delete'); return; }
    if (await fcConfirm(`Delete current survey "${s.name}" permanently?`)) {
      await Store.del(s.id);
      await updateBars();
      switchScreen('screenDashboard', screenCallbacks);
      toast('Survey deleted');
    }
  });
  $('#btnClearAll')?.addEventListener('click', async () => { if (await fcConfirm('Delete ALL surveys?')) { await Store.clearAll(); location.reload(); } });
  $('#btnClearAllSettings')?.addEventListener('click', async () => { if (await fcConfirm('Delete ALL data?')) { await Store.clearAll(); location.reload(); } });

  // FIX #20: Sign Out button in Settings panel.
  // Shows the account section once wired, so anonymous users never see it.
  const storedUser = JSON.parse(localStorage.getItem('fc_user') || 'null');
  const accountSection = document.getElementById('settingsAccountSection');
  const userEmailEl = document.getElementById('settingsUserEmail');
  const uidRow = document.getElementById('settingsUidRow');
  const userUidEl = document.getElementById('settingsUserUid');
  const btnDeleteAccount = $('#btnDeleteAccount');
  if (btnDeleteAccount) {
    btnDeleteAccount.addEventListener('click', async () => {
      const isConfirmed = await fcPrompt('Type "DELETE" to permanently destroy your cloud account and all synced data.', 'DELETE');
      if (isConfirmed) {
        toast('Deleting cloud account...', false);
        try {
          await AppDeleteAccount();
          toast('Account fully wiped.');
          window.location.reload();
        } catch (e) {
          toast('Error deleting account: ' + e.message, true);
        }
      }
    });
  }

  const btnSignOut = $('#btnSignOut');

  if (accountSection) accountSection.style.display = '';

  // Re-run on every language switch too (not just here at init) — the
  // labels are set via a one-off textContent assignment rather than being
  // walked by walkDOMAndTranslate() on every switch like the rest of the
  // DOM, so without this they'd stay stuck in whichever language was
  // active the first time this ran.
  const updateAccountStatusLabel = () => {
    if (storedUser && storedUser.email) {
      if (userEmailEl) userEmailEl.textContent = storedUser.email;
      if (btnSignOut) btnSignOut.textContent = t('Sign Out');
      if (uidRow) uidRow.style.display = '';
      if (userUidEl) userUidEl.textContent = storedUser.uid;
    } else {
      if (userEmailEl) userEmailEl.textContent = t('Offline Mode');
      if (uidRow) uidRow.style.display = 'none';
      if (btnSignOut) {
        btnSignOut.textContent = t('Log In');
        btnSignOut.classList.remove('btn-ghost');
        btnSignOut.classList.add('btn-primary');
        btnSignOut.style.border = 'none';
        btnSignOut.style.color = '#fff';
      }
    }
  };
  updateAccountStatusLabel();

  $('#btnCopyUid')?.addEventListener('click', async () => {
    if (!storedUser || !storedUser.uid) return;
    try {
      await navigator.clipboard.writeText(storedUser.uid);
      toast(t('Copied to clipboard'));
    } catch {
      toast(t('Could not copy — select and copy manually'), true);
    }
  });

  $('#btnSignOut')?.addEventListener('click', async () => {
    if (storedUser && storedUser.email) {
      if (await fcConfirm('Sign out? This securely wipes your local cache.')) {
        toast('Signing out...');
        await clearUserCache();
        resetUserRef();
        await AppSignOut();
        sessionStorage.removeItem('fc_login_dismissed');
        localStorage.removeItem('fc_login_dismissed');
        location.reload();
      }
    } else {
      // Log In logic for offline users
      sessionStorage.removeItem('fc_login_dismissed');
      localStorage.removeItem('fc_login_dismissed');
      location.reload();
    }
  });

  // Legacy sign-out button (kept for backward compatibility)
  $('#btnSignOutApp')?.addEventListener('click', async () => {
    if (await fcConfirm('Sign out? This securely wipes your local cache.')) {
      toast('Clearing local cache...');
      await clearUserCache();
      resetUserRef();
      await AppSignOut();
      sessionStorage.removeItem('fc_login_dismissed');
      localStorage.removeItem('fc_login_dismissed');
      location.reload();
    }
  });

  // Settings
  if ($('#btnSettings')) $('#btnSettings').addEventListener('click', () => {
    $('#settingsOverlay').classList.add('show');
    $('#settingsPanel').classList.add('show');
  });
  if ($('#btnSettingsClose')) $('#btnSettingsClose').addEventListener('click', () => {
    $('#settingsOverlay').classList.remove('show');
    $('#settingsPanel').classList.remove('show');
  });
  if ($('#settingsOverlay')) $('#settingsOverlay').addEventListener('click', () => {
    $('#settingsOverlay').classList.remove('show');
    $('#settingsPanel').classList.remove('show');
  });

  $$('.theme-card').forEach(c => {
    c.addEventListener('click', async () => {
      await setTheme(c.dataset.theme);
      applyTheme(c.dataset.theme);
      toast('Theme: ' + c.dataset.theme);
    });
  });

  if ($('#brightnessSlider')) $('#brightnessSlider').addEventListener('input', async e => {
    await setBrightness(+e.target.value);
    applyBrightness(+e.target.value);
  });

  $$('.settings-tab').forEach(b => b.addEventListener('click', () => {
    $$('.settings-tab').forEach(t => t.classList.remove('active'));
    $$('.settings-tab-pane').forEach(p => p.style.display = 'none');
    b.classList.add('active');
    const target = document.getElementById(b.dataset.tab);
    if (target) {
      target.style.display = 'block';
      target.classList.remove('hidden');
    }
  }));

  ['settingsGPSContinuous', 'settingLanguage', 'settingUnitSystem', 'settingMapTileUrl', 'settingGBIFEnabled', 'settingItalicSpecies', 'settingAutoSave', 'settingExportGPS', 'settingCoordFormat', 'settingsTaxonomyPack', 'settingsGeminiApiKey'].forEach(id => {
    const el = $('#' + id);
    if (!el) return;
    el.addEventListener('change', async () => {
      // Apply the user-visible effect immediately — these are local UI
      // preferences and must never wait on a cloud round-trip (which can
      // be slow, or simply unreachable) just to become visible.
      if (id === 'settingMapTileUrl') {
        import('./modules/map.js').then(m => m.setMapLayer(el.value));
      }
      if (id === 'settingLanguage') {
        setLanguage(el.value);
        walkDOMAndTranslate();
        updateAccountStatusLabel();
      }
      if (id === 'settingUnitSystem') {
        import('./modules/ui.js').then(ui => ui.applyUnitSystem(el.value));
      }

      // Persist in the background.
      const s = await loadSettings();
      s[id] = el.type === 'checkbox' ? el.checked : el.value;
      await saveSettings(s);
      toast('Setting saved', false);
    });
  });

  // Taxonomy Pack Download
  $('#btnDownloadTaxonomyPack')?.addEventListener('click', async () => {
    const sel = $('#settingsTaxonomyPack');
    const packId = sel.value;
    if (!packId) {
      toast('Please select a taxonomy pack first.', true);
      return;
    }
    const btn = $('#btnDownloadTaxonomyPack');
    const status = $('#taxPackStatus');
    btn.textContent = 'Downloading...';
    btn.disabled = true;
    status.textContent = `Fetching taxonomy pack: ${packId}...`;
    try {
      const res = await fetch(`./data/taxonomy/${packId}.json`);
      if (!res.ok) throw new Error('Pack not found on server.');
      const data = await res.json();
      
      const { idb } = await import('./modules/storage.js');
      await idb.set(`taxpack_${packId}`, JSON.stringify(data));
      
      status.textContent = `Successfully downloaded ${data.length} species for offline use.`;
      toast('Taxonomy pack ready for offline use.');
    } catch (e) {
      status.textContent = `Download failed: ${e.message}`;
      toast('Failed to download taxonomy pack.', true);
    } finally {
      btn.textContent = 'Download';
      btn.disabled = false;
    }
  });

  // Taxonomy Pack Upload
  $('#customTaxonomyUpload')?.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      let parseData = [];
      if (file.name.endsWith('.json')) {
        parseData = JSON.parse(text);
      } else if (file.name.endsWith('.csv')) {
        const rows = text.split('\n').filter(r => r.trim());
        const header = rows[0].toLowerCase();
        let sIdx = 0, cIdx = 1, fIdx = 2;
        if (header.includes('scientific')) {
          const hRow = rows[0].split(/[,\t;]/).map(x => x.trim().toLowerCase());
          sIdx = hRow.findIndex(x => x.includes('scientific') || x.includes('name'));
          cIdx = hRow.findIndex(x => x.includes('common'));
          fIdx = hRow.findIndex(x => x.includes('family'));
          rows.shift();
        }
        parseData = rows.map(r => {
          const parts = r.split(/[,\t;]/);
          return {
            scientific: parts[sIdx] ? parts[sIdx].trim() : "Unknown",
            common: cIdx >= 0 && parts[cIdx] ? parts[cIdx].trim() : "",
            family: fIdx >= 0 && parts[fIdx] ? parts[fIdx].trim() : ""
          };
        });
      }
      if (parseData.length === 0) throw new Error("Pack is empty or invalid format.");

      const { idb } = await import('./modules/storage.js');
      await idb.set('taxpack_custom', JSON.stringify(parseData));
      toast(`Loaded completely: ${parseData.length} species.`);
      if ($('#customTaxonomyStatus')) $('#customTaxonomyStatus').textContent = `Loaded ${parseData.length} custom flora records. Select "Custom Pack" upon Survey creation.`;
    } catch (err) {
      toast("Error parsing taxonomy pack: " + err.message, true);
    } finally {
      e.target.value = '';
    }
  });

  // Help accordion
  document.addEventListener('click', e => {
    const title = e.target.closest('.help-item-title');
    if (!title) return;
    const item = title.closest('.help-item');
    if (item) item.classList.toggle('open');
  });

  // Privacy Policy Modal
  $('#linkPrivacyPolicy')?.addEventListener('click', (e) => {
    e.preventDefault();
    $('#modalPrivacyPolicy')?.classList.add('show');
  });
  $('#btnAcceptPrivacy')?.addEventListener('click', () => {
    $('#modalPrivacyPolicy')?.classList.remove('show');
    if ($('#gdprConsent')) $('#gdprConsent').checked = true;
  });
}
