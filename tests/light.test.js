describe('Light Availability E2E Tests', () => {
  beforeAll(async () => {
    await page.setViewport({ width: 390, height: 844 });
    await page.goto('http://localhost:8080', { waitUntil: 'networkidle2' });

    await new Promise(r => setTimeout(r, 3000));

    const skipBtn = await page.$('#btnSkipLogin');
    if (skipBtn) {
      try { await page.click('#btnSkipLogin'); } catch (e) {}
    }
    await new Promise(r => setTimeout(r, 1000));
  });

  test('Navigate to Tools and open the Light Availability tool', async () => {
    await page.waitForSelector('button[data-screen="screenToolbar"]', { timeout: 3000 });
    await page.click('button[data-screen="screenToolbar"]');
    await new Promise(r => setTimeout(r, 500));

    await page.waitForSelector('.stat-card[data-screen="screenLight"]', { timeout: 5000 });
    await page.evaluate(() => document.querySelector('.stat-card[data-screen="screenLight"]').click());
    await new Promise(r => setTimeout(r, 500));

    await page.waitForSelector('#lightUnderCanopyLux', { timeout: 5000 });
    expect(await page.$('#lightUnderCanopyLux')).toBeTruthy();
  });

  test('Validation blocks a save with no lux readings entered', async () => {
    // Same lesson as invasive.test.js: check DOM/state rather than toast
    // text, which can race against an unrelated background toast.
    await page.evaluate(() => document.getElementById('btnSaveLight').click());
    await new Promise(r => setTimeout(r, 500));

    const tableHtml = await page.$eval('#lightTableBody', el => el.innerHTML);
    expect(tableHtml).toContain('No light readings logged');
    expect(await page.$('#lightUnderCanopyLux')).toBeTruthy();
  });

  test('%Light computes live as both lux fields are filled in, before saving', async () => {
    await page.type('#lightUnderCanopyLux', '850');
    await page.type('#lightOpenReferenceLux', '42000');
    await new Promise(r => setTimeout(r, 200));

    const resultText = await page.$eval('#lightPercentResult', el => el.textContent.trim());
    expect(resultText).toBe('2%');
  });

  test('Fill in and save a reading; it appears in the logged table', async () => {
    await page.select('#lightSkyCondition', 'Overcast');

    await page.evaluate(() => document.getElementById('btnSaveLight').click());

    // Poll for the actual expected state rather than a fixed sleep, so this
    // tolerates the save's storage write taking longer under CI than it
    // does locally.
    await page.waitForFunction(
      () => document.getElementById('lightTableBody').innerHTML.includes('850'),
      { timeout: 8000 }
    );
    const tableHtml = await page.$eval('#lightTableBody', el => el.innerHTML);
    expect(tableHtml).toContain('850');
    expect(tableHtml).toContain('42000');
    expect(tableHtml).toContain('2%');
  });

  test('Edit button loads the record back into the form', async () => {
    await page.waitForSelector('[data-action="el"]', { timeout: 5000 });
    await page.evaluate(() => document.querySelector('[data-action="el"]').click());
    await new Promise(r => setTimeout(r, 500));

    const underCanopy = await page.$eval('#lightUnderCanopyLux', el => el.value);
    expect(underCanopy).toBe('850');
    const openRef = await page.$eval('#lightOpenReferenceLux', el => el.value);
    expect(openRef).toBe('42000');

    const btnText = await page.$eval('#btnSaveLight', el => el.textContent);
    expect(btnText).toContain('Update');
  });

  test('Record shows up in the Edit Data screen under its own filter', async () => {
    await page.evaluate(() => document.getElementById('btnSaveLight').click());

    // saveLight() clears the under-canopy field only after its storage
    // write completes, so this is the robust signal that the update
    // actually went through before navigating away.
    await page.waitForFunction(
      () => document.getElementById('lightUnderCanopyLux').value === '',
      { timeout: 8000 }
    );

    await page.waitForSelector('button[data-screen="screenData"]', { timeout: 3000 });
    await page.click('button[data-screen="screenData"]');
    await new Promise(r => setTimeout(r, 500));

    await page.waitForSelector('.stat-card[data-screen="screenEditData"]', { timeout: 5000 });
    await page.evaluate(() => document.querySelector('.stat-card[data-screen="screenEditData"]').click());
    await new Promise(r => setTimeout(r, 500));

    await page.waitForSelector('#editDataFilterType', { timeout: 5000 });
    await page.select('#editDataFilterType', 'light');
    await new Promise(r => setTimeout(r, 500));

    const listHtml = await page.$eval('#editDataList', el => el.innerHTML);
    expect(listHtml).toContain('Light:');
  });
});
