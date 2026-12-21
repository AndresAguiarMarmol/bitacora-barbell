/**
 * Controlador UI — Bitácora Estrategia Barbell (Itaú & Binance)
 * - Construcción 100% segura del DOM (cero innerHTML con datos de negocio)
 * - Gráficos Chart.js reactivos a Claro/Oscuro
 * - Modales nativos <dialog>, pestañas ARIA con navegación por teclado
 * - Bóveda cifrada opcional (AES-GCM + PBKDF2), Modo Privacidad y consulta opcional BTC Binance
 */
(function () {
  'use strict';

  const DATA = window.BARBELL_DATA;
  const SEC = window.BARBELL_SECURITY;
  const LOGIC = window.BARBELL_LOGIC;
  const FB_CFG = window.BARBELL_FIREBASE_CONFIG;
  const CLOUD = window.BARBELL_CLOUD;

  let state = DATA.createBaseState();
  let charts = {};
  let activeVaultPassphrase = null; // Solo en memoria volátil
  let lockedVaultEnvelope = null;
  let pendingEncryptedImport = null;
  let pendingDeleteAction = null;
  let autoLockTimer = null;
  let persistQueue = Promise.resolve();

  // Estado de sincronización en la nube (Firebase Auth + Firestore E2EE)
  let cloudClient = null;
  let currentUser = null;
  let wasSignedIn = false;
  let cloudUnsub = null;
  let cloudSaveTimer = null;
  let lastCloudUpdatedAt = 0;
  let lastCloudDocBytes = 0;
  let lastCloudErrorMsg = '';
  let pendingConflictCloudDoc = null;
  let pendingCloudUploadAfterVault = false;
  const clientId = `web-${Math.random().toString(36).slice(2, 10)}`;

  // ---------------------------------------------------------------------------
  // Helpers seguros de DOM (Anti-XSS por construcción: jamás usar innerHTML)
  // ---------------------------------------------------------------------------
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === 'className') {
        node.className = val;
      } else if (key === 'text') {
        node.textContent = String(val);
      } else if (key === 'on' && typeof val === 'object') {
        for (const [ev, handler] of Object.entries(val)) {
          node.addEventListener(ev, handler);
        }
      } else if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val)) {
          node.dataset[dk] = String(dv);
        }
      } else if (val === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(val));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined || child === false) continue;
      if (child instanceof Node) {
        node.appendChild(child);
      } else {
        node.appendChild(document.createTextNode(String(child)));
      }
    }
    return node;
  }

  function clearNode(node) {
    if (node) node.replaceChildren();
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  // ---------------------------------------------------------------------------
  // Notificaciones Toast accesibles
  // ---------------------------------------------------------------------------
  function showToast(message, variant = 'success') {
    const region = document.getElementById('toastRegion');
    if (!region) return;
    // No superponer toasts mientras un modal <dialog> está abierto
    if (document.querySelector('dialog[open]')) {
      setTimeout(() => showToast(message, variant), 400);
      return;
    }

    const variantClass =
      variant === 'error'
        ? 'toast-error'
        : variant === 'warn'
        ? 'toast-warn'
        : 'toast-success';

    const closeBtn = el('button', {
      type: 'button',
      className: 'text-white/80 hover:text-white text-xs font-bold px-1.5 py-0.5 rounded cursor-pointer',
      'aria-label': 'Cerrar notificación',
      text: '✕',
    });

    const toast = el('div', { className: `toast-item ${variantClass}`, role: 'status' }, [
      el('span', { text: message }),
      closeBtn,
    ]);

    const remove = () => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    };
    closeBtn.addEventListener('click', remove);
    region.appendChild(toast);

    setTimeout(() => {
      if (!toast.contains(document.activeElement)) {
        remove();
      }
    }, 4200);
  }

  // ---------------------------------------------------------------------------
  // Metadatos no sensibles de sincronización (evita falsos conflictos en recarga móvil)
  // ---------------------------------------------------------------------------
  function readCloudMeta() {
    const raw = SEC.safeStorageGet(window.localStorage, DATA.CLOUD_META_STORAGE_KEY);
    if (!raw) return { uid: null, updatedAt: 0, dirty: false };
    const parsed = SEC.parseJsonSafely(raw);
    if (!parsed.ok || !parsed.data || typeof parsed.data !== 'object') {
      return { uid: null, updatedAt: 0, dirty: false };
    }
    return {
      uid: typeof parsed.data.uid === 'string' ? parsed.data.uid : null,
      updatedAt: Number.isFinite(parsed.data.updatedAt) ? parsed.data.updatedAt : 0,
      dirty: Boolean(parsed.data.dirty),
    };
  }

  function writeCloudMeta(patch) {
    const prev = readCloudMeta();
    const next = {
      uid: patch.uid !== undefined ? patch.uid : prev.uid,
      updatedAt: patch.updatedAt !== undefined ? patch.updatedAt : prev.updatedAt,
      dirty: patch.dirty !== undefined ? patch.dirty : prev.dirty,
    };
    SEC.safeStorageSet(window.localStorage, DATA.CLOUD_META_STORAGE_KEY, JSON.stringify(next));
    return next;
  }

  // ---------------------------------------------------------------------------
  // Persistencia local + sincronización E2EE en Cloud Firestore
  // ---------------------------------------------------------------------------
  function setCloudSyncPill(mode, textOverride) {
    const pill = document.getElementById('cloudSyncPill');
    if (!pill) return;
    if (!currentUser && mode === 'local') {
      pill.hidden = true;
      return;
    }
    pill.hidden = false;
    const map = {
      local: { cls: 'badge badge-neutral', txt: 'Local' },
      syncing: { cls: 'badge badge-dap', txt: 'Sincronizando...' },
      synced: { cls: 'badge badge-barbell', txt: 'Nube E2EE ✓' },
      needs_vault: { cls: 'badge badge-warn', txt: 'Falta PIN E2EE' },
      offline: { cls: 'badge badge-warn', txt: 'Sin conexión (local)' },
      error: { cls: 'badge badge-danger', txt: 'Error nube' },
    };
    const cfg = map[mode] || map.local;
    pill.className = cfg.cls;
    pill.textContent = textOverride || cfg.txt;
  }

  async function pushStateToCloudNow() {
    if (!cloudClient || !currentUser) return false;
    if (!activeVaultPassphrase || !SEC.isWebCryptoAvailable()) {
      setCloudSyncPill('needs_vault');
      return false;
    }
    setCloudSyncPill('syncing');
    try {
      const envelope = await SEC.encryptVaultPayload(state, activeVaultPassphrase);
      const nowMs = Date.now();
      const cloudDoc = CLOUD.buildCloudDocument(envelope, {
        schemaVersion: DATA.SCHEMA_VERSION,
        clientId,
        nowMs,
      });
      lastCloudUpdatedAt = nowMs;
      lastCloudDocBytes = cloudDoc.vault.ciphertext.length;
      lastCloudErrorMsg = '';
      await cloudClient.writeStateDoc(currentUser.uid, cloudDoc);
      SEC.safeStorageSet(window.localStorage, DATA.STORAGE_KEY, JSON.stringify(envelope));
      writeCloudMeta({ uid: currentUser.uid, updatedAt: nowMs, dirty: false });
      setCloudSyncPill('synced');
      updateAuthModalUi();
      return true;
    } catch (err) {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const errCode = (err && (err.code || err.message)) || 'desconocido';
      lastCloudErrorMsg = `Error al guardar en Firestore: ${errCode}`;
      setCloudSyncPill(isOffline ? 'offline' : 'error');
      updateAuthModalUi();
      showToast(
        isOffline
          ? 'Sin conexión: cambios guardados cifrados localmente.'
          : `No se pudo sincronizar con Firestore (${errCode}).`,
        'warn'
      );
      return false;
    }
  }

  function scheduleCloudPush() {
    if (!cloudClient || !currentUser) return;
    if (!activeVaultPassphrase) {
      setCloudSyncPill('needs_vault');
      return;
    }
    if (cloudSaveTimer) clearTimeout(cloudSaveTimer);
    setCloudSyncPill('syncing');
    cloudSaveTimer = setTimeout(() => {
      pushStateToCloudNow();
    }, 450);
  }

  function persistState({ skipCloud = false, markDirty = true } = {}) {
    if (markDirty) {
      writeCloudMeta({ dirty: true });
    }
    persistQueue = persistQueue.then(async () => {
      let serialized;
      if (activeVaultPassphrase && SEC.isWebCryptoAvailable()) {
        try {
          const envelope = await SEC.encryptVaultPayload(state, activeVaultPassphrase);
          serialized = JSON.stringify(envelope);
        } catch (_e) {
          showToast('Error al cifrar datos en la bóveda local.', 'error');
          return;
        }
      } else {
        serialized = JSON.stringify(state);
      }

      const saved = SEC.safeStorageSet(window.localStorage, DATA.STORAGE_KEY, serialized);
      if (!saved) {
        showToast(
          'No se pudo guardar en localStorage (cuota llena o modo restringido). Usa Exportar JSON.',
          'warn'
        );
      }
      if (!skipCloud) {
        scheduleCloudPush();
      }
    });
    return persistQueue;
  }

  function loadInitialState() {
    const raw = SEC.safeStorageGet(window.localStorage, DATA.STORAGE_KEY);
    if (!raw) {
      state = DATA.createBaseState();
      return { locked: false };
    }

    const parsed = SEC.parseJsonSafely(raw);
    if (!parsed.ok) {
      state = DATA.createBaseState();
      showToast('Datos locales dañados; se cargó el estado base verificado.', 'warn');
      return { locked: false };
    }

    if (SEC.isEncryptedVaultPayload(parsed.data)) {
      lockedVaultEnvelope = parsed.data;
      return { locked: true };
    }

    const validated = SEC.validateStateSchema(parsed.data);
    if (!validated.ok) {
      state = DATA.createBaseState();
      showToast('Esquema local incompatible; se restauró el estado base.', 'warn');
      return { locked: false };
    }

    state = validated.state;
    return { locked: false };
  }

  // ---------------------------------------------------------------------------
  // Tema Claro / Oscuro (<meta name="color-scheme"> + .dark)
  // ---------------------------------------------------------------------------
  function isDarkMode() {
    return document.documentElement.classList.contains('dark');
  }

  function applyTheme(theme) {
    const useDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', useDark);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.content = theme;

    const btn = document.getElementById('btnToggleTheme');
    if (btn) {
      clearNode(btn);
      btn.appendChild(
        el('i', {
          'data-lucide': useDark ? 'sun' : 'moon',
          className: 'w-3.5 h-3.5',
          'aria-hidden': 'true',
        })
      );
      btn.setAttribute(
        'aria-label',
        useDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'
      );
      refreshIcons();
    }
    renderCharts(LOGIC.computeMetrics(state));
  }

  function toggleTheme() {
    const next = isDarkMode() ? 'light' : 'dark';
    SEC.safeStorageSet(window.localStorage, DATA.THEME_STORAGE_KEY, next);
    applyTheme(next);
  }

  // ---------------------------------------------------------------------------
  // Modo Privacidad (blur de cifras sensibles)
  // ---------------------------------------------------------------------------
  function applyPrivacyMode(enabled) {
    document.body.classList.toggle('privacy-active', enabled);
    const btn = document.getElementById('btnTogglePrivacy');
    if (btn) {
      btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      btn.classList.toggle('btn-accent-outline', enabled);
      btn.classList.toggle('btn-secondary', !enabled);
      clearNode(btn);
      btn.appendChild(
        el('i', {
          'data-lucide': enabled ? 'eye' : 'eye-off',
          className: 'w-3.5 h-3.5',
          'aria-hidden': 'true',
        })
      );
      btn.appendChild(
        el('span', {
          className: 'hidden sm:inline',
          text: enabled ? 'Oculto' : 'Privacidad',
        })
      );
      refreshIcons();
    }
  }

  function initPrivacyMode() {
    const saved = SEC.safeStorageGet(window.localStorage, DATA.PRIVACY_STORAGE_KEY);
    applyPrivacyMode(saved === 'on');
  }

  // ---------------------------------------------------------------------------
  // Bóveda Cifrada y Auto-bloqueo
  // ---------------------------------------------------------------------------
  function getAutoLockMinutes() {
    const raw = SEC.safeStorageGet(window.localStorage, DATA.AUTOLOCK_STORAGE_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 ? num : 10;
  }

  function updateVaultUiIndicators() {
    const isActive = Boolean(activeVaultPassphrase);
    const label = document.getElementById('vaultBadgeLabel');
    const btn = document.getElementById('btnOpenVault');
    const modalBadge = document.getElementById('vaultModalStatusBadge');
    const btnLock = document.getElementById('btnLockNow');
    const btnDisable = document.getElementById('btnDisableVault');

    if (label) label.textContent = isActive ? 'Bóveda Activa' : 'Bóveda';
    if (btn) {
      btn.classList.toggle('btn-accent-outline', isActive);
      btn.classList.toggle('btn-secondary', !isActive);
    }
    if (modalBadge) {
      modalBadge.textContent = isActive ? 'Activa (AES-GCM)' : 'Desactivada';
      modalBadge.className = isActive ? 'badge badge-barbell' : 'badge badge-neutral';
    }
    if (btnLock) btnLock.hidden = !isActive;
    if (btnDisable) btnDisable.hidden = !isActive;
  }

  function resetAutoLockTimer() {
    if (autoLockTimer) clearTimeout(autoLockTimer);
    if (!activeVaultPassphrase) return;
    const mins = getAutoLockMinutes();
    if (mins <= 0) return;
    autoLockTimer = setTimeout(() => {
      lockVaultNow('Bóveda bloqueada automáticamente por inactividad.');
    }, mins * 60 * 1000);
  }

  async function lockVaultNow(reason) {
    if (!activeVaultPassphrase) return;
    await persistState();
    const raw = SEC.safeStorageGet(window.localStorage, DATA.STORAGE_KEY);
    const parsed = raw ? SEC.parseJsonSafely(raw) : { ok: false };
    if (parsed.ok && SEC.isEncryptedVaultPayload(parsed.data)) {
      lockedVaultEnvelope = parsed.data;
    }
    activeVaultPassphrase = null;
    if (autoLockTimer) clearTimeout(autoLockTimer);
    updateVaultUiIndicators();

    // Limpiar pantallas visibles mientras esté bloqueada
    const lockScreen = document.getElementById('vaultLockScreen');
    if (lockScreen) {
      lockScreen.hidden = false;
      const input = document.getElementById('unlockPassphrase');
      if (input) {
        input.value = '';
        input.focus();
      }
    }
    const vaultDialog = document.getElementById('vaultModal');
    if (vaultDialog && vaultDialog.open) vaultDialog.close();
    if (reason) showToast(reason, 'warn');
  }

  // ---------------------------------------------------------------------------
  // Renderizado de las 6 Vistas (100% libre de innerHTML)
  // ---------------------------------------------------------------------------
  function renderRenewableBanner() {
    const banner = document.getElementById('renewableDapBanner');
    const msg = document.getElementById('renewableDapMessage');
    if (!banner || !msg) return;

    const pending = LOGIC.getPendingRenewableDaps(state);
    if (pending.length === 0) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    clearNode(msg);

    msg.appendChild(el('strong', { className: 'tone-warn', text: 'Atención DAP Renovables: ' }));
    const listText = pending.map((d) => `${d.id} (vence ${d.end})`).join(' y ');
    msg.appendChild(
      document.createTextNode(
        `Pendiente desactivar renovación o rescatar al vencimiento: ${listText}. Puedes marcar su gestión en la pestaña Escalera DAP.`
      )
    );
  }

  function createKpiCard(label, valueText, subText, valueClass = 'text-ink') {
    return el('div', { className: 'surface-card p-4' }, [
      el('div', { className: 'text-xs text-muted-ink font-medium', text: label }),
      el('div', { className: `text-2xl font-bold mt-1 num sensitive-value ${valueClass}`, text: valueText }),
      subText
        ? el('div', { className: 'text-xs text-muted-ink mt-1 num sensitive-value', text: subText })
        : null,
    ]);
  }

  function renderSummaryTab(m) {
    const kpiGrid = document.getElementById('summaryKpis');
    clearNode(kpiGrid);

    const pnlTone = m.btcPnlUsdt >= 0 ? 'tone-barbell' : 'tone-danger';
    const pnlPrefix = m.btcPnlUsdt >= 0 ? '+' : '';
    const pnlPctStr = `${m.btcPnlPct >= 0 ? '+' : ''}${m.btcPnlPct.toFixed(2)}%`;

    kpiGrid.append(
      createKpiCard(
        'Saldo Itaú (Post-DAP)',
        LOGIC.formatClp(m.itauPostDap),
        `Pre-DAP ref.: ${LOGIC.formatClp(m.itauPreDap)}`,
        'text-ink'
      ),
      createKpiCard(
        'BTC Spot Barbell',
        `${m.btcNetTotal.toFixed(8)} BTC`,
        `Costo prom. neto: ${LOGIC.formatUsd(m.avgBtcEffective)}`,
        'tone-barbell'
      ),
      createKpiCard(
        'Caja USDT Barbell',
        `${m.usdtRemaining.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`,
        `TC prom. real: ${LOGIC.formatClp(m.avgRateClpUsdt)}/USDT`,
        'tone-dap'
      ),
      createKpiCard(
        `PnL Flotante Barbell (${pnlPctStr})`,
        `${pnlPrefix}${LOGIC.formatUsd(m.btcPnlUsdt)}`,
        `Valor Barbell: ${LOGIC.formatUsd(m.totalBarbellUsd)} (${LOGIC.formatClp(m.totalBarbellUsd * m.avgRateClpUsdt)})`,
        pnlTone
      )
    );

    const tbody = document.getElementById('barbellOverviewBody');
    clearNode(tbody);

    const btcSubtitleParts = [];
    if (m.dcaCount > 0) btcSubtitleParts.push(`${m.dcaCount} DCA`);
    if (m.dipCount > 0) btcSubtitleParts.push(`${m.dipCount} Caída${m.dipCount > 1 ? 's' : ''}`);
    const btcSubtitle = btcSubtitleParts.length > 0 ? btcSubtitleParts.join(' + ') : 'Sin compras';

    const usdtRef = state.usdtPriceRef || 0.99951;

    tbody.append(
      el('tr', {}, [
        el('th', { scope: 'row', className: 'px-5 py-3.5 text-left font-semibold text-ink' }, [
          'BTC ',
          el('span', { className: 'text-xs tone-barbell font-normal ml-1', text: `Barbell (${btcSubtitle})` }),
        ]),
        el('td', { className: 'px-5 py-3.5 text-secondary-ink', text: 'Cuenta Spot' }),
        el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value text-ink', text: `${m.btcNetTotal.toFixed(8)} BTC` }),
        el('td', { className: 'px-5 py-3.5 text-right num sensitive-value text-secondary-ink', text: LOGIC.formatUsd(m.avgBtcEffective) }),
        el('td', { className: 'px-5 py-3.5 text-right font-semibold num sensitive-value text-ink', text: LOGIC.formatUsd(m.btcValueUsdt) }),
        el('td', { className: `px-5 py-3.5 text-right font-semibold num sensitive-value ${pnlTone}`, text: `${pnlPrefix}${LOGIC.formatUsd(m.btcPnlUsdt)}` }),
      ]),
      el('tr', {}, [
        el('th', { scope: 'row', className: 'px-5 py-3.5 text-left font-semibold text-ink' }, [
          'USDT ',
          el('span', { className: 'text-xs tone-dap font-normal ml-1', text: 'Órdenes -5%/-10%/-15%' }),
        ]),
        el('td', { className: 'px-5 py-3.5 text-secondary-ink', text: 'Cuenta Spot (Bloqueado)' }),
        el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value text-ink', text: `${m.usdtSpotLocked.toFixed(5)} USDT` }),
        el('td', { className: 'px-5 py-3.5 text-right num sensitive-value text-secondary-ink', text: `${LOGIC.formatClp(m.avgRateClpUsdt)}/USDT` }),
        el('td', { className: 'px-5 py-3.5 text-right font-semibold num sensitive-value text-ink', text: LOGIC.formatUsd(m.usdtSpotLocked * usdtRef) }),
        el('td', { className: 'px-5 py-3.5 text-right text-muted-ink', text: '—' }),
      ]),
      el('tr', {}, [
        el('th', { scope: 'row', className: 'px-5 py-3.5 text-left font-semibold text-ink' }, [
          'USDT ',
          el('span', { className: 'text-xs tone-barbell font-normal ml-1', text: 'Disponible DCA' }),
        ]),
        el('td', { className: 'px-5 py-3.5 text-secondary-ink', text: 'Cuenta Earn (Flexible)' }),
        el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value text-ink', text: `${m.usdtEarnAvailable.toFixed(8)} USDT` }),
        el('td', { className: 'px-5 py-3.5 text-right num sensitive-value text-secondary-ink', text: `${LOGIC.formatClp(m.avgRateClpUsdt)}/USDT` }),
        el('td', { className: 'px-5 py-3.5 text-right font-semibold num sensitive-value text-ink', text: LOGIC.formatUsd(m.usdtEarnAvailable * usdtRef) }),
        el('td', { className: 'px-5 py-3.5 text-right text-muted-ink', text: '—' }),
      ])
    );
  }

  function renderDapTab(m) {
    const dapKpis = document.getElementById('dapKpis');
    clearNode(dapKpis);
    dapKpis.append(
      createKpiCard(`Capital Invertido (${m.dapSharePct.toFixed(2)}%)`, LOGIC.formatClp(m.dapCapital), null, 'text-ink'),
      createKpiCard('Ganancia Proyectada', `+${LOGIC.formatClp(m.dapGain)}`, null, 'tone-barbell'),
      createKpiCard('Monto Final Total', LOGIC.formatClp(m.dapFinal), null, 'text-ink'),
      createKpiCard('Excedente vs. 9 Cuotas', `+${LOGIC.formatClp(m.dapExcess)}`, null, 'tone-dap')
    );

    const tbody = document.getElementById('dapTableBody');
    clearNode(tbody);

    for (const d of state.daps) {
      const isPendingRen = d.type === 'Renovable' && !d.renewalDisabled && d.status !== 'Rescatado';
      const isRedeemed = d.status === 'Rescatado';

      const idCell = el('th', { scope: 'row', className: 'px-4 py-3 text-left font-semibold text-ink' }, [
        el('div', { text: d.id }),
        d.doc ? el('div', { className: 'text-[11px] tone-warn font-mono font-normal', text: d.doc }) : null,
      ]);

      const badgeText = isRedeemed
        ? 'Rescatado'
        : isPendingRen
        ? 'Renovable ⚠️'
        : d.type === 'Renovable'
        ? 'Renov. desact.'
        : 'Fijo';
      const badgeCls = isRedeemed
        ? 'badge badge-barbell'
        : isPendingRen
        ? 'badge badge-warn'
        : 'badge badge-neutral';

      const actions = [];
      if (d.type === 'Renovable' && !isRedeemed) {
        actions.push(
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-icon-sm',
            text: d.renewalDisabled ? 'Reactivar alerta' : 'Desact. renov.',
            on: {
              click: () => {
                state = LOGIC.toggleDapRenewalDisabled(state, d.id);
                persistState();
                renderAll();
                showToast(`${d.id}: estado de renovación actualizado.`);
              },
            },
          })
        );
      }
      actions.push(
        el('button', {
          type: 'button',
          className: isRedeemed ? 'btn btn-secondary btn-icon-sm' : 'btn btn-accent-outline btn-icon-sm',
          text: isRedeemed ? 'Marcar vigente' : 'Rescatar',
          on: {
            click: () => {
              state = LOGIC.toggleDapRedeemed(state, d.id);
              persistState();
              renderAll();
              showToast(`${d.id} marcado como ${d.status === 'Rescatado' ? 'Vigente' : 'Rescatado'}.`);
            },
          },
        })
      );

      tbody.appendChild(
        el('tr', { className: isPendingRen ? 'row-renewable-alert' : '' }, [
          idCell,
          el('td', { className: 'px-4 py-3 text-secondary-ink num', text: d.start }),
          el('td', { className: 'px-4 py-3 text-secondary-ink num', text: d.end }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value text-ink', text: LOGIC.formatClp(d.capital) }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value tone-barbell', text: `+${LOGIC.formatClp(d.gain)}` }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value font-semibold text-ink', text: LOGIC.formatClp(d.final) }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value tone-dap', text: d.excess > 0 ? `+${LOGIC.formatClp(d.excess)}` : '$0' }),
          el('td', { className: 'px-4 py-3 text-right text-secondary-ink num', text: d.rate }),
          el('td', { className: 'px-4 py-3 text-center' }, [el('span', { className: badgeCls, text: badgeText })]),
          el('td', { className: 'no-print px-4 py-3 text-center' }, [
            el('div', { className: 'flex items-center justify-center gap-1.5 flex-wrap' }, actions),
          ]),
        ])
      );
    }
  }

  function renderP2PTab(m) {
    const flow = document.getElementById('itauFlowSummary');
    clearNode(flow);

    const row = (label, value, valClass, borderTop = false) =>
      el('div', { className: `flex justify-between gap-2 ${borderTop ? 'border-t border-hairline pt-2.5 font-bold text-base' : ''}` }, [
        el('span', { className: borderTop ? 'text-ink' : 'text-muted-ink', text: label }),
        el('span', { className: `num sensitive-value ${valClass}`, text: value }),
      ]);

    flow.append(
      row('Crédito líquido abonado', LOGIC.formatClp(state.loanLiquidClp), 'font-semibold text-ink'),
      row('Escalera DAP (1 al 9)', `-${LOGIC.formatClp(m.dapCapital)}`, 'tone-danger'),
      row('Fondeo P2P ejecutado', `-${LOGIC.formatClp(m.p2pClpTotal)}`, 'tone-danger'),
      row('Ajuste personal (Deuda + Fútbol)', `-${LOGIC.formatClp(state.personalAdjustmentClp)}`, 'tone-danger'),
      row('Saldo Post-DAP', LOGIC.formatClp(m.itauPostDap), 'tone-barbell', true),
      el('div', { className: 'flex justify-between text-xs text-muted-ink' }, [
        el('span', { text: 'Saldo contable Pre-DAP (ref.)' }),
        el('span', { className: 'num sensitive-value', text: LOGIC.formatClp(m.itauPreDap) }),
      ])
    );

    const tbody = document.getElementById('p2pTableBody');
    clearNode(tbody);

    for (const r of state.p2pRecords) {
      const editBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-icon-sm',
        text: 'Editar',
        on: { click: () => openEditP2PModal(r) },
      });
      const delBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-icon-sm tone-danger',
        text: 'Eliminar',
        on: {
          click: () =>
            openConfirmDelete(
              `¿Eliminar el fondeo P2P "${r.label}" (${LOGIC.formatClp(r.clp)} / ${r.usdt.toFixed(2)} USDT)? Se ajustarán el saldo Itaú y la caja USDT Earn.`,
              () => {
                const res = LOGIC.deleteP2PRecord(state, r.id);
                if (res.ok) {
                  state = res.state;
                  persistState();
                  renderAll();
                  showToast(`Fondeo "${r.label}" eliminado.`);
                }
              }
            ),
        },
      });

      tbody.appendChild(
        el('tr', {}, [
          el('th', { scope: 'row', className: 'px-5 py-3 text-left font-semibold text-ink', text: r.label }),
          el('td', { className: 'px-5 py-3 text-xs text-muted-ink' }, [
            el('div', { className: 'text-ink font-medium', text: r.date }),
            r.detail ? el('div', { text: r.detail }) : null,
          ]),
          el('td', { className: 'px-5 py-3 text-right font-mono num sensitive-value text-ink', text: LOGIC.formatClp(r.clp) }),
          el('td', { className: 'px-5 py-3 text-right font-mono num sensitive-value tone-barbell', text: `${r.usdt.toFixed(2)} USDT` }),
          el('td', { className: 'px-5 py-3 text-right font-mono num sensitive-value text-secondary-ink', text: LOGIC.formatClp(r.clp / r.usdt) }),
          el('td', { className: 'px-5 py-3 text-center' }, [
            el('span', { className: 'badge badge-barbell', text: r.status }),
          ]),
          el('td', { className: 'no-print px-4 py-3 text-center' }, [
            el('div', { className: 'flex items-center justify-center gap-1.5' }, [editBtn, delBtn]),
          ]),
        ])
      );
    }

    for (const p of state.p2pPlanned) {
      const done = p.clp <= 0;
      tbody.appendChild(
        el('tr', { className: 'opacity-80' }, [
          el('th', { scope: 'row', className: 'px-5 py-3 text-left font-medium text-secondary-ink', text: p.label }),
          el('td', { className: 'px-5 py-3 text-xs text-muted-ink', text: p.detail }),
          el('td', { className: 'px-5 py-3 text-right font-mono num sensitive-value text-secondary-ink', text: LOGIC.formatClp(p.clp) }),
          el('td', { className: 'px-5 py-3 text-right font-mono num sensitive-value text-muted-ink', text: done ? '0.00' : `~${(p.clp / m.avgRateClpUsdt).toFixed(2)}` }),
          el('td', { className: 'px-5 py-3 text-right font-mono text-muted-ink', text: 'ref.' }),
          el('td', { className: 'px-5 py-3 text-center' }, [
            el('span', { className: done ? 'badge badge-barbell' : 'badge badge-neutral', text: done ? 'Completado' : 'Pendiente' }),
          ]),
          el('td', { className: 'no-print px-4 py-3 text-center text-muted-ink', text: '—' }),
        ])
      );
    }
  }

  function renderDcaTab() {
    // 1. Calendario DCA emparejado SOLO con compras kind === 'dca'
    const dcaBody = document.getElementById('dcaTableBody');
    clearNode(dcaBody);
    const dcaPurchases = LOGIC.getDcaPurchases(state);

    state.dcaSchedule.forEach((item, idx) => {
      const match = dcaPurchases[idx];
      const isNext = !match && idx === dcaPurchases.length;
      const badgeCls = match ? 'badge badge-barbell' : isNext ? 'badge badge-dap' : 'badge badge-neutral';
      const badgeText = match ? 'Ejecutada' : isNext ? 'Próximo' : 'Pendiente';

      dcaBody.appendChild(
        el('tr', {}, [
          el('th', { scope: 'row', className: 'px-4 py-3 text-left font-semibold text-ink', text: item.label }),
          el('td', { className: 'px-4 py-3 text-secondary-ink num', text: item.date }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value text-ink', text: match ? match.usdt.toFixed(2) : `~${item.estUsdt.toFixed(2)}` }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value tone-barbell', text: match ? match.btcNet.toFixed(8) : '—' }),
          el('td', { className: 'px-4 py-3 text-center' }, [el('span', { className: badgeCls, text: badgeText })]),
        ])
      );
    });

    // 2. Reservas en caídas (-5% / -10% / -15%)
    const dipBody = document.getElementById('dipTableBody');
    clearNode(dipBody);

    for (const r of state.dipReserves) {
      const executed = r.status === 'Ejecutada';
      const prefillBtn = el('button', {
        type: 'button',
        className: executed ? 'btn btn-secondary btn-icon-sm opacity-60' : 'btn btn-accent-outline btn-icon-sm',
        text: executed ? 'Ejecutada' : 'Registrar',
        disabled: executed,
        on: {
          click: () => {
            document.getElementById('btcKind').value = 'dip';
            document.getElementById('btcDipSelectWrap').hidden = false;
            document.getElementById('btcDipId').value = r.id;
            document.getElementById('btcLabel').value = `Reserva Caída ${r.level}`;
            document.getElementById('btcUsdt').value = r.estUsdt.toFixed(2);
            document.getElementById('btcPrice').value = r.price.toFixed(2);
            const feeEst = Number((r.btcGross * 0.001).toFixed(8));
            const netEst = Number((r.btcGross - feeEst).toFixed(8));
            document.getElementById('btcNet').value = netEst > 0 ? netEst.toFixed(8) : '';
            document.getElementById('btcFee').value = feeEst > 0 ? feeEst.toFixed(8) : '0';
            document.getElementById('btcLabel').focus();
            showToast(`Formulario precargado para orden ${r.level}. Verifica el BTC neto real y confirma.`);
          },
        },
      });

      dipBody.appendChild(
        el('tr', {}, [
          el('th', { scope: 'row', className: 'px-4 py-3 text-left font-semibold tone-dap', text: r.level }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value text-ink', text: LOGIC.formatUsd(r.price) }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value text-secondary-ink', text: `~${r.estUsdt.toFixed(2)}` }),
          el('td', { className: 'px-4 py-3 text-right text-muted-ink num', text: r.pct }),
          el('td', { className: 'px-4 py-3 text-center' }, [
            el('span', { className: executed ? 'badge badge-barbell' : 'badge badge-dap', text: r.status }),
          ]),
          el('td', { className: 'no-print px-3 py-3 text-center' }, [prefillBtn]),
        ])
      );
    }

    // 3. Historial completo de compras BTC ejecutadas
    const histBody = document.getElementById('btcHistoryBody');
    clearNode(histBody);

    if (state.btcPurchases.length === 0) {
      histBody.appendChild(
        el('tr', {}, [
          el('td', {
            colspan: '8',
            className: 'px-5 py-6 text-center text-muted-ink text-sm',
            text: 'No hay compras BTC registradas aún.',
          }),
        ])
      );
      return;
    }

    for (const b of state.btcPurchases) {
      const delBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-icon-sm tone-danger',
        text: 'Eliminar',
        on: {
          click: () =>
            openConfirmDelete(
              `¿Eliminar la compra "${b.label}" (${b.btcNet.toFixed(8)} BTC por ${LOGIC.formatUsd(b.usdt)})? Se revertirán los USDT a ${b.kind === 'dip' ? 'Spot bloqueado' : 'Earn flexible'}.`,
              () => {
                const res = LOGIC.deleteBtcPurchase(state, b.id);
                if (res.ok) {
                  state = res.state;
                  persistState();
                  renderAll();
                  showToast(`Compra BTC "${b.label}" eliminada.`);
                }
              }
            ),
        },
      });

      histBody.appendChild(
        el('tr', {}, [
          el('th', { scope: 'row', className: 'px-4 py-3 text-left font-semibold text-ink', text: b.label }),
          el('td', { className: 'px-4 py-3' }, [
            el('span', {
              className: b.kind === 'dip' ? 'badge badge-dap' : 'badge badge-barbell',
              text: b.kind === 'dip' ? 'Reserva Caída' : 'DCA',
            }),
          ]),
          el('td', { className: 'px-4 py-3 text-xs text-secondary-ink num', text: b.date }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value text-ink', text: LOGIC.formatUsd(b.usdt) }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value text-secondary-ink', text: LOGIC.formatUsd(b.priceExec) }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value text-muted-ink', text: (b.feeBtc || 0).toFixed(8) }),
          el('td', { className: 'px-4 py-3 text-right font-mono num sensitive-value font-semibold tone-barbell', text: b.btcNet.toFixed(8) }),
          el('td', { className: 'no-print px-4 py-3 text-center' }, [delBtn]),
        ])
      );
    }
  }

  function renderPreexistingTab(m) {
    const totalEl = document.getElementById('preTotalUsd');
    if (totalEl) totalEl.textContent = `~${LOGIC.formatUsd(m.preTotalUsd)} USD`;

    const tbody = document.getElementById('preTableBody');
    clearNode(tbody);

    for (const a of state.preexisting) {
      const livePrice = a.asset === 'BTC' ? state.liveBtcPrice : a.refPrice;
      const val = a.asset === 'BTC' ? a.qty * state.liveBtcPrice : a.value;
      const pnlClass = a.pnl !== null && a.pnl < 0 ? 'tone-danger' : 'text-muted-ink';

      tbody.appendChild(
        el('tr', {}, [
          el('th', { scope: 'row', className: 'px-5 py-3.5 text-left font-bold text-ink', text: a.asset }),
          el('td', { className: 'px-5 py-3.5 text-secondary-ink', text: a.location }),
          el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value text-ink', text: String(a.qty) }),
          el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value text-secondary-ink', text: LOGIC.formatUsd(livePrice, a.asset === 'XRP' ? 4 : 2) }),
          el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value text-muted-ink', text: a.cost !== null ? LOGIC.formatUsd(a.cost) : 'Mixto en Binance' }),
          el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value font-semibold text-ink', text: LOGIC.formatUsd(val) }),
          el('td', { className: `px-5 py-3.5 text-right font-mono num sensitive-value ${pnlClass}`, text: a.pnl !== null ? LOGIC.formatUsd(a.pnl) : '—' }),
        ])
      );
    }
  }

  function renderTakeProfitTab(m) {
    const baseEl = document.getElementById('tpBasePrice');
    if (baseEl) baseEl.textContent = `${LOGIC.formatUsd(m.avgBtcEffective)} USDT`;

    const ladder = LOGIC.computeTakeProfitLadder(m.avgBtcEffective, m.btcNetTotal);
    const totalProjected = ladder.reduce((s, item) => s + item.usdtReturn, 0);
    const totalEl = document.getElementById('tpTotalProjected');
    if (totalEl) totalEl.textContent = `${LOGIC.formatUsd(totalProjected)} USDT`;

    const tbody = document.getElementById('tpTableBody');
    clearNode(tbody);

    for (const row of ladder) {
      tbody.appendChild(
        el('tr', {}, [
          el('th', { scope: 'row', className: 'px-5 py-3.5 text-left font-semibold text-ink', text: row.label }),
          el('td', { className: 'px-5 py-3.5 text-right font-bold tone-barbell num', text: `+${row.pct}%` }),
          el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value font-semibold text-ink', text: LOGIC.formatUsd(row.targetPrice) }),
          el('td', { className: 'px-5 py-3.5 text-right text-secondary-ink num', text: `${row.sellPct}%` }),
          el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value text-secondary-ink', text: row.btcToSell.toFixed(8) }),
          el('td', { className: 'px-5 py-3.5 text-right font-mono num sensitive-value tone-barbell font-semibold', text: LOGIC.formatUsd(row.usdtReturn) }),
        ])
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Gráficos Chart.js (reactivos al tema Claro / Oscuro)
  // ---------------------------------------------------------------------------
  function renderCharts(m) {
    if (typeof window.Chart !== 'function') return;
    const dark = isDarkMode();
    const tickColor = dark ? '#94A3B8' : '#475569';
    const gridColor = dark ? '#1F2937' : '#E2E8F0';
    const neutralSlice = dark ? '#334155' : '#94A3B8';

    const commonOpts = {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 240 },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: tickColor, font: { size: 11, family: 'Inter, sans-serif' }, boxWidth: 12 },
        },
      },
    };

    const allocCanvas = document.getElementById('chartAllocation');
    if (allocCanvas) {
      if (charts.alloc) charts.alloc.destroy();
      charts.alloc = new window.Chart(allocCanvas, {
        type: 'doughnut',
        data: {
          labels: ['DAP 1-9', 'P2P Ejecutado', 'Disponible Itaú', 'Ajuste'],
          datasets: [
            {
              data: [m.dapCapital, m.p2pClpTotal, Math.max(0, m.itauPostDap), state.personalAdjustmentClp],
              backgroundColor: ['#3B82F6', '#10B981', neutralSlice, '#F59E0B'],
              borderWidth: 0,
            },
          ],
        },
        options: commonOpts,
      });
    }

    const sepCanvas = document.getElementById('chartSeparation');
    if (sepCanvas) {
      if (charts.sep) charts.sep.destroy();
      charts.sep = new window.Chart(sepCanvas, {
        type: 'doughnut',
        data: {
          labels: ['Barbell (BTC + USDT)', 'Preexistente (Excluida)'],
          datasets: [
            {
              data: [m.totalBarbellUsd, m.preTotalUsd],
              backgroundColor: ['#10B981', '#F59E0B'],
              borderWidth: 0,
            },
          ],
        },
        options: commonOpts,
      });
    }

    const fundCanvas = document.getElementById('chartFunding');
    if (fundCanvas) {
      if (charts.fund) charts.fund.destroy();
      charts.fund = new window.Chart(fundCanvas, {
        type: 'bar',
        data: {
          labels: ['Fondeado P2P', 'Pendiente Itaú'],
          datasets: [
            {
              label: 'CLP',
              data: [m.p2pClpTotal, Math.max(0, m.itauPostDap)],
              backgroundColor: ['#10B981', '#3B82F6'],
              borderRadius: 8,
            },
          ],
        },
        options: {
          ...commonOpts,
          plugins: { legend: { display: false } },
          scales: {
            y: {
              ticks: { color: tickColor, callback: (v) => `$${(Number(v) / 1e6).toFixed(1)}M` },
              grid: { color: gridColor },
            },
            x: {
              ticks: { color: tickColor },
              grid: { display: false },
            },
          },
        },
      });
    }
  }

  function renderAll() {
    const m = LOGIC.computeMetrics(state);
    const priceInput = document.getElementById('liveBtcPrice');
    if (priceInput && document.activeElement !== priceInput) {
      priceInput.value = state.liveBtcPrice;
    }

    const allocTitle = document.getElementById('chartAllocationTitle');
    if (allocTitle) {
      allocTitle.textContent = `Asignación del Crédito (${LOGIC.formatClp(state.loanLiquidClp)})`;
    }
    const dapSub = document.getElementById('dapSubtitle');
    if (dapSub) {
      dapSub.textContent = `Cubre las primeras ${state.daps.length} cuotas post-gracia de ${LOGIC.formatClp(state.monthlyInstallment)} CLP c/u.`;
    }
    const dipSub = document.getElementById('dipSubtitle');
    if (dipSub && state.btcPurchases.length > 0) {
      dipSub.textContent = `Órdenes límite escalonadas (-5%, -10%, -15%) desde entrada ${LOGIC.formatUsd(state.btcPurchases[0].priceExec)} USDT.`;
    }

    renderRenewableBanner();
    renderSummaryTab(m);
    renderDapTab(m);
    renderP2PTab(m);
    renderDcaTab();
    renderPreexistingTab(m);
    renderTakeProfitTab(m);
    renderCharts(m);
    updateVaultUiIndicators();
    refreshIcons();
  }

  // ---------------------------------------------------------------------------
  // Modales nativos <dialog> + fallback light-dismiss para closedby="any"
  // ---------------------------------------------------------------------------
  function setupDialogLightDismissFallback() {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) dialog.close('');
      });
    }
  }

  function openConfirmDelete(description, onConfirm) {
    const dialog = document.getElementById('confirmDeleteModal');
    const descEl = document.getElementById('deleteModalDesc');
    if (!dialog || !descEl) return;
    descEl.textContent = description;
    pendingDeleteAction = onConfirm;
    dialog.showModal();
  }

  function openEditP2PModal(record) {
    const dialog = document.getElementById('editP2PModal');
    if (!dialog) return;
    document.getElementById('editP2PId').value = record.id;
    document.getElementById('editP2PLabel').value = record.label;
    document.getElementById('editP2PClp').value = record.clp;
    document.getElementById('editP2PUsdt').value = record.usdt;
    document.getElementById('editP2PDetail').value = record.detail || '';
    dialog.showModal();
  }

  // ---------------------------------------------------------------------------
  // Pestañas accesibles (click + teclado ArrowLeft/Right/Home/End)
  // ---------------------------------------------------------------------------
  function initTabs() {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

    function activateTab(tab, moveFocus = false) {
      for (const t of tabs) {
        const selected = t === tab;
        t.setAttribute('aria-selected', selected ? 'true' : 'false');
        t.tabIndex = selected ? 0 : -1;
      }
      const targetId = `tab-${tab.dataset.tab}`;
      for (const p of panels) {
        p.hidden = p.id !== targetId;
      }
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (moveFocus) tab.focus();
      if (tab.dataset.tab === 'resumen') {
        renderCharts(LOGIC.computeMetrics(state));
      }
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activateTab(tab, false));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          activateTab(tabs[(index + 1) % tabs.length], true);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          activateTab(tabs[(index - 1 + tabs.length) % tabs.length], true);
        } else if (e.key === 'Home') {
          e.preventDefault();
          activateTab(tabs[0], true);
        } else if (e.key === 'End') {
          e.preventDefault();
          activateTab(tabs[tabs.length - 1], true);
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Consulta opcional de precio BTC en Binance (manual, con timeout 6s)
  // ---------------------------------------------------------------------------
  async function fetchLiveBtcPrice() {
    const btn = document.getElementById('btnFetchBtc');
    if (btn) btn.disabled = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const resp = await fetch(DATA.BINANCE_TICKER_URL, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const payload = await resp.json();
      const price = Number(payload && payload.price);
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error('Precio inválido recibido desde Binance.');
      }
      state.liveBtcPrice = Number(price.toFixed(2));
      const input = document.getElementById('liveBtcPrice');
      if (input) input.value = state.liveBtcPrice;
      await persistState();
      renderAll();
      showToast(`Precio BTC actualizado desde Binance: ${LOGIC.formatUsd(state.liveBtcPrice)}`);
    } catch (err) {
      const reason = err && err.name === 'AbortError' ? 'tiempo límite agotado' : 'sin conexión o bloqueado';
      showToast(`No se pudo consultar Binance (${reason}). Se mantiene ${LOGIC.formatUsd(state.liveBtcPrice)}.`, 'warn');
    } finally {
      clearTimeout(timer);
      if (btn) btn.disabled = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Descargas (JSON plano/cifrado y CSV)
  // ---------------------------------------------------------------------------
  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleExportJson() {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (activeVaultPassphrase && SEC.isWebCryptoAvailable()) {
      try {
        const envelope = await SEC.encryptVaultPayload(state, activeVaultPassphrase);
        const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
        triggerDownload(blob, `bitacora-barbell-cifrado-${dateStamp}.json`);
        showToast('Respaldo JSON cifrado (AES-GCM) exportado correctamente.');
      } catch (_e) {
        showToast('Error al cifrar respaldo JSON.', 'error');
      }
      return;
    }
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    triggerDownload(blob, `bitacora-barbell-${dateStamp}.json`);
    showToast('Respaldo JSON exportado correctamente.');
  }

  function handleExportCsv() {
    const csv = '\uFEFF' + LOGIC.buildOperationsCsv(state);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerDownload(blob, `bitacora-barbell-operaciones-${dateStamp}.csv`);
    showToast('Operaciones exportadas a CSV.');
  }

  // ---------------------------------------------------------------------------
  // Autenticación Firebase y sincronización E2EE en tiempo real
  // ---------------------------------------------------------------------------
  function updateAuthModalUi() {
    const btnAuth = document.getElementById('btnOpenAuth');
    const btnLabel = document.getElementById('authBtnLabel');
    const badge = document.getElementById('authModalStatusBadge');
    const signedOutView = document.getElementById('authSignedOutView');
    const signedInView = document.getElementById('authSignedInView');
    const emailEl = document.getElementById('authUserEmail');
    const detailEl = document.getElementById('authCloudDetail');
    const needsVault = document.getElementById('authNeedsVaultNotice');

    if (currentUser) {
      if (btnLabel) btnLabel.textContent = 'Cuenta';
      if (btnAuth) {
        btnAuth.classList.add('btn-accent-outline');
        btnAuth.classList.remove('btn-secondary');
      }
      if (badge) {
        badge.textContent = activeVaultPassphrase ? 'Conectado (E2EE)' : 'Conectado (falta PIN)';
        badge.className = activeVaultPassphrase ? 'badge badge-barbell' : 'badge badge-warn';
      }
      if (signedOutView) signedOutView.hidden = true;
      if (signedInView) signedInView.hidden = false;
      if (emailEl) emailEl.textContent = currentUser.email || currentUser.uid;
      if (detailEl) {
        if (lastCloudUpdatedAt > 0) {
          const kb = lastCloudDocBytes > 0 ? ` • ${(lastCloudDocBytes / 1024).toFixed(1)} KB cifrados` : '';
          detailEl.textContent = `Firestore: actualizado el ${new Date(lastCloudUpdatedAt).toLocaleString('es-CL')}${kb}`;
        } else {
          detailEl.textContent = 'Firestore: vacío (aún no hay respaldo cifrado subido para esta cuenta).';
        }
      }
      const localSummaryEl = document.getElementById('authLocalStateSummary');
      if (localSummaryEl) {
        const isDemo =
          state.loanLiquidClp === DATA.BARBELL_BASE_STATE.loanLiquidClp &&
          state.p2pRecords.length === DATA.BARBELL_BASE_STATE.p2pRecords.length &&
          state.daps[4] &&
          state.daps[4].doc === 'demo-doc-005';
        localSummaryEl.textContent = isDemo
          ? `En pantalla: Plantilla Demo (Crédito ${LOGIC.formatClp(state.loanLiquidClp)})`
          : `En pantalla: Datos propios (Crédito ${LOGIC.formatClp(state.loanLiquidClp)} • ${state.p2pRecords.length} P2P • ${state.btcPurchases.length} BTC)`;
      }
      const lastErrEl = document.getElementById('authLastError');
      if (lastErrEl) {
        lastErrEl.textContent = lastCloudErrorMsg;
        lastErrEl.hidden = !lastCloudErrorMsg;
      }
      if (needsVault) needsVault.hidden = Boolean(activeVaultPassphrase);
    } else {
      if (btnLabel) btnLabel.textContent = 'Nube';
      if (btnAuth) {
        btnAuth.classList.remove('btn-accent-outline');
        btnAuth.classList.add('btn-secondary');
      }
      if (badge) {
        badge.textContent = 'Sin sesión';
        badge.className = 'badge badge-neutral';
      }
      if (signedOutView) signedOutView.hidden = false;
      if (signedInView) signedInView.hidden = true;
    }
  }

  async function applyRemoteCloudDoc(cloudDoc, { silent = false } = {}) {
    lastCloudUpdatedAt = cloudDoc.updatedAt;
    lastCloudDocBytes = cloudDoc.vault && cloudDoc.vault.ciphertext ? cloudDoc.vault.ciphertext.length : 0;
    lastCloudErrorMsg = '';
    SEC.safeStorageSet(window.localStorage, DATA.STORAGE_KEY, JSON.stringify(cloudDoc.vault));
    writeCloudMeta({
      uid: currentUser ? currentUser.uid : null,
      updatedAt: cloudDoc.updatedAt,
      dirty: false,
    });

    if (activeVaultPassphrase && SEC.isWebCryptoAvailable()) {
      try {
        const decrypted = await SEC.decryptVaultPayload(cloudDoc.vault, activeVaultPassphrase);
        state = decrypted;
        lockedVaultEnvelope = null;
        const lockScreen = document.getElementById('vaultLockScreen');
        if (lockScreen) lockScreen.hidden = true;
        setCloudSyncPill('synced');
        updateAuthModalUi();
        renderAll();
        if (!silent) showToast('Bitácora cifrada sincronizada desde Firebase.');
        return true;
      } catch (_e) {
        activeVaultPassphrase = null;
      }
    }

    // Si no tenemos el PIN en memoria (dispositivo nuevo o PIN distinto), solicitar desbloqueo
    lockedVaultEnvelope = cloudDoc.vault;
    updateVaultUiIndicators();
    updateAuthModalUi();
    setCloudSyncPill('needs_vault', 'Bloqueada (E2EE)');
    const lockScreen = document.getElementById('vaultLockScreen');
    if (lockScreen) {
      lockScreen.hidden = false;
      const passInput = document.getElementById('unlockPassphrase');
      if (passInput) {
        passInput.value = '';
        passInput.focus();
      }
    }
    return false;
  }

  async function pullLatestFromCloud({ showFeedback = true } = {}) {
    if (!cloudClient || !currentUser) return false;
    setCloudSyncPill('syncing');
    try {
      const rawRemote = await cloudClient.readStateDoc(currentUser.uid);
      if (!rawRemote) {
        setCloudSyncPill(activeVaultPassphrase ? 'synced' : 'needs_vault');
        if (showFeedback) {
          showToast(
            'No hay todavía ningún respaldo cifrado en Firebase para esta cuenta. Sube tus datos desde tu PC o importa tu JSON.',
            'warn'
          );
        }
        return false;
      }
      const checked = CLOUD.validateCloudDocument(rawRemote);
      if (!checked.ok) {
        setCloudSyncPill('error');
        if (showFeedback) showToast(checked.error, 'error');
        return false;
      }
      const unlocked = await applyRemoteCloudDoc(checked.doc, { silent: !showFeedback });
      if (!unlocked && showFeedback) {
        showToast('Datos descargados desde Firebase. Ingresa tu PIN de Bóveda para descifrarlos.');
      }
      return true;
    } catch (err) {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const errCode = (err && (err.code || err.message)) || 'desconocido';
      lastCloudErrorMsg = `Error al leer Firestore: ${errCode}`;
      setCloudSyncPill(isOffline ? 'offline' : 'error');
      updateAuthModalUi();
      if (showFeedback) showToast(`Error al leer desde Firebase (${errCode}).`, 'error');
      return false;
    }
  }

  function startCloudSubscription(uid) {
    if (cloudUnsub) {
      cloudUnsub();
      cloudUnsub = null;
    }
    if (!cloudClient) return;
    cloudUnsub = cloudClient.subscribeStateDoc(
      uid,
      (rawData) => {
        if (!rawData) return;
        const checked = CLOUD.validateCloudDocument(rawData);
        if (!checked.ok) return;
        const doc = checked.doc;
        // Ignorar eco de nuestra propia escritura
        if (doc.clientId === clientId && doc.updatedAt === lastCloudUpdatedAt) {
          setCloudSyncPill('synced');
          return;
        }
        applyRemoteCloudDoc(doc, { silent: true });
      },
      () => {
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        setCloudSyncPill(isOffline ? 'offline' : 'error');
      }
    );
  }

  function hasLocalCustomData() {
    const raw = SEC.safeStorageGet(window.localStorage, DATA.STORAGE_KEY);
    if (!raw) return false;
    const baseJson = JSON.stringify(DATA.createBaseState());
    return raw !== baseJson;
  }

  async function handleAuthStateChanged(user) {
    currentUser = user || null;
    updateAuthModalUi();

    if (!currentUser) {
      if (cloudUnsub) {
        cloudUnsub();
        cloudUnsub = null;
      }
      if (cloudSaveTimer) {
        clearTimeout(cloudSaveTimer);
        cloudSaveTimer = null;
      }
      if (wasSignedIn) {
        wasSignedIn = false;
        activeVaultPassphrase = null;
        lockedVaultEnvelope = null;
        lastCloudUpdatedAt = 0;
        SEC.safeStorageRemove(window.localStorage, DATA.STORAGE_KEY);
        SEC.safeStorageRemove(window.localStorage, DATA.CLOUD_META_STORAGE_KEY);
        state = DATA.createBaseState();
        const lockScreen = document.getElementById('vaultLockScreen');
        if (lockScreen) lockScreen.hidden = true;
        setCloudSyncPill('local');
        renderAll();
        showToast('Sesión cerrada. Se limpiaron los datos privados de este navegador.');
      } else {
        setCloudSyncPill('local');
      }
      return;
    }

    wasSignedIn = true;
    setCloudSyncPill('syncing');

    try {
      const rawRemote = await cloudClient.readStateDoc(currentUser.uid);
      let validRemote = null;
      if (rawRemote) {
        const checked = CLOUD.validateCloudDocument(rawRemote);
        if (checked.ok) validRemote = checked.doc;
      }

      const meta = readCloudMeta();
      const sameUserMeta = meta.uid === currentUser.uid;
      const effectiveLocalUpdatedAt = sameUserMeta ? meta.updatedAt : lastCloudUpdatedAt;
      const effectiveDirty = sameUserMeta
        ? meta.dirty
        : (meta.dirty && hasLocalCustomData());

      const decision = CLOUD.decideSyncResolution({
        cloudDoc: validRemote,
        localHasCustomData: hasLocalCustomData(),
        localDirty: effectiveDirty,
        localUpdatedAt: effectiveLocalUpdatedAt,
        clientId,
      });

      if (decision === 'load_cloud') {
        await applyRemoteCloudDoc(validRemote);
        startCloudSubscription(currentUser.uid);
      } else if (decision === 'ask_conflict') {
        // Si la bóveda local aún está bloqueada, priorizar siempre la nube para no sobrescribir con Demo
        if (lockedVaultEnvelope && !activeVaultPassphrase) {
          await applyRemoteCloudDoc(validRemote);
          startCloudSubscription(currentUser.uid);
        } else {
          pendingConflictCloudDoc = validRemote;
          const conflictDialog = document.getElementById('cloudConflictModal');
          if (conflictDialog) conflictDialog.showModal();
        }
      } else if (decision === 'upload_local') {
        if (activeVaultPassphrase) {
          await pushStateToCloudNow();
          startCloudSubscription(currentUser.uid);
        } else {
          setCloudSyncPill('needs_vault');
          updateAuthModalUi();
          startCloudSubscription(currentUser.uid);
          showToast(
            'Sesión iniciada. Abre "Cuenta" para migrar tu respaldo JSON o definir tu PIN E2EE.',
            'warn'
          );
        }
      } else {
        // Aunque el timestamp coincida, sincronizar el sobre si seguimos bloqueados
        if (validRemote && !activeVaultPassphrase) {
          await applyRemoteCloudDoc(validRemote, { silent: true });
        } else {
          setCloudSyncPill('synced');
        }
        startCloudSubscription(currentUser.uid);
      }
    } catch (err) {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const errCode = (err && (err.code || err.message)) || 'desconocido';
      lastCloudErrorMsg = `Error inicial de Firestore: ${errCode}`;
      setCloudSyncPill(isOffline ? 'offline' : 'error');
      updateAuthModalUi();
      showToast(`No se pudo leer Firebase (${errCode}). Operando localmente.`, 'warn');
    }
  }

  async function initCloudSync() {
    if (!FB_CFG || !FB_CFG.FIREBASE_ENABLED || !CLOUD) return;
    try {
      cloudClient = await CLOUD.initFirebaseClient(FB_CFG.FIREBASE_CONFIG);
      cloudClient.onAuthStateChanged(handleAuthStateChanged);
    } catch (_err) {
      setCloudSyncPill('offline', 'Nube no disp.');
    }
  }

  function promptVaultForCloudUpload() {
    pendingCloudUploadAfterVault = true;
    const authDialog = document.getElementById('authModal');
    if (authDialog && authDialog.open) authDialog.close();
    const vaultModal = document.getElementById('vaultModal');
    if (vaultModal) {
      const cryptoOk = SEC.isWebCryptoAvailable();
      document.getElementById('vaultCryptoWarning').hidden = cryptoOk;
      document.getElementById('btnSaveVault').disabled = !cryptoOk;
      document.getElementById('vaultPassphrase').value = '';
      document.getElementById('vaultPassphraseConfirm').value = '';
      document.getElementById('vaultFormError').hidden = true;
      updateVaultUiIndicators();
      vaultModal.showModal();
    }
  }

  // ---------------------------------------------------------------------------
  // Enlace de eventos
  // ---------------------------------------------------------------------------
  function bindEvents() {
    // Precio BTC manual
    document.getElementById('liveBtcPrice').addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if (Number.isFinite(val) && val > 0) {
        state.liveBtcPrice = val;
        persistState();
        renderAll();
      }
    });

    document.getElementById('btnFetchBtc').addEventListener('click', fetchLiveBtcPrice);

    // Tema + sincronización entre pestañas
    document.getElementById('btnToggleTheme').addEventListener('click', toggleTheme);
    window.addEventListener('storage', (e) => {
      if (e.key === DATA.THEME_STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        applyTheme(e.newValue);
      }
      if (e.key === DATA.PRIVACY_STORAGE_KEY) {
        applyPrivacyMode(e.newValue === 'on');
      }
    });

    // Privacidad
    document.getElementById('btnTogglePrivacy').addEventListener('click', () => {
      const next = !document.body.classList.contains('privacy-active');
      SEC.safeStorageSet(window.localStorage, DATA.PRIVACY_STORAGE_KEY, next ? 'on' : 'off');
      applyPrivacyMode(next);
      showToast(next ? 'Modo Privacidad activado (cifras ocultas).' : 'Modo Privacidad desactivado.');
    });

    // Impresión PDF
    document.getElementById('btnPrintReport').addEventListener('click', () => {
      if (document.body.classList.contains('privacy-active')) {
        showToast('Aviso: el Modo Privacidad está activo; desactívalo si deseas imprimir cifras visibles.', 'warn');
      }
      window.print();
    });

    // Exportar JSON / CSV
    document.getElementById('btnExportJson').addEventListener('click', handleExportJson);
    document.getElementById('btnExportCsv').addEventListener('click', handleExportCsv);

    // Importar JSON con validación estricta + soporte bóveda cifrada
    document.getElementById('inputImportJson').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > SEC.MAX_IMPORT_BYTES) {
        showToast('Archivo rechazado: excede el límite máximo de 1 MB.', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const parsed = SEC.parseJsonSafely(String(ev.target.result || ''));
        if (!parsed.ok) {
          showToast(parsed.error, 'error');
          return;
        }
        if (SEC.isEncryptedVaultPayload(parsed.data)) {
          pendingEncryptedImport = parsed.data;
          const errEl = document.getElementById('importDecryptError');
          errEl.hidden = true;
          document.getElementById('importDecryptPass').value = '';
          document.getElementById('importDecryptModal').showModal();
          return;
        }
        const validated = SEC.validateStateSchema(parsed.data);
        if (!validated.ok) {
          showToast(`Importación rechazada: ${validated.errors[0]}`, 'error');
          return;
        }
        state = validated.state;
        writeCloudMeta({ dirty: true });
        renderAll();
        if (currentUser && !activeVaultPassphrase) {
          await persistState({ skipCloud: true, markDirty: true });
          promptVaultForCloudUpload();
          showToast(
            'Respaldo importado. Define tu clave de Bóveda E2EE para subir tus datos reales a Firebase.',
            'warn'
          );
        } else if (currentUser && activeVaultPassphrase) {
          await persistState({ skipCloud: true, markDirty: true });
          const ok = await pushStateToCloudNow();
          if (ok) {
            showToast('Respaldo JSON importado, cifrado y guardado en Firebase Firestore ✓.');
          }
        } else {
          await persistState();
          showToast('Respaldo JSON validado e importado correctamente.');
        }
      };
      reader.readAsText(file);
    });

    // Modal descifrar importación
    const importDecryptModal = document.getElementById('importDecryptModal');
    document.getElementById('cancelImportDecrypt').addEventListener('click', () => {
      pendingEncryptedImport = null;
      importDecryptModal.close('cancel');
    });
    document.getElementById('formImportDecrypt').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!pendingEncryptedImport) return;
      const pass = document.getElementById('importDecryptPass').value;
      const errEl = document.getElementById('importDecryptError');
      errEl.hidden = true;
      try {
        const decryptedState = await SEC.decryptVaultPayload(pendingEncryptedImport, pass);
        state = decryptedState;
        pendingEncryptedImport = null;
        importDecryptModal.close('ok');
        await persistState();
        renderAll();
        showToast('Respaldo cifrado descifrado e importado con éxito.');
      } catch (err) {
        errEl.textContent = err.message || 'Contraseña incorrecta.';
        errEl.hidden = false;
      }
    });

    // Modal Restaurar Base (<dialog> nativo)
    const resetModal = document.getElementById('resetModal');
    document.getElementById('btnResetModal').addEventListener('click', () => {
      resetModal.showModal();
    });
    resetModal.addEventListener('close', async () => {
      const action = resetModal.returnValue;
      resetModal.returnValue = '';
      if (action === 'confirm') {
        state = DATA.createBaseState();
        await persistState();
        renderAll();
        showToast('Plantilla base restaurada.');
      }
    });

    // Modal Confirmar Eliminación (<dialog> nativo)
    const deleteModal = document.getElementById('confirmDeleteModal');
    deleteModal.addEventListener('close', () => {
      const action = deleteModal.returnValue;
      deleteModal.returnValue = '';
      const fn = pendingDeleteAction;
      pendingDeleteAction = null;
      if (action === 'delete' && typeof fn === 'function') {
        fn();
      }
    });

    // Modal Editar P2P
    const editModal = document.getElementById('editP2PModal');
    document.getElementById('cancelEditP2P').addEventListener('click', () => editModal.close('cancel'));
    document.getElementById('formEditP2P').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('editP2PId').value;
      const res = LOGIC.updateP2PRecord(state, id, {
        label: document.getElementById('editP2PLabel').value,
        clp: document.getElementById('editP2PClp').value,
        usdt: document.getElementById('editP2PUsdt').value,
        detail: document.getElementById('editP2PDetail').value,
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      state = res.state;
      editModal.close('saved');
      await persistState();
      renderAll();
      showToast('Registro P2P actualizado.');
    });

    // Alta P2P
    document.getElementById('formAddP2P').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = LOGIC.addP2PRecord(state, {
        label: document.getElementById('p2pLabel').value,
        clp: document.getElementById('p2pClp').value,
        usdt: document.getElementById('p2pUsdt').value,
        detail: document.getElementById('p2pDetail').value,
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      state = res.state;
      await persistState();
      renderAll();
      e.target.reset();
      showToast(res.warning || 'Compra P2P registrada correctamente.', res.warning ? 'warn' : 'success');
    });

    // Alta BTC (DCA vs Reserva en Caída)
    const btcKindEl = document.getElementById('btcKind');
    const dipWrap = document.getElementById('btcDipSelectWrap');
    btcKindEl.addEventListener('change', () => {
      dipWrap.hidden = btcKindEl.value !== 'dip';
    });

    document.getElementById('formAddBtc').addEventListener('submit', async (e) => {
      e.preventDefault();
      const kind = btcKindEl.value;
      const res = LOGIC.addBtcPurchase(state, {
        label: document.getElementById('btcLabel').value,
        kind,
        dipId: kind === 'dip' ? document.getElementById('btcDipId').value : null,
        usdt: document.getElementById('btcUsdt').value,
        priceExec: document.getElementById('btcPrice').value,
        btcNet: document.getElementById('btcNet').value,
        feeBtc: document.getElementById('btcFee').value,
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      state = res.state;
      await persistState();
      renderAll();
      e.target.reset();
      dipWrap.hidden = true;
      showToast(res.warning || 'Compra BTC registrada correctamente.', res.warning ? 'warn' : 'success');
    });

    // Modal Bóveda Cifrada
    const vaultModal = document.getElementById('vaultModal');
    document.getElementById('btnOpenVault').addEventListener('click', () => {
      const cryptoOk = SEC.isWebCryptoAvailable();
      document.getElementById('vaultCryptoWarning').hidden = cryptoOk;
      document.getElementById('btnSaveVault').disabled = !cryptoOk;
      document.getElementById('vaultPassphrase').value = '';
      document.getElementById('vaultPassphraseConfirm').value = '';
      document.getElementById('vaultAutoLock').value = String(getAutoLockMinutes());
      document.getElementById('vaultFormError').hidden = true;
      updateVaultUiIndicators();
      vaultModal.showModal();
    });

    document.getElementById('btnCloseVaultModal').addEventListener('click', () => vaultModal.close('cancel'));

    document.getElementById('formVaultConfig').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pass = document.getElementById('vaultPassphrase').value;
      const confirm = document.getElementById('vaultPassphraseConfirm').value;
      const autoLock = document.getElementById('vaultAutoLock').value;
      const errEl = document.getElementById('vaultFormError');
      errEl.hidden = true;

      if (pass.length < SEC.MIN_PASSPHRASE_LENGTH) {
        errEl.textContent = `La clave debe tener al menos ${SEC.MIN_PASSPHRASE_LENGTH} caracteres.`;
        errEl.hidden = false;
        return;
      }
      if (pass !== confirm) {
        errEl.textContent = 'Las claves ingresadas no coinciden.';
        errEl.hidden = false;
        return;
      }

      SEC.safeStorageSet(window.localStorage, DATA.AUTOLOCK_STORAGE_KEY, autoLock);
      const shouldForceUpload = pendingCloudUploadAfterVault || readCloudMeta().dirty;

      // Seguridad crítica: si hay sesión activa y NO estamos subiendo explícitamente cambios locales,
      // verificar si Firestore ya contiene datos cifrados para NO sobrescribirlos con la Plantilla Demo
      if (currentUser && cloudClient && !shouldForceUpload) {
        try {
          const rawRemote = await cloudClient.readStateDoc(currentUser.uid);
          const checked = rawRemote ? CLOUD.validateCloudDocument(rawRemote) : { ok: false };
          if (checked.ok) {
            try {
              const decrypted = await SEC.decryptVaultPayload(checked.doc.vault, pass);
              state = decrypted;
              activeVaultPassphrase = pass;
              lockedVaultEnvelope = null;
              lastCloudUpdatedAt = checked.doc.updatedAt;
              SEC.safeStorageSet(window.localStorage, DATA.STORAGE_KEY, JSON.stringify(checked.doc.vault));
              writeCloudMeta({ uid: currentUser.uid, updatedAt: checked.doc.updatedAt, dirty: false });
              updateVaultUiIndicators();
              updateAuthModalUi();
              resetAutoLockTimer();
              setCloudSyncPill('synced');
              vaultModal.close('synced');
              renderAll();
              showToast('Datos reales descifrados y cargados desde Firebase.');
              return;
            } catch (_decryptErr) {
              errEl.textContent =
                'Ya existe una bitácora cifrada en Firebase con otra clave. Ingresa el mismo PIN usado en tu otro dispositivo para descargarla (no se sobrescribió la nube).';
              errEl.hidden = false;
              return;
            }
          }
        } catch (_netErr) {
          // Si no hay conexión, continuar con bóveda local
        }
      }

      activeVaultPassphrase = pass;
      await persistState({ skipCloud: true, markDirty: shouldForceUpload });
      updateVaultUiIndicators();
      updateAuthModalUi();
      resetAutoLockTimer();
      vaultModal.close('saved');
      if (currentUser && cloudClient) {
        pendingCloudUploadAfterVault = false;
        const ok = await pushStateToCloudNow();
        if (ok) {
          showToast('Bóveda AES-GCM activada y bitácora cifrada sincronizada con Firebase.');
        }
      } else {
        showToast('Bóveda AES-GCM activada y datos cifrados localmente.');
      }
    });

    document.getElementById('btnLockNow').addEventListener('click', () => {
      lockVaultNow('Bóveda bloqueada manualmente.');
    });

    document.getElementById('btnDisableVault').addEventListener('click', async () => {
      activeVaultPassphrase = null;
      lockedVaultEnvelope = null;
      if (autoLockTimer) clearTimeout(autoLockTimer);
      await persistState({ skipCloud: true });
      updateVaultUiIndicators();
      updateAuthModalUi();
      if (currentUser) setCloudSyncPill('needs_vault');
      vaultModal.close('disabled');
      showToast(
        currentUser
          ? 'Bóveda desactivada. La sincronización en nube requiere clave E2EE activa.'
          : 'Bóveda desactivada. Los datos se guardan en JSON local sin cifrar.',
        'warn'
      );
    });

    // Modal Cuenta Firebase y Migración E2EE
    const authModal = document.getElementById('authModal');
    document.getElementById('btnOpenAuth').addEventListener('click', () => {
      const errEl = document.getElementById('authFormError');
      if (errEl) errEl.hidden = true;
      updateAuthModalUi();
      authModal.showModal();
    });
    document.getElementById('btnCloseAuthModal').addEventListener('click', () => authModal.close('close'));

    document.getElementById('btnGoogleSignIn').addEventListener('click', async () => {
      const errEl = document.getElementById('authFormError');
      errEl.hidden = true;
      if (!cloudClient) {
        errEl.textContent = 'Firebase SDK aún no está disponible. Verifica tu conexión a internet.';
        errEl.hidden = false;
        return;
      }
      try {
        await cloudClient.signInWithGoogle();
        authModal.close('ok');
      } catch (err) {
        errEl.textContent = CLOUD.mapFirebaseAuthError(err && err.code);
        errEl.hidden = false;
      }
    });

    document.getElementById('formEmailAuth').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('authFormError');
      errEl.hidden = true;
      if (!cloudClient) {
        errEl.textContent = 'Firebase SDK aún no está disponible.';
        errEl.hidden = false;
        return;
      }
      const email = document.getElementById('authEmail').value.trim();
      const password = document.getElementById('authPassword').value;
      try {
        await cloudClient.signInWithEmail(email, password);
        document.getElementById('authPassword').value = '';
        authModal.close('ok');
      } catch (err) {
        errEl.textContent = CLOUD.mapFirebaseAuthError(err && err.code);
        errEl.hidden = false;
      }
    });

    document.getElementById('btnEmailSignUp').addEventListener('click', async () => {
      const errEl = document.getElementById('authFormError');
      errEl.hidden = true;
      if (!cloudClient) {
        errEl.textContent = 'Firebase SDK aún no está disponible.';
        errEl.hidden = false;
        return;
      }
      const email = document.getElementById('authEmail').value.trim();
      const password = document.getElementById('authPassword').value;
      if (!email || password.length < 6) {
        errEl.textContent = 'Ingresa un correo válido y una contraseña de al menos 6 caracteres.';
        errEl.hidden = false;
        return;
      }
      try {
        await cloudClient.signUpWithEmail(email, password);
        document.getElementById('authPassword').value = '';
        authModal.close('ok');
      } catch (err) {
        errEl.textContent = CLOUD.mapFirebaseAuthError(err && err.code);
        errEl.hidden = false;
      }
    });

    document.getElementById('btnPullFromCloud').addEventListener('click', async () => {
      if (!currentUser) return;
      authModal.close('pull');
      await pullLatestFromCloud({ showFeedback: true });
    });

    document.getElementById('btnMigrateLocalToCloud').addEventListener('click', async () => {
      if (!currentUser) return;
      if (!activeVaultPassphrase) {
        promptVaultForCloudUpload();
        return;
      }
      const ok = await pushStateToCloudNow();
      if (ok) {
        authModal.close('migrated');
        showToast('Estado actual cifrado y migrado a Firebase Firestore.');
      }
    });

    document.getElementById('inputMigrateJsonToCloud').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > SEC.MAX_IMPORT_BYTES) {
        showToast('Archivo rechazado: excede el límite máximo de 1 MB.', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const parsed = SEC.parseJsonSafely(String(ev.target.result || ''));
        if (!parsed.ok) {
          showToast(parsed.error, 'error');
          return;
        }
        if (SEC.isEncryptedVaultPayload(parsed.data)) {
          authModal.close('decrypt');
          pendingEncryptedImport = parsed.data;
          document.getElementById('importDecryptError').hidden = true;
          document.getElementById('importDecryptPass').value = '';
          document.getElementById('importDecryptModal').showModal();
          return;
        }
        const validated = SEC.validateStateSchema(parsed.data);
        if (!validated.ok) {
          showToast(`Archivo rechazado: ${validated.errors[0]}`, 'error');
          return;
        }
        state = validated.state;
        writeCloudMeta({ dirty: true });
        renderAll();
        if (!activeVaultPassphrase) {
          promptVaultForCloudUpload();
          showToast('Datos validados. Define tu clave E2EE para cifrarlos y subirlos a Firebase.', 'warn');
        } else {
          await persistState({ skipCloud: true, markDirty: true });
          const ok = await pushStateToCloudNow();
          if (ok) {
            authModal.close('migrated');
            showToast('Respaldo JSON cifrado y migrado exitosamente a Firebase Firestore.');
          }
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('btnSignOut').addEventListener('click', async () => {
      if (!cloudClient) return;
      try {
        await cloudClient.signOut();
        authModal.close('signout');
      } catch (_e) {
        showToast('Error al cerrar sesión.', 'error');
      }
    });

    // Modal Resolución de Conflicto Nube vs. Local
    const conflictModal = document.getElementById('cloudConflictModal');
    conflictModal.addEventListener('close', async () => {
      const choice = conflictModal.returnValue;
      conflictModal.returnValue = '';
      const remoteDoc = pendingConflictCloudDoc;
      pendingConflictCloudDoc = null;
      if (!currentUser) return;

      if (choice === 'local') {
        if (!activeVaultPassphrase) {
          promptVaultForCloudUpload();
        } else {
          await pushStateToCloudNow();
          showToast('Tus datos locales cifrados sobrescribieron la nube.');
        }
        startCloudSubscription(currentUser.uid);
      } else if (remoteDoc) {
        await applyRemoteCloudDoc(remoteDoc);
        startCloudSubscription(currentUser.uid);
      }
    });

    // Conectividad offline/online
    window.addEventListener('online', () => {
      if (currentUser && activeVaultPassphrase) {
        pushStateToCloudNow();
      }
    });
    window.addEventListener('offline', () => {
      if (currentUser) setCloudSyncPill('offline');
    });

    // Desbloqueo desde pantalla de bóveda cerrada
    document.getElementById('formUnlockVault').addEventListener('submit', async (e) => {
      e.preventDefault();
      const passInput = document.getElementById('unlockPassphrase');
      const errEl = document.getElementById('unlockError');
      errEl.hidden = true;

      if (!lockedVaultEnvelope) return;
      try {
        const decrypted = await SEC.decryptVaultPayload(lockedVaultEnvelope, passInput.value);
        state = decrypted;
        activeVaultPassphrase = passInput.value;
        lockedVaultEnvelope = null;
        passInput.value = '';
        document.getElementById('vaultLockScreen').hidden = true;
        resetAutoLockTimer();
        updateAuthModalUi();
        if (currentUser) setCloudSyncPill('synced');
        renderAll();
        showToast('Bóveda desbloqueada.');
        // Tras desbloquear, verificar si existe una versión más reciente en Firestore
        if (currentUser && cloudClient && !readCloudMeta().dirty) {
          pullLatestFromCloud({ showFeedback: false });
        }
      } catch (err) {
        errEl.textContent = err.message || 'Clave incorrecta.';
        errEl.hidden = false;
        passInput.select();
      }
    });

    document.getElementById('btnEmergencyResetFromLock').addEventListener('click', () => {
      openConfirmDelete(
        '¿Restaurar la plantilla base y eliminar la bóveda cifrada local? Se perderán los cambios cifrados que no hayas exportado.',
        async () => {
          activeVaultPassphrase = null;
          lockedVaultEnvelope = null;
          state = DATA.createBaseState();
          document.getElementById('vaultLockScreen').hidden = true;
          await persistState();
          renderAll();
          showToast('Bóveda reiniciada con los valores base verificados.', 'warn');
        }
      );
    });

    // Actividad del usuario reinicia el temporizador de auto-bloqueo
    for (const evName of ['pointerdown', 'keydown', 'input']) {
      window.addEventListener(evName, resetAutoLockTimer, { passive: true });
    }
  }

  // ---------------------------------------------------------------------------
  // Inicialización
  // ---------------------------------------------------------------------------
  function init() {
    setupDialogLightDismissFallback();
    initTabs();
    initPrivacyMode();
    bindEvents();

    // Sincronizar icono de tema inicial
    const initialTheme = isDarkMode() ? 'dark' : 'light';
    applyTheme(initialTheme);

    const { locked } = loadInitialState();
    if (locked) {
      const lockScreen = document.getElementById('vaultLockScreen');
      if (lockScreen) lockScreen.hidden = false;
      refreshIcons();
      const passInput = document.getElementById('unlockPassphrase');
      if (passInput) passInput.focus();
      initCloudSync();
      return;
    }

    renderAll();
    initCloudSync();
  }

  window.addEventListener('DOMContentLoaded', init);
})();
