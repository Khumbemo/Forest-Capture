// src/modules/light.js — Understory Light Availability
//
// Records a paired lux reading (under-canopy + an open-sky reference taken
// at the same time) and derives %Light — the standard relative-illuminance
// method for estimating canopy light transmittance in the field: a single
// lux meter reading on its own is meaningless on a field day with shifting
// cloud cover, but the RATIO of a shaded reading to a simultaneous open
// reading cancels out that ambient variation.

import { $, toast, esc, fcConfirm } from './ui.js';
import { t } from './i18n.js';
import { Store } from './storage.js';
import { fillGPSField } from './gps.js';
import { ensureActiveSurvey } from './survey.js';

/**
 * %Light = under-canopy lux / open-reference lux × 100, to 1 decimal place.
 * Returns null for any input that can't produce a meaningful ratio — a
 * missing reading, a non-numeric value, a negative lux, or an open-reference
 * reading of 0 (which would divide by zero rather than indicate "no light").
 */
export function calcPercentLight(underCanopyLux, openReferenceLux) {
  const u = parseFloat(underCanopyLux);
  const o = parseFloat(openReferenceLux);
  if (isNaN(u) || isNaN(o) || u < 0 || o <= 0) return null;
  return Math.round((u / o) * 1000) / 10;
}

function updateLiveResult() {
  const u = $('#lightUnderCanopyLux').value;
  const o = $('#lightOpenReferenceLux').value;
  const pct = calcPercentLight(u, o);
  const el = $('#lightPercentResult');
  if (!el) return;
  el.textContent = pct === null ? '—' : `${pct}%`;
}

export function initLight() {
  const now = new Date();
  if (!$('#lightDate').value) $('#lightDate').value = now.toISOString().split('T')[0];
  if (!$('#lightTime').value) $('#lightTime').value = now.toTimeString().slice(0, 5);
  updateLiveResult();
  refreshLightTable();
}

function getFormData() {
  return {
    date: $('#lightDate').value,
    time: $('#lightTime').value,
    observer: $('#lightObserver').value.trim(),
    gps: $('#lightGPS').value.trim(),
    skyCondition: $('#lightSkyCondition').value,
    underCanopyLux: $('#lightUnderCanopyLux').value === '' ? null : parseFloat($('#lightUnderCanopyLux').value),
    openReferenceLux: $('#lightOpenReferenceLux').value === '' ? null : parseFloat($('#lightOpenReferenceLux').value),
    notes: $('#lightNotes').value.trim()
  };
}

export async function saveLight() {
  const s = await ensureActiveSurvey();
  if (!s) { toast(t('Could not start a survey — try again.'), true); return; }

  const data = getFormData();
  if (data.underCanopyLux === null || data.openReferenceLux === null) {
    toast(t('Both lux readings are required.'), true);
    return;
  }

  const percentLight = calcPercentLight(data.underCanopyLux, data.openReferenceLux);
  if (percentLight === null) {
    toast(t('Open reference lux must be a positive number.'), true);
    return;
  }
  data.percentLight = percentLight;

  if (!s.lightReadings) s.lightReadings = [];

  const editIdx = $('#btnSaveLight').dataset.editIdx;
  if (editIdx !== undefined && editIdx !== "") {
    s.lightReadings[parseInt(editIdx)] = data;
    toast(t('Light reading updated'));
    delete $('#btnSaveLight').dataset.editIdx;
    $('#btnSaveLight').textContent = t('Save to Survey');
  } else {
    s.lightReadings.push(data);
    toast(t('Light reading logged'));
  }

  await Store.update(s);

  $('#lightObserver').value = '';
  $('#lightGPS').value = '';
  $('#lightSkyCondition').value = '';
  $('#lightUnderCanopyLux').value = '';
  $('#lightOpenReferenceLux').value = '';
  $('#lightNotes').value = '';
  updateLiveResult();

  refreshLightTable();
}

export async function refreshLightTable() {
  const s = await Store.getActive();
  const tb = $('#lightTableBody');
  if (!tb) return;
  if (!s || !s.lightReadings || !s.lightReadings.length) {
    tb.innerHTML = `<tr><td colspan="5" class="table-empty">${t('No light readings logged')}</td></tr>`;
    return;
  }

  let r = '';
  s.lightReadings.forEach((lr, i) => {
    r += `<tr>
      <td>${lr.date || '—'}</td>
      <td>${esc(lr.underCanopyLux ?? '—')}</td>
      <td>${esc(lr.openReferenceLux ?? '—')}</td>
      <td>${lr.percentLight != null ? lr.percentLight + '%' : '—'}</td>
      <td class="action-btns">
        <button data-action="el" data-i="${i}" title="Edit" aria-label="Edit record">✏️</button>
        <button data-action="dl" data-i="${i}" title="Delete" aria-label="Delete record">🗑️</button>
      </td>
    </tr>`;
  });
  tb.innerHTML = r;

  tb.querySelectorAll('[data-action="el"]').forEach(b => {
    b.onclick = () => {
      const idx = +b.dataset.i;
      const lr = s.lightReadings[idx];
      $('#lightDate').value = lr.date || '';
      $('#lightTime').value = lr.time || '';
      $('#lightObserver').value = lr.observer || '';
      $('#lightGPS').value = lr.gps || '';
      $('#lightSkyCondition').value = lr.skyCondition || '';
      $('#lightUnderCanopyLux').value = lr.underCanopyLux ?? '';
      $('#lightOpenReferenceLux').value = lr.openReferenceLux ?? '';
      $('#lightNotes').value = lr.notes || '';
      updateLiveResult();

      $('#btnSaveLight').textContent = t('Update Record');
      $('#btnSaveLight').dataset.editIdx = idx;
      $('#screenLight').scrollTo({ top: 0, behavior: 'smooth' });
      toast(t('Light reading loaded for editing'));
    };
  });

  tb.querySelectorAll('[data-action="dl"]').forEach(b => {
    b.onclick = async () => {
      const idx = +b.dataset.i;
      if (!await fcConfirm('Delete this light reading?')) return;
      s.lightReadings.splice(idx, 1);
      await Store.update(s);
      refreshLightTable();
      toast(t('Light reading deleted'));
    };
  });
}

export function init() {
  $('#lightUnderCanopyLux')?.addEventListener('input', updateLiveResult);
  $('#lightOpenReferenceLux')?.addEventListener('input', updateLiveResult);
  $('#btnSaveLight')?.addEventListener('click', saveLight);
  $('#btnLightGPS')?.addEventListener('click', () => fillGPSField('#lightGPS', true));
}
